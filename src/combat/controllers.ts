// Who plays an NPC's turn while the hosted bot runs a combat unattended. By default nobody: the turn
// timer runs down (runner.ts). A companion module (a game system's tactics, e.g. noodlr-tools-dnd5e)
// may register one controller; it is offered each NPC turn and may decline it. noodlr itself knows
// nothing about actions, attacks or the sheet.

import { log, warn } from "../constants";

export interface TurnContext {
  /** Aborted when the turn's deadline passes or the turn moves on without the controller. */
  signal: AbortSignal;
  /** Milliseconds the controller has before noodlr advances initiative itself. */
  deadlineMs: number;
}

/** How a fight came about: the sides met, a character struck from ambush, or a peaceful creature was attacked. */
export interface FightCause {
  kind: "met" | "ambush" | "turned";
  /** The attacker's token id (ambush, turned). */
  attackerId?: string;
}

export interface TurnController {
  /** Shown in logs. */
  id: string;
  /**
   * Play `combatant`'s turn in `combat`. Resolve true once the turn is played (noodlr then moves
   * initiative on), or false to decline it (the turn timer runs instead). Never call nextTurn.
   */
  takeTurn(combat: any, combatant: any, ctx: TurnContext): Promise<boolean>;
  /**
   * As a fight starts, before anyone rolls initiative: mark whoever the game system wants marked (the
   * surprised, say). May resolve to a function that takes the marks off again once the dice are rolled.
   */
  beforeInitiative?(
    combat: any,
    tokens: any[],
    cause: FightCause,
  ): Promise<(() => Promise<void>) | void>;
}

/**
 * How long a controller may take over one turn: the table's own turn limit (Hurry Up!, 120 s).
 * Midi QoL's reaction prompts alone can take several 6 s waits per attack.
 */
export const TURN_DEADLINE_MS = 120_000;

let controller: TurnController | null = null;
let inFlight: AbortController | null = null;

/** The turn moved on (or the combat ended): tell a controller still playing it to stop. */
export function cancelOffer(): void {
  inFlight?.abort();
  inFlight = null;
}

/** Register the turn controller. Only one at a time: a second is refused while the first stands. */
export function registerTurnController(c: TurnController): boolean {
  if (!c || typeof c.takeTurn !== "function" || !c.id) {
    warn("a turn controller needs an id and a takeTurn function");
    return false;
  }
  if (controller && controller.id !== c.id) {
    warn(`turn controller "${c.id}" refused: "${controller.id}" is already registered`);
    return false;
  }
  controller = c;
  log(`NPC turns are offered to "${c.id}"`);
  return true;
}

export function turnController(): TurnController | null {
  return controller;
}

/** The longest a fight waits for `beforeInitiative`. */
const BEFORE_MS = 10_000;

/** Let the controller mark the combatants before initiative. Never throws; returns what to do after. */
export async function beforeInitiative(
  combat: any,
  tokens: any[],
  cause: FightCause,
  waitMs = BEFORE_MS,
): Promise<() => Promise<void>> {
  const nothing = async () => undefined;
  const c = controller;
  if (!c?.beforeInitiative) return nothing;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let late = false;
  const clear = async (undo: unknown) => {
    try {
      if (typeof undo === "function") await undo();
    } catch (err) {
      warn(`turn controller "${c.id}": after initiative:`, err);
    }
  };
  try {
    const work = Promise.resolve(c.beforeInitiative(combat, tokens, cause));
    // Too slow for this fight: whatever it marks in the end is taken off at once.
    work.then((undo) => (late ? clear(undo) : undefined)).catch(() => undefined);
    const undo = await Promise.race([
      work,
      new Promise<void>((r) => {
        timer = setTimeout(() => {
          late = true;
          warn(`turn controller "${c.id}" was too slow before initiative; rolling without it`);
          r();
        }, waitMs);
      }),
    ]);
    return () => clear(undo);
  } catch (err) {
    warn(`turn controller "${c.id}" failed before initiative:`, err);
    return nothing;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Offer one turn to the controller. Resolves true when it played the turn within the deadline;
 * false when there is none, it declined, threw, or ran out of time (it is told through `signal`).
 */
export async function offerTurn(
  combat: any,
  combatant: any,
  deadlineMs = TURN_DEADLINE_MS,
): Promise<boolean> {
  const c = controller;
  if (!c) return false;
  cancelOffer();
  const abort = new AbortController();
  inFlight = abort;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      warn(`turn controller "${c.id}" took longer than ${deadlineMs / 1000} s; moving on`);
      abort.abort();
    }, deadlineMs);
    abort.signal.addEventListener("abort", () => resolve(false), { once: true });
  });
  try {
    const played = c.takeTurn(combat, combatant, { signal: abort.signal, deadlineMs });
    return Boolean(await Promise.race([played, late]));
  } catch (err) {
    warn(`turn controller "${c.id}" failed on ${combatant?.name ?? "a turn"}:`, err);
    return false;
  } finally {
    clearTimeout(timer);
    if (!abort.signal.aborted) abort.abort();
    if (inFlight === abort) inFlight = null;
  }
}
