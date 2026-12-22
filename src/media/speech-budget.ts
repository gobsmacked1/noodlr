// A hard limit on paid speech (user, 2026-12-22): an unattended fight that could not end had every
// character say "stay alert" on every turn, each line read aloud. Two rules, pure so they can be
// tested: the same line is not spoken again within `repeatMs`, and no more than `perHour` lines are
// spoken in any rolling hour. A line refused here is still shown in chat; only the voice is skipped.

export class SpeechBudget {
  #spoken: number[] = [];
  #lastSaid = new Map<string, number>();

  constructor(
    private readonly perHour: () => number,
    private readonly repeatMs = 5 * 60_000,
  ) {}

  /** Why this line may not be spoken now ("repeat" / "limit"), or null when it may (and is counted). */
  take(text: string, now = Date.now()): "repeat" | "limit" | null {
    const key = text.trim().toLowerCase().replace(/\s+/g, " ");
    const last = this.#lastSaid.get(key);
    if (last !== undefined && now - last < this.repeatMs) return "repeat";
    this.#spoken = this.#spoken.filter((t) => now - t < 3_600_000);
    const cap = Math.max(0, Math.floor(this.perHour()));
    if (this.#spoken.length >= cap) return "limit";
    this.#spoken.push(now);
    this.#lastSaid.set(key, now);
    if (this.#lastSaid.size > 500) this.#lastSaid.clear();
    return null;
  }

  /** Lines spoken in the last hour. */
  used(now = Date.now()): number {
    return this.#spoken.filter((t) => now - t < 3_600_000).length;
  }
}
