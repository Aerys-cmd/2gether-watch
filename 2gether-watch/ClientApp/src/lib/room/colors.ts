const PALETTE: [string, string][] = [
  ["#7fb8f0", "#0b1a2a"], ["#c9a3e6", "#1e1029"], ["#8fd4b8", "#0d221a"], ["#f0a3a3", "#2a0f0f"], ["#e6d48a", "#262008"],
];

/** Stable per-name colour pair [background, ink], shared by tiles and chat. */
export function colorsFor(name: string): [string, string] {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length]!;
}
