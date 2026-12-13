<script lang="ts">
  // Countdown for a planned watch party (the invite link's ?at=). Gone 15 minutes after the start.
  import { t, currentLang } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { formatWhen, untilParts } from "../lib/room/schedule";

  let { at, inline = false }: { at: number; inline?: boolean } = $props();
  let now = $state(Date.now());
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(timer);
  });
  const left = $derived(untilParts(at, now));
  const text = $derived(
    now >= at - 60_000 ? t("schedule.now")
      : t("schedule.startsIn", { when: formatWhen(at, currentLang()), left: left.d ? t("schedule.dh", { d: left.d, h: left.h }) : left.h ? t("schedule.hm", { h: left.h, m: left.m }) : t("schedule.m", { m: left.m }) }));
</script>

{#if now < at + 15 * 60_000}
  <div class="starts" class:inline role="status" data-testid="starts-at"><Icon name="calendar" size={16} />{text}</div>
{/if}

<style>
  .starts {
    display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 999px;
    background: rgba(14, 13, 11, 0.92); border: 1px solid #4a3a1f; color: var(--text); font-size: 14px; pointer-events: auto;
  }
  .starts.inline { margin-bottom: 20px; max-width: 100%; text-align: left; line-height: 1.35; }
  .starts :global(svg) { color: var(--accent); flex-shrink: 0; }
</style>
