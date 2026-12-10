declare global {
  interface Window { gtag?: (...args: unknown[]) => void }
}

/** GA4 event when the page has GA configured; a no-op otherwise. */
export function track(event: string, params: Record<string, string | number | boolean> = {}): void {
  try {
    window.gtag?.("event", event, params);
  } catch {
    /* analytics must never break the room */
  }
}
