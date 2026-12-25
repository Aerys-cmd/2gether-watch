/** Pure layout math and persisted preferences for the resizable room. */

export const SIDE_MIN = 260;
export const SIDE_MAX = 560;
export const SIDE_DEFAULT = 320;
/** The video never gets narrower than this when the side panel grows. */
export const STAGE_MIN = 420;

export function clampSide(width: number, viewport: number): number {
  const max = Math.max(SIDE_MIN, Math.min(SIDE_MAX, viewport - STAGE_MIN));
  if (!Number.isFinite(width)) return Math.min(SIDE_DEFAULT, max);
  return Math.round(Math.min(max, Math.max(SIDE_MIN, width)));
}

/**
 * People tiles per row for a side panel this wide. Given how many tiles there are and the
 * height they may take, adds columns (smaller tiles) until every tile fits, up to 4, so a
 * short window shows everyone instead of hiding some below a scrollbar.
 */
export function peopleColumns(sideWidth: number, tiles = 0, maxHeight = Infinity): number {
  let cols = sideWidth >= 460 ? 3 : sideWidth >= 300 ? 2 : 1;
  const inner = sideWidth - 32, gap = 8;
  const height = (c: number) => {
    const rows = Math.ceil(tiles / c);
    return rows * ((inner - (c - 1) * gap) / c) * 0.75 + (rows - 1) * gap;
  };
  while (cols < 4 && tiles > cols && height(cols) > maxHeight) cols++;
  return cols;
}

/**
 * Biggest 4:3 tiles that show everyone in a `w` × `h` area without scrolling: how many per row, and
 * how wide each is. Never narrower than 72 px; a window smaller than that scrolls.
 */
export function fitTiles(tiles: number, w: number, h: number, gap: number): { cols: number; width: number } {
  let best = { cols: 1, width: 0 };
  for (let cols = 1; cols <= Math.max(1, tiles); cols++) {
    const rows = Math.ceil(tiles / cols);
    const width = Math.floor(Math.min((w - (cols - 1) * gap) / cols, ((h - (rows - 1) * gap) / rows) * (4 / 3)));
    if (width > best.width) best = { cols, width };
  }
  if (best.width >= 72) return best;
  return { cols: Math.max(1, Math.floor((w + gap) / (72 + gap))), width: 72 };
}

export interface Box { x: number; y: number; w: number; h: number }

export const FLOAT_MIN = { w: 160, h: 120 };

/** Keep a floating panel fully inside its container, at least its minimum size. */
export function clampBox(b: Box, bounds: { w: number; h: number }, min = FLOAT_MIN): Box {
  const w = Math.round(Math.max(min.w, Math.min(b.w, bounds.w)));
  const h = Math.round(Math.max(min.h, Math.min(b.h, bounds.h)));
  const x = Math.round(Math.max(0, Math.min(b.x, bounds.w - w)));
  const y = Math.round(Math.max(0, Math.min(b.y, bounds.h - h)));
  return { x, y, w, h };
}

export interface LayoutPrefs {
  sideWidth: number;
  peopleOpen: boolean;
  /** "Watched earlier" in the side panel; closed until opened. */
  historyOpen: boolean;
  /** "Up next" in the side panel. */
  queueOpen: boolean;
  chatHidden: boolean;
  /** Floating boxes in cinema mode, as fractions of the stage so they survive a resize. */
  camsBox: Box | null;
  chatBox: Box | null;
}

const KEY = "2gw_layout";
export const DEFAULT_PREFS: LayoutPrefs = { sideWidth: SIDE_DEFAULT, peopleOpen: true, historyOpen: false, queueOpen: true, chatHidden: false, camsBox: null, chatBox: null };

const isBox = (b: unknown): b is Box =>
  !!b && typeof b === "object" && ["x", "y", "w", "h"].every(k => Number.isFinite((b as Record<string, unknown>)[k]));

export function parsePrefs(raw: string | null): LayoutPrefs {
  if (!raw) return { ...DEFAULT_PREFS };
  try {
    const p = JSON.parse(raw) as Partial<LayoutPrefs>;
    return {
      sideWidth: Number.isFinite(p.sideWidth) ? Number(p.sideWidth) : SIDE_DEFAULT,
      peopleOpen: typeof p.peopleOpen === "boolean" ? p.peopleOpen : true,
      historyOpen: typeof p.historyOpen === "boolean" ? p.historyOpen : false,
      queueOpen: typeof p.queueOpen === "boolean" ? p.queueOpen : true,
      chatHidden: typeof p.chatHidden === "boolean" ? p.chatHidden : false,
      camsBox: isBox(p.camsBox) ? p.camsBox : null,
      chatBox: isBox(p.chatBox) ? p.chatBox : null,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function loadPrefs(): LayoutPrefs {
  try { return parsePrefs(localStorage.getItem(KEY)); } catch { return { ...DEFAULT_PREFS }; }
}

export function savePrefs(p: LayoutPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}
