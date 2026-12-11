/** Emoji reactions that float over the video for everyone. Only this fixed set is shown. */
export const REACTIONS = ["😂", "😍", "😮", "😢", "🔥", "👏", "👍", "🍿"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const isReaction = (e: unknown): e is Reaction => typeof e === "string" && (REACTIONS as readonly string[]).includes(e);

/** At most `burst` reactions per `windowMs` from one sender, so nobody can flood the screen. */
export class RateLimit {
  private stamps = new Map<string, number[]>();
  constructor(private readonly burst = 5, private readonly windowMs = 2000, private readonly now = () => Date.now()) {}

  allow(key: string): boolean {
    const t = this.now();
    const recent = (this.stamps.get(key) ?? []).filter(s => t - s < this.windowMs);
    if (recent.length >= this.burst) { this.stamps.set(key, recent); return false; }
    recent.push(t);
    this.stamps.set(key, recent);
    return true;
  }
}
