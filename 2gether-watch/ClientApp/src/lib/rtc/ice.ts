const FALLBACK: RTCIceServer[] = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];

/**
 * ICE servers from the backend, which hands out short-lived TURN credentials. TURN is what
 * lets people behind strict NATs and mobile carriers connect at all, so it is worth a
 * short wait; but a slow or broken endpoint must never stop the room from loading.
 */
export async function fetchIceServers(timeoutMs = 3000, fetchImpl: typeof fetch = fetch): Promise<RTCIceServer[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl("/api/ice-servers", { signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) return FALLBACK;
    const body = (await res.json()) as { iceServers?: RTCIceServer[] };
    return Array.isArray(body.iceServers) && body.iceServers.length > 0 ? body.iceServers : FALLBACK;
  } catch {
    return FALLBACK;
  } finally {
    clearTimeout(timer);
  }
}

export function hasTurn(servers: RTCIceServer[]): boolean {
  return servers.some(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(u => u.startsWith("turn")));
}
