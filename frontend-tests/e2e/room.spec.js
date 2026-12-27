/**
 * E2E tests for the Svelte room at /room/{id}.
 *
 * Runtime state is read through window.room2 (the Room instance). A small WebM fixture is served through
 * page.route so video sync can be tested without the network or YouTube.
 */
const { test, expect, devices } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const CLIP_URL = "https://fixtures.2gether.test/clip.webm";
const clip = fs.readFileSync(path.join(__dirname, "..", "fixtures", "clip.webm"));

// Media elements only allow seeking when the server honours Range requests.
function serveClip(route) {
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers()["range"] ?? "");
  if (!range) return route.fulfill({ status: 200, contentType: "video/webm", headers: { "Accept-Ranges": "bytes" }, body: clip });
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), clip.length - 1) : clip.length - 1;
  return route.fulfill({
    status: 206,
    contentType: "video/webm",
    headers: { "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${clip.length}` },
    body: clip.subarray(start, end + 1),
  });
}

const roomUrl = () => `/room/e2e-room-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function join(browser, url, name, contextOptions = {}) {
  const context = await browser.newContext({ reducedMotion: "reduce", permissions: ["camera", "microphone"], ...contextOptions });
  const page = await context.newPage();
  openPages.add(page);
  page.on("close", () => openPages.delete(page));
  await page.addInitScript(() => {
    // Count what each RTCPeerConnection sees, for the diagnostics in allConnected.
    window.__pcs = [];
    const Orig = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Orig {
      constructor(...a) {
        super(...a);
        const st = { t0: Date.now(), localCands: 0, addCands: 0, addFail: 0, srd: [], sld: [], events: [] };
        this.__st = st;
        window.__pcs.push(st);
        this.addEventListener("icecandidate", e => { if (e.candidate) st.localCands++; else st.events.push(`gather-done@${Date.now() - st.t0}`); });
        this.addEventListener("iceconnectionstatechange", () => st.events.push(`ice:${this.iceConnectionState}@${Date.now() - st.t0}`));
        this.addEventListener("signalingstatechange", () => st.events.push(`sig:${this.signalingState}@${Date.now() - st.t0}`));
      }
      async addIceCandidate(c) { this.__st.addCands++; try { return await super.addIceCandidate(c); } catch (e) { this.__st.addFail++; throw e; } }
      async setRemoteDescription(d) { this.__st.srd.push(`${d?.type}@${Date.now() - this.__st.t0}`); return super.setRemoteDescription(d); }
      async setLocalDescription(d) { const r = await super.setLocalDescription(d); this.__st.sld.push(`${this.localDescription?.type}@${Date.now() - this.__st.t0}`); return r; }
    };
  });
  await page.addInitScript(() => {
    window.__rtcLog = [];
    for (const level of ["warn", "error"]) {
      const orig = console[level];
      console[level] = (...args) => { window.__rtcLog.push(`${level}: ${args.map(String).join(" ")}`.slice(0, 300)); orig.apply(console, args); };
    }
  });
  await page.addInitScript(n => localStorage.setItem("2gw_username", n), name);
  await page.route(`${CLIP_URL}*`, serveClip); // with or without a ?part=
  await page.goto(url);
  return { context, page };
}

const openPages = new Set();
const status = page => page.getByTestId("status");
// On a timeout, say which link got stuck and where (signaling, ICE, or never created),
// so a CI failure can be diagnosed from the log alone.
const allConnected = async (page, n) => {
  try {
    await page.waitForFunction(count => {
      const peers = window.room2.peers;
      return peers.length === count && peers.every(p => p.link === "connected");
    }, n, { timeout: 20_000 });
  } catch (err) {
    const dump = pg => pg.evaluate(() => {
      const r = window.room2;
      const links = [...(r.mesh?.links ?? new Map()).values()].map(l => ({
        peer: l.peerId, state: l.state, restarts: l.restarts, conn: l.pc.connectionState, ice: l.pc.iceConnectionState,
        gathering: l.pc.iceGatheringState, signaling: l.pc.signalingState,
        local: l.pc.localDescription?.type ?? null, remote: l.pc.remoteDescription?.type ?? null,
      }));
      return { self: r.selfId, name: r.name, connection: r.connection, peers: r.peers.map(p => ({ id: p.id, link: p.link, ghost: p.ghost })), links, pcs: window.__pcs, log: window.__rtcLog ?? [] };
    }).catch(e => ({ unavailable: String(e) }));
    const states = await Promise.all([...openPages].map(dump));
    throw new Error(`${err.message}\nroom state of every open page: ${JSON.stringify(states)}`);
  }
};

test.describe("room (/room)", () => {
  test("a lone visitor gets the invite, and a friend joining is announced", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await expect(status(a.page)).toHaveAttribute("data-status", "alone");
    await expect(a.page.getByRole("heading", { name: "Invite a friend" })).toBeVisible();
    await expect(a.page.getByTestId("invite-url")).toHaveValue(new RegExp(url.replace(/^\//, "")));

    const b = await join(browser, url, "Ayşe");
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");
    await expect(status(b.page)).toHaveAttribute("data-status", "ok");
    await expect(a.page.getByTestId("chat-list")).toContainText("Ayşe joined");
    // The newcomer finds Deniz already there: "is here", not "joined".
    await expect(b.page.getByTestId("chat-list")).toContainText("Deniz is here");
    await expect(b.page.getByTestId("chat-list")).not.toContainText("Deniz joined");
    await allConnected(a.page, 1);
    await expect(a.page.locator('[data-testid="tile"][data-name="Ayşe"]')).toBeVisible();

    await a.page.getByTestId("chat-input").fill("merhaba");
    await a.page.getByTestId("chat-input").press("Enter");
    await expect(b.page.getByTestId("chat-list")).toContainText("merhaba");

    await a.context.close();
    await b.context.close();
  });

  test("the film gets quieter while someone talks", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await allConnected(a.page, 1);
    await b.page.route(`${CLIP_URL}*`, serveClip); // with or without a ?part=
    await a.page.route(`${CLIP_URL}*`, serveClip); // with or without a ?part=
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");
    expect(await b.page.evaluate(() => document.querySelector("video").volume)).toBe(1);

    // Chromium's fake mic only beeps; a steady tone stands in for someone talking.
    await a.page.evaluate(() => {
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async c => {
        if (!c?.audio || c.video) return real(c);
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const out = ctx.createMediaStreamDestination();
        osc.connect(out);
        osc.start();
        return out.stream;
      };
    });
    await a.page.getByTestId("mic").click();
    await expect(b.page.getByTestId("stage")).toHaveAttribute("data-ducked", "true", { timeout: 10_000 });
    await b.page.waitForFunction(() => Math.abs(document.querySelector("video").volume - 0.35) < 0.01);

    await a.page.getByTestId("mic").click();
    await expect(b.page.getByTestId("stage")).toHaveAttribute("data-ducked", "false", { timeout: 10_000 });
    await b.page.waitForFunction(() => document.querySelector("video").volume === 1);
    await a.context.close();
    await b.context.close();
  });

  test("when cameras and voice can't connect, the room says so and sync still works", async ({ browser }) => {
    test.setTimeout(60_000);
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    // Ayşe sits behind a network that allows no direct connection (relay only, and no relay).
    const bContext = await browser.newContext({ reducedMotion: "reduce", permissions: ["camera", "microphone"] });
    const bPage = await bContext.newPage();
    await bPage.addInitScript(() => {
      localStorage.setItem("2gw_username", "Ayşe");
      const Orig = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Orig {
        constructor(cfg) { super({ ...cfg, iceTransportPolicy: "relay", iceServers: [] }); }
      };
    });
    await bPage.route(CLIP_URL, serveClip);
    await a.page.route(`${CLIP_URL}*`, serveClip); // with or without a ?part=
    await bPage.goto(url);
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");

    await a.page.getByTestId("camera").click();
    await expect(a.page.getByTestId("banner-nocall")).toContainText("Ayşe", { timeout: 30_000 });
    await expect(a.page.getByTestId("banner-nocall")).toContainText("Video sync and chat still work");

    // The film still plays for both: sync goes through the server.
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await bPage.waitForFunction(() => window.room2.sync.status === "ready");

    await a.page.getByRole("button", { name: "Got it" }).click();
    await expect(a.page.getByTestId("banner-nocall")).toBeHidden();
    await a.context.close();
    await bContext.close();
  });

  test("invite: WhatsApp/Telegram links, QR code, and a preview card for link bots", async ({ browser, request }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const room = encodeURIComponent(url);
    await expect(a.page.getByTestId("invite-whatsapp").first()).toHaveAttribute("href", new RegExp(`^https://wa\\.me/\\?text=.*${room}`));
    await expect(a.page.getByTestId("invite-telegram").first()).toHaveAttribute("href", new RegExp(`^https://t\\.me/share/url\\?url=.*${room}`));
    await a.page.getByTestId("invite-qr").first().click();
    await expect(a.page.getByTestId("invite-qr-code").first().locator("svg path")).toHaveAttribute("d", /^M2 2h1v1h-1z/);

    const html = await (await request.get(`${url}?l=tr`, { headers: { "User-Agent": "WhatsApp/2.24" } })).text();
    expect(html).toContain('<meta property="og:title" content="Gel, birlikte izleyelim" />');
    expect(html).toContain("/img/home/og-room.jpg");
    await a.context.close();
  });

  test("plan for later: the link carries the time, friends see a countdown, calendars get the event", async ({ browser, request }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await a.page.getByTestId("invite-plan").first().click();
    const at = new Date(Date.now() + 26 * 3600_000);
    at.setMinutes(0, 0, 0);
    const p = n => String(n).padStart(2, "0");
    const local = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:00`;
    await a.page.getByTestId("invite-plan-time").first().fill(local);
    await a.page.getByTestId("invite-plan-time").first().dispatchEvent("change");

    const secs = Math.round(at.getTime() / 1000);
    await expect(a.page.getByTestId("invite-url").first()).toHaveValue(new RegExp(`at=${secs}`));
    expect(a.page.url()).toContain(`at=${secs}`); // the host's own reload keeps the plan
    await expect(a.page.getByTestId("invite-gcal").first()).toHaveAttribute("href", /calendar\.google\.com.*dates=/);
    await expect(a.page.getByTestId("starts-at")).toContainText("Watch party starts");

    const b = await join(browser, `${url}?at=${secs}&tz=0`, "Ayşe");
    await expect(b.page.getByTestId("starts-at")).toContainText(/in 1 d \d+ h/);

    const html = await (await request.get(`${url}?at=${secs}&tz=0`, { headers: { "User-Agent": "TelegramBot (like TwitterBot)" } })).text();
    expect(html).toMatch(/og:title" content="Watch with me, \w{3} \d{1,2} \w{3} \d{2}:00"/);
    await a.context.close();
    await b.context.close();
  });

  test("camera turns on for the other side without renegotiation glitches", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await allConnected(a.page, 1);
    await a.page.getByTestId("camera").click();
    await b.page.waitForFunction(() => {
      const p = window.room2.peers[0];
      return p?.camera && p.tracks.camera?.readyState === "live";
    }, null, { timeout: 10_000 });
    await a.page.getByTestId("camera").click();
    await b.page.waitForFunction(() => window.room2.peers[0]?.camera === false);
    await a.context.close();
    await b.context.close();
  });

  test("the sound mixer sets the video and each voice for this listener only, and remembers them", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await allConnected(a.page, 1);
    await b.page.evaluate(() => window.room2.toggleMic());
    // Fixed lanes: every peer has a mic and a screen-sound element; the mic comes first.
    await a.page.waitForFunction(() => document.querySelectorAll("[data-testid=remote-audio]").length === 2, null, { timeout: 10_000 });

    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");

    await a.page.getByTestId("people-mixer").click();
    const mixer = a.page.getByTestId("mixer");
    await expect(mixer.getByTestId("mix-person")).toHaveAttribute("data-name", "Ayşe");
    await mixer.getByTestId("mix-video").fill("40");
    await mixer.getByTestId("mix-person-volume").fill("25");
    await expect.poll(() => a.page.evaluate(() => document.querySelector("video").volume)).toBeCloseTo(0.4, 2);
    await expect.poll(() => a.page.evaluate(() => document.querySelector("[data-testid=remote-audio]").volume)).toBeCloseTo(0.25, 2);

    await mixer.getByTestId("mix-person-mute").click();
    await expect.poll(() => a.page.evaluate(() => document.querySelector("[data-testid=remote-audio]").muted)).toBe(true);
    // The speaker button on the video and the mixer share one mute.
    await mixer.getByTestId("mix-video-mute").click();
    await expect.poll(() => a.page.evaluate(() => document.querySelector("video").muted)).toBe(true);

    // Only Deniz's ears changed.
    expect(await b.page.evaluate(() => document.querySelector("[data-testid=remote-audio]")?.volume ?? 1)).toBe(1);

    // A reload keeps the mix.
    await a.page.reload();
    await allConnected(a.page, 1);
    await a.page.getByTestId("people-mixer").click();
    await expect(a.page.getByTestId("mix-person-mute")).toHaveAttribute("aria-pressed", "true");
    await expect(a.page.getByTestId("mix-person-volume")).toHaveValue("25");
    await a.context.close();
    await b.context.close();
  });

  test("play, pause and a late joiner stay in sync", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");

    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");

    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForFunction(() => window.room2.sync.playing && window.room2.engine.player.isPlaying());
    await a.page.waitForTimeout(2500);

    const c = await join(browser, url, "Mert");
    await c.page.waitForFunction(() => window.room2.engine.player?.isPlaying() && window.room2.engine.player.currentTime() > 1, null, { timeout: 15_000 });
    const times = await Promise.all([a, b, c].map(p => p.page.evaluate(() => window.room2.engine.player.currentTime())));
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(2.5);

    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForFunction(() => !window.room2.sync.playing && !window.room2.engine.player.isPlaying());
    await expect(b.page.getByTestId("stage")).toContainText("Deniz paused at");

    for (const p of [a, b, c]) await p.context.close();
  });

  // Playwright starts Chromium with autoplay allowed, which hid this bug. This init script
  // brings back the real rule: no sound before the person has clicked or pressed a key.
  // (navigator.userActivation can't be trusted here: automation marks pages active.)
  const realAutoplayPolicy = () => {
    let active = false;
    for (const type of ["pointerdown", "keydown"]) {
      window.addEventListener(type, e => { if (e.isTrusted) active = true; }, { capture: true });
    }
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!this.muted && !active) {
        return Promise.reject(new DOMException("play() needs a user gesture", "NotAllowedError"));
      }
      return play.call(this);
    };
  };

  test("someone who hasn't clicked yet still starts with the room, muted, and one click brings sound", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const bContext = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
    const bPage = await bContext.newPage();
    await bPage.addInitScript(realAutoplayPolicy);
    await bPage.addInitScript(() => localStorage.setItem("2gw_username", "Ayşe"));
    await bPage.route(CLIP_URL, serveClip);
    await bPage.goto(url);
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");

    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");
    await bPage.waitForFunction(() => window.room2.sync.status === "ready");
    await a.page.getByTestId("play-toggle").click();

    // B never touched the page: the old code stopped here with "tap to play".
    await bPage.waitForFunction(() => window.room2.engine.player.isPlaying());
    expect(await bPage.evaluate(() => window.room2.sync.blocked)).toBe(false);
    expect(await bPage.evaluate(() => document.querySelector("video").muted)).toBe(true);
    await expect(bPage.getByTestId("unmute")).toBeVisible();
    // Nothing else sits in the unmute pill's place (they overlapped on phones).
    await expect(bPage.getByTestId("stage").locator(".chip")).toHaveCount(0);

    // B's first click lands on the video itself: sound comes on, nobody gets paused.
    await bPage.getByTestId("stage").click({ position: { x: 40, y: 200 } });
    await expect(bPage.getByTestId("unmute")).toBeHidden();
    await bPage.waitForFunction(() => !document.querySelector("video").muted && window.room2.engine.player.isPlaying());
    await a.page.waitForTimeout(500);
    expect(await a.page.evaluate(() => window.room2.sync.playing && window.room2.engine.player.isPlaying())).toBe(true);

    await a.context.close();
    await bContext.close();
  });

  test("a play sent while someone's connection was down reaches them anyway", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");

    // B's outgoing and incoming sync both vanish for a moment (a lossy socket), then come back.
    await b.page.evaluate(() => {
      const engine = window.room2.engine;
      const real = engine.handleRemote.bind(engine);
      engine.handleRemote = () => {};
      window.__restoreSync = () => { engine.handleRemote = real; };
    });
    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForTimeout(500);
    expect(await b.page.evaluate(() => window.room2.sync.playing)).toBe(false);
    await b.page.evaluate(() => window.__restoreSync());

    // The next heartbeat carries the play.
    await b.page.waitForFunction(() => window.room2.sync.playing && window.room2.engine.player.isPlaying(), null, { timeout: 10_000 });

    await a.context.close();
    await b.context.close();
  });

  test("coming back to an emptied room picks up the video where it was", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");
    await a.page.evaluate(() => window.room2.engine.seek(3));
    await a.page.waitForTimeout(300);
    await a.context.close();

    const b = await join(browser, url, "Deniz");
    await b.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");
    expect(await b.page.evaluate(() => window.room2.sync.playing)).toBe(false);
    await expect.poll(() => b.page.evaluate(() => window.room2.engine.player.currentTime())).toBeGreaterThan(2.5);
    await expect(b.page.getByTestId("stage")).toContainText("Back where you left off");
    await b.context.close();
  });

  test("a queue is shared, editable by anyone, and plays the next video when one ends", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    const second = `${CLIP_URL}?part=2`, third = `${CLIP_URL}?part=3`;
    for (const p of [a, b]) {
      await p.page.route(second, serveClip);
      await p.page.route(third, serveClip);
    }
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");

    // A queues two more (Enter = add to queue while something is playing).
    await a.page.getByRole("button", { name: "Change video" }).click();
    const input = a.page.getByRole("dialog").getByTestId("video-url");
    await input.fill(second);
    await input.press("Enter");
    await input.fill(third);
    await a.page.getByRole("dialog").getByTestId("queue-add").click();
    await a.page.keyboard.press("Escape");

    await expect(b.page.getByTestId("upnext").getByTestId("queue-item")).toHaveCount(2);
    await expect(b.page.getByTestId("upnext")).toContainText("added by Deniz");

    // B moves the third one to the top; A sees it.
    await b.page.getByTestId("upnext").getByTestId("queue-item").nth(1).getByRole("button", { name: "Move up" }).click();
    await expect(a.page.getByTestId("upnext").getByTestId("queue-item").first()).toContainText("clip.webm");
    await a.page.waitForFunction(u => window.room2.queue[0]?.url === u, third);

    // When the current video ends, everyone moves on to the next one, already playing.
    await a.page.getByTestId("play-toggle").click();
    await b.page.waitForFunction(() => window.room2.engine.player.isPlaying());
    await a.page.evaluate(() => window.room2.engine.seek(window.room2.engine.player.duration() - 1));
    for (const p of [a, b]) {
      await p.page.waitForFunction(u => window.room2.sync.source?.url === u && window.room2.engine.player.isPlaying(), third, { timeout: 15_000 });
    }
    expect(await b.page.evaluate(() => window.room2.queue.map(i => i.url))).toEqual([second]);

    // Next skips to the last one; B removes nothing left.
    await b.page.getByTestId("next").click();
    await a.page.waitForFunction(u => window.room2.sync.source?.url === u, second);
    await expect(a.page.getByTestId("upnext").getByTestId("queue-item")).toHaveCount(0);

    await a.context.close();
    await b.context.close();
  });

  test("votes move a queued video up for everyone, survive simultaneous votes, and stop while the host locks the queue", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    const parts = [2, 3, 4].map(n => `${CLIP_URL}?part=${n}`);
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(() => window.room2.sync.status === "ready");

    await a.page.getByRole("button", { name: "Change video" }).click();
    const input = a.page.getByRole("dialog").getByTestId("video-url");
    for (const u of parts) {
      await input.fill(u);
      await input.press("Enter");
    }
    await a.page.keyboard.press("Escape");
    const rowsA = a.page.getByTestId("upnext").getByTestId("queue-item");
    const rowsB = b.page.getByTestId("upnext").getByTestId("queue-item");
    await expect(rowsB).toHaveCount(3);
    const order = p => p.page.evaluate(() => window.room2.queue.map(i => i.url));

    // Ayşe votes for the last one: it goes to the top for both, with one vote.
    await rowsB.nth(2).getByTestId("queue-vote").click();
    await expect.poll(() => order(a)).toEqual([parts[2], parts[0], parts[1]]);
    await expect(rowsA.first().getByTestId("queue-votes")).toHaveText("1");
    await expect(rowsB.first().getByTestId("queue-vote")).toHaveAttribute("aria-pressed", "true");
    await expect(rowsA.first().getByTestId("queue-vote")).toHaveAttribute("aria-pressed", "false");

    // Both vote for the last one at the same moment: neither vote is lost, and it overtakes.
    await Promise.all([a, b].map(p => p.page.evaluate(() => window.room2.voteInQueue(window.room2.queue[2].id, true))));
    for (const p of [a, b]) {
      await p.page.waitForFunction(u => window.room2.queue[0]?.url === u && window.room2.queue[0].votes?.length === 2, parts[1]);
    }
    await expect(rowsA.first().getByTestId("queue-votes")).toHaveText("2");
    expect(await order(b)).toEqual([parts[1], parts[2], parts[0]]);

    // Ayşe takes her vote back from the second one; Deniz sees its count go.
    await rowsB.nth(1).getByTestId("queue-vote").click();
    await a.page.waitForFunction(() => window.room2.queue[1].votes === undefined);
    await expect(rowsA.nth(1).getByTestId("queue-votes")).toHaveCount(0);

    // The host locks the player: Ayşe still sees the counts but can't vote.
    await a.page.getByTestId("lock-toggle").click();
    await b.page.waitForFunction(() => window.room2.control.locked && !window.room2.canControl);
    await expect(rowsB.getByTestId("queue-vote")).toHaveCount(0);
    await expect(rowsB.first().getByTestId("queue-votes")).toHaveText("2");

    // What the most votes picked plays next.
    await b.page.waitForFunction(() => window.room2.queue.length === 3);
    await a.page.getByTestId("next").click();
    await b.page.waitForFunction(u => window.room2.sync.source?.url === u, parts[1]);

    await a.context.close();
    await b.context.close();
  });

  test("reactions float over everyone's video, and video links in chat play with one click", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");

    // A pastes a video link into the chat; B plays it from there.
    await a.page.getByTestId("chat-input").fill(`bunu izleyelim: ${CLIP_URL}`);
    await a.page.getByTestId("chat-input").press("Enter");
    const link = b.page.getByTestId("chat-list").getByRole("link", { name: CLIP_URL });
    await expect(link).toHaveAttribute("rel", /noopener/);
    await b.page.getByTestId("chat-list").getByTestId("chat-play").click();
    await a.page.waitForFunction(u => window.room2.sync.source?.url === u, CLIP_URL);
    await a.page.waitForFunction(() => window.room2.sync.status === "ready");

    // A non-video link is just a link.
    await a.page.getByTestId("chat-input").fill("https://example.com/about");
    await a.page.getByTestId("chat-input").press("Enter");
    await expect(b.page.getByTestId("chat-list").getByRole("link", { name: "https://example.com/about" })).toBeVisible();
    await expect(b.page.getByTestId("chat-list").getByTestId("chat-play")).toHaveCount(1);

    // B reacts; A sees it with B's name.
    await b.page.getByTestId("react").click();
    await b.page.getByTestId("react-🔥").click();
    await a.page.waitForFunction(() => window.room2.reactions.some(r => r.emoji === "🔥" && r.name === "Ayşe"));
    await expect(a.page.locator(".floater")).toContainText("Ayşe");

    // A flood is capped, and a forged emoji is ignored.
    await b.page.evaluate(() => { for (let i = 0; i < 20; i++) window.room2.react("😂"); });
    await b.page.evaluate(() => window.room2.signaling.send({ type: "react", emoji: "<img src=x>" }));
    await a.page.waitForTimeout(400);
    const seen = await a.page.evaluate(() => window.room2.reactions.map(r => r.emoji));
    expect(seen.filter(e => e === "😂").length).toBeLessThanOrEqual(5);
    expect(seen).not.toContain("<img src=x>");

    // With a video playing, a video link in chat can also go to the queue.
    await a.page.getByTestId("chat-input").fill(`sonra da bu: ${CLIP_URL}?part=2`);
    await a.page.getByTestId("chat-input").press("Enter");
    await b.page.getByTestId("chat-list").getByTestId("chat-queue").last().click();
    await a.page.waitForFunction(u => window.room2.queue.some(i => i.url === u), `${CLIP_URL}?part=2`);

    await a.context.close();
    await b.context.close();
  });

  test("three people form a full mesh", async ({ browser }) => {
    const url = roomUrl();
    const people = [];
    for (const name of ["Deniz", "Ayşe", "Mert"]) people.push(await join(browser, url, name));
    for (const p of people) await allConnected(p.page, 2);
    await expect(status(people[0].page)).toContainText("3 watching");
    for (const p of people) await p.context.close();
  });

  test("a dropped signaling connection recovers by itself, without a reload", async ({ browser }) => {
    const url = roomUrl();
    const a = await join(browser, url, "Deniz");
    const b = await join(browser, url, "Ayşe");
    await allConnected(a.page, 1);
    await a.page.getByTestId("video-url").fill(CLIP_URL);
    await a.page.getByTestId("video-url").press("Enter");
    await b.page.waitForFunction(() => !!window.room2.sync.source);

    // Simulate the network dropping B's WebSocket (what a Wi-Fi blip or proxy timeout does).
    await b.page.evaluate(() => window.room2.signaling.socket.close());
    await expect(status(a.page)).toHaveAttribute("data-status", "peer-reconnecting");
    await expect(a.page.locator('[data-testid="tile"][data-name="Ayşe"]')).toContainText("Reconnecting");

    await expect(status(a.page)).toHaveAttribute("data-status", "ok", { timeout: 20_000 });
    await allConnected(a.page, 1);
    await allConnected(b.page, 1);
    // A reconnect is not a leave and a re-join.
    await expect(a.page.getByTestId("chat-list")).not.toContainText("Ayşe left");
    expect(await a.page.evaluate(() => window.room2.chat.filter(c => c.text === "Ayşe joined").length)).toBe(1);
    expect(await b.page.evaluate(() => window.room2.sync.source?.url)).toBe(CLIP_URL);

    await a.context.close();
    await b.context.close();
  });

  test("bad links get an explanation instead of a silent failure", async ({ browser }) => {
    const a = await join(browser, roomUrl(), "Deniz");
    await a.page.getByTestId("video-url").fill("youtube.com/@somechannel");
    await a.page.getByTestId("video-url").press("Enter");
    await expect(a.page.getByRole("alert")).toContainText("channel, not a video");
    await a.context.close();
  });

  test("phone layout: invite first, then video, people strip and labelled controls", async ({ browser }) => {
    const url = roomUrl();
    const phone = { ...devices["Pixel 7"] };
    const a = await join(browser, url, "Deniz", phone);
    await expect(a.page.getByRole("heading", { name: "Invite a friend" })).toBeVisible();
    await expect(a.page.getByRole("navigation", { name: "Room controls" })).toContainText("Invite");

    const b = await join(browser, url, "Ayşe");
    await expect(status(a.page)).toHaveAttribute("data-status", "ok");
    await expect(a.page.getByRole("heading", { name: "Invite a friend" })).toBeHidden();
    await expect(a.page.getByTestId("stage")).toBeVisible();
    await expect(a.page.getByRole("region", { name: "People in the room" }).or(a.page.locator(".strip"))).toContainText("Ayşe");

    // Everything tappable in the footer is at least 44 px.
    const sizes = await a.page.locator("nav[aria-label='Room controls'] button").evaluateAll(els => els.map(e => e.getBoundingClientRect()).map(r => Math.min(r.width, r.height)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);

    await a.context.close();
    await b.context.close();
  });

  test("old preview and classic-room links redirect to the room", async ({ page }) => {
    await page.goto("/next/room/abc123");
    await expect(page).toHaveURL(/\/room\/abc123$/);
    await page.goto("/classic/room/def456");
    await expect(page).toHaveURL(/\/room\/def456$/);
    await expect(page.getByTestId("stage")).toBeVisible();
  });

  test("funnel events: creator role, first peer and a visit summary", async ({ browser }) => {
    const url = roomUrl();
    const id = url.split("/").pop();
    const context = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.addInitScript(roomId => {
      window.__events = [];
      window.gtag = (kind, name, params) => window.__events.push({ name, ...params });
      sessionStorage.setItem("2gw_created", roomId);
    }, id);
    await page.goto(url);
    const b = await join(browser, url, "Ayşe");
    await page.waitForFunction(() => window.__events.some(e => e.name === "first_peer_joined"));
    await page.evaluate(() => window.room2.leave());
    const events = await page.evaluate(() => window.__events);
    expect(events.find(e => e.name === "room_open")).toMatchObject({ role: "creator" });
    expect(events.find(e => e.name === "first_peer_joined")).toMatchObject({ role: "creator" });
    expect(events.find(e => e.name === "room_session")).toMatchObject({ role: "creator", max_peers: 1 });
    await context.close();
    await b.context.close();
  });

  test("detailed events: returning visitor, video source, watch time together, no names", async ({ browser }) => {
    const url = roomUrl();
    const context = await browser.newContext({ reducedMotion: "reduce", reducedMotion: "reduce" });
    await context.addInitScript(() => {
      window.__events = [];
      window.__props = [];
      window.gtag = (kind, name, params) => (kind === "set" ? window.__props.push(params) : window.__events.push({ name, ...params }));
      localStorage.setItem("2gw_username", "Deniz");
      if (!localStorage.getItem("2gw_stats")) localStorage.setItem("2gw_stats", JSON.stringify({ visits: 2, together: 0, first: Date.now() - 3 * 86_400_000 }));
    });
    const page = await context.newPage();
    await page.route(`${CLIP_URL}*`, serveClip); // with or without a ?part=
    await page.goto(url);
    const b = await join(browser, url, "Ayşe");
    await allConnected(page, 1);

    await page.getByTestId("video-url").fill(CLIP_URL);
    await page.getByTestId("video-url").press("Enter");
    await page.waitForFunction(() => window.room2.sync.status === "ready");
    await page.getByTestId("play-toggle").click();
    await page.waitForFunction(() => window.room2.sync.playing);
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.room2.leave());

    const events = await page.evaluate(() => window.__events);
    const props = await page.evaluate(() => window.__props);
    expect(events.find(e => e.name === "room_open")).toMatchObject({ role: "guest", returning: true, visits: "2-3", days_since_first: 3 });
    expect(props.at(-1)).toMatchObject({ room_visits: "2-3", watched_together: "yes" });
    expect(events.find(e => e.name === "peer_connected")).toHaveProperty("connect_s");
    expect(events.find(e => e.name === "video_loaded")).toMatchObject({ kind: "html5", via: "picker", nth: 1, peers: 1 });
    const session = events.find(e => e.name === "room_session");
    expect(session).toMatchObject({ videos: 1, returning: true, had_video: true });
    expect(session.together_s).toBeGreaterThanOrEqual(1);
    expect(session.watch_s).toBeGreaterThanOrEqual(session.together_s);
    // Privacy: no names or links in any event.
    const sent = JSON.stringify([events, props]);
    expect(sent).not.toContain("Ayşe");
    expect(sent).not.toContain("Deniz");
    expect(sent).not.toContain("clip.webm");
    await context.close();
    await b.context.close();
  });
});
