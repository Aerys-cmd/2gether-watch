// Only the pieces we use, imported by name so the lazy chunk stays small.
import { captureException, captureMessage, getDefaultIntegrations, init, setTag } from "@sentry/browser";
import type { ErrorReportingConfig } from "./errors";
import { PLACEHOLDER_DSN, isNoise } from "./errors";

export interface Reporter {
  problem(message: string, extra?: Record<string, unknown>): void;
  error(err: unknown, where: string): void;
}

export function start(config: ErrorReportingConfig, roomId: string): Reporter {
  init({
    dsn: PLACEHOLDER_DSN,
    tunnel: "/api/errors",
    release: config.release,
    environment: config.environment,
    // Errors only: GlitchTip has no sessions, and we don't trace.
    defaultIntegrations: false,
    integrations: getDefaultIntegrations({}).filter(i => i.name !== "BrowserSession"),
    beforeSend(event) {
      const ex = event.exception?.values?.[0];
      const frames = ex?.stacktrace?.frames?.map(f => f.filename) ?? [];
      return isNoise(ex?.value ?? event.message, frames) ? null : event;
    },
  });
  setTag("room", roomId);
  return {
    problem: (message, extra) => { captureMessage(message, { level: "warning", extra }); },
    error: (err, where) => { captureException(err, { tags: { where } }); },
  };
}
