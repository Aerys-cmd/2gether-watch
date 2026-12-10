<script lang="ts">
  // One hidden <audio> per remote audio track. Kept outside the tiles so audio keeps
  // playing when tiles re-render or scroll away.
  let { tracks, muted = false }: { tracks: MediaStreamTrack[]; muted?: boolean } = $props();
</script>

{#each tracks as track (track.id)}
  <audio
    autoplay
    {muted}
    {@attach (el: HTMLAudioElement) => {
      el.srcObject = new MediaStream([track]);
      void el.play().catch(() => {});
      return () => { el.srcObject = null; };
    }}
  ></audio>
{/each}
