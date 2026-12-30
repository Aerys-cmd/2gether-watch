<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  import Banner from "./Banner.svelte";
  import StartsAt from "./StartsAt.svelte";
  import TrackVideo from "./TrackVideo.svelte";
  import Subtitles from "./Subtitles.svelte";
  import VideoWindow from "./VideoWindow.svelte";
  import { loadSubtitlePrefs, saveSubtitlePrefs, OFFSET_STEP, MAX_OFFSET, type SubtitleSize } from "../lib/player/subtitles";
  import { currentLang } from "../lib/i18n/index.svelte";
  import { hosts } from "../lib/player/hosts";
  import { REACTIONS } from "../lib/chat/reactions";
  import type { Room } from "../lib/room/room.svelte";
  import { mixer } from "../lib/audio/mixer.svelte";
  import { fade, pop, rise } from "../lib/ui/motion";
  import { pipElement, pipSupported, routePipControls, togglePip } from "../lib/player/pip";
  import { track } from "../lib/room/analytics";
  import { SEEK_SECONDS, SeekStepper, shortcutFor, type Shortcut } from "../lib/ui/shortcuts";
  import { floatWindowSupported, openFloatWindow } from "../lib/ui/floatWindow";
  import { moveInto, videoWindowSize } from "../lib/ui/videoWindow";
  import { mount, unmount, untrack } from "svelte";

  let { room, empty, onToggleChat = null, chatHidden = false, phone = false, cinema = false, onToggleCinema = null, onToggleFullscreen = null, fullscreen = false, overlay = null, onNext = null, startsAt = null, onMixer = null, ducked = false }:
    { room: Room; empty: Snippet; onToggleChat?: (() => void) | null; chatHidden?: boolean; phone?: boolean;
      /** Desktop "cinema" layout: the room owns fullscreen and floats chat and cameras over the video. */
      cinema?: boolean; onToggleCinema?: (() => void) | null; onToggleFullscreen?: (() => void) | null; fullscreen?: boolean;
      overlay?: Snippet | null; onNext?: (() => void) | null;
      /** Planned start of a watch party (invite link's ?at=), shown as a countdown. */
      startsAt?: number | null;
      /** Opens this listener's sound mixer (video and each voice). */
      onMixer?: (() => void) | null;
      /** Someone in the room is talking: play the film quieter. */
      ducked?: boolean } = $props();

  const DUCKED_VOLUME = 0.35;
  let stageEl: HTMLElement | undefined = $state();
  let ytEl: HTMLElement | undefined = $state();
  let embedEl: HTMLElement | undefined = $state();
  let hitEl: HTMLButtonElement | undefined = $state();
  let videoEl: HTMLVideoElement | undefined = $state();
  let time = $state(0);
  let duration = $state(0);
  let scrubbing = $state<number | null>(null);
  // The video's mute and level live in the mixer, so M, the speaker button and the mixer agree.
  const muted = $derived(mixer.film.muted);
  let controlsVisible = $state(true);
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let isFullscreen = $state(false);
  let reactOpen = $state(false);
  let subsOpen = $state(false);
  /** The menu sits inside the stage, which clips: on a short phone stage it scrolls instead of losing its top. */
  let stageH = $state(0);
  let subsInput: HTMLInputElement | undefined = $state();
  // Show/hide and size are this listener's own choice; the file itself is the room's.
  let subPrefs = $state(loadSubtitlePrefs());
  $effect(() => saveSubtitlePrefs({ on: subPrefs.on, size: subPrefs.size }));
  const subs = $derived(room.subtitles && room.subtitles.url === room.sync.source?.url ? room.subtitles : null);
  const offset = $derived(subs?.offset ?? 0);
  const offsetText = $derived(t("subs.seconds", {
    n: new Intl.NumberFormat(currentLang(), { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" }).format(offset),
  }));
  const SIZES: { v: SubtitleSize; key: "subs.sizeS" | "subs.sizeM" | "subs.sizeL" }[] =
    [{ v: "s", key: "subs.sizeS" }, { v: "m", key: "subs.sizeM" }, { v: "l", key: "subs.sizeL" }];

  async function pickSubs(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = "";
    if (!f) return;
    if (await room.loadSubtitles(f)) { subPrefs.on = true; subsOpen = false; }
  }

  let subsLink = $state("");
  let subsLinkBusy = $state(false);
  async function addSubsLink(e: SubmitEvent) {
    e.preventDefault();
    if (subsLinkBusy || !subsLink.trim()) return;
    subsLinkBusy = true;
    try {
      if (await room.loadSubtitleLink(subsLink)) { subsLink = ""; subPrefs.on = true; subsOpen = false; }
    } finally {
      subsLinkBusy = false;
    }
  }

  $effect(() => {
    hosts.yt = ytEl ?? null;
    hosts.video = videoEl ?? null;
    hosts.embed = embedEl ?? null;
    return () => { hosts.yt = null; hosts.video = null; hosts.embed = null; };
  });

  $effect(() => {
    const t = setInterval(() => {
      const p = room.engine.player;
      time = p?.currentTime() ?? 0;
      duration = p?.duration() ?? 0;
    }, 250);
    return () => clearInterval(t);
  });

  const sync = $derived(room.sync);
  const screenPeer = $derived(room.present.find(p => p.screen && p.tracks.screen));
  const sharingSelf = $derived(room.local.screen);
  const screenActive = $derived(!!screenPeer || sharingSelf);

  // Picture-in-picture: our own <video> (a video link, a shared file) or someone's screen share.
  // YouTube and the other embeds are iframes, which no browser lets a page float.
  const canPip = pipSupported();
  let screenVideoEl: HTMLVideoElement | undefined = $state();
  const pipTarget = $derived(!canPip ? undefined
    : screenPeer ? screenVideoEl
    : !sharingSelf && (sync.source?.kind === "html5" || sync.source?.kind === "file") ? videoEl : undefined);
  let floating = $state(false);
  /** The <video> in our own floating window, with the subtitles. `close` brings it back to the stage. */
  let videoWin = $state.raw<{ close(): void } | null>(null);
  const afloat = $derived(floating || !!videoWin);
  let pipRoute: ReturnType<typeof routePipControls> | null = null;
  $effect(() => {
    const v = pipTarget;
    if (!v) return;
    const screen = v !== videoEl;
    // The floating window's buttons act on the room; a screen share can't be paused from here.
    pipRoute = untrack(() => routePipControls(v, screen
      ? { isPlaying: () => true, play: () => {}, pause: () => {} }
      : {
          isPlaying: () => room.sync.playing && !room.sync.held,
          play: () => { if (room.sync.blocked) room.engine.unblock(); else room.play(); },
          pause: () => room.pause(),
          seekBy: s => {
            const p = room.engine.player;
            if (p) room.seek(Math.max(0, Math.min(p.duration() || Infinity, p.currentTime() + s)));
          },
        }));
    const onChange = () => (floating = pipElement() === v);
    onChange();
    v.addEventListener("enterpictureinpicture", onChange);
    v.addEventListener("leavepictureinpicture", onChange);
    return () => {
      pipRoute?.dispose();
      pipRoute = null;
      v.removeEventListener("enterpictureinpicture", onChange);
      v.removeEventListener("leavepictureinpicture", onChange);
      // Another kind of video (or the share ended): the floating window would only show black.
      if (pipElement() === v) void (document as Document & { exitPictureInPicture?: () => Promise<void> }).exitPictureInPicture?.().catch(() => {});
      closeVideoWindow();
      floating = false;
    };
  });
  $effect(() => { void sync.playing; void sync.held; pipRoute?.refresh(); });

  let openingWin = false;
  function closeVideoWindow() { untrack(() => videoWin?.close()); }
  async function openVideoWindow(v: HTMLVideoElement): Promise<boolean> {
    if (openingWin) return true;
    openingWin = true;
    try {
      const win = await openFloatWindow({ ...videoWindowSize(v.videoWidth, v.videoHeight), title: t("video"), lang: currentLang() }, (target, win) => {
        const view = mount(VideoWindow, { target, props: {
          room, win,
          get hasSubs() { return !!subs; },
          get subsOn() { return subPrefs.on; },
          get subsSize() { return subPrefs.size; },
          onPlay: togglePlay,
          onSeek: (s: number) => seekBy(s, false),
          onSubs: () => (subPrefs.on = !subPrefs.on),
          onBack: closeVideoWindow,
        } });
        const putBack = moveInto(v, target.querySelector("[data-video-host]")!);
        win.addEventListener("keydown", e => {
          const s = shortcutFor(e);
          // Full screen and the page's own panels make no sense from here.
          if (s && s !== "fullscreen" && runShortcut(s, e.repeat)) e.preventDefault();
        });
        let open = true;
        const back = () => {
          if (!open) return;
          open = false;
          putBack();
          void unmount(view);
          videoWin = null;
        };
        videoWin = { close() { back(); win.close(); } };
        return back;
      });
      // The stage moved on to something else while the window was opening.
      if (win && pipTarget !== v) closeVideoWindow();
      return !!win;
    } finally {
      openingWin = false;
    }
  }

  async function togglePipNow() {
    if (!pipTarget) return;
    if (videoWin) { closeVideoWindow(); return; }
    // The browser floats a bare <video>, without our subtitles: with subtitles on, float a window of ours.
    if (pipTarget === videoEl && subs && subPrefs.on && !floating && floatWindowSupported()) {
      if (await openVideoWindow(pipTarget)) { track("ui_feature", { feature: "pip" }); poke(); return; }
    }
    if (await togglePip(pipTarget)) track("ui_feature", { feature: screenPeer ? "pip_screen" : "pip" });
    poke();
  }

  // The video plays at this listener's mixer level, and goes silent while a screen share has the stage.
  // Read every input before touching the player: with `player?.setVolume(...)` the arguments are
  // skipped while there is no player yet, so the effect would never subscribe to them.
  $effect(() => {
    const silent = muted || screenActive || sync.autoMuted;
    void sync.source; // a new video means a new player
    const volume = mixer.film.volume * (ducked ? DUCKED_VOLUME : 1);
    room.engine.player?.setVolume(volume, silent);
  });

  // The first click or key anywhere lifts the browser's autoplay limits. If that first click
  // landed on the video itself, it only meant "let me in", not "pause for everyone".
  let swallowClick = false;
  function onGesture(e: Event) {
    if (!sync.autoMuted && !sync.blocked) return;
    swallowClick = e.type === "pointerdown" && e.target === hitEl;
    room.engine.userGesture();
  }
  $effect(() => { void sync.source; poke(); });

  const shown = $derived(scrubbing ?? time);
  const fs = $derived(onToggleFullscreen ? fullscreen : isFullscreen);
  const pct = $derived(duration > 0 ? Math.min(100, (shown / duration) * 100) : 0);

  function fmt(s: number): string {
    if (!Number.isFinite(s) || s < 0) s = 0;
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
  }

  function togglePlay() {
    if (sync.blocked) room.engine.unblock();
    else if (sync.playing) room.pause();
    else room.play();
    poke();
  }

  function poke() {
    controlsVisible = true;
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (room.sync.playing) controlsVisible = false; }, 2800);
  }

  function onSurfaceClick() {
    if (swallowClick) { swallowClick = false; return; }
    if (phone && !controlsVisible) { poke(); return; }
    togglePlay();
  }

  async function toggleFullscreen() {
    if (onToggleFullscreen) { onToggleFullscreen(); return; }
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stageEl?.requestFullscreen?.().catch(() => {});
  }

  const stepper = new SeekStepper();
  $effect(() => { void sync.source; stepper.reset(); });

  /** Seek relative to now, for the whole room. Live streams and videos without a known length stay put. */
  function seekBy(seconds: number, repeat: boolean) {
    const p = room.engine.player;
    const length = p?.duration() ?? 0;
    if (!p || p.live || !(length > 0)) return;
    // room.seek says why not when the room is locked; a held key needn't say it again.
    if (!room.canControl) { if (!repeat) room.seek(p.currentTime()); return; }
    const to = stepper.step(seconds, p.currentTime(), length, repeat);
    if (to === null) return;
    room.seek(to);
    time = to;
    poke();
  }

  /** Runs a player shortcut; false when there is nothing for it to act on. */
  export function runShortcut(s: Shortcut, repeat = false): boolean {
    if (!sync.source) return false;
    const seconds = SEEK_SECONDS[s];
    if (seconds !== undefined) { seekBy(seconds, repeat); return true; }
    switch (s) {
      case "play": togglePlay(); return true;
      case "sound": mixer.toggleFilm(); poke(); return true;
      case "fullscreen": void toggleFullscreen(); return true;
      case "pip": if (!pipTarget) return false; void togglePipNow(); return true;
      case "subtitles": if (!subs) return false; subPrefs.on = !subPrefs.on; poke(); return true;
      case "next": if (!onNext) return false; onNext(); poke(); return true;
    }
    return false;
  }

  // A file streamed from someone's device: say whose, and remind the sharer to keep the tab open.
  const file = $derived.by(() => {
    const src = sync.source;
    if (src?.kind !== "file") return null;
    const self = src.owner === room.clientId;
    const name = self ? t("you") : room.peers.find(p => p.clientId === src.owner)?.name ?? t("someone");
    return { self, name, text: self ? t("file.youShare", { file: src.name }) : t("file.sharedBy", { name, file: src.name }) };
  });

  const waitingFor = $derived(room.waitingFor.join(", "));

  const chip = $derived.by(() => {
    const a = sync.lastAction;
    if (!a || a.by === "self") return null;
    if (a.action === "pause" && !sync.playing) return { icon: "pause", text: t("chip.paused", { name: a.name, time: fmt(a.time) }) };
    if (a.action === "load" && a.by === "server") return { icon: "refresh", text: t("chip.resume", { time: fmt(a.time) }) };
    if (a.action === "load") return { icon: "film", text: file ? file.text : t("chip.picked", { name: a.name }) };
    if (a.action === "seek") return { icon: "refresh", text: t("chip.jumped", { name: a.name, time: fmt(a.time) }) };
    if (a.action === "play") return { icon: "play", text: t("chip.played", { name: a.name }) };
    return null;
  });
</script>

<svelte:document onfullscreenchange={() => (isFullscreen = !!document.fullscreenElement)} />
<svelte:window onpointerdowncapture={onGesture} onkeydowncapture={onGesture}
  onpointerdown={e => {
    if (reactOpen && !(e.target as HTMLElement).closest?.(".reactwrap")) reactOpen = false;
    if (subsOpen && !(e.target as HTMLElement).closest?.(".subswrap")) subsOpen = false;
  }}
  onkeydown={e => { if (e.key === "Escape") { reactOpen = false; subsOpen = false; } }} />

<div class="stage" class:phone class:cinema data-ducked={ducked} bind:this={stageEl} bind:clientHeight={stageH} onpointermove={poke} role="region" aria-label={t("video")} data-testid="stage">
  <!-- Player surfaces stay mounted so adapters always have somewhere to render. -->
  <div class="surface" class:hidden={!sync.source || sync.source.kind !== "youtube"}><div class="yt" bind:this={ytEl}></div></div>
  <div class="surface" class:hidden={!sync.source || sync.source.kind === "youtube" || sync.source.kind === "html5" || sync.source.kind === "file"}><div class="embed" bind:this={embedEl}></div></div>
  <video class="surface" class:hidden={!sync.source || (sync.source.kind !== "html5" && sync.source.kind !== "file")} bind:this={videoEl} playsinline preload="metadata"></video>

  {#snippet theyWait()}
    {#if room.holdingUp}<span class="sub" data-testid="they-wait">{t("wait.forYou")}</span>{/if}
  {/snippet}
  {#if !sync.source}
    <div class="empty" out:fade={{ duration: 200 }}>
      <!-- On the empty stage the countdown sits above the picker, not over it. -->
      {#if startsAt}<StartsAt at={startsAt} inline />{/if}
      {@render empty()}
    </div>
  {:else}
    <!-- Click layer over the iframe: our controls are the only way to act, so everyone stays in sync. -->
    <button class="hit" bind:this={hitEl} aria-label={sync.playing ? t("pause") : t("play")} onclick={onSurfaceClick}></button>

    {#if waitingFor && sync.status !== "loading" && sync.status !== "error"}
      <div class="center waiting" in:fade={{ delay: 400 }} out:fade role="status" data-testid="waiting">
        <span class="spinner"></span><strong>{t("wait.for", { names: waitingFor })}</strong>
        {#if room.canControl}<button class="btn raised" onclick={() => { room.goOnWithout(); poke(); }} data-testid="go-on">{t("wait.goOn")}</button>{/if}
      </div>
    {:else if sync.status === "loading"}
      <div class="center" transition:fade><span class="spinner"></span><strong>{file && !file.self ? t("file.waiting", { name: file.name }) : t("stage.loading")}</strong>{@render theyWait()}</div>
    {:else if sync.status === "error"}
      <div class="center card" role="alert" in:fade>
        <span class="bad"><Icon name="alert" size={24} /></span>
        <strong>{t("stage.cantPlay")}</strong>
        <span class="sub">{sync.error}</span>
      </div>
    {:else if sync.status === "buffering" && sync.playing}
      <div class="center" class:waiting={room.holdingUp} transition:fade={{ delay: 150 }}><span class="spinner"></span><span class="sub">{t("stage.buffering")}</span>{@render theyWait()}</div>
    {/if}

    {#if sync.autoMuted && sync.playing}
      <button class="unmute" transition:pop={{ scale: 0.7 }} onclick={() => room.engine.userGesture()} data-testid="unmute">
        <Icon name="mute" size={16} />{t("stage.unmute")}
      </button>
    {/if}

    <!-- The unmute pill owns the top of the video; two pills there collide on a phone. -->
    {#if chip && controlsVisible && !(sync.autoMuted && sync.playing)}
      <div class="chip" transition:fade><Icon name={chip.icon} size={phone ? 12 : 14} />{chip.text}</div>
    {:else if file && controlsVisible && sync.status !== "error"}
      <div class="chip" transition:fade data-testid="file-chip"><Icon name="film" size={phone ? 12 : 14} />{file.text}</div>
    {/if}

    {#if videoWin}
      <div class="center floated"><button class="btn raised" onclick={closeVideoWindow} data-testid="video-back"><Icon name="pip" size={18} />{t("stage.exitPip")}</button></div>
    {:else if subs && subPrefs.on}
      <Subtitles {room} size={subPrefs.size} raised={controlsVisible || !sync.playing} {phone} />
    {/if}

    {#if phone && !sync.playing && sync.status !== "error"}
      <button class="bigplay" transition:pop={{ scale: 0.6 }} aria-label={t("play")} onclick={togglePlay}><Icon name="play" size={24} /></button>
    {/if}

    <div class="controls" class:visible={controlsVisible || !sync.playing}>
      <input class="seek" type="range" min="0" max={duration || 0} step="0.1" value={shown}
        style:--pct="{pct}%" aria-label={t("stage.seek")} aria-valuetext={fmt(shown)}
        oninput={e => (scrubbing = +(e.currentTarget as HTMLInputElement).value)}
        onchange={e => { stepper.reset(); room.seek(+(e.currentTarget as HTMLInputElement).value); scrubbing = null; poke(); }}
        disabled={!duration || !room.canControl} data-testid="seek" />
      <div class="row">
        {#if !phone}
          <button class="ctl" aria-label={sync.playing ? t("stage.pauseKey") : t("stage.playKey")} title={sync.playing ? t("stage.pauseKey") : t("stage.playKey")} onclick={togglePlay} data-testid="play-toggle">
            <Icon name={sync.playing ? "pause" : "play"} size={22} />
          </button>
          <button class="ctl" aria-label={muted ? t("stage.unmuteKey") : t("stage.muteKey")} title={muted ? t("stage.unmuteKey") : t("stage.muteKey")} onclick={() => mixer.toggleFilm()}>
            <Icon name={muted ? "mute" : "vol"} />
          </button>
          {#if onMixer}
            <button class="ctl" aria-label={t("mixer.open")} title={t("mixer.open")} onclick={onMixer} data-testid="open-mixer"><Icon name="mixer" /></button>
          {/if}
        {/if}
        {#if onNext}
          <button class="ctl" aria-label={t("stage.next")} title={t("stage.next")} onclick={() => { onNext?.(); poke(); }} data-testid="next"><Icon name="next" size={phone ? 18 : 20} /></button>
        {/if}
        <div class="reactwrap">
          <button class="ctl" aria-label={t("stage.react")} title={t("stage.react")} aria-expanded={reactOpen} onclick={() => { reactOpen = !reactOpen; poke(); }} data-testid="react"><Icon name="smile" size={phone ? 18 : 20} /></button>
          {#if reactOpen}
            <div class="palette" transition:pop={{ scale: 0.7, duration: 260 }} role="group" aria-label={t("stage.reactions")}>
              {#each REACTIONS as emoji (emoji)}
                <button aria-label={t("stage.reactWith", { emoji })} onclick={() => { room.react(emoji); poke(); }} data-testid="react-{emoji}">{emoji}</button>
              {/each}
            </div>
          {/if}
        </div>
        <div class="subswrap">
          <button class="ctl" class:on={!!subs && subPrefs.on} aria-label={t("subs.button")} title={subs ? `${t("subs.button")} (S)` : t("subs.button")} aria-expanded={subsOpen}
            onclick={() => { subsOpen = !subsOpen; reactOpen = false; poke(); }} data-testid="subs"><Icon name="cc" size={phone ? 18 : 20} /></button>
          {#if subsOpen}
            <div class="subsmenu" style:max-height={stageH ? `${Math.max(120, stageH - (phone ? 56 : 64))}px` : null} transition:pop={{ scale: 0.85, duration: 220 }} role="group" aria-label={t("subs.button")} data-testid="subs-menu">
              <strong>{t("subs.button")}</strong>
              {#if subs}
                <span class="sub" title={subs.name}>{subs.name}{subs.by ? ` · ${t("subs.from", { name: subs.by })}` : ""}</span>
                <label class="switch"><input type="checkbox" bind:checked={subPrefs.on} data-testid="subs-on" />{t("subs.show")}</label>
                <div class="sizes" role="radiogroup" aria-label={t("subs.size")}>
                  {#each SIZES as s (s.v)}
                    <button role="radio" aria-checked={subPrefs.size === s.v} class:on={subPrefs.size === s.v} onclick={() => (subPrefs.size = s.v)} data-testid="subs-size-{s.v}">{t(s.key)}</button>
                  {/each}
                </div>
                <div class="timing" role="group" aria-label={t("subs.timing")} data-testid="subs-timing">
                  <span class="tlabel">{t("subs.timing")}</span>
                  <button class="step" aria-label={t("subs.earlier")} title={t("subs.earlier")} disabled={!room.canControl || offset <= -MAX_OFFSET}
                    onclick={() => room.shiftSubtitles(-OFFSET_STEP)} data-testid="subs-earlier">−</button>
                  <button class="tval" class:moved={offset !== 0} title={offset !== 0 && room.canControl ? t("subs.resetTiming") : ""}
                    disabled={!room.canControl || offset === 0} onclick={() => room.shiftSubtitles(-offset)} aria-live="polite" data-testid="subs-offset">{offsetText}</button>
                  <button class="step" aria-label={t("subs.later")} title={t("subs.later")} disabled={!room.canControl || offset >= MAX_OFFSET}
                    onclick={() => room.shiftSubtitles(OFFSET_STEP)} data-testid="subs-later">+</button>
                </div>
                {#if room.canControl}
                  <div class="acts">
                    <button class="link" onclick={() => subsInput?.click()}>{t("subs.replace")}</button>
                    <button class="link" onclick={() => { room.clearSubtitles(); subsOpen = false; }} data-testid="subs-remove">{t("subs.remove")}</button>
                  </div>
                  {@render linkForm()}
                {/if}
              {:else}
                <span class="sub">{t("subs.hint")}</span>
                <button class="btn raised" onclick={() => subsInput?.click()} data-testid="subs-load">{t("subs.load")}</button>
                {@render linkForm()}
              {/if}
            </div>
          {/if}
          {#snippet linkForm()}
            <form class="sublink" novalidate onsubmit={addSubsLink} data-testid="subs-link-form">
              <label for="subs-link">{t("subs.link")}</label>
              <div class="row">
                <input id="subs-link" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://…/film.srt"
                  bind:value={subsLink} disabled={subsLinkBusy} data-testid="subs-link" />
                <button class="add" type="submit" disabled={subsLinkBusy || !subsLink.trim()} aria-busy={subsLinkBusy} data-testid="subs-link-add">{t("subs.linkAdd")}</button>
              </div>
            </form>
          {/snippet}
          <input type="file" hidden accept=".srt,.vtt,.ass,.ssa,text/vtt,application/x-subrip" bind:this={subsInput} onchange={pickSubs} data-testid="subs-file" />
        </div>
        {#if room.engine.player?.live}
          <span class="time live"><span class="dot"></span>{t("stage.live")}</span>
        {:else}
          <span class="time">{fmt(shown)} <span class="dim">/ {fmt(duration)}</span></span>
        {/if}
        {#if room.control.locked}
          <span class="lockbadge" data-testid="lock-badge" title={room.canControl ? t("stage.lockedTitleCan") : t("stage.lockedTitle", { host: room.hostName })}>
            <Icon name="lock" size={13} />{room.isOwner ? t("stage.locked") : room.canControl ? t("stage.haveControl") : t("stage.hostControls")}
          </span>
        {/if}
        <span class="grow"></span>
        {#if phone}
          <button class="ctl" aria-label={muted ? t("stage.unmuteShort") : t("stage.mute")} onclick={() => mixer.toggleFilm()}><Icon name={muted ? "mute" : "vol"} size={18} /></button>
          {#if onMixer}
            <button class="ctl" aria-label={t("mixer.open")} onclick={onMixer} data-testid="open-mixer"><Icon name="mixer" size={18} /></button>
          {/if}
        {/if}
        {#if onToggleChat && !phone}
          <button class="ctl" aria-label={chatHidden ? t("stage.showChat") : t("stage.hideChat")} title={chatHidden ? t("stage.showChat") : t("stage.hideChat")} onclick={onToggleChat} data-testid="toggle-chat"><Icon name="sidebar" /></button>
        {/if}
        {#if onToggleCinema && !phone}
          <button class="ctl" class:on={cinema} aria-pressed={cinema} aria-label={cinema ? t("exitCinemaTitle") : t("stage.cinema")} title={cinema ? t("exitCinemaTitle") : t("stage.cinema")} onclick={onToggleCinema} data-testid="cinema"><Icon name="theater" /></button>
        {/if}
        {#if pipTarget}
          <button class="ctl" class:on={afloat} aria-pressed={afloat} aria-label={afloat ? t("stage.exitPip") : t("stage.pip")} title={afloat ? t("stage.exitPip") : t("stage.pip")} onclick={togglePipNow} data-testid="pip"><Icon name="pip" size={phone ? 18 : 20} /></button>
        {/if}
        <button class="ctl" aria-label={fs ? t("stage.exitFullscreen") : t("stage.fullscreen")} title={fs ? t("stage.exitFullscreen") : t("stage.fullscreen")} onclick={toggleFullscreen} data-testid="fullscreen"><Icon name={fs ? "exitfull" : "full"} size={phone ? 18 : 20} /></button>
      </div>
    </div>
  {/if}

  {#if screenActive}
    <div class="screen" transition:fade={{ duration: 260 }}>
      {#if screenPeer}
        <TrackVideo track={screenPeer.tracks.screen} bind:el={screenVideoEl} fit="contain" label={t("stage.screenOf", { name: screenPeer.name })} />
        <div class="chip"><Icon name="screen" size={14} />{t("stage.sharing", { name: screenPeer.name })}</div>
      {:else}
        <div class="center">
          <Icon name="screen" size={28} />
          <strong>{t("stage.youShare")}</strong>
          <span class="sub">{t("stage.everyoneSees")}</span>
          <button class="btn raised" onclick={() => room.toggleScreen()}>{t("stage.stopSharing")}</button>
        </div>
      {/if}
    </div>
  {/if}

  <div class="floats" aria-hidden="true">
    {#each room.reactions as r (r.id)}
      <div class="floater" style:left="{r.x}%"><span class="e">{r.emoji}</span><span class="n">{r.name}</span></div>
    {/each}
  </div>
  <!-- Screen readers hear reactions without the animation noise. -->
  <div class="sr-only" aria-live="polite">{room.reactions.at(-1) ? t("stage.reacted", { name: room.reactions.at(-1)!.name, emoji: room.reactions.at(-1)!.emoji }) : ""}</div>

  {#if overlay}{@render overlay()}{/if}

  <div class="banners">
    {#if startsAt && sync.source && !sync.playing}<StartsAt at={startsAt} />{/if}
    <Banner status={room.status} noCall={room.noCall} onRetry={() => room.retryNow()} onResync={() => room.engine.unblock()} />
  </div>
</div>

<style>
  .stage { position: relative; overflow: hidden; background: #000; border-radius: 14px; isolation: isolate; }
  .stage.phone { border-radius: 0; }
  .stage:fullscreen { border-radius: 0; }
  .stage.cinema { border-radius: 0; }
  .ctl.on { color: var(--accent); }
  .embed, .embed :global(.embed-mount), .embed :global(iframe) { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
  .surface, .yt, .yt :global(iframe) { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
  video.surface { object-fit: contain; background: #000; }
  .hidden { display: none; }
  .unmute {
    position: absolute; top: 14px; left: 50%; transform: translateX(-50%); z-index: 3;
    display: inline-flex; align-items: center; gap: 8px; padding: 9px 16px; border-radius: 999px;
    background: var(--accent); color: var(--accent-ink); font: inherit; font-weight: 600; border: 0; cursor: pointer;
    box-shadow: 0 6px 24px rgb(0 0 0 / .45);
  }
  .phone .unmute { top: 10px; padding: 7px 14px; font-size: 14px; white-space: nowrap; }
  .hit { position: absolute; inset: 0; background: transparent; border: 0; z-index: 1; cursor: pointer; }
  .hit:focus-visible { outline-offset: -4px; }
  .empty {
    position: absolute; inset: 0; background: var(--surface); border: 1px solid var(--line); border-radius: inherit;
    display: flex; flex-direction: column; align-items: center; justify-content: safe center; padding: 24px; overflow-y: auto; z-index: 2;
  }
  .center {
    position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 10px; padding: 16px; text-align: center; z-index: 2; pointer-events: none;
  }
  .center.floated .btn { pointer-events: auto; display: inline-flex; align-items: center; gap: 8px; }
  .center.card { background: #0a0908; pointer-events: auto; }
  .center .btn { pointer-events: auto; }
  /* Its button has to stay above the control bar, which reaches the middle of a phone's small stage. */
  .center.waiting { z-index: 4; background: rgba(0, 0, 0, 0.6); }
  .phone .center.waiting { gap: 8px; padding-bottom: 60px; }
  .sub { font-size: 13px; color: var(--text-2); max-width: 360px; }
  .bad { color: var(--bad); display: flex; }
  .spinner { width: 28px; height: 28px; border-radius: 50%; border: 3px solid var(--line-2); border-top-color: var(--accent); animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .chip {
    position: absolute; top: 16px; left: 16px; z-index: 3; display: flex; align-items: center; gap: 8px;
    padding: 8px 12px; border-radius: 999px; background: rgba(14, 13, 11, 0.85); font-size: 13px; pointer-events: none;
  }
  .phone .chip { top: 10px; left: 10px; padding: 6px 10px; font-size: 12px; gap: 6px; }
  .bigplay {
    position: absolute; left: calc(50% - 28px); top: calc(50% - 36px); z-index: 3; width: 56px; height: 56px; border-radius: 50%;
    border: 0; background: rgba(14, 13, 11, 0.75); display: flex; align-items: center; justify-content: center;
  }
  .controls {
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; padding: 48px 16px 8px;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.85), rgba(0, 0, 0, 0));
    display: flex; flex-direction: column; gap: 2px; opacity: 0; transition: opacity 0.25s;
  }
  .controls.visible, .controls:focus-within { opacity: 1; }
  /* The bar settles up into place as it shows, and drops away as it hides. */
  .controls .row, .controls .seek { transition: transform 0.3s var(--ease-out); transform: translateY(6px); }
  .controls.visible .row, .controls.visible .seek, .controls:focus-within .row, .controls:focus-within .seek { transform: none; }
  .phone .controls { padding: 28px 4px 0 12px; }
  .row { display: flex; align-items: center; gap: 4px; }
  .grow { flex-grow: 1; }
  .ctl { width: 44px; height: 44px; border-radius: 50%; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; }
  .ctl, .bigplay, .unmute { transition: background-color var(--t-fast), color var(--t-fast), transform var(--t-fast) var(--ease-out); }
  .ctl:hover { background: rgba(255, 255, 255, 0.08); }
  .ctl:active { transform: scale(0.9); }
  .bigplay:active { transform: scale(0.92); }
  .ctl :global(svg) { transition: transform var(--t-med) var(--ease-spring); }
  .ctl:hover :global(svg) { transform: scale(1.08); }
  .time { font-size: 13px; font-variant-numeric: tabular-nums; padding: 0 4px; }
  .phone .time { font-size: 12px; }
  .dim { color: var(--text-2); }
  .live { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; letter-spacing: .04em; }
  .live .dot { width: 8px; height: 8px; border-radius: 50%; background: #ff5a5a; animation: live 1.6s ease-in-out infinite; }
  @keyframes live { 50% { opacity: 0.4; } }
  .seek { -webkit-appearance: none; appearance: none; width: 100%; height: 24px; background: transparent; margin: 0; cursor: pointer; }
  .seek::-webkit-slider-runnable-track { height: 5px; border-radius: 3px; background: linear-gradient(to right, var(--accent) var(--pct), rgba(237, 230, 218, 0.35) var(--pct)); }
  .seek::-moz-range-track { height: 5px; border-radius: 3px; background: linear-gradient(to right, var(--accent) var(--pct), rgba(237, 230, 218, 0.35) var(--pct)); }
  .seek::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -5.5px; border-radius: 50%; background: var(--text); border: 0; box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.4); }
  .seek::-moz-range-thumb { width: 16px; height: 16px; border-radius: 50%; background: var(--text); border: 0; }
  .reactwrap, .subswrap { position: relative; }
  .subsmenu {
    transform-origin: 28px 100%;
    position: absolute; bottom: 52px; left: -8px; z-index: 6; width: 260px; display: flex; flex-direction: column; gap: 10px;
    padding: 14px; border-radius: 14px; font-size: 14px;
    background: rgba(14, 13, 11, 0.95); border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
  }
  .subsmenu { overflow-y: auto; overscroll-behavior: contain; }
  .subsmenu > * { flex-shrink: 0; }
  .phone .subsmenu { bottom: 46px; left: -60px; width: 240px; gap: 8px; padding: 12px; }
  .subsmenu .sub { max-width: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .subsmenu .btn { width: 100%; }
  .switch { display: flex; align-items: center; gap: 8px; cursor: pointer; }
  .switch input { width: 18px; height: 18px; accent-color: var(--accent); }
  .sizes { display: flex; gap: 4px; padding: 3px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); }
  .sizes button { flex: 1; border: 0; border-radius: 999px; padding: 6px 0; background: transparent; font: inherit; font-size: 13px; color: var(--text-2); cursor: pointer; }
  .sizes button.on { background: var(--accent); color: var(--accent-ink); font-weight: 600; }
  .timing { display: flex; align-items: center; gap: 4px; }
  .timing .tlabel { flex: 1; color: var(--text-2); font-size: 13px; }
  .timing .step {
    width: 32px; height: 30px; border: 0; border-radius: 999px; background: rgba(255, 255, 255, 0.08);
    color: var(--text); font: inherit; font-size: 17px; line-height: 1; cursor: pointer;
  }
  .timing .step:hover:not(:disabled) { background: rgba(255, 255, 255, 0.16); }
  .timing .tval {
    min-width: 66px; height: 30px; border: 0; border-radius: 8px; background: none; padding: 0 4px;
    color: var(--text-2); font: inherit; font-size: 13px; font-variant-numeric: tabular-nums; text-align: center;
  }
  .timing .tval.moved { color: var(--accent); font-weight: 600; cursor: pointer; }
  .timing .tval.moved:hover:not(:disabled) { text-decoration: underline; }
  .timing button:disabled { cursor: default; }
  .timing .step:disabled { opacity: 0.4; }
  .acts { display: flex; justify-content: space-between; gap: 8px; }
  .sublink { display: flex; flex-direction: column; gap: 6px; padding-top: 2px; }
  .sublink label { color: var(--text-2); font-size: 13px; }
  .sublink .row { display: flex; gap: 6px; }
  .sublink input {
    flex: 1; min-width: 0; height: 34px; padding: 0 10px; border-radius: 8px; font: inherit; font-size: 14px;
    color: var(--text); background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.12);
  }
  .sublink input:focus { outline: 2px solid var(--accent); outline-offset: -1px; }
  .sublink .add {
    height: 34px; padding: 0 12px; border: 0; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600;
    background: rgba(255, 255, 255, 0.1); color: var(--text); cursor: pointer;
  }
  .sublink .add:not(:disabled):hover { background: var(--accent); color: var(--accent-ink); }
  .sublink .add:disabled { opacity: 0.5; cursor: default; }
  .sublink .add[aria-busy="true"] { opacity: 1; animation: busy 1s ease-in-out infinite; }
  @keyframes busy { 50% { opacity: 0.5; } }
  .link { border: 0; background: none; padding: 0; font: inherit; font-size: 13px; color: var(--accent); cursor: pointer; }
  .link:hover { text-decoration: underline; }
  .palette {
    transform-origin: 28px 100%;
    position: absolute; bottom: 52px; left: -8px; z-index: 6; display: flex; gap: 2px; padding: 6px; border-radius: 999px;
    background: rgba(14, 13, 11, 0.92); border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
  }
  .palette button { animation: enter-up 0.3s var(--ease-out) backwards; }
  .palette button:nth-child(2) { animation-delay: 25ms; } .palette button:nth-child(3) { animation-delay: 50ms; }
  .palette button:nth-child(4) { animation-delay: 75ms; } .palette button:nth-child(5) { animation-delay: 100ms; }
  .palette button:nth-child(6) { animation-delay: 125ms; } .palette button:nth-child(n + 7) { animation-delay: 150ms; }
  .palette button { width: 40px; height: 40px; border: 0; border-radius: 50%; background: transparent; font-size: 22px; line-height: 1; cursor: pointer; transition: transform .1s; }
  .palette button:hover { background: rgba(255, 255, 255, 0.08); transform: scale(1.2) translateY(-2px); }
  .palette button:active { transform: scale(0.95); }
  .phone .palette { bottom: 46px; }
  .phone .palette button { width: 36px; height: 36px; font-size: 20px; }
  .floats { position: absolute; inset: 0; z-index: 6; pointer-events: none; overflow: hidden; }
  .floater { position: absolute; bottom: 70px; display: flex; flex-direction: column; align-items: center; gap: 2px; animation: rise 2.6s ease-out forwards; }
  .floater .e { font-size: 40px; filter: drop-shadow(0 2px 6px rgba(0, 0, 0, .5)); }
  .floater .n { font-size: 11px; font-weight: 600; padding: 1px 6px; border-radius: 999px; background: rgba(14, 13, 11, 0.75); }
  .phone .floater .e { font-size: 30px; }
  @keyframes rise {
    0% { transform: translateY(20px) scale(.6); opacity: 0; }
    12% { transform: translateY(0) scale(1.1); opacity: 1; }
    80% { opacity: 1; }
    100% { transform: translateY(-260px) scale(1); opacity: 0; }
  }
  @media (prefers-reduced-motion: reduce) { .floater { animation: fade 2.6s forwards; } @keyframes fade { 0%, 80% { opacity: 1; } 100% { opacity: 0; } } }
  .screen { position: absolute; inset: 0; z-index: 4; background: #000; }
  .banners { position: absolute; top: 12px; left: 0; right: 0; z-index: 5; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
  .lockbadge {
    display: inline-flex; align-items: center; gap: 5px; margin-left: 10px; padding: 3px 9px; border-radius: 999px;
    font-size: 12px; color: var(--text-2); background: rgba(14, 13, 11, 0.6); white-space: nowrap;
  }
</style>
