// Unattended combat turns (AGENTS.md READ FIRST item 5, step 7). While the hosted bot is in charge
// (no human GM online) an NPC's turn is offered to a registered turn controller (controllers.ts);
// without one, or when it declines, the turn runs down a short timer and initiative moves on.
// When every hostile NPC in the fight is defeated, the combat ends.
// With a human GM online none of this runs: they (or a turn-timer module) drive the combat.

import { MODULE_ID, SETTINGS, log, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { HOST_TOOK_CHARGE, botInChargeSince, isHostedBot } from "../host/bot";
import { cancelOffer, offerTurn, turnController } from "./controllers";
import { isHostile, unperceivedHostiles } from "./entry";

let timer: ReturnType<typeof setTimeout> | null = null;

const unattended = (): boolean =>
  isHostedBot() &&
  botInChargeSince() !== null &&
  Boolean(game.settings.get(MODULE_ID, SETTINGS.combatRunUnattended));

/** No undefeated hostile NPC is left in the combat (all defeated, or none remain). */
export function fightOver(combatants: any[]): boolean {
  return combatants.filter((c) => c?.isNPC && isHostile(c?.token)).every((c) => c.isDefeated);
}

/**
 * Unattended, a hostile NPC can only act by being there to fight: one that no character perceives
 * (still hiding, or gone into the dark) drops out of the combat and stays where it is on the scene.
 * Otherwise a fight with a hidden goblin could never end. Needs the combat's scene on this canvas.
 */
async function dropUnperceived(combat: any): Promise<void> {
  const scene = combat?.scene;
  if (!scene || (canvas as any)?.scene?.id !== scene.id) return;
  const unseen = unperceivedHostiles(scene);
  const gone = [...(combat.combatants ?? [])].filter(
    (c: any) => c.isNPC && isHostile(c.token) && !c.isDefeated && unseen.has(c.tokenId),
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
  await dropUnperceived(combat);
  const live = (game as any).combats?.get(combat.id);
  if (!live || !fightOver([...(live.combatants ?? [])])) return false;
  log("unattended combat: every hostile is defeated; ending the combat");
  await (globalThis as any).ChatMessage.create({
    content: `<p>${foundry.utils.escapeHTML(game.i18n.localize("NOODLR.Combat.Over"))}</p>`,
    speaker: { alias: getAssistantName() },
    flags: { [MODULE_ID]: { combatEntry: true } },
  });
  await live.delete();
  return true;
}

async function onTurn(combat: any): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  cancelOffer();
  if (!unattended() || !combat?.started) return;
  try {
    if (await endIfWon(combat)) return;
    const now = (game as any).combats?.get(combat.id);
    const current = now?.combatant;
    if (!now?.started || !current?.isNPC) return;
    const { round, turn } = now;
    const sameTurn = (c: any) => unattended() && c?.started && c.round === round && c.turn === turn;

    // A registered controller (a system's tactics module) may play the turn; otherwise, or when it
    // declines or runs out of time, the timer below runs it down.
    if (turnController()) {
      const played = await offerTurn(now, current);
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
  if (unattended()) void endIfWon(combatant?.parent);
}

/** Call once at `ready`. Does nothing outside the hosted bot's browser. */
export function initCombatRunner(): void {
  if (!isHostedBot()) return;
  Hooks.on("combatStart", (combat: any) => void onTurn(combat));
  Hooks.on("combatTurnChange", (combat: any) => void onTurn(combat));
  // The last human GM left mid-fight: play (or time out) the turn that is already under way.
  Hooks.on(HOST_TOOK_CHARGE, () => {
    for (const c of (game as any).combats ?? []) if (c.started) void onTurn(c);
  });
  Hooks.on("updateCombatant", onCombatantChange);
  // A defeat is often only a status effect (core's "dead"), not a combatant update.
  Hooks.on("createActiveEffect", (effect: any) => {
    if (!unattended()) return;
    const actor = effect?.parent;
    for (const c of (game as any).combats ?? []) {
      if ([...(c.combatants ?? [])].some((x: any) => x.actor === actor)) void endIfWon(c);
    }
  });
}
