<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { track } from "../lib/room/analytics";

  let { url, variant = "full", waiting = true }: { url: string; variant?: "full" | "inline"; waiting?: boolean } = $props();

  let copied = $state(false);
  let sharedAt = $state<number | null>(null);
  let now = $state(Date.now());
  let timer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 15_000);
    return () => clearInterval(t);
  });

  const display = $derived(url.replace(/^https?:\/\//, ""));
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const sharedAgo = $derived(sharedAt === null ? null : now - sharedAt < 60_000 ? t("ago.justNow") : t("ago.min", { n: Math.round((now - sharedAt) / 60_000) }));

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const el = document.getElementById("invite-url") as HTMLInputElement | null;
      el?.select();
      document.execCommand?.("copy");
    }
    copied = true;
    sharedAt ??= Date.now();
    track("invite_copied");
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (copied = false), 2000);
  }

  async function share() {
    if (!canShare) return copy();
    try {
      await navigator.share({ title: t("invite.shareTitle"), text: t("invite.shareText"), url });
      sharedAt = Date.now();
      track("invite_shared");
    } catch {
      /* cancelled */
    }
  }
</script>

<section class="invite {variant}" aria-labelledby="invite-title">
  {#if variant === "full"}
    <div class="head">
      <h1 id="invite-title">{t("invite.title")}</h1>
      <p>{t("invite.text")}</p>
    </div>
  {:else}
    <h2 id="invite-title" class="sr-only">{t("invite")}</h2>
  {/if}

  <label class="link-label">{t("invite.link")}
    <span class="link-row">
      <input id="invite-url" readonly value={display} onfocus={e => (e.currentTarget as HTMLInputElement).select()} data-testid="invite-url" />
      <button class="btn small" class:copied class:primary={!copied && !canShare} onclick={copy} data-testid="copy-link">
        <Icon name={copied ? "check" : "copy"} size={16} />{copied ? t("invite.copied") : t("invite.copy")}
      </button>
    </span>
  </label>

  {#if waiting}
    <div class="waiting" role="status">
      <span class="beacon" aria-hidden="true"><span></span></span>
      <span class="wtext">
        <strong>{t("invite.waiting")}</strong>
        <span>{sharedAgo ? t("invite.shared", { when: sharedAgo }) : ""}{t("invite.seeThem")}</span>
      </span>
    </div>
  {/if}

  {#if canShare}
    <button class="btn primary share" onclick={share}><Icon name="share" size={20} />{t("invite.share")}</button>
  {/if}
</section>

<style>
  .invite { display: flex; flex-direction: column; gap: 18px; }
  .head { display: flex; flex-direction: column; gap: 8px; }
  h1 { margin: 0; font-family: var(--font-display); font-weight: 700; font-size: clamp(28px, 4vw, 40px); line-height: 1.1; letter-spacing: -0.02em; }
  .head p { margin: 0; font-size: 15px; line-height: 1.5; color: var(--text-2); }
  .link-label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted); }
  .link-row {
    display: flex; align-items: center; gap: 8px; padding: 0 4px 0 14px; height: 52px;
    border-radius: 12px; border: 1px solid var(--field); background: var(--bg);
  }
  .link-row input { flex-grow: 1; min-width: 0; border: 0; background: transparent; font-size: 15px; font-weight: 500; color: var(--text); }
  .link-row input:focus-visible { outline: none; }
  .link-row:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .link-row .btn { height: 44px; }
  .waiting {
    display: flex; align-items: center; gap: 14px; padding: 16px; border-radius: 14px;
    background: #1a160f; border: 1px solid #4a3a1f;
  }
  .wtext { display: flex; flex-direction: column; gap: 2px; font-size: 13px; line-height: 1.45; color: var(--text-2); }
  .wtext strong { font-size: 15px; color: var(--text); font-weight: 600; }
  .beacon { position: relative; width: 44px; height: 44px; flex-shrink: 0; border-radius: 50%; border: 2px solid rgba(242, 169, 59, 0.35); }
  .beacon span { position: absolute; inset: 8px; border-radius: 50%; background: var(--accent); animation: breathe 2.4s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: scale(0.7); opacity: 0.6; } }
  .share { height: 56px; border-radius: 14px; font-size: 16px; }
  .inline .waiting { padding: 12px; }
</style>
