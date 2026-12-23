// Unattended combat turns (AGENTS.md READ FIRST item 5, step 7). While the hosted bot is in charge
// (no human GM online) an NPC's turn is offered to a registered turn controller (controllers.ts);
// without one, or when it declines, the turn runs down a short timer and initiative moves on.
// When every hostile NPC in the fight is defeated, the combat ends.
// With a human GM online none of this runs: they (or a turn-timer module) drive the combat.

import { MODULE_ID, SETTINGS, log, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { HOST_TOOK_CHARGE, botInChargeSince, isHostedBot } from "../host/bot";
import { cancelOffer, offerTurn, turnController } from "./controllers";
import { isHostile, sidesInContact, unperceivedHostiles } from "./entry";

let timer: ReturnType<typeof setTimeout> | null = null;

const unattended = (): boolean =>
  isHostedBot() &&
  botInChargeSince() !== null &&
  Boolean(game.settings.get(MODULE_ID, SETTINGS.combatRunUnattended));

/**
 * Whether it is still this combatant's turn in this round. Told by who is acting, never by the turn
 * number: players roll initiative while the first creature acts, which re-sorts the order and shifts
 * the number, and the fight then sat still until the table's turn timer (115 s, 2026-12-22).
 */
export function isSameTurn(combat: any, round: number, combatantId: string): boolean {
  return Boolean(combat?.started) && combat.round === round && combat.combatant?.id === combatantId;
}

/**
 * Whose turn it is, noted the moment a real turn change arrives. Not from `combatTurnChange`: on the
 * primary GM Foundry calls that only after its end-of-turn work, and by then a combatant update sent
 * just before the turn moved on may have put the old turn back (the Goblin Hexer played twice,
 * 2026-12-23).
 */
interface Acting {
  combatId: string;
  round: number;
  combatantId: string;
}
let acting: Acting | null = null;

function noteTurn(combat: any): void {
  acting =
    combat?.started && combat.combatant
      ? { combatId: combat.id, round: combat.round, combatantId: combat.combatant.id }
      : null;
}

/**
 * Whose turn it is after a turn change from `prior` to `current`: the new creature when the note still
 * names the old one, else the note as it stands (it is as new, or newer). On a client that is not the
 * primary GM, `combatTurnChange` comes before `updateCombat`: as a GM logged in mid-fight, the turn
 * was taken for a slipped one and given back (2026-12-23).
 */
export function afterChange(was: Acting | null, combat: any, prior: any, current: any) {
  const old =
    was?.combatId === combat?.id &&
    was?.round === prior?.round &&
    was?.combatantId === prior?.combatantId;
  return old && current?.combatantId
    ? { combatId: combat.id, round: current.round, combatantId: current.combatantId }
    : was;
}

/** Whether `was` still says whose turn it is in this combat: same round, still in the fight. */
export function stillActing(combat: any, was: Acting | null): boolean {
  return Boolean(
    was &&
    combat?.id === was.combatId &&
    combat.round === was.round &&
    [...(combat.turns ?? [])].some((c: any) => c.id === was.combatantId),
  );
}

/**
 * The turn number that gives the turn back to whoever was acting, or null when nothing slipped.
 * Foundry keeps the turn on the same creature when the order changes, but works that out on the
 * client that rolled: creatures joining while the players roll moved it to someone else without a
 * turn change, so nobody played that turn (113 s, 2026-12-23).
 */
export function turnToRestore(combat: any, was: Acting | null): number | null {
  if (!was || !combat?.started || combat.id !== was.combatId || combat.round !== was.round)
    return null;
  if (!combat.combatant || combat.combatant.id === was.combatantId) return null;
  const at = [...(combat.turns ?? [])].findIndex((c: any) => c.id === was.combatantId);
  return at < 0 ? null : at;
}

/** Give a slipped turn back (see `turnToRestore`). */
async function keepTurn(combatId: string): Promise<void> {
  const combat = (game as any).combats?.get(combatId);
  const turn = unattended() ? turnToRestore(combat, acting) : null;
  if (turn === null) return;
  log(
    `unattended combat: the order changed; the turn stays with ${combat.turns[turn]?.name} (it had passed to ${combat.combatant?.name})`,
  );
  // diff: false, as core does: the server may hold this very number while the clients slipped.
  await combat.update({ turn }, { turnEvents: false, diff: false });
}

let keeping: ReturnType<typeof setTimeout> | null = null;
/** A little later, once initiative rolled at the same moment has arrived. */
function keepTurnSoon(combat: any): void {
  if (!combat?.id || !unattended()) return;
  if (keeping) clearTimeout(keeping);
  keeping = setTimeout(() => {
    keeping = null;
    void keepTurn(combat.id).catch((err) => warn("unattended combat: turn not kept:", err));
  }, 300);
}

/** No undefeated hostile NPC is left in the combat (all defeated, or none remain). */
export function fightOver(combatants: any[]): boolean {
  return combatants.filter((c) => c?.isNPC && isHostile(c?.token)).every((c) => c.isDefeated);
}

/** Combatant id → the round in which a turn controller last played its turn. */
const actedRound = new Map<string, number>();
/** Combatant id → the round this client first saw it in the fight: an ambusher that has not had a
 *  turn yet is not idle. */
const joinedRound = new Map<string, number>();
/** Combats being ended right now, so two paths never end the same one twice. */
const ending = new Set<string>();

/** Full rounds without contact after which an unattended fight is called off. */
export const STALEMATE_ROUNDS = 3;
/** Combat id → the last round with contact, and everyone's hit points as last seen. */
const contact = new Map<string, { round: number; vitals: string }>();

/** Whether a fight has gone too long with nobody able to reach anybody and nobody hurt. */
export function isStalemate(lastContact: number, round: number): boolean {
  return round - lastContact >= STALEMATE_ROUNDS;
}

/**
 * Everyone's primary resource (the system's own token-bar attribute: hit points in dnd5e), as one
 * string. It changing means someone was hurt or healed, by whatever means.
 */
function vitalsOf(combat: any): string {
  const path = String((game as any).system?.primaryTokenAttribute ?? "");
  return [...(combat.combatants ?? [])]
    .map((c: any) => {
      const v = path ? foundry.utils.getProperty(c.actor?.system ?? {}, path) : null;
      return `${c.id}:${(v as any)?.value ?? v ?? ""}`;
    })
    .sort()
    .join("|");
}

/**
 * Whether this fight should be called off: for three full rounds no hostile has had a clear way to a
 * character and nobody's hit points have changed. Every NPC turn a controller plays counts as acting,
 * so `dropUnperceived` never empties such a fight; one ran its turns down across a wall, with every
 * line read aloud (user, 2026-12-22). A duel through a window goes on while it draws blood.
 */
function stalemated(combat: any): boolean {
  const scene = combat?.scene;
  if (!scene || (canvas as any)?.scene?.id !== scene.id) return false;
  const round = Number(combat.round) || 0;
  const vitals = vitalsOf(combat);
  const last = contact.get(combat.id);
  if (!last || last.vitals !== vitals || sidesInContact(scene)) {
    contact.set(combat.id, { round, vitals });
    return false;
  }
  return isStalemate(last.round, round);
}

/**
 * Whether an unperceived combatant leaves the fight: only once it has stayed unseen without acting
 * for a full round. One that acted this round or the last is lurking (it hid as a tactic), not gone.
 */
export function staysInFight(lastActed: number | undefined, round: number): boolean {
  return lastActed !== undefined && lastActed >= round - 1;
}

/**
 * Unattended, a hostile NPC that no character perceives (still hiding, or gone into the dark) and
 * that has not acted lately drops out of the combat and stays where it is on the scene; otherwise
 * a fight with a hidden goblin that never engages could never end. Needs the combat's scene on this
 * canvas.
 */
async function dropUnperceived(combat: any): Promise<void> {
  const scene = combat?.scene;
  if (!scene || (canvas as any)?.scene?.id !== scene.id) return;
  const unseen = unperceivedHostiles(scene);
  const round = Number(combat.round) || 0;
  for (const c of combat.combatants ?? []) if (!joinedRound.has(c.id)) joinedRound.set(c.id, round);
  const gone = [...(combat.combatants ?? [])].filter(
    (c: any) =>
      c.isNPC &&
      isHostile(c.token) &&
      !c.isDefeated &&
      unseen.has(c.tokenId) &&
      !staysInFight(actedRound.get(c.id) ?? joinedRound.get(c.id), round),
  );
  if (!gone.length) return;
  log(
    `unattended combat: ${gone.map((c: any) => c.name).join(", ")} unperceived; leaving the fight`,
  );
  await combat.deleteEmbeddedDocuments(
    "Combatant",
    gone.map((c: any) => c.id),
  );
}

async function endIfWon(combat: any): Promise<boolean> {
  if (!combat?.started) return false;
  if (ending.has(combat.id)) return true;
  await dropUnperceived(combat);
  const live = (game as any).combats?.get(combat.id);
  if (!live) return false;
  const won = fightOver([...(live.combatants ?? [])]);
  if (!won && !stalemated(live)) return false;
  if (ending.has(combat.id)) return true;
  ending.add(combat.id);
  try {
    log(
      won
        ? "unattended combat: every hostile is defeated; ending the combat"
        : `unattended combat: nobody could reach anybody for ${STALEMATE_ROUNDS} rounds; ending the combat`,
    );
    const text = game.i18n.localize(won ? "NOODLR.Combat.Over" : "NOODLR.Combat.Stalemate");
    await (globalThis as any).ChatMessage.create({
      content: `<p>${foundry.utils.escapeHTML(text)}</p>`,
      speaker: { alias: getAssistantName() },
      flags: { [MODULE_ID]: { combatEntry: true } },
    });
    await live.delete();
  } finally {
    ending.delete(combat.id);
  }
  return true;
}

async function onTurn(combat: any): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  cancelOffer();
  if (!stillActing(combat, acting)) noteTurn(combat);
  if (!unattended() || !combat?.started) return;
  try {
    await keepTurn(combat.id);
    if (await endIfWon(combat)) return;
    const now = (game as any).combats?.get(combat.id);
    const current = now?.combatant;
    if (!now?.started || !current?.isNPC) return;
    const { round } = now;
    const sameTurn = (c: any) => unattended() && isSameTurn(c, round, current.id);

    // A registered controller (a system's tactics module) may play the turn; otherwise, or when it
    // declines or runs out of time, the timer below runs it down.
    if (turnController()) {
      // Noted before the turn, so a creature that hides during it is not dropped while acting.
      const before = actedRound.get(current.id);
      actedRound.set(current.id, round);
      const played = await offerTurn(now, current);
      if (!played) {
        if (before === undefined) actedRound.delete(current.id);
        else actedRound.set(current.id, before);
      }
      await keepTurn(combat.id);
      const live = (game as any).combats?.get(combat.id);
      if (!sameTurn(live)) return;
      if (played) {
        if (await endIfWon(live)) return;
        const after = (game as any).combats?.get(combat.id);
        // Dropped from the fight during its own turn (it hid, say): the next combatant already holds
        // the turn, so play that one instead of advancing past it.
        if (after?.combatant?.id === current.id) await after.nextTurn();
        else if (after?.started) void onTurn(after);
        return;
      }
    }
    const seconds = Math.max(
      1,
      Number(game.settings.get(MODULE_ID, SETTINGS.combatNpcTurnSeconds)) || 6,
    );
    timer = setTimeout(() => {
      timer = null;
      const live = (game as any).combats?.get(combat.id);
      if (!sameTurn(live)) return;
      void live.nextTurn();
    }, seconds * 1000);
  } catch (err) {
    warn("unattended combat: could not advance the turn:", err);
  }
}

function onCombatantChange(combatant: any): void {
  if (!unattended()) return;
  keepTurnSoon(combatant?.parent);
  void endIfWon(combatant?.parent);
}

/** Call once at `ready`. Does nothing outside the hosted bot's browser. */
export function initCombatRunner(): void {
  if (!isHostedBot()) return;
  Hooks.on("combatStart", (combat: any) => void onTurn(combat));
  Hooks.on("deleteCombat", (combat: any) => {
    for (const c of combat?.combatants ?? []) {
      actedRound.delete(c.id);
      joinedRound.delete(c.id);
    }
    contact.delete(combat?.id);
  });
  Hooks.on("updateCombat", (combat: any, changes: any, options: any) => {
    if (("turn" in changes || "round" in changes) && options?.turnEvents !== false)
      noteTurn(combat);
  });
  Hooks.on("combatTurnChange", (combat: any, prior: any, current: any) => {
    acting = afterChange(acting, combat, prior, current);
    void onTurn(combat);
  });
  // The last human GM left mid-fight: play (or time out) the turn that is already under way.
  Hooks.on(HOST_TOOK_CHARGE, () => {
    for (const c of (game as any).combats ?? []) if (c.started) void onTurn(c);
  });
  Hooks.on("updateCombatant", onCombatantChange);
  Hooks.on("createCombatant", (c: any) => keepTurnSoon(c?.parent));
  Hooks.on("deleteCombatant", (c: any) => keepTurnSoon(c?.parent));
  // A defeat is often only a status effect (core's "dead"), not a combatant update.
  Hooks.on("createActiveEffect", (effect: any) => {
    if (!unattended()) return;
    const actor = effect?.parent;
    for (const c of (game as any).combats ?? []) {
      if ([...(c.combatants ?? [])].some((x: any) => x.actor === actor)) void endIfWon(c);
    }
  });
}
