<script lang="ts">
  import { TrackOutput } from "../lib/audio/output";

  let { track, volume, muted }: { track: MediaStreamTrack; volume: number; muted: boolean } = $props();
  let out: TrackOutput | null = $state(null);

  $effect(() => out?.set(volume, muted));
</script>

<audio
  autoplay
  data-testid="remote-audio"
  {@attach (el: HTMLAudioElement) => {
    const o = new TrackOutput(el, track);
    out = o;
    return () => { o.destroy(); out = null; };
  }}
></audio>
