// A player character's attack as a combat trigger (AGENTS.md READ FIRST item 5, step 7; rules by
// the user 2026-12-13). Detect and enhance: only while Midi QoL is active, from its
// `midi-qol.RollComplete` workflow, which runs on the attacker's own client and is relayed here.
//
// - A deliberate single-target attack (one target, no area template, an attack activity) on a
//   friendly or neutral NPC turns it hostile, and it fights: combat starts. Area effects that catch
//   a non-hostile (friendly fire) never do this.
// - Any attack on a hostile NPC outside combat (an ambush) starts combat too.
// - Whoever takes a hand in a fight from outside its area (zone.ts) is in it from then on: an attack
//   by or on them, or a spell on someone who is fighting, rolls their initiative at once.
//
// The primary GM re-checks everything a relay claims: the sender must own the attacking character,
// and only NPCs on that scene count. Fleeing and yielding come later, with the flee / surrender /
// mercy layer.

import { MODULE_ID, SETTINGS, SOCKET, debug } from "../constants";
import { isPrimaryGM } from "../util/gm";
import type { UndoOp } from "../verbs/types";
import { combatOn, isCharacter, isHostile, joinFight, startCombatAround } from "./entry";
import { zoneOf } from "./zone";

export const COMBAT_ATTACK = "combat-attack" as const;

const ID = /^[A-Za-z0-9]{16}$/;
const MAX_TARGETS = 20;

export interface AttackReport {
  type: typeof COMBAT_ATTACK;
  sceneId: string;
  attackerId: string;
  targetIds: string[];
  /** One target, no template, an attack activity: a deliberate strike, not friendly fire. */
  single: boolean;
}

/** Read a Midi workflow into a report, or null when it has no creature acting on another. Pure. */
export function attackReport(workflow: any): AttackReport | null {
  const attacker = workflow?.token?.document ?? workflow?.token;
  if (!attacker?.parent?.id || !attacker.actor) return null;
  const targets = [...(workflow?.targets ?? [])].map((t: any) => t?.document ?? t).filter(Boolean);
  if (!targets.length) return null;
  const single =
    targets.length === 1 && !workflow?.templateUuid && workflow?.activity?.type === "attack";
  return {
    type: COMBAT_ATTACK,
    sceneId: String(attacker.parent.id),
    attackerId: String(attacker.id),
    targetIds: targets.map((t: any) => String(t.id)).slice(0, MAX_TARGETS),
    single,
  };
}

/**
 * Who a use of something brings into the fight, among those not in it: its user, when it touches
 * someone who is fighting or an opponent; and an opponent it was used on. Pure.
 */
export function drawnIn(attacker: any, targets: any[], inFight: (t: any) => boolean): any[] {
  // A hostile's blow at any creature that is not hostile counts, not only at a character: a goblin
  // struck down a Kobold, then went for a Knight, and neither ever had a turn (2026-12-31).
  const opposed = (t: any) =>
    isCharacter(attacker) !== isCharacter(t)
      ? isHostile(isCharacter(attacker) ? t : attacker)
      : !isCharacter(attacker) && isHostile(attacker) !== isHostile(t);
  const out: any[] = [];
  if (!inFight(attacker) && targets.some((t) => t.id !== attacker.id && (inFight(t) || opposed(t))))
    out.push(attacker);
  for (const t of targets) if (!inFight(t) && opposed(t)) out.push(t);
  return out;
}

/** Primary GM: act on a report from `sender` (the socket's authenticated user). */
export async function handleAttackReport(data: unknown, sender: any): Promise<void> {
  if (!isPrimaryGM() || !sender) return;
  const d = data as Partial<AttackReport>;
  const scene = (game as any).scenes?.get(String(d?.sceneId ?? ""));
  const attacker = ID.test(String(d?.attackerId)) ? scene?.tokens?.get(d!.attackerId) : null;
  if (!attacker?.actor?.testUserPermission?.(sender, "OWNER")) return;
  const touched = (Array.isArray(d?.targetIds) ? d!.targetIds : [])
    .filter((id) => ID.test(String(id)))
    .slice(0, MAX_TARGETS)
    .map((id) => scene.tokens.get(id))
    .filter(Boolean);
  const join = async (): Promise<void> => {
    const combat = combatOn(scene);
    if (!combat?.started || !zoneOf(combat)) return;
    if (!game.settings.get(MODULE_ID, SETTINGS.combatAutoStart)) return;
    const fighting = new Set([...(combat.combatants ?? [])].map((c: any) => c.tokenId));
    await joinFight(
      combat,
      drawnIn(attacker, touched, (t) => fighting.has(t.id)),
    );
  };
  // A creature's own attack starts nothing by itself (its GM or the fight's turns decide).
  const targets = isCharacter(attacker) ? touched.filter((t: any) => !isCharacter(t)) : [];
  if (!targets.length) return join();

  const started = Boolean(combatOn(scene));
  const C = (globalThis as any).CONST;
  if (
    d?.single &&
    !isHostile(targets[0]) &&
    game.settings.get(MODULE_ID, SETTINGS.combatHostileOnAttack)
  ) {
    const target = targets[0];
    const undo: UndoOp[] = [
      { op: "update", uuid: target.uuid, data: { disposition: target.disposition } },
    ];
    await target.update({ disposition: C.TOKEN_DISPOSITIONS.HOSTILE });
    debug("combat entry: turned hostile after an attack", { target: target.name });
    if (!started && game.settings.get(MODULE_ID, SETTINGS.combatAutoStart)) {
      const reason = game.i18n.format("NOODLR.Combat.TurnsHostile", {
        npc: target.name,
        pc: attacker.name,
      });
      await startCombatAround(scene, [attacker, target], reason, undo, {
        kind: "turned",
        attackerId: attacker.id,
      });
    }
    return join();
  }
  const hostiles = targets.filter(isHostile);
  if (!started && hostiles.length && game.settings.get(MODULE_ID, SETTINGS.combatAutoStart)) {
    const reason = game.i18n.format("NOODLR.Combat.Ambush", { pc: attacker.name });
    await startCombatAround(scene, [attacker, ...hostiles], reason, [], {
      kind: "ambush",
      attackerId: attacker.id,
    });
    return;
  }
  await join();
}

/** Call once at `ready`, on every client: relays this client's characters' attacks. */
export function initAttackRelay(): void {
  if (!game.modules.get("midi-qol")?.active) return;
  Hooks.on("midi-qol.RollComplete", (workflow: any) => {
    const report = attackReport(workflow);
    if (!report) return;
    const attacker = workflow?.token?.document ?? workflow?.token;
    if (!attacker?.isOwner) return;
    if (isPrimaryGM()) void handleAttackReport(report, game.user);
    else game.socket?.emit(SOCKET, report);
  });
}
