import { t } from "../i18n/index.svelte";
const NAME_KEY = "2gw_username";
const CLIENT_KEY = "2gw_client";

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
}

/** Survives reloads within the tab, so peers can tell "Ayşe reconnected" from "someone new joined". */
export function clientId(): string {
  try {
    let id = sessionStorage.getItem(CLIENT_KEY);
    if (!id) sessionStorage.setItem(CLIENT_KEY, (id = randomId()));
    return id;
  } catch {
    return randomId();
  }
}

const KEY_KEY = "2gw_key";

/**
 * Secret per-browser key sent only to our server when joining (never to other peers), so the
 * room owner keeps the crown, and granted control, across reloads and reconnects.
 */
export function browserKey(): string | undefined {
  try {
    let key = localStorage.getItem(KEY_KEY);
    if (!key || !/^[A-Za-z0-9_-]{16,64}$/.test(key)) {
      key = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
      localStorage.setItem(KEY_KEY, key);
    }
    return key;
  } catch {
    return undefined; // private mode: the server makes up a key for this connection
  }
}

/** Whether this browser has picked a name before (otherwise we made up "Guest 123"). */
export function hasSavedName(): boolean {
  try {
    const saved = localStorage.getItem(NAME_KEY)?.trim();
    return !!saved && saved !== "Viewer";
  } catch {
    return true; // private mode: don't nag about something we can't remember anyway
  }
}

export function loadName(): string {
  try {
    const saved = localStorage.getItem(NAME_KEY)?.trim();
    if (saved && saved !== "Viewer") return saved.slice(0, 32);
  } catch { /* private mode */ }
  return t("name.guest", { n: Math.floor(100 + Math.random() * 900) });
}

export function saveName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 32);
  try { if (clean) localStorage.setItem(NAME_KEY, clean); } catch { /* ignore */ }
  return clean;
}

export function sanitizeName(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim().replace(/\s+/g, " ").slice(0, 32) : fallback;
}
