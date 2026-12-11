<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { Room } from "../lib/room/room.svelte";
  import { createAdapter } from "../lib/player/hosts";
  import { parseVideoInput } from "../lib/player/source";
  import { canShareScreen } from "../lib/media/local";
  import { colorsFor } from "../lib/room/colors";
  import { track } from "../lib/room/analytics";
  import Icon from "../components/Icon.svelte";
  import StatusPill from "../components/StatusPill.svelte";
  import Stage from "../components/Stage.svelte";
  import Tile from "../components/Tile.svelte";
  import Chat from "../components/Chat.svelte";
  import InviteCard from "../components/InviteCard.svelte";
  import VideoPicker from "../components/VideoPicker.svelte";
  import RemoteAudio from "../components/RemoteAudio.svelte";
  import LeaveDialog from "../components/LeaveDialog.svelte";
  import Sheet from "../components/Sheet.svelte";
  import NameEditor from "../components/NameEditor.svelte";
  import Queue from "../components/Queue.svelte";
  import type { VideoSource } from "../lib/player/source";

  let { roomId }: { roomId: string } = $props();

  // svelte-ignore state_referenced_locally
  const room = new Room(roomId, { createAdapter });
  const inviteUrl = `${location.origin}${location.pathname}`;
  const screenShareSupported = canShareScreen();

  const mq = matchMedia("(max-width: 899px)");
  let phone = $state(mq.matches);
  let chatHidden = $state(false);
  let leaveOpen = $state(false);
  let inviteOpen = $state(false);
  let videoOpen = $state(false);
  let moreOpen = $state(false);
  let left = $state(false);
  let stage: Stage | undefined = $state();

  onMount(() => {
    const onMq = () => (phone = mq.matches);
    mq.addEventListener("change", onMq);
    void room.start();
    openLinkedVideo();
    // Test hook for the Playwright e2e tests.
    (window as unknown as { room2: Room }).room2 = room;
    return () => mq.removeEventListener("change", onMq);
  });
  onDestroy(() => room.destroy());

  const alone = $derived(room.present.length === 0);
  const tiles = $derived(room.peers);
  const remoteAudio = $derived(room.present.flatMap(p => [p.tracks.mic, p.tracks.screenAudio].filter((t): t is MediaStreamTrack => !!t)));
  const phoneInviteMode = $derived(phone && alone && !room.sync.source && !room.local.screen);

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
    const parsed = parseVideoInput(raw);
    if (parsed.ok) room.loadVideo(parsed.source);
    else room.mediaError = parsed.error;
  }

  function load(s: VideoSource) {
    room.loadVideo(s);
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
    const t = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (t?.closest("input, textarea, select, dialog, [contenteditable]")) return;
    if (e.key === "m" && !room.sync.source) return;
    if (stage?.handleKey(e)) e.preventDefault();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if left}
  <div class="endcard">
    <h1>You left the room</h1>
    <p>The others can keep watching. Come back any time with the same link.</p>
    <div class="row">
      <button class="btn primary" onclick={() => location.reload()}>Rejoin</button>
      <a class="btn" href="/">Back to home</a>
    </div>
  </div>
{:else if room.status.kind === "full"}
  <div class="endcard">
    <h1>This room is full</h1>
    <p>Rooms fit up to 10 people. Start a new one and share its link.</p>
    <a class="btn primary" href="/">Start a new room</a>
  </div>
{:else}
<div class="room" class:phone class:nochat={chatHidden && !phone}>
  <header class="top">
    {#if phone}
      <div class="brand"><a class="logo" href="/" style:font-size="17px">2gether<span>.</span>watch</a><div class="roomname">{roomId}</div></div>
      <StatusPill status={room.status} compact />
    {:else}
      <a class="logo" href="/" style:font-size="20px">2gether<span>.</span>watch</a>
      <span class="divider"></span>
      <span class="roomname">{roomId}</span>
      <span class="grow"></span>
      <StatusPill status={room.status} />
      <button class="btn" onclick={openInvite}><span class="accent"><Icon name="userplus" size={18} /></span>Invite</button>
    {/if}
  </header>

  <main class="main">
    {#if phoneInviteMode}
      <div class="phone-invite">
        <InviteCard url={inviteUrl} />
        <div class="divider-h"></div>
        <div class="what">
          <div class="what-label">What to watch <span>· optional</span></div>
          <VideoPicker onLoad={load} />
          <p class="hint">Plays for everyone in sync.{screenShareSupported ? "" : " Screen sharing works from a computer."}</p>
        </div>
      </div>
    {/if}

    <div class="stage-wrap" class:gone={phoneInviteMode}>
      <Stage bind:this={stage} {room} {phone} onNext={room.queue.length ? () => room.playNext() : null} chatHidden={chatHidden} onToggleChat={() => (chatHidden = !chatHidden)}>
        {#snippet empty()}
          {#if alone && !phone}
            <div class="desk-empty">
              <InviteCard url={inviteUrl} />
              <div class="divider-h"></div>
              <div class="what">
                <div class="what-label">What to watch <span>· optional</span></div>
                <VideoPicker onLoad={load} onShareScreen={screenShareSupported ? () => room.toggleScreen() : null} />
              </div>
            </div>
          {:else}
            <div class="nothing">
              <strong>Nothing playing yet</strong>
              <VideoPicker onLoad={load} compact={phone} onShareScreen={screenShareSupported ? () => room.toggleScreen() : null} />
            </div>
          {/if}
        {/snippet}
      </Stage>
    </div>

    {#if !phone}
      <div class="controlbar">
        <span class="grow"></span>
        <button class="round" class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()}
          aria-label={room.local.mic ? "Mute microphone" : "Turn microphone on"} title={room.local.mic ? "Mute microphone" : "Turn microphone on"} data-testid="mic">
          <Icon name={room.local.mic ? "mic" : "micoff"} />
        </button>
        <button class="round" class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()}
          aria-label={room.local.camera ? "Turn camera off" : "Turn camera on"} title={room.local.camera ? "Turn camera off" : "Turn camera on"} data-testid="camera">
          <Icon name={room.local.camera ? "cam" : "camoff"} />
        </button>
        {#if screenShareSupported}
          <button class="round" aria-pressed={room.local.screen} onclick={() => room.toggleScreen()}
            aria-label={room.local.screen ? "Stop sharing screen" : "Share screen"} title={room.local.screen ? "Stop sharing screen" : "Share screen"}>
            <Icon name="screen" />
          </button>
        {/if}
        <button class="btn raised pillbtn" onclick={() => (videoOpen = true)}><Icon name="film" size={18} />{room.sync.source ? "Change video" : "Pick a video"}</button>
        <span class="grow end"><button class="btn danger-text" onclick={() => (leaveOpen = true)}><Icon name="leave" size={16} />Leave</button></span>
      </div>
    {:else if !phoneInviteMode}
      <div class="strip" aria-label="People in the room">
        <Tile name={room.name} self camera={room.local.tracks.camera} mic={room.local.mic} size="phone" />
        {#each tiles as p (p.id)}
          <Tile name={p.name} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} size="phone" />
        {/each}
        <div class="invite-tile-phone">
          <button aria-label="Invite" onclick={openInvite}><Icon name="plus" /></button>
          <span>Invite</span>
        </div>
      </div>
      <div class="panel">
        {#if alone}
          <InviteCard url={inviteUrl} variant="inline" />
        {:else}
          <Chat items={room.chat} onSend={t => room.sendChat(t)} {colorOf} />
        {/if}
      </div>
    {/if}
  </main>

  {#if !phone && !chatHidden}
    <aside class="side">
      <section class="people">
        <h2>In the room · {room.present.length + 1}</h2>
        <div class="grid">
          <Tile name={room.name} self camera={room.local.tracks.camera} mic={room.local.mic} />
          {#each tiles as p (p.id)}
            <Tile name={p.name} camera={p.tracks.camera && p.camera ? p.tracks.camera : null} mic={p.mic} reconnecting={p.ghost || p.link === "reconnecting"} />
          {/each}
          <button class="invite-tile" onclick={openInvite}><Icon name="plus" />Invite</button>
        </div>
      </section>
      {#if room.sync.source || room.queue.length}
        <section class="upnext" data-testid="upnext">
          <h2>Up next{room.queue.length ? ` · ${room.queue.length}` : ""}</h2>
          <Queue {...queueProps} />
        </section>
      {/if}
      <section class="chatbox">
        <Chat items={room.chat} onSend={t => room.sendChat(t)} {alone} {colorOf} />
      </section>
    </aside>
  {/if}

  {#if phone}
    <nav class="footer" aria-label="Room controls">
      <button class:off={!room.local.mic} aria-pressed={room.local.mic} onclick={() => room.toggleMic()} data-testid="mic">
        <Icon name={room.local.mic ? "mic" : "micoff"} /><span>Mic</span>
      </button>
      <button class:off={!room.local.camera} aria-pressed={room.local.camera} onclick={() => room.toggleCamera()} data-testid="camera">
        <Icon name={room.local.camera ? "cam" : "camoff"} /><span>Camera</span>
      </button>
      <button onclick={() => (videoOpen = true)}><Icon name="film" /><span>Video</span></button>
      <button onclick={openInvite}><Icon name="userplus" /><span>Invite</span></button>
      <button onclick={() => (moreOpen = true)}><Icon name="more" /><span>More</span></button>
    </nav>
  {/if}
</div>
{/if}

<RemoteAudio tracks={remoteAudio} />

{#if room.mediaError}
  <div class="toast" role="alert">
    <Icon name="alert" size={18} /><span>{room.mediaError}</span>
    <button aria-label="Dismiss" onclick={() => (room.mediaError = null)}><Icon name="x" size={18} /></button>
  </div>
{/if}

<LeaveDialog bind:open={leaveOpen} others={room.present.map(p => p.name)} onLeave={leave} />

<Sheet bind:open={inviteOpen} title="Invite people">
  <InviteCard url={inviteUrl} variant="inline" waiting={false} />
</Sheet>

<Sheet bind:open={videoOpen} title={room.sync.source ? "Change video" : "Pick a video"}>
  <VideoPicker onLoad={load} onQueue={room.sync.source ? enqueue : null} autofocus={!phone} />
  <p class="hint">{room.sync.source ? "Queue adds it after the current video; Play now switches for everyone." : "Plays for everyone in sync. Anyone in the room can pause or skip."}</p>
  {#if room.sync.source && (phone || room.queue.length)}
    <div class="sheet-queue"><div class="what-label">Up next</div><Queue {...queueProps} /></div>
  {/if}
</Sheet>

<Sheet bind:open={moreOpen} title="More">
  {#if screenShareSupported}
    <button class="btn raised wide" onclick={() => { moreOpen = false; void room.toggleScreen(); }}><Icon name="screen" size={18} />{room.local.screen ? "Stop sharing screen" : "Share screen"}</button>
  {:else}
    <p class="hint">Screen sharing works from a computer.</p>
  {/if}
  <NameEditor name={room.name} onSave={n => { room.rename(n); moreOpen = false; }} />
  <button class="btn danger-text wide" onclick={() => { moreOpen = false; leaveOpen = true; }}><Icon name="leave" size={16} />Leave room</button>
</Sheet>

<style>
  .room { height: 100dvh; display: grid; grid-template-columns: minmax(0, 1fr) 320px; grid-template-rows: 64px minmax(0, 1fr); }
  .room.nochat { grid-template-columns: minmax(0, 1fr); }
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
  .controlbar { height: 60px; flex-shrink: 0; display: flex; align-items: center; gap: 12px; }
  .pillbtn { height: 52px; border-radius: 999px; padding: 0 18px; }
  .side { border-left: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; }
  .people { padding: 16px; display: flex; flex-direction: column; gap: 10px; border-bottom: 1px solid var(--line); max-height: 50%; overflow-y: auto; }
  .people h2 { margin: 0; font-size: 13px; font-weight: 600; color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .invite-tile {
    aspect-ratio: 4 / 3; border-radius: 10px; border: 1px dashed var(--field); background: transparent; color: var(--text-2);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; font-size: 13px; font-weight: 500;
  }
  .invite-tile:hover { color: var(--text); border-color: var(--text-2); }
  .upnext { padding: 14px 16px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; max-height: 34%; overflow-y: auto; flex-shrink: 0; }
  .upnext h2 { margin: 0; font-size: 13px; font-weight: 600; color: var(--muted); }
  .sheet-queue { display: flex; flex-direction: column; gap: 8px; margin-top: 8px; max-height: 40vh; overflow-y: auto; }
  .chatbox { flex-grow: 1; min-height: 0; padding: 16px 20px; }
  .desk-empty { width: min(560px, 100%); display: flex; flex-direction: column; gap: 22px; }
  .nothing { width: min(440px, 100%); display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
  .nothing strong { font-size: 16px; }
  .divider-h { height: 1px; background: var(--line); }
  .what { display: flex; flex-direction: column; gap: 8px; }
  .what-label { font-size: 14px; font-weight: 600; }
  .what-label span { font-weight: 400; color: var(--muted); }
  .hint { margin: 0; font-size: 13px; line-height: 1.45; color: var(--muted); }
  .wide { width: 100%; height: 48px; }

  /* ── Phone ─────────────────────────────────────────────────────────────── */
  .room.phone { grid-template-columns: minmax(0, 1fr); grid-template-rows: 56px minmax(0, 1fr) auto; }
  .phone .top { padding: 0 16px; gap: 10px; border-bottom: 0; justify-content: space-between; }
  .brand { display: flex; flex-direction: column; min-width: 0; }
  .brand .roomname { font-size: 12px; }
  .phone .main { padding: 0; gap: 0; }
  .phone .stage-wrap { flex-grow: 0; aspect-ratio: 16 / 9; }
  .phone-invite { flex-grow: 1; overflow-y: auto; padding: 20px; display: flex; flex-direction: column; gap: 20px; }
  .strip { display: flex; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--line); overflow-x: auto; flex-shrink: 0; scrollbar-width: none; }
  .invite-tile-phone { width: 78px; flex-shrink: 0; display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-2); }
  .invite-tile-phone button { height: 58px; border-radius: 8px; border: 1px dashed var(--field); background: transparent; color: var(--text-2); display: flex; align-items: center; justify-content: center; }
  .panel { flex-grow: 1; min-height: 0; padding: 14px 16px 12px; overflow-y: auto; }
  .footer {
    display: flex; justify-content: space-between; padding: 6px 8px calc(8px + env(safe-area-inset-bottom));
    border-top: 1px solid var(--line); background: var(--bg);
  }
  .footer button {
    width: 66px; height: 56px; border-radius: 12px; border: 0; background: transparent; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 4px; font-size: 11px; font-weight: 500;
  }
  .footer button.off { background: var(--off-bg); color: var(--off-fg); }

  .toast {
    position: fixed; left: 50%; bottom: 96px; transform: translateX(-50%); z-index: 20; width: min(480px, calc(100vw - 24px));
    display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-radius: 12px;
    background: var(--raise); border: 1px solid var(--off-line); color: var(--off-fg); font-size: 14px;
  }
  .toast span { flex-grow: 1; color: var(--text); }
  .toast button { width: 44px; height: 44px; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; }

  .endcard { height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 24px; text-align: center; }
  .endcard h1 { margin: 0; font-family: var(--font-display); font-size: 32px; letter-spacing: -0.02em; }
  .endcard p { margin: 0 0 8px; color: var(--text-2); max-width: 420px; line-height: 1.5; }
  .endcard .row { display: flex; gap: 8px; }

  @media (min-width: 900px) {
    :global(dialog[aria-label="Invite people"]), :global(dialog[aria-label="Change video"]), :global(dialog[aria-label="Pick a video"]), :global(dialog[aria-label="More"]) {
      margin: auto; width: 460px; border: 1px solid var(--line-2); border-radius: 14px;
    }
  }
</style>
