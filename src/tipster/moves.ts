// Each token's latest move, as the GM's client saw it (core's `moveToken` hook), so a briefing can
// say "last moved 4.2 squares north-west, 20 seconds ago". Without it the bots only see where a
// character stands relative to others, and guessed wrongly that a token had not moved.

export interface MoveFact {
  at: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** The walk stopped short of where it was going (a wall, a door, a creature). */
  stopped: boolean;
  /** Where it was going, when it stopped short. */
  goal?: { x: number; y: number };
}

const moves = new Map<string, MoveFact>();
let hooked = false;
let since = Infinity;

/** Start recording (idempotent; GM clients). */
export function trackMoves(): void {
  if (hooked) return;
  hooked = true;
  since = Date.now();
  Hooks.on("moveToken", (doc: any, movement: any) => {
    const end = movement?.passed?.waypoints?.at?.(-1);
    const from = movement?.origin;
    if (!doc?.id || !end || !from) return;
    const goal = movement?.destination ?? movement?.pending?.waypoints?.at?.(-1);
    moves.set(doc.id, {
      at: Date.now(),
      from: { x: Number(from.x), y: Number(from.y) },
      to: { x: Number(end.x), y: Number(end.y) },
      stopped: Boolean(movement.constrained),
      ...(movement.constrained && goal ? { goal: { x: Number(goal.x), y: Number(goal.y) } } : {}),
    });
  });
}

/** The token's latest move within `withinMs`, or null. */
export function lastMove(tokenId: string, withinMs = 10 * 60_000): MoveFact | null {
  const m = moves.get(tokenId);
  return m && Date.now() - m.at <= withinMs ? m : null;
}

/** Whether this client has watched every move for the last `ms` (so "no move" means none). */
export function watchedFor(ms = 10 * 60_000): boolean {
  return Date.now() - since >= ms;
}

/** "4 seconds" / "3 minutes" since `at`. */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 90) return `${s} second${s === 1 ? "" : "s"} ago`;
  const m = Math.round(s / 60);
  return `${m} minute${m === 1 ? "" : "s"} ago`;
}
