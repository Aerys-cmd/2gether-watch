<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { parseVideoInput, type VideoSource } from "../lib/player/source";

  let { onLoad, onQueue = null, onShareScreen = null, compact = false, autofocus = false }:
    { onLoad: (s: VideoSource) => void; onQueue?: ((s: VideoSource) => void) | null; onShareScreen?: (() => void) | null; compact?: boolean; autofocus?: boolean } = $props();

  let value = $state("");
  let error = $state<string | null>(null);
  const id = `vurl-${Math.random().toString(36).slice(2, 8)}`;

  // With a queue, Enter adds to it (the safe choice while others watch); "Play now" replaces.
  function submit(e: SubmitEvent) {
    e.preventDefault();
    const submitter = (e.submitter as HTMLButtonElement | null)?.value;
    const r = parseVideoInput(value);
    if (!r.ok) { error = r.error; return; }
    error = null;
    value = "";
    if (onQueue && submitter !== "play") onQueue(r.source);
    else onLoad(r.source);
  }
</script>

<form class="picker" class:compact onsubmit={submit} novalidate>
  <label class="sr-only" for={id}>{t("picker.label")}</label>
  <div class="row">
    <!-- svelte-ignore a11y_autofocus -->
    <input {id} class="field" type="url" inputmode="url" autocomplete="off" placeholder={t("picker.placeholder")}
      bind:value aria-invalid={error ? "true" : undefined} aria-describedby={error ? `${id}-err` : undefined}
      oninput={() => (error = null)} {autofocus} data-testid="video-url" />
    {#if onQueue}
      <button class="btn primary" type="submit" value="queue" data-testid="queue-add"><Icon name="plus" size={16} />{t("picker.queue")}</button>
      <button class="btn" type="submit" value="play" data-testid="play-now">{t("picker.playNow")}</button>
    {:else}
      <button class="btn primary" type="submit">{t("picker.load")}</button>
    {/if}
  </div>
  {#if error}<p class="field-error" id="{id}-err" role="alert">{error}</p>{/if}
  {#if onShareScreen}
    <button type="button" class="link" onclick={onShareScreen}><Icon name="screen" size={16} />{t("picker.orScreen")}</button>
  {/if}
</form>

<style>
  .picker { display: flex; flex-direction: column; gap: 8px; width: 100%; }
  .row { display: flex; gap: 8px; }
  .row .field { flex-grow: 1; height: 48px; }
  .row .btn { height: 48px; }
  .compact .row .field, .compact .row .btn { height: 44px; }
  .link {
    align-self: center; height: 44px; border: 0; background: transparent; color: var(--text-2);
    display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 500;
  }
  .link:hover { color: var(--text); }
</style>
