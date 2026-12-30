import { track } from "../room/analytics";
import type { ChimeKind } from "./chime";

/** Something another person did that is worth calling this one back for. */
export interface Activity { kind: ChimeKind; name: string; text?: string }

export type NotifyPermission = "unsupported" | "default" | "granted" | "denied";

export interface AlertDeps {
  hidden: () => boolean;
  title: { get(): string; set(v: string): void };
  chime: (kind: ChimeKind) => void;
  notifications: {
    permission(): NotifyPermission;
    ask(): Promise<NotifyPermission>;
    /** Shows one and returns how to take it away again. */
    show(a: Activity): () => void;
  };
  storage: Storage | null;
  now?: () => number;
}

const KEY = "2gw_alerts";
/** A lively chat is one sound now and then, not one per line. */
const MESSAGE_GAP_MS = 10_000;

/**
 * Calls this person back while the room's tab is in the background: a count in the tab title, a soft
 * sound, and a browser notification for those who turned it on. Their own choice, kept in
 * localStorage `2gw_alerts`; nothing about it is sent to the room.
 */
export class TabAlerts {
  sound = $state(true);
  permission = $state<NotifyPermission>("unsupported");
  /** What happened since the tab went into the background. */
  missed = $state(0);
  #wantsNotify = $state(false);
  #deps: AlertDeps;
  #title: string | null = null;
  #joined = false;
  #hiddenAt = 0;
  #lastSound = -Infinity;
  #dismiss: (() => void) | null = null;

  constructor(deps: AlertDeps) {
    this.#deps = deps;
    this.permission = deps.notifications.permission();
    try {
      const raw = JSON.parse(deps.storage?.getItem(KEY) ?? "null") as { sound?: unknown; notify?: unknown } | null;
      if (raw && typeof raw === "object") {
        this.sound = raw.sound !== false;
        this.#wantsNotify = raw.notify === true;
      }
    } catch { /* bad JSON: the defaults */ }
    if (deps.hidden()) this.#hiddenAt = this.#now();
  }

  /** Notifications are on: asked for here and allowed by the browser. */
  get notify(): boolean { return this.#wantsNotify && this.permission === "granted"; }

  setSound(on: boolean, where: "invite" | "mixer"): void {
    this.sound = on;
    this.#save();
    track("alerts_set", { kind: "sound", on, where });
  }

  /** Turning them on asks the browser the first time (so call it from a tap). */
  async setNotify(on: boolean, where: "invite" | "mixer"): Promise<void> {
    this.permission = this.#deps.notifications.permission();
    if (on && this.permission === "default") this.permission = await this.#deps.notifications.ask();
    this.#wantsNotify = on && this.permission === "granted";
    this.#save();
    track("alerts_set", { kind: "notify", on: this.#wantsNotify, where });
  }

  note(a: Activity): void {
    if (!this.#deps.hidden()) return;
    this.missed++;
    this.#joined ||= a.kind === "joined";
    this.#title ??= this.#deps.title.get();
    this.#deps.title.set(`(${this.missed}) ${this.#title}`);
    const now = this.#now();
    if (this.sound && (a.kind === "joined" || now - this.#lastSound >= MESSAGE_GAP_MS)) {
      this.#lastSound = now;
      this.#deps.chime(a.kind);
    }
    if (this.notify) {
      const dismiss = this.#deps.notifications.show(a);
      this.#dismiss = dismiss;
    }
  }

  /** The tab came to the front or went behind others. */
  visibilityChanged(): void {
    if (this.#deps.hidden()) { this.#hiddenAt = this.#now(); return; }
    // The browser's own settings may have changed meanwhile.
    this.permission = this.#deps.notifications.permission();
    if (!this.missed) return;
    track("alert_return", { kind: this.#joined ? "joined" : "message", count: this.missed, away_s: Math.round((this.#now() - this.#hiddenAt) / 1000) });
    this.clear();
  }

  clear(): void {
    if (this.#title !== null) this.#deps.title.set(this.#title);
    this.#title = null;
    this.missed = 0;
    this.#joined = false;
    this.#lastSound = -Infinity;
    this.#dismiss?.();
    this.#dismiss = null;
  }

  #now(): number { return (this.#deps.now ?? Date.now)(); }

  #save(): void {
    try {
      this.#deps.storage?.setItem(KEY, JSON.stringify({ sound: this.sound, notify: this.#wantsNotify }));
    } catch { /* private mode: lasts until the tab closes */ }
  }
}

/** iPhone and iPad put a page to sleep as soon as it is in the background, so nothing can call from there. */
export function sleepsInBackground(ua: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/** Computers only: Android browsers refuse notifications made by a page itself. */
export function canNotify(ua: string, touchPoints: number): boolean {
  return "Notification" in globalThis && !/Android/.test(ua) && !sleepsInBackground(ua, touchPoints);
}

/** The browser's notifications for one room: a newer one takes the place of the last. */
export function browserNotifications(roomId: string, words: (a: Activity) => { title: string; body: string }): AlertDeps["notifications"] {
  const supported = canNotify(navigator.userAgent, navigator.maxTouchPoints);
  return {
    permission: () => (supported ? Notification.permission : "unsupported"),
    ask: async () => {
      try { return await Notification.requestPermission(); } catch { return Notification.permission; }
    },
    show: a => {
      try {
        const { title, body } = words(a);
        // Silent: the room has its own sound, with its own switch.
        const n = new Notification(title, { body, tag: `2gw-${roomId}`, icon: "/img/icons/icon-192.png", silent: true });
        n.onclick = () => { window.focus(); n.close(); };
        return () => n.close();
      } catch { return () => {}; }
    },
  };
}
