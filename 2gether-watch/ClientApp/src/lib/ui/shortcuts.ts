import type { MessageKey } from "../i18n/en";

/** What a key press asks for. Seconds for `seek` come from {@link SEEK_SECONDS}. */
export type Shortcut =
  | "play" | "back" | "forward" | "backLong" | "forwardLong" | "sound" | "next" | "subtitles"
  | "fullscreen" | "cinema" | "pip" | "mic" | "chat" | "help" | "escape";

const KEYS = new Map(Object.entries<Shortcut>({
  " ": "play", k: "play", ArrowLeft: "back", ArrowRight: "forward", j: "backLong", l: "forwardLong",
  m: "sound", n: "next", s: "subtitles", f: "fullscreen", t: "cinema", p: "pip",
  v: "mic", c: "chat", "?": "help", Escape: "escape",
}));

export const SEEK_SECONDS: Partial<Record<Shortcut, number>> = { back: -5, forward: 5, backLong: -10, forwardLong: 10 };

/** The rows of the "Keyboard shortcuts" list. `keys` are shown as they are; "space" is translated. */
export const SHORTCUT_GROUPS: { title: MessageKey; rows: { id: Shortcut; keys: string[]; label: MessageKey }[] }[] = [
  {
    title: "keys.video",
    rows: [
      { id: "play", keys: ["space", "K"], label: "keys.play" },
      { id: "back", keys: ["←", "→"], label: "keys.seek5" },
      { id: "backLong", keys: ["J", "L"], label: "keys.seek10" },
      { id: "sound", keys: ["M"], label: "keys.sound" },
      { id: "subtitles", keys: ["S"], label: "keys.subtitles" },
      { id: "next", keys: ["N"], label: "keys.next" },
      { id: "fullscreen", keys: ["F"], label: "keys.fullscreen" },
      { id: "cinema", keys: ["T"], label: "keys.cinema" },
      { id: "pip", keys: ["P"], label: "keys.pip" },
    ],
  },
  {
    title: "keys.room",
    rows: [
      { id: "mic", keys: ["V"], label: "keys.mic" },
      { id: "chat", keys: ["C"], label: "keys.chat" },
      { id: "help", keys: ["?"], label: "keys.help" },
    ],
  },
];

type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat" | "defaultPrevented">;

/** The shortcut for a key press, or null. Caps Lock doesn't matter; a held key only repeats for seeking. */
export function shortcutFor(e: KeyPress): Shortcut | null {
  // defaultPrevented: the side panel's splitter or a floating panel already used the key.
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return null;
  // Turkish Caps Lock types "İ"/"I", but no shortcut uses that letter.
  const s = KEYS.get(e.key.length === 1 ? e.key.toLowerCase() : e.key) ?? null;
  return e.repeat && s && !(s in SEEK_SECONDS) ? null : s;
}

/** Inputs that take no text: after a click on the seek bar the shortcuts keep working. */
const NOT_TEXT = new Set(["range", "checkbox", "radio", "button", "submit"]);

/** The focused element needs this key for itself (typing, or ticking a box with Space). */
export function ownsKey(target: EventTarget | null, key: string): boolean {
  const el = target as HTMLElement | null;
  if (!el?.closest) return false;
  if (el.closest("textarea, select, [contenteditable]")) return true;
  const input = el.closest("input");
  if (!input) return false;
  return !NOT_TEXT.has(input.type) || (key === " " && input.type !== "range");
}

/**
 * Turns quick or held seek presses into one running target: the player reports its old time for a
 * moment after a seek, so each press adds to the last target instead of jumping to the same second.
 */
export class SeekStepper {
  private target = 0;
  private at = -Infinity;
  private static readonly RUN_MS = 800;
  private static readonly REPEAT_MS = 150;

  /** The second to seek to, or null when a held key comes too fast (every seek goes to the whole room). */
  step(seconds: number, current: number, duration: number, repeat: boolean, now = Date.now()): number | null {
    const since = now - this.at;
    if (repeat && since < SeekStepper.REPEAT_MS) return null;
    const from = since < SeekStepper.RUN_MS ? this.target : current;
    this.target = Math.max(0, Math.min(duration, from + seconds));
    this.at = now;
    return this.target;
  }

  /** Something else moved the video. */
  reset(): void { this.at = -Infinity; }
}
