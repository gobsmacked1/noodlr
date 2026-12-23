// How combat starts (AGENTS.md READ FIRST item 5, step 7; rules decided by the user 2026-12-13).
//
// A *hostile* NPC that newly perceives a player character starts combat and rolls the NPCs'
// initiative. Characters who notice an unaware hostile start nothing; the party's own actions decide
// (an attack, see attack-relay.ts). Runs on the primary GM's client, human or the hosted bot, and
// only on the scene that client's canvas shows: perception needs the scene's walls and lighting.
//
// "Perceives" is Foundry's own detection pipeline run from the viewer's point of view: a vision
// source built the way core builds a token's (never added to the canvas, so the GM's own view is
// untouched) and the viewer's detection modes tested against the target, as core does for the
// current user. That honours walls, levels, lighting and darkness, sight range, the system's senses
// (Vision 5e adds dnd5e's) and stealth (Stealthy wraps each mode's `_canDetect`). A viewer whose
// token has no vision gets ordinary eyesight: it sees what is lit, within line of sight.
//
// Combat starts on a *transition*: a hostile newly perceiving a character. Whoever is already
// perceived when a scene loads or a fight ends is the baseline, so a finished fight does not
// restart itself.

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

/** Ordinary eyesight, for a viewer whose token has no vision: what is lit, in line of sight. */
export const ORDINARY_EYES = {
  lightPerception: { id: "lightPerception", enabled: true, range: null },
  basicSight: { id: "basicSight", enabled: true, range: 0 },
};

/** The detection modes a viewer perceives with: its own when its token has vision. */
export function perceptionModes(hasSight: boolean, own: Record<string, any> | undefined) {
  return hasSight && own && Object.keys(own).length ? own : ORDINARY_EYES;
}

/** Core's basic modes first, as `CanvasVisibility#testVisibility` orders them. */
const MODE_ORDER = (id: string): number =>
  id === "basicSight" ? 0 : id === "lightPerception" ? 1 : 2;

function visionSource(viewer: any): any {
  const cfg = (globalThis as any).CONFIG;
  const hasSight = Boolean(viewer.hasSight);
  const source = new cfg.Canvas.visionSourceClass({
    sourceId: `${viewer.sourceId}.noodlr`,
    object: viewer,
  });
  const blinded = viewer._getVisionBlindedStates?.() ?? {};
  for (const k of Object.keys(blinded)) source.blinded[k] = blinded[k];
  const data = viewer._getVisionSourceData();
  source.initialize(
    hasSight
      ? data
      : {
          ...data,
          radius: 0,
          lightRadius: (canvas as any).dimensions.maxR,
          visionMode: "basic",
          angle: 360,
        },
  );
  return source;
}

/**
 * Does `viewer` perceive `target` (both Token placeables on the canvas's scene)? Foundry's own
 * answer from the viewer's point of view; false when it cannot be asked.
 */
export function detects(viewer: any, target: any, sources?: Map<string, any>): boolean {
  try {
    const cfg = (globalThis as any).CONFIG;
    let source = sources?.get(viewer.id);
    if (!source) {
      source = visionSource(viewer);
      sources?.set(viewer.id, source);
    }
    if (source.isBlinded) return false;
    const test = (canvas as any).visibility._createVisibilityTestConfig([target.center], {
      tolerance: Math.min(target.w, target.h) / 4,
      object: target,
    });
    for (const light of (canvas as any).effects?.lightSources ?? []) {
      if (light.active && light.data?.vision && light.testVisibility(test) === true) return true;
    }
    const modes = perceptionModes(Boolean(viewer.hasSight), viewer.document?.detectionModes);
    const ordered = Object.entries(modes).sort(([a], [b]) => MODE_ORDER(a) - MODE_ORDER(b));
    for (const [id, mode] of ordered) {
      if (cfg.Canvas.detectionModes[id]?.testVisibility(source, mode, test) === true) return true;
    }
    return false;
  } catch (err) {
    debug("combat entry: perception test failed", { error: String(err) });
    return false;
  }
}

const deadId = (): string =>
  String((globalThis as any).CONFIG?.specialStatusEffects?.DEFEATED ?? "dead");

/** The scene's tokens that take part in perception, as canvas placeables. */
function placeables(scene: any): { npcs: any[]; pcs: any[] } {
  if ((canvas as any)?.scene?.id !== scene?.id) return { npcs: [], pcs: [] };
  const all = [...((canvas as any).tokens?.placeables ?? [])].filter(
    (t: any) => t.actor && !t.document.hidden && !t.actor.statuses?.has(deadId()),
  );
  return {
    npcs: all.filter((t) => isHostile(t.document) && !isCharacter(t.document)),
    pcs: all.filter((t) => isCharacter(t.document)),
  };
}

/** No wall of this kind between two tokens' centres (true when the backend is unavailable). */
function clear(a: any, b: any, type: "sight" | "move"): boolean {
  const backend = (globalThis as any).CONFIG?.Canvas?.polygonBackends?.[type];
  if (!backend?.testCollision || !a?.center || !b?.center) return true;
  try {
    return !backend.testCollision(a.center, b.center, { type, mode: "any" });
  } catch {
    return true;
  }
}

const clearSight = (a: any, b: any): boolean => clear(a, b, "sight");

/** Nothing between them at all: neither side is behind a wall, window, closed door or invisible wall. */
const clearWay = (a: any, b: any): boolean => clear(a, b, "move") && clearSight(a, b);

/**
 * Every (hostile NPC, character) pair that has met: the NPC perceives the character and nothing
 * stands between them, as documents. A fight starts when the two sides meet (user, 2026-12-22).
 * Detection alone started one through a wall (Vision 5e's hearing); a sight line alone started one
 * through an invisible wall, where nobody could reach anybody. An attack through a window still
 * starts one (attack-relay.ts).
 */
export function sightings(scene: any): { npc: any; pc: any }[] {
  const { npcs, pcs } = placeables(scene);
  const sources = new Map<string, any>();
  const out: { npc: any; pc: any }[] = [];
  for (const npc of npcs) {
    for (const pc of pcs) {
      if (clearWay(npc, pc) && detects(npc, pc, sources))
        out.push({ npc: npc.document, pc: pc.document });
    }
  }
  return out;
}

/** Whether any hostile on the scene stands with a clear way to a character. */
export function sidesInContact(scene: any): boolean {
  const { npcs, pcs } = placeables(scene);
  return npcs.some((n) => pcs.some((p) => clearWay(n, p)));
}

/** Hostile NPC documents on the scene that no character perceives. */
export function unperceivedHostiles(scene: any): Set<string> {
  const { npcs, pcs } = placeables(scene);
  const sources = new Map<string, any>();
  return new Set(
    // Heard through a wall is not in view: a fight across a wall otherwise never ended (2026-12-22).
    npcs
      .filter((n) => !pcs.some((p) => clearSight(p, n) && detects(p, n, sources)))
      .map((n) => n.document.id),
  );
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

const pairKey = (p: { npc: any; pc: any }): string => `${p.npc.id}:${p.pc.id}`;
const combatOn = (scene: any): any =>
  [...((game as any).combats ?? [])].find((c: any) => c.scene?.id === scene?.id);

/**
 * Start combat on `scene` around `triggers`: they, plus the hostile NPCs within JOIN_SQUARES of them
 * that are in the fight (they perceive a character, or a character perceives them; an unaware,
 * hidden one stays out), plus every character on the scene that is not hidden by the GM. Rolls only
 * the NPCs' initiative; players roll their own. Recorded in the action ledger: Undo deletes the
 * combat (and reverts `extraUndo`, such as a disposition flip).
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
  const aware = new Set(sightings(scene).map((p) => p.npc.id));
  const unseen = unperceivedHostiles(scene);
  const engaged = (t: any) => aware.has(t.id) || !unseen.has(t.id);
  const hostiles = tokens.filter(
    (t) =>
      isHostile(t) &&
      !isCharacter(t) &&
      (triggers.some((x) => x.id === t.id) ||
        (triggers.some((x) => distance(x, t) <= reach) && engaged(t))),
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

/** The hostile creatures among these meetings that are not in the fight yet, each once. */
export function latecomers(combatantTokenIds: string[], meetings: { npc: any }[]): any[] {
  const known = new Set(combatantTokenIds);
  const out = new Map<string, any>();
  for (const { npc } of meetings) if (!known.has(npc.id)) out.set(npc.id, npc);
  return [...out.values()];
}

/**
 * A hostile creature that comes face to face with a character while a fight is on joins it (the rest
 * of a goblin band stood by behind a corner while two of them fought, 2026-12-22). It rolls its
 * initiative; the ledger's Undo takes it out again.
 */
async function reinforce(combat: any, meetings: { npc: any; pc: any }[]): Promise<void> {
  const late = latecomers(
    [...(combat.combatants ?? [])].map((c: any) => String(c.tokenId)),
    meetings,
  );
  if (!late.length) return;
  try {
    const Token = (globalThis as any).CONFIG.Token.documentClass;
    await Token.createCombatants(late, { combat });
    const made = [...(combat.combatants ?? [])].filter((c: any) =>
      late.some((t) => t.id === c.tokenId),
    );
    if (!made.length) return;
    await combat.rollInitiative(made.map((c: any) => c.id));
    const text = game.i18n.format("NOODLR.Combat.Joins", {
      names: late.map((t) => t.name).join(", "),
    });
    log(`combat entry: ${text}`);
    await writeLedger(
      {
        verb: "join_combat",
        args: { tokens: late.map((t) => t.id) },
        by: { id: String(game.user?.id), name: String(game.user?.name) },
        audience: "gm",
        source: "combat-entry",
        summary: text,
      },
      made.map((c) => ({ op: "delete", uuid: c.uuid }) as UndoOp),
    );
  } catch (err) {
    warn("combat entry: a creature could not join the fight:", err);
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
  if ((game as any).paused) return;
  const running = combatOn(scene);
  if (running) {
    if (running.started) await reinforce(running, now);
    return;
  }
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
  // A door opening (or a wall going) can be the moment the two sides meet.
  Hooks.on("updateWall", (_w: any, changes: any) => {
    if (["ds", "door", "move", "sight", "c"].some((k) => k in (changes ?? {}))) schedule();
  });
  Hooks.on("deleteWall", schedule);
  Hooks.on("createToken", schedule);
  Hooks.on("createActiveEffect", schedule);
  Hooks.on("deleteActiveEffect", schedule);
  if ((canvas as any)?.ready) rebaseline();
}
