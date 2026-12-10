export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  /** 0..1, fraction of the delay that is randomised to avoid reconnect storms. */
  jitter: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 500, maxMs: 10_000, jitter: 0.3 };

/** Delay before reconnect attempt `attempt` (0-based): exponential, capped, jittered. */
export function backoffDelay(
  attempt: number,
  opts: BackoffOptions = DEFAULT_BACKOFF,
  random: () => number = Math.random,
): number {
  const exp = Math.min(opts.maxMs, opts.baseMs * 2 ** Math.max(0, attempt));
  const spread = exp * opts.jitter;
  return Math.round(exp - spread + random() * spread * 2);
}
