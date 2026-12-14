// A player character's attack as a combat trigger (AGENTS.md READ FIRST item 5, step 7; rules by
// the user 2026-12-13). Detect and enhance: only while Midi QoL is active, from its
// `midi-qol.RollComplete` workflow, which runs on the attacker's own client and is relayed here.
//
// - A deliberate single-target attack (one target, no area template, an attack activity) on a
//   friendly or neutral NPC turns it hostile, and it fights: combat starts. Area effects that catch
//   a non-hostile (friendly fire) never do this.
// - Any attack on a hostile NPC outside combat (an ambush) starts combat too.
//
// The primary GM re-checks everything a relay claims: the sender must own the attacking character,
// and only NPCs on that scene count. Fleeing and yielding come later, with the flee / surrender /
// mercy layer.

import { MODULE_ID, SETTINGS, SOCKET, debug } from "../constants";
import { isPrimaryGM } from "../util/gm";
import type { UndoOp } from "../verbs/types";
import { isCharacter, isHostile, startCombatAround } from "./entry";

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

/** Read a Midi workflow into a report, or null when it is not a character's attack. Pure. */
export function attackReport(workflow: any): AttackReport | null {
  const attacker = workflow?.token?.document ?? workflow?.token;
  if (!attacker?.parent?.id || !isCharacter(attacker)) return null;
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

/** Primary GM: act on a report from `sender` (the socket's authenticated user). */
export async function handleAttackReport(data: unknown, sender: any): Promise<void> {
  if (!isPrimaryGM() || !sender) return;
  const d = data as Partial<AttackReport>;
  const scene = (game as any).scenes?.get(String(d?.sceneId ?? ""));
  const attacker = ID.test(String(d?.attackerId)) ? scene?.tokens?.get(d!.attackerId) : null;
  if (!attacker || !isCharacter(attacker)) return;
  if (!attacker.actor?.testUserPermission?.(sender, "OWNER")) return;
  const targets = (Array.isArray(d?.targetIds) ? d!.targetIds : [])
    .filter((id) => ID.test(String(id)))
    .slice(0, MAX_TARGETS)
    .map((id) => scene.tokens.get(id))
    .filter((t: any) => t && !isCharacter(t));
  if (!targets.length) return;

  const started = [...((game as any).combats ?? [])].some((c: any) => c.scene?.id === scene.id);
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
      await startCombatAround(scene, [target], reason, undo);
    }
    return;
  }
  const hostiles = targets.filter(isHostile);
  if (!started && hostiles.length && game.settings.get(MODULE_ID, SETTINGS.combatAutoStart)) {
    const reason = game.i18n.format("NOODLR.Combat.Ambush", { pc: attacker.name });
    await startCombatAround(scene, hostiles, reason);
  }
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
