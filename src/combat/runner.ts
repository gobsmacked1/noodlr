// Unattended combat turns (AGENTS.md READ FIRST item 5, step 7). Until NPC turns can be played,
// while the hosted bot is in charge (no human GM online) a hostile NPC's turn runs down a short
// timer and initiative moves on; when every hostile NPC in the fight is defeated, the combat ends.
// With a human GM online none of this runs: they (or a turn-timer module) drive the combat.

import { MODULE_ID, SETTINGS, log, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { botInChargeSince, isHostedBot } from "../host/bot";
import { isHostile } from "./entry";

let timer: ReturnType<typeof setTimeout> | null = null;

const unattended = (): boolean =>
  isHostedBot() &&
  botInChargeSince() !== null &&
  Boolean(game.settings.get(MODULE_ID, SETTINGS.combatRunUnattended));

/** Every hostile NPC in the combat is defeated (and there was at least one). */
export function hostilesDefeated(combatants: any[]): boolean {
  const hostiles = combatants.filter((c) => c?.isNPC && isHostile(c?.token));
  return hostiles.length > 0 && hostiles.every((c) => c.isDefeated);
}

async function endIfWon(combat: any): Promise<boolean> {
  if (!combat?.started || !hostilesDefeated([...(combat.combatants ?? [])])) return false;
  log("unattended combat: every hostile is defeated; ending the combat");
  await (globalThis as any).ChatMessage.create({
    content: `<p>${foundry.utils.escapeHTML(game.i18n.localize("NOODLR.Combat.Over"))}</p>`,
    speaker: { alias: getAssistantName() },
    flags: { [MODULE_ID]: { combatEntry: true } },
  });
  await combat.delete();
  return true;
}

async function onTurn(combat: any): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!unattended() || !combat?.started) return;
  try {
    if (await endIfWon(combat)) return;
    const current = combat.combatant;
    if (!current?.isNPC) return;
    const { round, turn } = combat;
    const seconds = Math.max(
      1,
      Number(game.settings.get(MODULE_ID, SETTINGS.combatNpcTurnSeconds)) || 6,
    );
    timer = setTimeout(() => {
      timer = null;
      const live = (game as any).combats?.get(combat.id);
      if (!unattended() || !live?.started || live.round !== round || live.turn !== turn) return;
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
