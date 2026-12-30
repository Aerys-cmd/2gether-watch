<script lang="ts">
  import { mount, onDestroy, onMount, unmount } from "svelte";
  import { Room } from "../lib/room/room.svelte";
  import { createAdapter, hosts } from "../lib/player/hosts";
  import { canShareFile } from "../lib/player/file";
  import { parsePlaylistLink, parseVideoInput, type PlaylistLink } from "../lib/player/source";
  import { canShareScreen } from "../lib/media/local";
  import { VoiceActivity } from "../lib/media/voice";
  import { colorsFor } from "../lib/room/colors";
  import { track } from "../lib/room/analytics";
  import { t, currentLang } from "../lib/i18n/index.svelte";
  import LangSelect from "../components/LangSelect.svelte";
  import Icon from "../components/Icon.svelte";
  import StatusPill from "../components/StatusPill.svelte";
  import Stage from "../components/Stage.svelte";
  import Tile, { type TileAction } from "../components/Tile.svelte";
  import Chat from "../components/Chat.svelte";
  import InviteCard from "../components/InviteCard.svelte";
  import Picks from "../components/Picks.svelte";
  import { pickSource, type Pick } from "../lib/player/picks";
  import VideoPicker from "../components/VideoPicker.svelte";
  import RemoteAudio, { type AudioItem } from "../components/RemoteAudio.svelte";
  import Mixer from "../components/Mixer.svelte";
  import AlertSettings from "../components/AlertSettings.svelte";
  import { TabAlerts, browserNotifications, sleepsInBackground } from "../lib/ui/alerts.svelte";
  import { Chime } from "../lib/ui/chime";
  import { mixer } from "../lib/audio/mixer.svelte";
  import Shortcuts from "../components/Shortcuts.svelte";
  import { ownsKey, shortcutFor, type Shortcut } from "../lib/ui/shortcuts";
  import LeaveDialog from "../components/LeaveDialog.svelte";
  import Sheet from "../components/Sheet.svelte";
  import NameEditor from "../components/NameEditor.svelte";
  import Queue from "../components/Queue.svelte";
  import History from "../components/History.svelte";
  import { sourceFromUrl } from "../lib/player/source";
  import { fallbackTitle } from "../lib/player/queue";
  import { inviteLink } from "../lib/room/invite";
  import { readAt, withAt, withoutAt } from "../lib/room/schedule";
  import type { VideoSource } from "../lib/player/source";
  import type { Peer } from "../lib/room/room.svelte";
  import Splitter from "../components/Splitter.svelte";
  import PeopleWindow from "../components/PeopleWindow.svelte";
  import { floatWindowSupported, openFloatWindow } from "../lib/ui/floatWindow";
  import FloatingPanel from "../components/FloatingPanel.svelte";
  import { fade, fold, pop, reducedMotion, rise } from "../lib/ui/motion";
  import { clampBox, clampSide, loadPrefs, peopleColumns, savePrefs, SIDE_DEFAULT, SIDE_MAX, SIDE_MIN, type Box } from "../lib/ui/layout";

  let { roomId }: { roomId: string } = $props();

  // svelte-ignore state_referenced_locally
  const room = new Room(roomId, { createAdapter, videoElement: () => hosts.video, onActivity: a => alerts?.note(a) });
  // Calls this person back when someone comes or writes while the tab is behind others.
  const chime = new Chime();
  const alerts = sleepsInBackground(navigator.userAgent, navigator.maxTouchPoints) ? null : new TabAlerts({
    hidden: () => document.hidden,
    title: { get: () => document.title, set: v => (document.title = v) },
    chime: kind => void chime.play(kind),
    // svelte-ignore state_referenced_locally
    notifications: browserNotifications(roomId, a => a.kind === "joined"
      ? { title: t("chat.joined", { name: a.name }), body: t("alerts.joinedBody") }
      : { title: a.name, body: (a.text ?? "").slice(0, 160) }),
    storage: (() => { try { return localStorage; } catch { return null; } })(),
  });
  onDestroy(() => { alerts?.clear(); chime.destroy(); });
  // Carries the inviter's language so the link's preview card speaks it (see Room.cshtml).
  // A planned watch party: the time rides in the link (?at=&tz=), so it survives reloads and shares.
  let startsAt = $state(readAt(location.search, Date.now()));
  const inviteUrl = $derived.by(() => {
    const base = inviteLink(location.origin, location.pathname, currentLang());
    return startsAt ? withAt(base, startsAt, new Date(startsAt).getTimezoneOffset()) : base;
  });
  function plan(at: number | null) {
    startsAt = at;
    const here = new URL(location.href);
    const next = at ? withAt(here.href, at, new Date(at).getTimezoneOffset()) : withoutAt(here.href);
    history.replaceState(history.state, "", next);
  }
  // The current video's real title (not "YouTube video abc…"), for the invite message.
  const videoTitle = $derived.by(() => {
    const s = room.sync.source;
    const title = s ? room.history.find(h => h.url === s.url)?.title : null;
    return s && title && title !== fallbackTitle(s) ? title : null;
  });
  const screenShareSupported = canShareScreen();
  const fileShareSupported = canShareFile();
  // "Back to home" lands on the homepage in the room's language.
  const homeHref = $derived(currentLang() === "en" ? "/" : `/${currentLang()}`);

  // Phones, including big ones turned sideways (wider than 900 px but short, with a touch screen).
  const mq = matchMedia("(max-width: 899px), (max-height: 500px) and (pointer: coarse)");
  let phone = $state(mq.matches);
  // A phone on its side: the video takes the full height, people and chat sit in a column beside it.
  const landMq = matchMedia("(orientation: landscape) and (max-height: 600px)");
  let landscape = $state(landMq.matches);
  // Layout the person arranged last time (side panel width, collapsed sections, floating boxes).
  const prefs = $state(loadPrefs());
  $effect(() => savePrefs($state.snapshot(prefs)));
  let viewportW = $state(window.innerWidth);
  let viewportH = $state(window.innerHeight);
  let sideHeight = $state(Infinity);
  const sideWidth = $derived(clampSide(prefs.sideWidth, viewportW));
  const chatHidden = $derived(prefs.chatHidden);
  // Cinema: the video takes the whole window; chat and cameras float over it.
  let cinema = $state(false);
  let fullscreen = $state(false);
  let cinemaFromFullscreen = false;
  // Phone full screen: the video fills the whole screen, with chat one tap away. The browser's own full
  // screen hides its bars where it has one for a page (Android, iPad); iPhone Safari only has it for a
  // bare <video>, which would skip our synced controls, so there the room fills the viewport itself.
  let phoneFull = $state(false);
  let phoneFullNative = false;
  let phoneChatOpen = $state(false);
  let rotateHint = $state(false);
  let rotateTimer: ReturnType<typeof setTimeout> | null = null;
  const portraitMq = matchMedia("(orientation: portrait)");
  let portrait = $state(portraitMq.matches);
  let floatChatOpen = $state(false);
  let floatCamsOpen = $state(true);
  let roomEl: HTMLElement | undefined = $state();
  let wrapEl: HTMLElement | undefined = $state();
  let bounds = $state({ w: 0, h: 0 });
  let seenChat = $state(0);
  let leaveOpen = $state(false);
  let inviteOpen = $state(false);
  let videoOpen = $state(false);
  let moreOpen = $state(false);
  let nameOpen = $state(false);
  let mixerOpen = $state(false);
  function openMixer(where: "stage" | "people" | "more") { mixerOpen = true; track("mixer_open", { where }); }
  let keysOpen = $state(false);
  function openShortcuts() { keysOpen = true; track("ui_feature", { feature: "shortcuts" }); }
  function openRename() { nameOpen = true; }
  let left = $state(false);
  // The people in their own always-on-top window, for when this tab is behind others.
  const canFloatPeople = floatWindowSupported();
  let peopleWin = $state.raw<Window | null>(null);
  async function togglePeopleWindow() {
    if (peopleWin) { peopleWin.close(); return; }
    const two = room.peers.length > 0;
    peopleWin = await openFloatWindow(
      { width: two ? 400 : 280, height: two ? 220 : 270, title: t("people"), lang: currentLang() },
      (target, win) => {
        const view = mount(PeopleWindow, { target, props: { room, win } });
        return () => { void unmount(view); if (peopleWin === win) peopleWin = null; };
      },
    );
    if (peopleWin) track("ui_feature", { feature: "people_window" });
  }
  $effect(() => { if (left || room.status.kind === "kicked" || room.status.kind === "full") peopleWin?.close(); });
  onDestroy(() => peopleWin?.close());
  let stage: Stage | undefined = $state();

  onMount(() => {
    const onMq = () => { phone = mq.matches; if (phone) cinema = false; else if (phoneFull) exitPhoneFull(); };
    mq.addEventListener("change", onMq);
    const onLand = () => (landscape = landMq.matches);
    landMq.addEventListener("change", onLand);
    const onPortrait = () => { portrait = portraitMq.matches; if (!portrait) rotateHint = false; };
    portraitMq.addEventListener("change", onPortrait);
    const onResize = () => { viewportW = window.innerWidth; viewportH = window.innerHeight; };
    window.addEventListener("resize", onResize);
    const onFs = () => {
      fullscreen = document.fullscreenElement === roomEl && !!roomEl;
      if (!fullscreen && cinemaFromFullscreen) { cinema = false; cinemaFromFullscreen = false; }
      // Leaving the browser's full screen (back gesture, swipe) leaves the phone full screen too.
      if (phoneFullNative && !document.fullscreenElement) { phoneFullNative = false; exitPhoneFull(); }
    };
    document.addEventListener("fullscreenchange", onFs);
    void room.start();
    openLinkedVideo();
    // Test hook for the Playwright e2e tests.
    (window as unknown as { room2: Room }).room2 = room;
    return () => {
      mq.removeEventListener("change", onMq);
      landMq.removeEventListener("change", onLand);
      portraitMq.removeEventListener("change", onPortrait);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("fullscreenchange", onFs);
    };
  });
  onDestroy(() => room.destroy());

  const alone = $derived(room.present.length === 0);
  const screenOn = $derived(room.local.screen || room.present.some(p => p.screen));
  const tiles = $derived(room.peers);

  // Crown, "has control" badge and the host's menu on each person's tile.
  function roleOf(p: Peer): { owner: boolean; granted: boolean; actions: TileAction[] } {
    const owner = room.isPeerOwner(p.id);
    const granted = room.control.locked && room.isPeerGranted(p.id);
    if (!room.isOwner || p.ghost || owner) return { owner, granted, actions: [] };
    const has = room.isPeerGranted(p.id);
    return {
      owner, granted,
      actions: [
        has
          ? { label: t("host.revoke"), icon: "x", onclick: () => room.roomControl("revoke", p.id), testid: "revoke" }
          : { label: t("host.grant"), icon: "play", onclick: () => room.roomControl("grant", p.id), testid: "grant" },
        { label: t("host.transfer"), icon: "crown", onclick: () => room.roomControl("transfer", p.id), testid: "transfer" },
        { label: t("host.kick"), icon: "leave", danger: true, onclick: () => room.roomControl("kick", p.id), testid: "kick" },
      ],
    };
  }
  const selfRole = $derived({ owner: room.isOwner, granted: room.control.locked && !room.isOwner && room.canControl });
  function toggleLock() { room.roomControl(room.control.locked ? "unlock" : "lock"); }
  // While someone talks, the film steps back so voices aren't drowned (ducking).
  let talking = $state(false);
  const voiceActivity = new VoiceActivity(v => (talking = v));
  const remoteMics = $derived(room.present.map(p => p.tracks.mic).filter((t): t is MediaStreamTrack => !!t));
  $effect(() => voiceActivity.setTracks(remoteMics));
  onDestroy(() => voiceActivity.destroy());
  // Each voice plays at this listener's level for that person; a shared screen's sound follows the video's.
  const remoteAudio = $derived(room.present.flatMap(p => {
    const items: AudioItem[] = [];
    const voice = mixer.person(p.name);
    if (p.tracks.mic) items.push({ track: p.tracks.mic, volume: voice.volume, muted: voice.muted });
    // Kept muted unless it is a real screen share, so the element list stays fixed and a file isn't heard twice.
    if (p.tracks.screenAudio) items.push({ track: p.tracks.screenAudio, volume: mixer.film.volume, muted: mixer.film.muted || !p.screen });
    return items;
  }));
  const phoneInviteMode = $derived(phone && alone && !room.sync.source && !room.local.screen);

  // Floating panels are sized against the video area.
  $effect(() => {
    const el = wrapEl;
    if (!el) return;
    const ro = new ResizeObserver(() => (bounds = { w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const camsBox = $derived(clampBox(prefs.camsBox ?? { x: bounds.w - 236, y: 60, w: 220, h: 300 }, bounds));
  const chatBox = $derived(clampBox(prefs.chatBox ?? { x: bounds.w - 356, y: Math.max(60, bounds.h - 480), w: 340, h: 380 }, bounds));

  // Chat messages from others that arrived while the chat was out of sight.
  // A screen taller than wide (a portrait tablet or monitor): the video keeps its 16:9 at the top and
  // people, queue and chat fill the space under it, instead of a tall black box beside a narrow column.
  const tall = $derived(!phone && !cinema && !chatHidden && viewportH > viewportW * 1.05);
  const panelWidth = $derived(tall ? Math.round(viewportW / 2) : sideWidth);
  const chatVisible = $derived(phone ? (phoneFull ? phoneChatOpen : true) : (cinema ? floatChatOpen : !chatHidden));
  const othersSaid = $derived(room.chat.filter(c => c.kind === "message" && c.from !== "self").length);
  $effect(() => { if (chatVisible) seenChat = othersSaid; });
  const unread = $derived(chatVisible ? 0 : Math.max(0, othersSaid - seenChat));

  // The video eases into its new frame when the layout around it changes (cinema, phone full screen,
  // chat shown or hidden), instead of jumping. Transform/opacity on the wrapper only: the player keeps playing.
  const layoutKey = $derived(`${cinema}|${phoneFull}|${chatHidden}|${tall}`);
  let lastLayout = "";
  $effect(() => {
    const k = layoutKey;
    if (lastLayout && k !== lastLayout && wrapEl?.animate && !reducedMotion()) {
      wrapEl.animate([{ transform: "scale(0.985)", opacity: 0.6 }, { transform: "none", opacity: 1 }],
        { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    }
    lastLayout = k;
  });

  function setSide(w: number) { prefs.sideWidth = clampSide(w, viewportW); }
  function toggleChat() {
    if (cinema) floatChatOpen = !floatChatOpen;
    else prefs.chatHidden = !prefs.chatHidden;
  }
  function toggleCinema() {
    cinema = !cinema;
    if (cinema) track("ui_feature", { feature: "cinema" });
    if (!cinema && document.fullscreenElement) void document.exitFullscreen();
    cinemaFromFullscreen = false;
  }
  async function toggleFullscreen() {
    if (document.fullscreenElement) { await document.exitFullscreen().catch(() => {}); return; }
    if (!cinema) { cinema = true; cinemaFromFullscreen = true; }
    track("ui_feature", { feature: "fullscreen" });
    await roomEl?.requestFullscreen?.().catch(() => {});
  }

  async function togglePhoneFull() {
    if (phoneFull) { exitPhoneFull(); return; }
    phoneFull = true;
    phoneChatOpen = false;
    track("ui_feature", { feature: "phone_fullscreen" });
    if (portrait) {
      rotateHint = true;
      if (rotateTimer) clearTimeout(rotateTimer);
      rotateTimer = setTimeout(() => (rotateHint = false), 5000);
    }
    const el = document.documentElement;
    if (!document.fullscreenEnabled || !el.requestFullscreen) return;
    try {
      await el.requestFullscreen({ navigationUI: "hide" });
      phoneFullNative = true;
      // Android turns the phone's picture sideways for the film; elsewhere this just fails.
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape").catch(() => {});
    } catch { /* the CSS full screen still holds */ }
  }
  function exitPhoneFull() {
    phoneFull = false;
    phoneChatOpen = false;
    rotateHint = false;
    if (phoneFullNative) {
      phoneFullNative = false;
      try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    }
  }

  // The newest message from someone else pops up over the video for a moment while chat is closed.
  let bubble = $state<{ id: number; name: string; text: string; color: string } | null>(null);
  let bubbleTimer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    const last = room.chat.at(-1);
    if (!phoneFull || phoneChatOpen || !last || last.kind !== "message" || last.from === "self") { bubble = null; return; }
    if (Date.now() - last.ts > 8000) return;
    bubble = { id: last.id, name: last.name, text: last.text, color: colorOf(last.from) };
    if (bubbleTimer) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => (bubble = null), 6000);
  });

  function colorOf(from: string): string {
    if (from === "self") return "var(--accent)";
    return colorsFor(room.peers.find(p => p.id === from)?.name ?? "")[0];
  }

  // "Paste a YouTube link and start" on the homepage opens /room/{id}?v=<link>.
  // Only the room's creator honours it, so a shared link can't swap a running video.
  function openLinkedVideo() {
    const params = new URLSearchParams(location.search);
    const raw = params.get("v");
    if (raw === null) return;
    params.delete("v");
    const rest = params.toString();
    history.replaceState(history.state, "", location.pathname + (rest ? `?${rest}` : "") + location.hash);
    if (room.role !== "creator" || !raw.trim()) return;
    const list = parsePlaylistLink(raw);
    if (list) { void room.addPlaylist(list, true, "homepage"); return; }
    const parsed = parseVideoInput(raw);
    if (parsed.ok) room.loadVideo(parsed.source, "homepage");
    else room.mediaError = parsed.error;
  }

  /** What a pasted link is waiting for, if anything. */
  const busy = $derived(room.playlistLoading ? t("playlist.loading") : room.linkChecking ? t("link.checking") : null);

  function load(s: VideoSource) {
    room.loadVideo(s);
    videoOpen = false;
  }

  // Ready suggestions, only until the room has watched something (and only for those who may start it).
  const showPicks = $derived(!room.sync.source && !room.history.length && !room.queue.length && room.canControl);
  function playPick(p: Pick) {
    room.playPick(pickSource(p));
    videoOpen = false;
  }

  async function pickFile(f: File) {
    if (!(await room.shareFile(f))) videoOpen = false;
  }
  const onPickFile = fileShareSupported ? pickFile : null;

  function onPlaylist(list: PlaylistLink, play: boolean) {
    void room.addPlaylist(list, play);
    videoOpen = false;
  }

  function enqueue(s: VideoSource) {
    void room.addToQueue(s);
  }
  const queueProps = $derived({
    items: room.queue,
    onPlay: (id: string) => room.playNext(id),
    onRemove: (id: string) => room.removeFromQueue(id),
    onMove: (id: string, to: number) => room.moveInQueue(id, to),
    onVote: (id: string, on: boolean) => room.voteInQueue(id, on),
    me: room.clientId,
    readonly: !room.canControl,
  });

  const earlier = $derived(room.history.filter(h => h.url !== room.sync.source?.url));
  const historyProps = $derived({
    items: room.history,
    current: room.sync.source?.url ?? null,
    onPlay: (url: string) => { const s = sourceFromUrl(url); if (s) { room.loadVideo(s, "history"); videoOpen = false; } },
    onQueue: room.sync.source ? (url: string) => { const s = sourceFromUrl(url); if (s) void room.addToQueue(s, "history"); } : null,
    readonly: !room.canControl,
  });

  function leave() {
    room.leave();
    leaveOpen = false;
    left = true;
  }

  function openInvite() {
    inviteOpen = true;
    track("invite_opened", { where: phone ? "phone" : "desktop" });
  }

  function onKey(e: KeyboardEvent) {
    const s = shortcutFor(e);
    // Not after leaving (or being kicked): the page is just a card then.
    if (!s || left || room.status.kind === "kicked" || room.status.kind === "full") return;
    // An open sheet or dialog keeps the keys; "?" also closes the list it opened.
    if (keysOpen && s === "help") { keysOpen = false; e.preventDefault(); return; }
    if (document.querySelector("dialog[open]") || ownsKey(e.target, e.key)) return;
    if (runShortcut(s, e.repeat)) e.preventDefault();
  }
  function runShortcut(s: Shortcut, repeat: boolean): boolean {
    switch (s) {
      case "help": openShortcuts(); return true;
      case "mic": void room.toggleMic(); return true;
      case "chat": if (phone) return false; toggleChat(); return true;
      case "cinema": if (phone) return false; toggleCinema(); return true;
      case "escape":
        if (document.fullscreenElement) return false;
        if (cinema) { toggleCinema(); return true; }
        if (phoneFull) { exitPhoneFull(); return true; }
        return false;
    }
    return stage?.runShortcut(s, repeat) ?? false;
  }
</script>

<svelte:window onkeydown={onKey} />
<svelte:document onvisibilitychange={() => alerts?.visibilityChanged()} />

{#if left}
  <div class="endcard stagger">
    <h1>{t("left.title")}</h1>
    <p>{t("left.text")}</p>
    <div class="row">
      <button class="btn primary" onclick={() => location.reload()}>{t("left.rejoin")}</button>
      <a class="btn" href={homeHref}>{t("left.home")}</a>
    </div>
  </div>
{:else if room.status.kind === "kicked"}
  <div class="endcard stagger" data-testid="kicked">
    <h1>{t("kicked.title")}</h1>
    <p>{t("kicked.text")}</p>
    <a class="btn primary" href={homeHref}>{t("newRoom")}</a>
  </div>
{:else if room.status.kind === "full"}
  <div class="endcard stagger">
    <h1>{t("full.title")}</h1>
    <p>{t("full.text")}</p>
    <a class="btn primary" href={homeHref}>{t("newRoom")}</a>
  </div>
{:else}
<div class="room" class:phone class:land={phone && landscape && !phoneInviteMode} class:cinema class:pfull={phone && phoneFull} class:tall class:nochat={chatHidden && !phone} bind:this={roomEl} style:--side="{sideWidth}px" data-testid="room">
  <header class="top" class:gone={cinema}>
    {#if phone}
      <div class="brand"><a class="logo" href={homeHref} style:font-size="17px">2gether<span>.</span>watch</a><div class="roomname">{roomId}</div></div>
      <StatusPill status={room.status} compact />
    {:else}
      <a class="logo" href={homeHref} style:font-size="20px">2gether<span>.</span>watch</a>
      <span class="divider"></span>
      <span class="roomname">{roomId}</span>
      <span class="grow"></span>
      <StatusPill status={room.status} />
      {#if room.isOwner}
        <button class="btn" aria-pressed={room.control.locked} onclick={toggleLock} data-testid="lock-toggle"
          title={room.control.locked ? t("room.lock.onTitle") : t("room.lock.offTitle")}>
          <span class="accent"><Icon name={room.control.locked ? "lock" : "unlock"} size={18} /></span>{room.control.locked ? t("room.lock.on") : t("room.lock.off")}
        </button>
      {/if}
      <LangSelect />
      <button class="btn" onclick={openInvite}><span class="accent"><Icon name="userplus" size={18} /></span>{t("invite")}</button>
    {/if}
  </header>

  <main class="main">
    {#if phoneInviteMode}
      <div class="phone-invite stagger">
        <InviteCard url={inviteUrl} title={videoTitle} {startsAt} onPlan={plan} {alerts} />
        <div class="divider-h"></div>
        <div class="what">
          <div class="what-label">{t("whatToWatch")} <span>{t("optional")}</span></div>
          <VideoPicker onLoad={load} {onPlaylist} {onPickFile} />
          {#if showPicks}<Picks onPick={playPick} />{/if}
          <p class="hint">{t("hint.syncs")}{screenShareSupported ? "" : " " + t("hint.screenFromComputer")}</p>
        </div>
      </div>
    {/if}

    <div class="stage-wrap" class:gone={phoneInviteMode} bind:this={wrapEl}>
      <Stage bind:this={stage} {room} {phone} {startsAt} ducked={talking} onNext={room.queue.length && room.canControl ? () => room.playNext() : null} onMixer={() => openMixer("stage")} chatHidden={!chatVisible} onToggleChat={toggleChat}
        {cinema} onToggleCinema={phone ? null : toggleCinema} onToggleFullscreen={phone ? togglePhoneFull : toggleFullscreen} fullscreen={phone ? phoneFull : fullscreen}>
        {#snippet overlay()}
          {#if cinema}
            {#if floatCamsOpen}
              <FloatingPanel title={t("inTheRoom", { n: room.present.length + 1 })} box={camsBox} {bounds} onChange={b => (prefs.camsBox = b)}
                onClose={() => (floatCamsOpen = false)} testid="float-cams">
                {#snippet actions()}
                  {#if canFloatPeople}
                    <button class="mini" class:on={!!peopleWin} aria-pressed={!!peopleWin} onclick={togglePeopleWindow}
                      aria-label={peopleWin ? t("people.unfloat") : t("people.float")} title={peopleWin ? t("people.unfloat") : t("people.float")}><Icon name="pip" size={15} /></button>
                  {/if}
                  <button class="mini" class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()}
                    aria-label={room.local.mic ? t("mic.off") : t("mic.on")}><Icon name={room.local.mic ? "mic" : "micoff"} size={15} /></button>
                  <button class="mini" class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()}
                    aria-label={room.local.camera ? t("camera.off") : t("camera.on")}><Icon name={room.local.camera ? "cam" : "camoff"} size={15} /></button>
                {/snippet}
                <div class="float-grid" style:--cols={camsBox.w >= 420 ? 3 : camsBox.w >= 260 ? 2 : 1}>
                  <Tile name={room.name} self {...selfRole} onRename={openRename} camera={room.local.tracks.camera} mic={room.local.mic} />
                  {#each tiles as p (p.id)}
                    <Tile name={p.name} {...roleOf(p)} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} />
                  {/each}
                </div>
              </FloatingPanel>
            {/if}
            {#if floatChatOpen}
              <FloatingPanel title={t("chat")} box={chatBox} {bounds} onChange={b => (prefs.chatBox = b)} onClose={() => (floatChatOpen = false)} testid="float-chat">
                <Chat items={room.chat} onSend={t => room.sendChat(t)} onPlayLink={s => room.loadVideo(s, "chat")} onQueueLink={room.sync.source ? s => void room.addToQueue(s, "chat") : null} {alone} {colorOf} heading={false} />
              </FloatingPanel>
            {/if}
            <div class="float-dock">
              {#if !floatCamsOpen}<button class="dock-btn" in:pop onclick={() => (floatCamsOpen = true)}><Icon name="users" size={16} />{t("people")}</button>{/if}
              {#if !floatChatOpen}
                <button class="dock-btn" in:pop onclick={() => (floatChatOpen = true)} data-testid="open-float-chat">
                  <Icon name="chat" size={16} />{t("chat")}{#if unread}{#key unread}<span class="badge" in:pop={{ scale: 0.4 }} aria-label={t("unread.badge", { n: unread })}>{unread}</span>{/key}{/if}
                </button>
              {/if}
              <button class="dock-btn" onclick={toggleCinema} title={t("exitCinemaTitle")}><Icon name="x" size={16} />{t("exitCinema")}</button>
            </div>
          {:else if phone && phoneFull}
            <div class="pf-dock" class:gone={phoneChatOpen}>
              <button class="pf-btn" class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()}
                aria-label={room.local.mic ? t("mic.off") : t("mic.on")} data-testid="pf-mic"><Icon name={room.local.mic ? "mic" : "micoff"} size={18} /></button>
              <button class="pf-btn" class:on={phoneChatOpen} aria-pressed={phoneChatOpen} aria-label={t("chat")}
                onclick={() => (phoneChatOpen = !phoneChatOpen)} data-testid="pf-chat">
                <Icon name="chat" size={18} />{#if unread}{#key unread}<span class="badge pf-badge" in:pop={{ scale: 0.4 }} aria-label={t("unread.badge", { n: unread })}>{unread}</span>{/key}{/if}
              </button>
            </div>
            {#if bubble}
              {#key bubble.id}
                <button class="pf-bubble" out:fade={{ duration: 200 }} onclick={() => (phoneChatOpen = true)} data-testid="pf-bubble">
                  <strong style:color={bubble.color}>{bubble.name}</strong> <span>{bubble.text}</span>
                </button>
              {/key}
            {/if}
            {#if rotateHint && portrait}
              <div class="pf-hint" transition:rise={{ y: 10 }} role="status" data-testid="rotate-hint"><Icon name="refresh" size={16} />{t("stage.rotateHint")}</div>
            {/if}
            {#if phoneChatOpen}
              <div class="pf-chat" transition:rise={{ y: portrait ? 60 : 0, x: portrait ? 0 : 60, duration: 280 }} data-testid="pf-chat-panel">
                <div class="pf-chat-head"><strong>{t("chat")}</strong>
                  <button class="pf-btn" aria-label={t("close")} onclick={() => (phoneChatOpen = false)}><Icon name="x" size={18} /></button></div>
                <Chat items={room.chat} onSend={t => room.sendChat(t)} onPlayLink={s => room.loadVideo(s, "chat")} onQueueLink={room.sync.source ? s => void room.addToQueue(s, "chat") : null} {alone} {colorOf} heading={false} />
              </div>
            {/if}
          {:else if chatHidden && unread && !phone}
            <button class="unread-pill" transition:pop={{ scale: 0.8 }} onclick={toggleChat} data-testid="unread"><Icon name="chat" size={16} />{t("unread.pill", { n: unread })}</button>
          {/if}
        {/snippet}
        {#snippet empty()}
          {#if alone && !phone}
            <div class="desk-empty stagger">
              <InviteCard url={inviteUrl} title={videoTitle} {startsAt} onPlan={plan} {alerts} />
              <div class="divider-h"></div>
              <div class="what">
                <div class="what-label">{t("whatToWatch")} <span>{t("optional")}</span></div>
                <VideoPicker onLoad={load} {onPlaylist} {onPickFile} onShareScreen={screenShareSupported ? () => room.toggleScreen() : null} />
                {#if showPicks}<Picks onPick={playPick} />{/if}
              </div>
            </div>
          {:else}
            <div class="nothing">
              <strong>{t("nothingPlaying")}</strong>
              <VideoPicker onLoad={load} {onPlaylist} {onPickFile} compact={phone} onShareScreen={screenShareSupported ? () => room.toggleScreen() : null} />
              {#if showPicks && !phone}<Picks onPick={playPick} />{/if}
            </div>
          {/if}
        {/snippet}
      </Stage>
    </div>

    {#if !phone}
      {#if !cinema}
      <div class="controlbar">
        <span class="grow"><button class="keysbtn" aria-label={t("keys.title")} title="{t("keys.title")} (?)" onclick={openShortcuts} data-testid="open-shortcuts"><Icon name="keyboard" /></button></span>
        <button class="round" class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()}
          aria-label={room.local.mic ? t("mic.off") : t("mic.on")} title="{room.local.mic ? t("mic.off") : t("mic.on")} (V)" data-testid="mic">
          <Icon name={room.local.mic ? "mic" : "micoff"} />
        </button>
        <button class="round" class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()}
          aria-label={room.local.camera ? t("camera.off") : t("camera.on")} title={room.local.camera ? t("camera.off") : t("camera.on")} data-testid="camera">
          <Icon name={room.local.camera ? "cam" : "camoff"} />
        </button>
        {#if screenShareSupported}
          <button class="round" aria-pressed={room.local.screen} onclick={() => room.toggleScreen()}
            aria-label={room.local.screen ? t("screen.stop") : t("screen.start")} title={room.local.screen ? t("screen.stop") : t("screen.start")}>
            <Icon name="screen" />
          </button>
        {/if}
        <button class="btn raised pillbtn" onclick={() => (videoOpen = true)}><Icon name="film" size={18} />{room.sync.source ? t("changeVideo") : t("pickVideo")}</button>
        <span class="grow end"><button class="btn danger-text" onclick={() => (leaveOpen = true)}><Icon name="leave" size={16} />{t("leave")}</button></span>
      </div>
      {/if}
    {:else if !phoneInviteMode}
      <div class="strip" aria-label={t("peopleInRoom")}>
        <Tile name={room.name} self {...selfRole} onRename={openRename} camera={room.local.tracks.camera} mic={room.local.mic} size="phone" />
        {#each tiles as p (p.id)}
          <Tile name={p.name} {...roleOf(p)} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} size="phone" />
        {/each}
        <div class="invite-tile-phone">
          <button aria-label={t("invite")} onclick={openInvite}><Icon name="plus" /></button>
          <span>{t("invite")}</span>
        </div>
      </div>
      {#if showPicks && !landscape && !screenOn}
        <div class="pick-strip"><Picks row onPick={playPick} /></div>
      {/if}
      <div class="panel">
        {#if alone}
          <InviteCard url={inviteUrl} title={videoTitle} {startsAt} onPlan={plan} {alerts} variant="inline" />
        {:else}
          <Chat items={room.chat} onSend={t => room.sendChat(t)} onPlayLink={s => room.loadVideo(s, "chat")} onQueueLink={room.sync.source ? s => void room.addToQueue(s, "chat") : null} {colorOf} />
        {/if}
      </div>
    {/if}
  </main>

  {#if !phone && !chatHidden && !cinema}
    {#if !tall}<Splitter width={sideWidth} min={SIDE_MIN} max={Math.max(SIDE_MIN, Math.min(SIDE_MAX, viewportW - 420))} onChange={setSide} onReset={() => setSide(SIDE_DEFAULT)} />{/if}
    <aside class="side" in:rise={{ x: 24, y: 0, duration: 280 }} bind:clientHeight={sideHeight}>
      <div class="side-sects">
      <section class="sect people" class:collapsed={!prefs.peopleOpen} data-testid="people">
        <h2>
          <button class="collapse" aria-expanded={prefs.peopleOpen} onclick={() => (prefs.peopleOpen = !prefs.peopleOpen)} data-testid="people-toggle">
            <span class="chev" class:shut={!prefs.peopleOpen}><Icon name="chevron" size={16} /></span><span class="people-word">{t("inTheRoom", { n: room.present.length + 1 })}</span>
          </button>
          <span class="head-acts">
            {#if canFloatPeople}
              <button class="head-act solid icon" class:on={!!peopleWin} aria-pressed={!!peopleWin} onclick={togglePeopleWindow}
                aria-label={peopleWin ? t("people.unfloat") : t("people.float")} title={peopleWin ? t("people.unfloat") : t("people.float")} data-testid="people-float"><Icon name="pip" size={14} /></button>
            {/if}
            <button class="head-act solid" onclick={() => openMixer("people")} aria-label={t("mixer.open")} title={t("mixer.open")} data-testid="people-mixer"><Icon name="mixer" size={14} /><span class="mixer-word">{t("mixer.short")}</span></button>
            <button class="head-act" onclick={openInvite} aria-label={t("invite")} title={t("invite")} data-testid="people-invite"><Icon name="plus" size={14} /><span class="invite-word">{t("invite")}</span></button>
          </span>
        </h2>
        {#if prefs.peopleOpen}
        <div class="grid sect-body" transition:fold style:--cols={peopleColumns(panelWidth, room.peers.length + 1, sideHeight * 0.46 - 56)}>
          <Tile name={room.name} self {...selfRole} onRename={openRename} camera={room.local.tracks.camera} mic={room.local.mic} />
          {#each tiles as p (p.id)}
            <Tile name={p.name} {...roleOf(p)} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} />
          {/each}
        </div>
        {/if}
      </section>
      {#if room.sync.source || room.queue.length}
        <section class="sect upnext" in:rise={{ y: -6 }} class:collapsed={!prefs.queueOpen} data-testid="upnext">
          <h2>
            <button class="collapse" aria-expanded={prefs.queueOpen} onclick={() => (prefs.queueOpen = !prefs.queueOpen)} data-testid="queue-toggle">
              <span class="chev" class:shut={!prefs.queueOpen}><Icon name="chevron" size={16} /></span>{t("upNext")}{room.queue.length ? ` · ${room.queue.length}` : ""}
            </button>
            {#if !prefs.queueOpen && room.queue[0]}<span class="peek" title={room.queue[0].title}>{room.queue[0].title}</span>{/if}
          </h2>
          {#if prefs.queueOpen}<div class="sect-body" transition:fold><Queue {...queueProps} /></div>{/if}
        </section>
      {/if}
      {#if earlier.length}
        <section class="sect earlier" in:rise={{ y: -6 }} class:collapsed={!prefs.historyOpen} data-testid="earlier">
          <h2>
            <button class="collapse" aria-expanded={prefs.historyOpen} onclick={() => (prefs.historyOpen = !prefs.historyOpen)} data-testid="history-toggle">
              <span class="chev" class:shut={!prefs.historyOpen}><Icon name="chevron" size={16} /></span>{t("watchedEarlier")} · {earlier.length}
            </button>
          </h2>
          {#if prefs.historyOpen}<div class="sect-body" transition:fold><History {...historyProps} /></div>{/if}
        </section>
      {/if}
      </div>
      <section class="chatbox">
        <Chat items={room.chat} onSend={t => room.sendChat(t)} onPlayLink={s => room.loadVideo(s, "chat")} onQueueLink={room.sync.source ? s => void room.addToQueue(s, "chat") : null} {alone} {colorOf} />
      </section>
    </aside>
  {/if}

  {#if phone}
    <nav class="footer" aria-label={t("roomControls")}>
      <button class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()} data-testid="mic">
        <Icon name={room.local.mic ? "mic" : "micoff"} /><span>{t("footer.mic")}</span>
      </button>
      <button class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()} data-testid="camera">
        <Icon name={room.local.camera ? "cam" : "camoff"} /><span>{t("footer.camera")}</span>
      </button>
      <button onclick={() => (videoOpen = true)}><Icon name="film" /><span>{t("footer.video")}</span></button>
      <button onclick={openInvite}><Icon name="userplus" /><span>{t("invite")}</span></button>
      <button onclick={() => (moreOpen = true)}><Icon name="more" /><span>{t("footer.more")}</span></button>
    </nav>
  {/if}
</div>
{/if}

<RemoteAudio items={remoteAudio} />

{#if room.askName && room.selfId && !left && !phoneInviteMode}
  <!-- Over the side panel on a computer (never over the mic/camera buttons or the video controls). -->
  <div class="name-card" in:rise={{ y: 14, delay: 250, duration: 320 }} out:fade={{ duration: 150 }} class:phone class:land={phone && landscape} role="dialog"
    style:width={!phone && !chatHidden && !cinema ? `${Math.max(260, Math.min(380, sideWidth - 32))}px` : null} aria-label={t("name.dialog")} data-testid="name-card">
    <NameEditor name="" label={t("name.ask")} placeholder={room.name} saveLabel={t("name.joinAs")} autofocus={!phone}
      onSave={n => { if (n.trim()) room.rename(n); else { track("name_skipped"); room.askName = false; } }} />
    <button class="later" onclick={() => (room.askName = false)} data-testid="name-later">{t("name.stay", { name: room.name })}</button>
  </div>
{/if}

<Sheet bind:open={nameOpen} title={t("name.dialog")}>
  <NameEditor name={room.name} autofocus={!phone} onSave={n => { room.rename(n); nameOpen = false; }} />
  <p class="hint">{t("name.hint")}</p>
</Sheet>

{#if !room.mediaError && !room.badLink && (busy || room.notice)}
  <div class="toast note" transition:rise={{ y: 16, duration: 260 }} role="status" data-testid="room-notice">
    <Icon name={busy ? "film" : "check"} size={18} /><span>{busy ?? room.notice}</span>
    {#if !busy}<button aria-label={t("dismiss")} onclick={() => (room.notice = null)}><Icon name="x" size={18} /></button>{/if}
  </div>
{/if}

{#if room.mediaError}
  <div class="toast" transition:rise={{ y: 16, duration: 260 }} role="alert">
    <Icon name="alert" size={18} /><span>{room.mediaError}</span>
    <button aria-label={t("dismiss")} onclick={() => (room.mediaError = null)}><Icon name="x" size={18} /></button>
  </div>
{:else if room.badLink}
  <div class="toast" transition:rise={{ y: 16, duration: 260 }} role="alert" data-testid="bad-link">
    <Icon name="alert" size={18} />
    <div class="say">
      <span>{room.badLink}{screenShareSupported ? "" : " " + t("hint.screenFromComputer")}</span>
      {#if screenShareSupported && !room.local.screen}
        <button class="btn small" onclick={() => { room.badLink = null; void room.toggleScreen(); }} data-testid="bad-link-screen"><Icon name="screen" size={16} />{t("link.shareScreen")}</button>
      {/if}
    </div>
    <button aria-label={t("dismiss")} onclick={() => (room.badLink = null)}><Icon name="x" size={18} /></button>
  </div>
{/if}

<LeaveDialog bind:open={leaveOpen} others={room.present.map(p => p.name)} onLeave={leave} />

<Sheet bind:open={inviteOpen} title={t("invite.sheetTitle")}>
  <InviteCard url={inviteUrl} title={videoTitle} {startsAt} onPlan={plan} variant="inline" waiting={false} />
</Sheet>

<Sheet bind:open={videoOpen} title={room.sync.source ? t("changeVideo") : t("pickVideo")}>
  {#if room.canControl}
    <VideoPicker onLoad={load} {onPlaylist} {onPickFile} onQueue={room.sync.source ? enqueue : null} autofocus={!phone} />
    {#if showPicks}<Picks onPick={playPick} />{/if}
    <p class="hint">{room.sync.source ? t("hint.queueOrPlay") : room.control.locked ? t("hint.syncs") : t("hint.syncsAnyone")}</p>
  {:else}
    <p class="hint locked-hint" data-testid="locked-hint"><Icon name="lock" size={16} />{t("hint.locked", { host: room.hostName })}</p>
  {/if}
  {#if room.sync.source && (phone || room.queue.length)}
    <div class="sheet-queue"><div class="what-label">{t("upNext")}</div><Queue {...queueProps} /></div>
  {/if}
  {#if earlier.length}
    <div class="sheet-queue" data-testid="sheet-history"><div class="what-label">{t("watchedEarlier")}</div><History {...historyProps} /></div>
  {/if}
</Sheet>

<Sheet bind:open={mixerOpen} title={t("mixer.title")}>
  <Mixer people={room.present} hasVideo={!!room.sync.source} />
  {#if alerts}<AlertSettings {alerts} />{/if}
</Sheet>

<Sheet bind:open={keysOpen} title={t("keys.title")}>
  <Shortcuts />
</Sheet>

<Sheet bind:open={moreOpen} title={t("more")}>
  <button class="btn raised wide" onclick={() => { moreOpen = false; openMixer("more"); }} data-testid="more-mixer"><Icon name="mixer" size={18} />{t("mixer.open")}</button>
  {#if screenShareSupported}
    <button class="btn raised wide" onclick={() => { moreOpen = false; void room.toggleScreen(); }}><Icon name="screen" size={18} />{room.local.screen ? t("screen.stop") : t("screen.start")}</button>
  {:else}
    <p class="hint">{t("hint.screenFromComputer")}</p>
  {/if}
  {#if room.isOwner}
    <button class="btn raised wide" aria-pressed={room.control.locked} onclick={() => { moreOpen = false; toggleLock(); }}>
      <Icon name={room.control.locked ? "unlock" : "lock"} size={18} />{room.control.locked ? t("room.lock.sheetOn") : t("room.lock.sheetOff")}
    </button>
  {/if}
  <NameEditor name={room.name} onSave={n => { room.rename(n); moreOpen = false; }} />
  <button class="btn danger-text wide" onclick={() => { moreOpen = false; leaveOpen = true; }}><Icon name="leave" size={16} />{t("leaveRoom")}</button>
  <LangSelect wide />
</Sheet>

<style>
  .room { height: 100dvh; display: grid; grid-template-columns: minmax(0, 1fr) auto var(--side, 320px); grid-template-rows: 64px minmax(0, 1fr); background: var(--bg); }
  .room.nochat, .room.cinema { grid-template-columns: minmax(0, 1fr); }
  .room.cinema { grid-template-rows: minmax(0, 1fr); }
  .cinema .main { padding: 0; gap: 0; }
  .cinema .stage-wrap { position: relative; }
  .top :global(.pill) { flex-shrink: 0; }
  .top { grid-column: 1 / -1; display: flex; align-items: center; gap: 16px; padding: 0 24px; border-bottom: 1px solid var(--line); min-width: 0; }
  .divider { width: 1px; height: 24px; background: #2e2922; }
  .roomname { font-size: 14px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .grow { flex-grow: 1; flex-basis: 0; }
  .end { display: flex; justify-content: flex-end; }
  .accent { color: var(--accent); display: flex; }
  .main { display: flex; flex-direction: column; gap: 12px; padding: 20px 24px 16px; min-width: 0; min-height: 0; }
  .stage-wrap { flex-grow: 1; min-height: 0; display: flex; }
  .stage-wrap > :global(.stage) { flex-grow: 1; }
  .gone { display: none; }
  .keysbtn { width: 44px; height: 44px; border: 0; border-radius: 50%; background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .keysbtn:hover { color: var(--text); background: var(--raise); }
  /* A touch-only screen has no keys to list. */
  @media (hover: none) and (pointer: coarse) { .keysbtn { display: none; } }
  .controlbar { height: 60px; flex-shrink: 0; display: flex; align-items: center; gap: 12px; }
  .pillbtn { height: 52px; border-radius: 999px; padding: 0 18px; }
  /* Side panel: people never get squeezed by the queue; queue and history shrink (and scroll) first; chat keeps room to type. */
  .side { border-left: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
  .sect { display: flex; flex-direction: column; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); min-height: 44px; flex: 0 1 auto; }
  .sect h2 { margin: 0; font-size: 13px; font-weight: 600; color: var(--muted); display: flex; align-items: center; gap: 8px; min-width: 0; }
  .sect-body { overflow-y: auto; min-height: 0; flex: 1 1 auto; }
  .people { flex-shrink: 0; max-height: 46%; padding-top: 14px; }
  .upnext { flex-shrink: 1; max-height: 32%; }
  .earlier { flex-shrink: 2; max-height: 26%; }
  .sect.collapsed { padding-bottom: 10px; }
  .head-act { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 10px; border-radius: 999px; border: 1px dashed var(--field); background: transparent; color: var(--text-2); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; }
  .head-acts { margin-left: auto; display: flex; gap: 6px; }
  .head-act.solid { border-style: solid; border-color: var(--line-2); }
  .head-act.icon { padding: 0 7px; }
  .head-act.on, .mini.on { color: var(--accent); }
  /* The people row never wraps: in a narrow panel its buttons keep only their icons, the sound mixer first. */
  .people h2 { container-type: inline-size; }
  .people .collapse { min-width: 0; }
  .people-word { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .people .collapse, .people .head-act { white-space: nowrap; }
  .people .head-acts { flex-shrink: 0; }
  @container (max-width: 320px) {
    .mixer-word { display: none; }
    .people .head-act { padding: 0 7px; }
    .people .head-acts { gap: 4px; }
  }
  @container (max-width: 270px) { .invite-word { display: none; } }
  .head-act:hover { color: var(--text); border-color: var(--text-2); }
  /* Small buttons around the room: colours ease, a press gives a little. */
  .head-act, .collapse, .dock-btn, .unread-pill, .mini, .pf-btn, .footer button, .invite-tile-phone button, .later {
    transition: background-color var(--t-fast), border-color var(--t-fast), color var(--t-fast), transform var(--t-fast) var(--ease-out);
  }
  .head-act:active, .dock-btn:active, .unread-pill:active, .mini:active, .pf-btn:active, .footer button:active, .invite-tile-phone button:active { transform: scale(0.94); }
  .invite-tile-phone button:hover { border-color: var(--accent); color: var(--accent); }
  .peek { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 400; color: var(--text-2); }
  .chatbox { flex: 1 1 0; min-height: 200px; padding: 16px 20px; }
  .collapse { display: flex; align-items: center; gap: 6px; border: 0; background: transparent; color: inherit; font: inherit; padding: 4px 6px 4px 0; border-radius: 6px; cursor: pointer; }
  .collapse:hover { color: var(--text); }
  .chev { display: flex; transition: transform var(--t-med) var(--ease-out); }
  .chev.shut { transform: rotate(-90deg); }
  .grid { display: grid; grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); gap: 8px; }
  .stage-wrap { position: relative; }
  .float-grid { display: grid; grid-template-columns: repeat(var(--cols, 1), minmax(0, 1fr)); gap: 6px; }
  .mini { width: 28px; height: 28px; border-radius: 8px; border: 0; background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .mini:hover { background: rgba(255, 255, 255, 0.08); color: var(--text); }
  .mini.off { color: var(--off-fg); background: var(--off-bg); }
  .float-dock { position: absolute; top: 12px; right: 12px; z-index: 6; display: flex; gap: 6px; }
  .dock-btn, .unread-pill {
    display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.08);
    background: rgba(14, 13, 11, 0.78); backdrop-filter: blur(8px); color: var(--text); font: inherit; font-size: 13px; font-weight: 500; cursor: pointer;
  }
  .dock-btn:hover { border-color: var(--field); }
  .unread-pill { position: absolute; top: 14px; right: 14px; z-index: 6; background: var(--accent); color: var(--accent-ink); border: 0; font-weight: 600; }
  .badge { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: var(--accent-ink); font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
  .sheet-queue { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; max-height: 40vh; overflow-y: auto; }
  .desk-empty { width: min(560px, 100%); display: flex; flex-direction: column; gap: 22px; }
  .nothing { width: min(440px, 100%); display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
  .nothing:has(:global(.picks)) { width: min(560px, 100%); }
  .nothing strong { font-size: 16px; }
  .divider-h { height: 1px; background: var(--line); }
  .what { display: flex; flex-direction: column; gap: 8px; }
  .what-label { font-size: 14px; font-weight: 600; }
  .what-label span { font-weight: 400; color: var(--muted); }
  .hint { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
  .wide { width: 100%; height: 48px; }

  @media (pointer: coarse) {
    .head-act { height: 34px; }
    .collapse { min-height: 36px; }
  }

  /* ── Tall screens (portrait tablet or monitor) ───────────────────────────── */
  .side-sects { display: contents; }
  .room.tall { grid-template-columns: minmax(0, 1fr); grid-template-rows: 64px auto minmax(0, 1fr); }
  .tall .stage-wrap { flex-grow: 0; aspect-ratio: 16 / 9; }
  .tall .side { flex-direction: row; border-left: 0; border-top: 1px solid var(--line); }
  .tall .side-sects { display: flex; flex-direction: column; flex: 1 1 0; min-width: 0; min-height: 0; overflow: hidden; }
  .tall .chatbox { flex: 1 1 0; min-width: 0; border-left: 1px solid var(--line); }

  /* ── Phone ─────────────────────────────────────────────────────────────── */
  .room.phone { grid-template-columns: minmax(0, 1fr); grid-template-rows: 56px minmax(0, 1fr) auto; }
  .phone .top { padding: 0 16px; gap: 10px; border-bottom: 0; justify-content: space-between; }
  .brand { display: flex; flex-direction: column; min-width: 0; }
  .brand .roomname { font-size: 12px; }
  .phone .main { padding: 0; gap: 0; }
  .phone .stage-wrap { flex-grow: 0; flex-shrink: 0; aspect-ratio: 16 / 9; }
  .phone-invite { position: relative; flex-grow: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 20px; }
  .strip { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); overflow-x: auto; flex-shrink: 0; scrollbar-width: none; }
  .invite-tile-phone { width: 78px; flex-shrink: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-2); }
  .invite-tile-phone button { height: 58px; border-radius: 8px; border: 1px dashed var(--field); background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .pick-strip { flex-shrink: 0; min-width: 0; padding: 10px 16px; border-bottom: 1px solid var(--line); }
  .panel { position: relative; flex-grow: 1; min-height: 0; padding: 14px 16px 12px; overflow-y: auto; }
  .footer {
    display: flex; justify-content: space-between; padding: 6px 8px calc(8px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line); background: var(--bg);
  }
  .footer button {
    width: 66px; height: 56px; border-radius: 12px; border: 0; background: transparent; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 4px; font-size: 11px; font-weight: 500;
  }
  .footer button.off { background: var(--off-bg); color: var(--off-fg); }

  /* ── Phone on its side ─────────────────────────────────────────────────── */
  .room.land { grid-template-columns: minmax(0, 1fr) clamp(240px, 36vw, 340px); grid-template-rows: 48px auto minmax(0, 1fr) auto; }
  .land .top { grid-column: 2; grid-row: 1; padding: 0 12px; border-left: 1px solid var(--line); }
  .land .main { display: contents; }
  .land .stage-wrap { grid-column: 1; grid-row: 1 / -1; aspect-ratio: auto; min-height: 0; }
  .land .strip { grid-column: 2; grid-row: 2; padding: 8px 12px; border-left: 1px solid var(--line); }
  .land .panel { grid-column: 2; grid-row: 3; padding: 8px 12px; border-left: 1px solid var(--line); }
  .land .footer { grid-column: 2; grid-row: 4; padding: 4px 4px calc(4px + env(safe-area-inset-bottom)); border-left: 1px solid var(--line); }
  .land .footer button { flex: 1 1 0; min-width: 0; width: auto; height: 48px; }
  .land .brand .logo { font-size: 15px !important; }
  .land .footer button span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* ── Phone full screen ─────────────────────────────────────────────────── */
  .room.pfull { position: fixed; inset: 0; z-index: 15; height: auto; display: block; background: #000; }
  .pfull .top, .pfull .strip, .pfull .panel, .pfull .footer, .pfull .phone-invite { display: none; }
  .room.pfull .main { display: block; position: absolute; inset: 0; padding: 0; }
  .room.pfull .stage-wrap { position: absolute; inset: 0; aspect-ratio: auto; }
  .pfull .stage-wrap :global(.controls) {
    padding-left: max(12px, env(safe-area-inset-left)); padding-right: max(4px, env(safe-area-inset-right));
    padding-bottom: env(safe-area-inset-bottom);
  }
  .pf-dock {
    position: absolute; z-index: 6; display: flex; gap: 6px;
    top: max(10px, env(safe-area-inset-top)); right: max(10px, env(safe-area-inset-right));
  }
  .pf-btn {
    position: relative; width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.1);
    background: rgba(14, 13, 11, 0.7); color: var(--text); display: flex; align-items: center; justify-content: center;
  }
  .pf-dock.gone { display: none; }
  .pf-btn.off { background: var(--off-bg); color: var(--off-fg); border-color: var(--off-line); }
  .pf-btn.on { color: var(--accent); }
  .pf-badge { position: absolute; top: -4px; right: -4px; }
  .pf-bubble {
    position: absolute; z-index: 6; left: max(10px, env(safe-area-inset-left)); top: max(10px, env(safe-area-inset-top));
    max-width: min(70%, 420px); padding: 8px 12px; border-radius: 14px; border: 0; text-align: left; font: inherit; font-size: 13px;
    color: var(--text); background: rgba(14, 13, 11, 0.85); box-shadow: 0 6px 20px rgba(0, 0, 0, 0.4);
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    animation: pf-in 0.2s ease-out;
  }
  @keyframes pf-in { from { opacity: 0; transform: translateY(-6px); } }
  .pf-hint {
    position: absolute; z-index: 6; left: 50%; bottom: calc(110px + env(safe-area-inset-bottom)); transform: translateX(-50%); pointer-events: none;
    display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-radius: 999px; white-space: nowrap;
    background: rgba(14, 13, 11, 0.85); font-size: 13px;
  }
  .pf-chat {
    position: absolute; z-index: 7; display: flex; flex-direction: column; min-height: 0;
    background: var(--bg); border-left: 1px solid var(--line);
    top: 0; right: 0; bottom: 0; width: min(360px, 46%);
    padding: max(8px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) 12px;
  }
  .pf-chat-head { display: flex; align-items: center; justify-content: space-between; padding-bottom: 6px; font-size: 14px; }
  .pf-chat > :global(:last-child) { flex: 1 1 auto; min-height: 0; }
  @media (orientation: portrait) {
    .pf-chat { top: auto; left: 0; width: auto; height: 55%; border-left: 0; border-top: 1px solid var(--line); border-radius: 16px 16px 0 0; padding-left: 12px; }
  }

  .name-card {
    position: fixed; right: 16px; top: 76px; z-index: 40; width: min(380px, calc(100vw - 32px)); padding: 16px;
    display: flex; flex-direction: column; gap: 8px; border-radius: 14px; border: 1px solid var(--line);
    background: var(--raise); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
  }
  .later { align-self: flex-start; border: 0; background: none; padding: 4px 0; font: inherit; font-size: 13px; color: var(--muted); cursor: pointer; }
  .later:hover { color: var(--text); }
  .name-card.phone { top: auto; left: 16px; right: 16px; width: auto; bottom: 88px; }
  .name-card.land { left: auto; right: 8px; width: clamp(224px, calc(36vw - 16px), 324px); bottom: 64px; }
  .toast {
    position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 20; width: min(480px, calc(100vw - 24px));
    display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-radius: 12px;
    background: var(--raise); border: 1px solid var(--off-line); color: var(--off-fg); font-size: 14px;
  }
  .toast > :global(svg) { flex-shrink: 0; }
  .toast span { flex-grow: 1; color: var(--text); }
  .toast.note { color: var(--accent); min-height: 62px; }
  .toast .say { flex-grow: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 6px 0; line-height: 1.4; }
  .toast button:not(.btn) { width: 44px; flex-shrink: 0; height: 44px; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; }

  .endcard { height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; }
  .endcard h1 { margin: 0; font-family: var(--font-display); font-size: 32px; letter-spacing: -0.02em; }
  .endcard p { margin: 0 0 8px; color: var(--text-2); max-width: 420px; line-height: 1.5; }
  .endcard .row { display: flex; gap: 8px; }

  .locked-hint { display: flex; align-items: center; gap: 8px; }
</style>
