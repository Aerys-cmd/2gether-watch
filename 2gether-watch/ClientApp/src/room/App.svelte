<script lang="ts">
  import { onDestroy } from "svelte";
  import { SignalingClient, signalingUrl, type ConnectionState } from "../lib/signaling/client";

  let { roomId }: { roomId: string } = $props();

  let connection = $state<ConnectionState>("connecting");
  let selfId = $state<string | null>(null);
  let peers = $state<string[]>([]);

  // svelte-ignore state_referenced_locally
  const client = new SignalingClient({
    url: signalingUrl(window.location),
    roomId,
    onStateChange: s => (connection = s),
    onMessage: msg => {
      switch (msg.kind) {
        case "self": selfId = msg.peerId; peers = []; break;
        case "peers": peers = msg.peerIds; break;
        case "peer-joined": peers = [...peers, msg.peerId]; break;
        case "peer-left": peers = peers.filter(p => p !== msg.peerId); break;
      }
    },
  });
  client.connect();
  onDestroy(() => client.close());
</script>

<main>
  <h1>Room {roomId}</h1>
  <p>Preview of the rebuilt room app. Signaling: <strong data-testid="connection">{connection}</strong></p>
  <p>You: <code>{selfId ?? "…"}</code> · Others in room: <strong data-testid="peer-count">{peers.length}</strong></p>
</main>
