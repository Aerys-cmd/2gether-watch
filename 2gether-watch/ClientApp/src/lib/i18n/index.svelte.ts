import en, { type Message, type MessageKey, type Messages } from "./en";
import tr from "./tr";
import es from "./es";
import pt from "./pt";
import de from "./de";
import fr from "./fr";

/** Languages the site speaks. Keep in step with `Localization/SiteLanguages.cs` on the server. */
export const LANGS = ["en", "tr", "es", "pt", "de", "fr"] as const;
export type Lang = (typeof LANGS)[number];

/** Each language's own name, for the switcher. */
export const LANG_NAMES: Record<Lang, string> = {
  en: "English", tr: "Türkçe", es: "Español", pt: "Português", de: "Deutsch", fr: "Français",
};

const DICTS: Record<Lang, Messages> = { en, tr, es, pt, de, fr };

/** The person's own choice, shared with the homepage's language links. */
export const LANG_KEY = "2gw_lang";

export const isLang = (v: unknown): v is Lang => typeof v === "string" && (LANGS as readonly string[]).includes(v);

/** "pt-BR" → "pt", "de" → "de"; null when we don't speak it. */
export function matchLang(tag: string | null | undefined): Lang | null {
  const base = tag?.toLowerCase().split(/[-_]/)[0];
  return isLang(base) ? base : null;
}

/** Saved choice first, then the browser's preferred languages in order, then English. */
export function detectLang(saved: string | null, preferred: readonly string[]): Lang {
  if (isLang(saved)) return saved;
  for (const tag of preferred) {
    const l = matchLang(tag);
    if (l) return l;
  }
  return "en";
}

function readSaved(): string | null {
  try { return localStorage.getItem(LANG_KEY); } catch { return null; }
}

function browserLangs(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

const state = $state({ lang: detectLang(readSaved(), browserLangs()) as Lang });

export function currentLang(): Lang { return state.lang; }

/** Switches the whole room UI at once (it is reactive), and remembers the choice on this device. */
export function setLang(lang: Lang, remember = true): void {
  state.lang = lang;
  if (remember) { try { localStorage.setItem(LANG_KEY, lang); } catch { /* private mode */ } }
  applyToDocument();
}

/** `<html lang>` and the GA user property follow the UI language. */
export function applyToDocument(): void {
  if (typeof document !== "undefined") document.documentElement.lang = state.lang;
  try { window.gtag?.("set", "user_properties", { ui_lang: state.lang }); } catch { /* analytics never breaks the room */ }
}

const plurals = new Map<Lang, Intl.PluralRules>();
function pluralOf(lang: Lang, n: number): Intl.LDMLPluralRule {
  let rules = plurals.get(lang);
  if (!rules) { rules = new Intl.PluralRules(lang); plurals.set(lang, rules); }
  return rules.select(n);
}

export type Params = Record<string, string | number>;

export function format(lang: Lang, message: Message, params: Params = {}): string {
  let text: string;
  if (typeof message === "string") text = message;
  else {
    const n = Number(params.n ?? 0);
    text = (n === 0 ? message.zero : undefined) ?? message[pluralOf(lang, n)] ?? message.other;
  }
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

/** The UI string for `key` in the current language (English if a translation is missing). */
export function t(key: MessageKey, params?: Params): string {
  const lang = state.lang;
  return format(lang, DICTS[lang][key] ?? en[key], params);
}

/** Same, for a given language (tests, and strings that must not follow the switcher). */
export function tIn(lang: Lang, key: MessageKey, params?: Params): string {
  return format(lang, DICTS[lang][key] ?? en[key], params);
}

export type { MessageKey };
