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
  | { kind: "idle"; minutes: number; players: string[] }
  | {
      kind: "chat";
      userId: string;
      userName: string;
      messageId: string;
      speaker: string;
      style: "in character" | "out of character" | "emote" | "roll";
      text: string;
    };

export type TableEventKind = TableEvent["kind"];

/** How long the same thing stays quiet after it was narrated once. */
export const COOLDOWN_MS: Record<TableEventKind, number> = {
  arrival: 30 * 60_000,
  region: 10 * 60_000,
  door: 10 * 60_000,
  idle: 0,
  chat: 0,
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
    case "chat":
      return `chat:${e.messageId}`;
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
    case "chat": {
      const who = e.speaker === e.userName ? e.speaker : `${e.speaker} (${e.userName})`;
      return e.style === "roll" ? `${who} rolled ${e.text}` : `${who}, ${e.style}: "${e.text}"`;
    }
  }
}

/**
 * A player's chat message as the unattended GM hears it, or null when it is not table talk for the
 * GM: a Gamemaster's line, noodlr's own cards, a whisper between players, another module's card, or
 * a line in a language the table does not share (`commonTongue` false). A player's roll counts: it
 * answers a check the GM asked for. `styles` is Foundry's CHAT_MESSAGE_STYLES.
 */
export function chatLineOf(
  message: any,
  styles: { IC: number; OOC: number; EMOTE: number },
  commonTongue: boolean,
): { style: Extract<TableEvent, { kind: "chat" }>["style"]; text: string } | null {
  const author = message?.author;
  if (!author || author.isGM || message.flags?.noodlr) return null;
  const toGm = (message.whisper ?? []).length > 0;
  if (message.isRoll) {
    const roll = message.rolls?.[0];
    if (!roll || !Number.isFinite(Number(roll.total))) return null;
    // Only checks answer a GM: a saving throw, attack or damage roll belongs to whatever asked for
    // it (a trap, a spell, an automation module), which resolves it. dnd5e 6 records the kind as the
    // message's own type ("check", "save", "attack", …); older messages carried it in a flag.
    const typed = typeof message.type === "string" && message.type !== "base" ? message.type : null;
    const kind = message.flags?.dnd5e?.roll?.type ?? typed;
    if (kind && !["skill", "check", "ability", "tool"].includes(String(kind))) return null;
    const what = plain(message.flavor) || String(roll.formula ?? "dice");
    return { style: "roll", text: clip(`${what}: ${roll.total}`, 300) };
  }
  if (toGm || !commonTongue) return null;
  const style =
    message.style === styles.IC
      ? "in character"
      : message.style === styles.EMOTE
        ? "emote"
        : message.style === styles.OOC
          ? "out of character"
          : null;
  const text = clip(plain(message.content), 500);
  return style && text ? { style, text } : null;
}

function plain(html: unknown): string {
  return String(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clip(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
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
