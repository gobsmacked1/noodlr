// What the unattended GM reacts to, as plain data, plus its two brakes: an hourly cap on model calls
// and a cooldown per event. Nothing here touches Foundry, so all of it is testable.

export type TableEvent =
  | { kind: "arrival"; userId: string; userName: string; characters: string[] }
  | {
      kind: "region";
      userId: string;
      userName: string;
      token: string;
      regionId: string;
      regionName: string;
      sceneName: string;
      note: string;
    }
  | {
      kind: "door";
      userId: string;
      userName: string;
      token: string;
      wallId: string;
      sceneName: string;
    }
  | { kind: "idle"; minutes: number; players: string[] };

export type TableEventKind = TableEvent["kind"];

/** How long the same thing stays quiet after it was narrated once. */
export const COOLDOWN_MS: Record<TableEventKind, number> = {
  arrival: 30 * 60_000,
  region: 10 * 60_000,
  door: 10 * 60_000,
  idle: 0,
};

/** What makes two events "the same thing" for the cooldown and for de-duplication. */
export function eventKey(e: TableEvent): string {
  switch (e.kind) {
    case "arrival":
      return `arrival:${e.userId}`;
    case "region":
      return `region:${e.regionId}:${e.token}`;
    case "door":
      return `door:${e.wallId}`;
    case "idle":
      return "idle";
  }
}

/** One line per event for the model: what happened, in the table's words. */
export function describeEvent(e: TableEvent): string {
  switch (e.kind) {
    case "arrival":
      return e.characters.length
        ? `${e.userName} has joined the game, playing ${e.characters.join(" and ")}.`
        : `${e.userName} has joined the game.`;
    case "region":
      return (
        `${e.token} (${e.userName}) entered "${e.regionName}" on ${e.sceneName}.` +
        (e.note ? `\nThe Gamemaster's note for this place (private prep):\n${e.note}` : "")
      );
    case "door":
      return `${e.token} (${e.userName}) opened a door on ${e.sceneName}.`;
    case "idle":
      return (
        `The table has been quiet for ${e.minutes} minutes.` +
        (e.players.length ? ` Present: ${e.players.join(", ")}.` : "")
      );
  }
}

/** The whole batch as the model's turn, duplicates dropped (the latest of each kept). */
export function describeEvents(events: TableEvent[]): string {
  const latest = new Map<string, TableEvent>();
  for (const e of events) latest.set(eventKey(e), e);
  return [...latest.values()].map((e) => `- ${describeEvent(e)}`).join("\n");
}

/** At most `max` takes in any rolling hour. */
export class HourlyCap {
  #times: number[] = [];
  constructor(
    private readonly max: () => number,
    private readonly now: () => number = Date.now,
  ) {}

  take(): boolean {
    const t = this.now();
    this.#times = this.#times.filter((x) => t - x < 3_600_000);
    if (this.#times.length >= this.max()) return false;
    this.#times.push(t);
    return true;
  }

  get used(): number {
    const t = this.now();
    return this.#times.filter((x) => t - x < 3_600_000).length;
  }
}

/** True the first time a key is seen and again once its cooldown has passed (and re-arms it). */
export class Cooldowns {
  #until = new Map<string, number>();
  constructor(private readonly now: () => number = Date.now) {}

  ready(key: string, ms: number): boolean {
    const t = this.now();
    if ((this.#until.get(key) ?? 0) > t) return false;
    this.#until.set(key, t + ms);
    return true;
  }
}
