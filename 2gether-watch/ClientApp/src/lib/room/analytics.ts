declare global {
  interface Window { gtag?: (...args: unknown[]) => void }
}

/** GA4 event when the page has GA configured; a no-op otherwise. */
export function track(event: string, params: Record<string, string | number | boolean> = {}): void {
  try {
    // Beacon transport so events sent while the page unloads still arrive.
    window.gtag?.("event", event, { ...params, transport_type: "beacon" });
  } catch {
    /* analytics must never break the room */
  }
}
