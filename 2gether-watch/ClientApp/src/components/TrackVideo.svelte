<script lang="ts">
  let { track, mirror = false, fit = "cover", label = "", el = $bindable() }:
    { track: MediaStreamTrack | null; mirror?: boolean; fit?: "cover" | "contain"; label?: string;
      /** The <video> itself, for picture-in-picture. */
      el?: HTMLVideoElement } = $props();

  $effect(() => {
    if (!el) return;
    el.srcObject = track ? new MediaStream([track]) : null;
    if (track) void el.play().catch(() => {});
  });
</script>

<video bind:this={el} autoplay playsinline muted aria-label={label} style:object-fit={fit} class:mirror></video>

<style>
  video { position: absolute; inset: 0; width: 100%; height: 100%; background: #000; }
  .mirror { transform: scaleX(-1); }
</style>
