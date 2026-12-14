// How combat starts (AGENTS.md READ FIRST item 5, step 7; rules decided by the user 2026-12-13).
//
// A *hostile* NPC that newly perceives a player character starts combat and rolls the NPCs'
// initiative. Characters who notice an unaware hostile start nothing; the party's own actions decide
// (an attack, see attack-relay.ts). Runs on the primary GM's client, human or the hosted bot, and
// only on the scene that client's canvas shows, because line of sight needs the scene's walls.
//
// "Perceives" is deliberately simple, since the perception modules share no common verdict: line of
// sight through walls, within the NPC's sight range when it has one, and the character carries no
// hiding or invisibility status. Lighting is not considered. A hiding character is never found this
// way; only its own actions or a human GM reveal it, which keeps stealthy crawls possible.
//
// Combat starts on a *transition*: a hostile newly gaining sight of a character. Whoever is already
// in view when a scene loads or a fight ends is the baseline, so a finished fight does not restart
// itself.

import { MODULE_ID, SETTINGS, debug, log, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { isPrimaryGM } from "../util/gm";
import { writeLedger } from "../verbs/ledger";
import type { UndoOp } from "../verbs/types";

/** Hostiles this many grid squares from the trigger join the fight (60 feet on a 5-foot grid). */
const JOIN_SQUARES = 12;
const SETTLE_MS = 500;

const C = () => (globalThis as any).CONST;
const setting = (key: string): unknown => game.settings.get(MODULE_ID, key);

export const isHostile = (t: any): boolean => t?.disposition === C()?.TOKEN_DISPOSITIONS?.HOSTILE;
export const isCharacter = (t: any): boolean => Boolean(t?.actor?.hasPlayerOwner);

/** The status ids that hide a creature from sight, read from the running system and core. */
function concealment(): Set<string> {
  const ids = new Set<string>();
  const cfg = (globalThis as any).CONFIG;
  const inv = cfg?.specialStatusEffects?.INVISIBLE;
  if (inv) ids.add(String(inv));
  for (const s of cfg?.statusEffects ?? []) {
    if (/^(hid|invis)/i.test(String(s?.id ?? ""))) ids.add(String(s.id));
  }
  return ids;
}

function concealed(t: any, ids: Set<string>): boolean {
  const statuses: Set<string> | undefined = t?.actor?.statuses;
  return Boolean(statuses && [...ids].some((id) => statuses.has(id)));
}

function centre(t: any): { x: number; y: number; elevation: number } {
  const c = t?.object?.center;
  const size = Number(t?.parent?.grid?.size) || 100;
  return {
    x: c?.x ?? Number(t.x) + (Number(t.width) * size) / 2,
    y: c?.y ?? Number(t.y) + (Number(t.height) * size) / 2,
    elevation: Number(t.elevation) || 0,
  };
}

function distance(a: any, b: any): number {
  try {
    return Number((canvas as any).grid.measurePath([centre(a), centre(b)]).distance);
  } catch {
    return Infinity;
  }
}

/** Does this hostile NPC perceive this character? See the header for what "perceive" means here. */
function perceives(npc: any, pc: any, hiding: Set<string>): boolean {
  if (concealed(pc, hiding)) return false;
  const range = npc?.sight?.enabled ? Number(npc.sight.range) || 0 : 0;
  if (range > 0 && distance(npc, pc) > range) return false;
  const backend = (globalThis as any).CONFIG?.Canvas?.polygonBackends?.sight;
  if (!backend?.testCollision) return false;
  return !backend.testCollision(centre(npc), centre(pc), { type: "sight", mode: "any" });
}

/** Every (hostile NPC, character) pair on the scene where the NPC perceives the character. */
export function sightings(scene: any): { npc: any; pc: any }[] {
  const tokens = [...(scene?.tokens ?? [])].filter((t: any) => !t.hidden && t.actor);
  const npcs = tokens.filter(
    (t) => isHostile(t) && !isCharacter(t) && !t.actor?.statuses?.has(deadId()),
  );
  const pcs = tokens.filter(isCharacter);
  const hiding = concealment();
  const out: { npc: any; pc: any }[] = [];
  for (const npc of npcs)
    for (const pc of pcs) if (perceives(npc, pc, hiding)) out.push({ npc, pc });
  return out;
}

const deadId = (): string =>
  String((globalThis as any).CONFIG?.specialStatusEffects?.DEFEATED ?? "dead");
const pairKey = (p: { npc: any; pc: any }): string => `${p.npc.id}:${p.pc.id}`;

const combatOn = (scene: any): any =>
  [...((game as any).combats ?? [])].find((c: any) => c.scene?.id === scene?.id);

/**
 * Start combat on `scene` around `triggers`: they and the hostile NPCs within JOIN_SQUARES of them,
 * plus every character on the scene that is not hidden by the GM. Rolls only the NPCs' initiative;
 * players roll their own. Recorded in the action ledger: Undo deletes the combat (and reverts
 * `extraUndo`, such as a disposition flip).
 */
export async function startCombatAround(
  scene: any,
  triggers: any[],
  reason: string,
  extraUndo: UndoOp[] = [],
): Promise<void> {
  if (!scene || !game.user?.isGM || combatOn(scene)) return;
  const reach = JOIN_SQUARES * (Number(scene.grid?.distance) || 5);
  const tokens = [...(scene.tokens ?? [])].filter((t: any) => !t.hidden && t.actor);
  const hostiles = tokens.filter(
    (t) =>
      isHostile(t) &&
      !isCharacter(t) &&
      (triggers.some((x) => x.id === t.id) || triggers.some((x) => distance(x, t) <= reach)),
  );
  const pcs = tokens.filter(isCharacter);
  if (!hostiles.length || !pcs.length) return;

  try {
    const Combat = (globalThis as any).CONFIG.Combat.documentClass;
    const Token = (globalThis as any).CONFIG.Token.documentClass;
    const combat = await Combat.create({ scene: scene.id, active: true });
    await Token.createCombatants([...hostiles, ...pcs], { combat });
    await combat.rollNPC();
    await combat.startCombat();
    const summary = `${reason} Combat started: ${hostiles.map((t) => t.name).join(", ")} against ${pcs.map((t) => t.name).join(", ")}.`;
    log(summary);
    await writeLedger(
      {
        verb: "start_combat",
        args: { reason },
        by: { id: String(game.user.id), name: String(game.user.name) },
        audience: "gm",
        source: "combat-entry",
        summary,
      },
      [...extraUndo, { op: "delete", uuid: combat.uuid }],
    );
    await (globalThis as any).ChatMessage.create({
      content: `<p>${foundry.utils.escapeHTML(`${reason} ${game.i18n.localize("NOODLR.Combat.RollInitiative")}`)}</p>`,
      speaker: { alias: getAssistantName() },
      flags: { [MODULE_ID]: { combatEntry: true } },
    });
  } catch (err) {
    warn("combat entry: could not start combat:", err);
  }
}

// --- the perception watcher ----------------------------------------------------------------

/** Pairs already in view, per scene: the baseline a new sighting is measured against. */
const seen = new Map<string, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;

function viewedScene(): any {
  return (canvas as any)?.scene ?? null;
}

function rebaseline(): void {
  const scene = viewedScene();
  if (scene) seen.set(scene.id, new Set(sightings(scene).map(pairKey)));
}

async function check(): Promise<void> {
  timer = null;
  const scene = viewedScene();
  if (!scene || !isPrimaryGM() || !setting(SETTINGS.combatAutoStart)) return;
  const now = sightings(scene);
  const before = seen.get(scene.id) ?? new Set<string>();
  seen.set(scene.id, new Set(now.map(pairKey)));
  if ((game as any).paused || combatOn(scene)) return;
  const fresh = now.filter((p) => !before.has(pairKey(p)));
  if (!fresh.length) return;
  debug("combat entry: new sightings", { pairs: fresh.map(pairKey) });
  const first = fresh[0];
  const reason = game.i18n.format("NOODLR.Combat.Spotted", {
    npc: first.npc.name,
    pc: first.pc.name,
  });
  await startCombatAround(
    scene,
    fresh.map((p) => p.npc),
    reason,
  );
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void check(), SETTLE_MS);
}

/** Call once at `ready`. Watches on every GM client; acts only on the primary GM's. */
export function initCombatEntry(): void {
  if (!game.user?.isGM) return;
  Hooks.on("canvasReady", rebaseline);
  Hooks.on("deleteCombat", rebaseline);
  Hooks.on("updateToken", (_t: any, changes: any) => {
    if (
      ["x", "y", "elevation", "hidden", "disposition", "level"].some((k) => k in (changes ?? {}))
    ) {
      schedule();
    }
  });
  Hooks.on("createToken", schedule);
  Hooks.on("createActiveEffect", schedule);
  Hooks.on("deleteActiveEffect", schedule);
  if ((canvas as any)?.ready) rebaseline();
}
