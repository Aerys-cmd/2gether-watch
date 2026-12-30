<script lang="ts">
  import { t } from "../lib/i18n/index.svelte";
  import Icon from "./Icon.svelte";
  import { track } from "../lib/room/analytics";
  import { qrPath, telegramUrl, whatsappUrl } from "../lib/room/invite";
  import { formatWhen, googleCalendarUrl, icsText, suggestStart, toLocalInput } from "../lib/room/schedule";
  import { currentLang } from "../lib/i18n/index.svelte";
  import { fold, fade, pop } from "../lib/ui/motion";
  import type { TabAlerts } from "../lib/ui/alerts.svelte";

  let { url, title = null, variant = "full", waiting = true, startsAt = null, onPlan = null, alerts = null }:
    { url: string; title?: string | null; variant?: "full" | "inline"; waiting?: boolean;
      /** Planned start (ms) the link carries, if any. */
      startsAt?: number | null;
      /** Set or clear the planned start; null hides "Plan for later". */
      onPlan?: ((at: number | null) => void) | null;
      /** Calls them back from another tab; null where the browser can't. */
      alerts?: TabAlerts | null } = $props();

  const when = $derived(startsAt ? formatWhen(startsAt, currentLang()) : null);
  // The message that goes with the link: names the time or the video when there is one.
  const text = $derived(when ? t("invite.shareTextAt", { when }) : title ? t("invite.shareTextVideo", { title }) : t("invite.shareText"));
  // svelte-ignore state_referenced_locally
  let planOpen = $state(!!startsAt);

  function pick(value: string) {
    const at = new Date(value).getTime();
    if (Number.isFinite(at) && at > Date.now()) { onPlan?.(at); track("watch_planned", { hours_ahead: Math.round((at - Date.now()) / 3600_000) }); }
  }

  function downloadIcs() {
    if (!startsAt) return;
    const blob = new Blob([icsText(t("invite.calendarTitle"), startsAt, url, Date.now())], { type: "text/calendar" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "2gether-watch.ics" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    track("watch_calendar", { kind: "ics" });
  }
  let qrOpen = $state(false);
  let qr = $state<{ d: string; size: number } | null>(null);
  $effect(() => {
    if (!qrOpen) return;
    let live = true;
    void qrPath(url).then(q => { if (live) qr = q; });
    return () => { live = false; };
  });

  function sent(via: "whatsapp" | "telegram") {
    sharedAt = Date.now();
    track("invite_shared", { via });
  }

  function toggleQr() {
    qrOpen = !qrOpen;
    if (qrOpen) track("invite_qr_shown");
  }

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
      await navigator.share({ title: t("invite.shareTitle"), text, url });
      sharedAt = Date.now();
      track("invite_shared", { via: "native" });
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
        {#if alerts && alerts.permission !== "unsupported"}
          {#if alerts.sound}<span data-testid="alert-promise">{t("alerts.promise")}</span>{/if}
          {#if alerts.permission !== "denied" && !alerts.notify}
            <button class="notify" onclick={() => alerts.setNotify(true, "invite")} data-testid="alert-me">{t("alerts.notifyMe")}</button>
          {:else if alerts.notify}
            <span class="notify-on" data-testid="alert-me-on"><Icon name="check" size={14} />{t("alerts.notifyOn")}</span>
          {/if}
        {/if}
      </span>
    </div>
  {/if}

  {#if canShare}
    <button class="btn primary share" onclick={share}><Icon name="share" size={20} />{t("invite.share")}</button>
  {/if}

  <div class="via" role="group" aria-label={t("invite.via")}>
    <a class="btn small app wa" href={whatsappUrl(text, url)} target="_blank" rel="noopener noreferrer"
      onclick={() => sent("whatsapp")} data-testid="invite-whatsapp"><Icon name="whatsapp" size={16} />WhatsApp</a>
    <a class="btn small app tg" href={telegramUrl(text, url)} target="_blank" rel="noopener noreferrer"
      onclick={() => sent("telegram")} data-testid="invite-telegram"><Icon name="telegram" size={16} />Telegram</a>
    <button class="btn small app" class:on={qrOpen} aria-expanded={qrOpen} onclick={toggleQr} data-testid="invite-qr">
      <Icon name="qr" size={16} />{t("invite.qr")}
    </button>
  </div>

  {#if onPlan}
    {#if !planOpen}
      <button class="plan-open" onclick={() => (planOpen = true)} data-testid="invite-plan"><Icon name="calendar" size={16} />{t("invite.plan")}</button>
    {:else}
      <div class="plan" transition:fold data-testid="invite-plan-box">
        <label>{t("invite.planWhen")}
          <input type="datetime-local" value={toLocalInput(startsAt ?? suggestStart(Date.now()))} min={toLocalInput(Date.now())}
            onchange={e => pick((e.currentTarget as HTMLInputElement).value)} data-testid="invite-plan-time" />
        </label>
        {#if startsAt && when}
          <p class="plan-set">{t("invite.planSet", { when })}</p>
          <div class="via">
            <a class="btn small app" href={googleCalendarUrl(t("invite.calendarTitle"), startsAt, url)} target="_blank" rel="noopener noreferrer"
              onclick={() => track("watch_calendar", { kind: "google" })} data-testid="invite-gcal"><Icon name="calendar" size={16} />Google Calendar</a>
            <button class="btn small app" onclick={downloadIcs} data-testid="invite-ics">{t("invite.ics")}</button>
            <button class="btn small app" onclick={() => onPlan?.(null)}>{t("invite.planClear")}</button>
          </div>
        {/if}
      </div>
    {/if}
  {/if}

  {#if qrOpen}
    <figure class="qr" transition:fold data-testid="invite-qr-code">
      {#if qr}
        <svg in:pop={{ scale: 0.85 }} viewBox="0 0 {qr.size} {qr.size}" role="img" aria-label={t("invite.qr")} shape-rendering="crispEdges">
          <rect width={qr.size} height={qr.size} fill="#fff" /><path d={qr.d} fill="#000" />
        </svg>
      {:else}
        <span class="qr-wait" in:fade></span>
      {/if}
      <figcaption>{t("invite.qrHint")}</figcaption>
    </figure>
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
  .notify { align-self: flex-start; margin: 4px 0 -6px; min-height: 32px; padding: 0; border: 0; background: transparent; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; }
  .notify:hover { text-decoration: underline; }
  .notify-on { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; color: var(--text); }
  /* Sonar ring: someone could walk in any moment. */
  .beacon::after { content: ""; position: absolute; inset: -2px; border-radius: 50%; border: 2px solid var(--accent); opacity: 0; animation: ping 2.4s var(--ease-out) infinite; }
  @keyframes ping { 0% { transform: scale(0.6); opacity: 0.7; } 70%, 100% { transform: scale(1.5); opacity: 0; } }
  .beacon { position: relative; width: 44px; height: 44px; flex-shrink: 0; border-radius: 50%; border: 2px solid rgba(242, 169, 59, 0.35); }
  .beacon span { position: absolute; inset: 8px; border-radius: 50%; background: var(--accent); animation: breathe 2.4s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: scale(0.7); opacity: 0.6; } }
  .share { height: 56px; border-radius: 14px; font-size: 16px; }
  .inline .waiting { padding: 12px; }
  .via { display: flex; flex-wrap: wrap; gap: 8px; }
  .app { flex: 1 1 0; justify-content: center; gap: 6px; text-decoration: none; color: var(--text); min-width: 96px; }
  .app.wa :global(svg) { color: #25d366; }
  .app.tg :global(svg) { color: #2aabee; }
  .app.on { border-color: var(--accent); }
  .plan-open { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; padding: 4px 0; border: 0; background: transparent; color: var(--text-2); font: inherit; font-size: 13px; cursor: pointer; }
  .plan-open:hover { color: var(--text); }
  .plan { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 12px; border: 1px solid var(--line-2); }
  .plan label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted); }
  .plan input { height: 44px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--field); background: var(--bg); color: var(--text); font: inherit; font-size: 15px; color-scheme: dark; }
  .plan-set { margin: 0; font-size: 13px; color: var(--text); }
  .qr-wait { animation: shimmer 1.2s ease-in-out infinite; }
  @keyframes shimmer { 50% { opacity: 0.5; } }
  .plan-open { transition: color var(--t-fast); }
  .qr { margin: 0; display: flex; align-items: center; gap: 14px; }
  .qr svg, .qr-wait { width: 132px; height: 132px; flex-shrink: 0; border-radius: 8px; background: #fff; }
  .qr figcaption { font-size: 13px; line-height: 1.45; color: var(--text-2); }
</style>
