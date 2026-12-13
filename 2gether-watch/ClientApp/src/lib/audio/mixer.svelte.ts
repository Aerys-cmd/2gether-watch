import { track } from "../room/analytics";

/** One fader: 0..1 and a mute switch kept apart, so unmuting brings back the level you had. */
export interface Level { volume: number; muted: boolean }

const KEY = "2gw_mix";
const FULL: Level = { volume: 1, muted: false };

interface Stored { film?: Partial<Level>; people?: Record<string, Partial<Level>> }

function clean(l: Partial<Level> | undefined): Level {
  const v = typeof l?.volume === "number" && Number.isFinite(l.volume) ? Math.min(1, Math.max(0, l.volume)) : 1;
  return { volume: v, muted: l?.muted === true };
}

/** People are remembered by name, so "Ayşe is always quiet" carries over to the next room. */
export function personKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/**
 * This listener's own mix: the video and each person's voice. Only this browser hears it;
 * nothing is sent to the room. Kept in localStorage `2gw_mix`.
 */
export class Mixer {
  film = $state<Level>({ ...FULL });
  people = $state<Record<string, Level>>({});
  #storage: Storage | null;
  #used = new Set<string>();

  constructor(storage: Storage | null = safeStorage()) {
    this.#storage = storage;
    try {
      const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Stored | null;
      if (raw && typeof raw === "object") {
        this.film = clean(raw.film);
        for (const [k, l] of Object.entries(raw.people ?? {})) {
          const c = clean(l);
          if (c.volume < 1 || c.muted) this.people[k] = c;
        }
      }
    } catch { /* bad JSON: start from full volume */ }
  }

  person(name: string): Level {
    return this.people[personKey(name)] ?? FULL;
  }

  setFilm(volume: number): void {
    this.film = { volume: clamp(volume), muted: false };
    this.#changed("video", "volume");
  }

  toggleFilm(): void {
    this.film = { ...this.film, muted: !this.film.muted };
    this.#changed("video", "mute");
  }

  setPerson(name: string, volume: number): void {
    this.#put(name, { volume: clamp(volume), muted: false });
    this.#changed("voice", "volume");
  }

  togglePerson(name: string): void {
    const l = this.person(name);
    this.#put(name, { ...l, muted: !l.muted });
    this.#changed("voice", "mute");
  }

  #put(name: string, l: Level): void {
    const k = personKey(name);
    if (!k) return;
    // Back at full volume and not muted: nothing worth remembering.
    if (l.volume >= 1 && !l.muted) delete this.people[k];
    else this.people[k] = l;
  }

  #changed(target: "video" | "voice", change: "volume" | "mute"): void {
    try {
      this.#storage?.setItem(KEY, JSON.stringify({ film: this.film, people: this.people }));
    } catch { /* private mode: the mix lasts until the tab closes */ }
    const id = `${target}:${change}`;
    if (this.#used.has(id)) return;
    this.#used.add(id);
    track("mixer_set", { target, change });
  }
}

function clamp(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}

function safeStorage(): Storage | null {
  try { return localStorage; } catch { return null; }
}

/**
 * iOS and iPadOS ignore volume on media elements (only mute works there): the hardware buttons own it.
 * A write that doesn't stick tells us we're on such a browser.
 */
export function volumeLocked(): boolean {
  try {
    const a = document.createElement("audio");
    a.volume = 0.5;
    return Math.abs(a.volume - 0.5) > 0.01;
  } catch {
    return false;
  }
}

export const mixer = new Mixer();
