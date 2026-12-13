<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { mixer, volumeLocked } from "../lib/audio/mixer.svelte";
  import { colorsFor } from "../lib/room/colors";
  import type { Peer } from "../lib/room/room.svelte";

  let { people, hasVideo }: { people: Peer[]; hasVideo: boolean } = $props();
  // iPhone/iPad: element volume is fixed, so the video only gets a mute switch there.
  const locked = volumeLocked();
  const pct = (v: number) => Math.round(v * 100);
</script>

<div class="mixer" data-testid="mixer">
  <div class="row" class:off={mixer.film.muted}>
    <span class="who film"><Icon name="film" size={16} /></span>
    <div class="body">
      <div class="label"><span class="name">{t("mixer.video")}</span>{#if !locked}<span class="val">{mixer.film.muted ? t("mixer.muted") : `${pct(mixer.film.volume)}%`}</span>{/if}</div>
      {#if locked}
        <p class="note">{t("mixer.iosVideo")}</p>
      {:else}
        <input type="range" min="0" max="100" step="1" value={pct(mixer.film.volume)} style:--pct="{mixer.film.muted ? 0 : pct(mixer.film.volume)}%"
          aria-label={t("mixer.videoVolume")} oninput={e => mixer.setFilm(+(e.currentTarget as HTMLInputElement).value / 100)} data-testid="mix-video" />
      {/if}
    </div>
    <button class="mute" aria-pressed={mixer.film.muted} aria-label={mixer.film.muted ? t("mixer.unmute", { name: t("mixer.video") }) : t("mixer.mute", { name: t("mixer.video") })}
      onclick={() => mixer.toggleFilm()} data-testid="mix-video-mute"><Icon name={mixer.film.muted ? "mute" : "vol"} size={18} /></button>
  </div>
  {#if !hasVideo}<p class="note">{t("mixer.noVideo")}</p>{/if}

  {#each people as p (p.id)}
    {@const l = mixer.person(p.name)}
    {@const c = colorsFor(p.name)}
    <div class="row" class:off={l.muted} data-testid="mix-person" data-name={p.name}>
      <span class="who" style:background={c[0]} style:color={c[1]}>{p.name.trim().charAt(0).toUpperCase() || "?"}</span>
      <div class="body">
        <div class="label"><span class="name">{p.name}</span><span class="val">{l.muted ? t("mixer.muted") : !p.mic ? t("mixer.micOff") : `${pct(l.volume)}%`}</span></div>
        <input type="range" min="0" max="100" step="1" value={pct(l.volume)} style:--pct="{l.muted ? 0 : pct(l.volume)}%"
          aria-label={t("mixer.volumeOf", { name: p.name })} oninput={e => mixer.setPerson(p.name, +(e.currentTarget as HTMLInputElement).value / 100)} data-testid="mix-person-volume" />
      </div>
      <button class="mute" aria-pressed={l.muted} aria-label={l.muted ? t("mixer.unmute", { name: p.name }) : t("mixer.mute", { name: p.name })}
        onclick={() => mixer.togglePerson(p.name)} data-testid="mix-person-mute"><Icon name={l.muted ? "mute" : "vol"} size={18} /></button>
    </div>
  {:else}
    <p class="note">{t("mixer.empty")}</p>
  {/each}

  <p class="hint"><Icon name="lock" size={13} />{t("mixer.private")}</p>
</div>

<style>
  .mixer { display: flex; flex-direction: column; gap: 6px; }
  .row { display: flex; align-items: center; gap: 12px; padding: 8px 4px 8px 10px; border-radius: 12px; background: var(--surface); border: 1px solid var(--line); }
  .who { width: 34px; height: 34px; border-radius: 50%; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px; }
  .who.film { background: var(--raise); color: var(--accent); border: 1px solid var(--line-2); }
  .off .who { opacity: 0.5; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .label { display: flex; align-items: baseline; gap: 8px; }
  .name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .val { margin-left: auto; font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .off .val { color: var(--warn); }
  .mute { width: 44px; height: 44px; flex-shrink: 0; border: 0; border-radius: 50%; background: transparent; color: var(--text); display: flex; align-items: center; justify-content: center; cursor: pointer; }
  .mute:hover { background: rgba(255, 255, 255, 0.06); }
  .off .mute { color: var(--warn); }
  .note { margin: 2px 0 0; font-size: 12px; line-height: 1.45; color: var(--text-2); }
  .mixer > .note { padding: 0 4px; }
  .hint { margin: 6px 4px 0; display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
  input[type="range"] { -webkit-appearance: none; appearance: none; width: 100%; height: 28px; background: transparent; margin: 0; cursor: pointer; }
  input[type="range"]::-webkit-slider-runnable-track { height: 5px; border-radius: 3px; background: linear-gradient(to right, var(--accent) var(--pct), var(--line-2) var(--pct)); }
  input[type="range"]::-moz-range-track { height: 5px; border-radius: 3px; background: linear-gradient(to right, var(--accent) var(--pct), var(--line-2) var(--pct)); }
  input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6.5px; border-radius: 50%; background: var(--text); border: 0; box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.35); }
  input[type="range"]::-moz-range-thumb { width: 18px; height: 18px; border-radius: 50%; background: var(--text); border: 0; }
</style>
