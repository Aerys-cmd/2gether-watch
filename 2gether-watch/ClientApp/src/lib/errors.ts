/**
 * Browser error reporting to GlitchTip, through our own /api/errors tunnel.
 *
 * The page only says *whether* reporting is on (data-errors="on" on #app); the DSN stays on
 * the server, which swaps it into every envelope. The SDK still needs a syntactically valid
 * DSN, so it gets a placeholder. Loaded lazily so rooms without reporting pay nothing.
 */
export const PLACEHOLDER_DSN = "https://public@errors.invalid/1";

export interface ErrorReportingConfig {
  enabled: boolean;
  release?: string;
  environment?: string;
}

export function readConfig(data: Record<string, string | undefined>): ErrorReportingConfig {
  return {
    enabled: data.errors === "on",
    release: data.release || undefined,
    environment: data.environment || undefined,
  };
}

/** Noise we can do nothing about: browser extensions and cross-origin script errors without details. */
export function isNoise(message: string | undefined, frames: (string | undefined)[]): boolean {
  if (message && /^Script error\.?$/.test(message)) return true;
  return frames.some(f => !!f && /^(chrome|moz|safari(-web)?)-extension:\/\//.test(f));
}

let report: import("./sentry").Reporter | null = null;

export async function initErrorReporting(config: ErrorReportingConfig, roomId: string): Promise<void> {
  if (!config.enabled || report) return;
  try {
    const { start } = await import("./sentry");
    report = start(config, roomId);
  } catch {
    // Reporting must never break the room.
  }
}

/** Report something that went wrong but didn't throw (e.g. a peer that never connected). */
export function reportProblem(message: string, extra?: Record<string, unknown>): void {
  report?.problem(message, extra);
}

/** Report an error we caught and recovered from, so it still shows up in GlitchTip. */
export function reportError(err: unknown, where: string): void {
  report?.error(err, where);
}
