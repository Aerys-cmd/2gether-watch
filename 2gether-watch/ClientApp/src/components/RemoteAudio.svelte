<script lang="ts" module>
  export interface AudioItem { track: MediaStreamTrack; volume: number; muted: boolean }
</script>

<script lang="ts">
  import AudioOut from "./AudioOut.svelte";

  // One hidden <audio> per remote audio track. Kept outside the tiles so audio keeps
  // playing when tiles re-render or scroll away. Each gets this listener's own level from the mixer.
  let { items }: { items: AudioItem[] } = $props();
</script>

{#each items as item (item.track.id)}
  <AudioOut track={item.track} volume={item.volume} muted={item.muted} />
{/each}
