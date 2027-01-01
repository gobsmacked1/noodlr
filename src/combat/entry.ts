// How combat starts (AGENTS.md READ FIRST item 5, step 7; rules decided by the user 2026-12-13).
//
// A *hostile* NPC that newly perceives a player character starts combat, and everyone within 60 feet
// of the two rolls initiative at once (zone.ts; user, 2026-12-23). Characters who notice an unaware hostile start nothing; the party's own actions decide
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
import { beforeInitiative, type FightCause } from "./controllers";
import { ZONE_SQUARES, inZone, middle, zoneOf, type Point, type Zone } from "./zone";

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

function measure(a: Point, b: Point): number {
  try {
    return Number((canvas as any).grid.measurePath([a, b]).distance);
  } catch {
    return Infinity;
  }
}

const distance = (a: any, b: any): number => measure(middle(a), middle(b));

/**
 * Whether this token can take part in a fight: a creature on the map. Not one the GM keeps hidden or
 * secret, not the dead, not a chest or pile, nothing without the system's own hit points.
 */
export function canFight(t: any): boolean {
  const actor = t?.actor;
  if (!actor || t.hidden || t.disposition === C()?.TOKEN_DISPOSITIONS?.SECRET) return false;
  if (actor.statuses?.has?.(deadId())) return false;
  if ((t.flags?.["item-piles"] ?? actor.flags?.["item-piles"])?.data?.enabled) return false;
  const path = String((game as any).system?.primaryTokenAttribute ?? "");
  return !path || foundry.utils.getProperty(actor.system ?? {}, path) !== undefined;
}

const pairKey = (p: { npc: any; pc: any }): string => `${p.npc.id}:${p.pc.id}`;
export const combatOn = (scene: any): any =>
  [...((game as any).combats ?? [])].find((c: any) => c.scene?.id === scene?.id);

const rollsText = (): string => {
  const feet = ZONE_SQUARES * (Number((canvas as any)?.scene?.grid?.distance) || 5);
  const units = String((canvas as any)?.scene?.grid?.units ?? "ft");
  return game.i18n.format("NOODLR.Combat.RollInitiative", { distance: `${feet} ${units}` });
};

/**
 * Put tokens into a fight and roll their initiative, players' characters included: nobody waits for
 * a roll, so nobody misses the first round (user, 2026-12-23). A hostile that no character perceives
 * takes its place unseen (Foundry's hidden combatant) until someone does.
 */
async function enlist(combat: any, tokens: any[], cause?: FightCause): Promise<any[]> {
  const Token = (globalThis as any).CONFIG.Token.documentClass;
  await Token.createCombatants(tokens, { combat });
  const made = [...(combat.combatants ?? [])].filter((c: any) =>
    tokens.some((t) => t.id === c.tokenId),
  );
  const unseen = unperceivedHostiles(combat.scene);
  const lurking = made.filter((c: any) => unseen.has(c.tokenId));
  if (lurking.length)
    await combat.updateEmbeddedDocuments(
      "Combatant",
      lurking.map((c: any) => ({ _id: c.id, hidden: true, [`flags.${MODULE_ID}.unseen`]: true })),
    );
  const toRoll = made.filter((c: any) => c.initiative === null).map((c: any) => c.id);
  // Those who join a fight under way have heard it: only its start can catch anyone out.
  const after = cause ? await beforeInitiative(combat, tokens, cause) : null;
  try {
    if (toRoll.length) await combat.rollInitiative(toRoll);
  } finally {
    await after?.();
  }
  return made;
}

/** A hidden combatant a character has come to perceive shows in the turn order. */
async function showPerceived(combat: any): Promise<void> {
  const lurking = [...(combat.combatants ?? [])].filter(
    (c: any) => c.flags?.[MODULE_ID]?.unseen && c.hidden,
  );
  if (!lurking.length) return;
  const unseen = unperceivedHostiles(combat.scene);
  const found = lurking.filter((c: any) => !unseen.has(c.tokenId));
  if (found.length)
    await combat.updateEmbeddedDocuments(
      "Combatant",
      found.map((c: any) => ({ _id: c.id, hidden: false, [`flags.${MODULE_ID}.unseen`]: false })),
    );
}

/**
 * Start combat on `scene` where `triggers` (a hostile and the character it met, an attacker and its
 * targets) stand: they and every creature within ZONE_SQUARES of any of them roll initiative at once,
 * friend, foe and bystander alike (user, 2026-12-23). The spot stays with the combat; everyone else is
 * free to move until they come into it (`reinforce`). Recorded in the action ledger: Undo deletes the
 * combat (and reverts `extraUndo`, such as a disposition flip).
 */
export async function startCombatAround(
  scene: any,
  triggers: any[],
  reason: string,
  extraUndo: UndoOp[] = [],
  cause: FightCause = { kind: "met" },
): Promise<void> {
  if (!scene || !game.user?.isGM || combatOn(scene) || !triggers.length) return;
  const zone: Zone = {
    points: triggers.map(middle),
    reach: ZONE_SQUARES * (Number(scene.grid?.distance) || 5),
  };
  const fighters = [...(scene.tokens ?? [])].filter(
    (t: any) =>
      canFight(t) && (triggers.some((x) => x.id === t.id) || inZone(zone, middle(t), measure)),
  );
  const hostiles = fighters.filter((t: any) => isHostile(t) && !isCharacter(t));
  if (!hostiles.length || !fighters.some(isCharacter)) return;

  try {
    const Combat = (globalThis as any).CONFIG.Combat.documentClass;
    const combat = await Combat.create({
      scene: scene.id,
      active: true,
      flags: { [MODULE_ID]: { zone } },
    });
    await enlist(combat, fighters, cause);
    await combat.startCombat();
    const others = fighters.filter((t: any) => !hostiles.includes(t));
    const summary = `${reason} Combat started: ${hostiles.map((t: any) => t.name).join(", ")} against ${others.map((t: any) => t.name).join(", ")}.`;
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
      content: `<p>${foundry.utils.escapeHTML(`${reason} ${rollsText()}`)}</p>`,
      speaker: { alias: getAssistantName() },
      flags: { [MODULE_ID]: { combatEntry: true } },
    });
  } catch (err) {
    warn("combat entry: could not start combat:", err);
  }
  // Someone may have run into the area while the dice were rolled.
  schedule();
}

/** The hostile creatures among these meetings that are not in the fight yet, each once. */
export function latecomers(combatantTokenIds: string[], meetings: { npc: any }[]): any[] {
  const known = new Set(combatantTokenIds);
  const out = new Map<string, any>();
  for (const { npc } of meetings) if (!known.has(npc.id)) out.set(npc.id, npc);
  return [...out.values()];
}

/**
 * Who joins a fight under way: everyone who has come into its area, and both sides of a meeting
 * within `reach` of each other, wherever it is (a fight can drift, and a second band can turn up).
 * `left` are those who left this fight: only a meeting brings them back.
 */
export function joiners(
  outsiders: any[],
  inArea: (t: any) => boolean,
  left: (t: any) => boolean,
  meetings: { npc: any; pc: any }[],
  near: (m: { npc: any; pc: any }) => boolean,
): any[] {
  const met = new Set(meetings.filter(near).flatMap((m) => [m.npc.id, m.pc.id]));
  return outsiders.filter((t) => met.has(t.id) || (inArea(t) && !left(t)));
}

/** Combat id : token id of everyone taken out of a fight (gone unseen, undone, removed by the GM). */
const gone = new Set<string>();

/** Tokens join a fight under way with initiative rolled; the ledger's Undo takes them out again. */
export async function joinFight(combat: any, tokens: any[]): Promise<void> {
  const inIt = new Set([...(combat?.combatants ?? [])].map((c: any) => String(c.tokenId)));
  const late = tokens.filter((t) => canFight(t) && !inIt.has(String(t.id)));
  if (!combat?.started || !late.length) return;
  try {
    const made = await enlist(combat, late);
    if (!made.length) return;
    const names = (list: any[]) => list.map((t) => t.name).join(", ");
    const text = game.i18n.format("NOODLR.Combat.Joins", { names: names(late) });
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

/**
 * Whoever has come into the fight rolls initiative at once. A combat the GM set up by hand has no
 * area: there only a hostile that comes face to face with a character joins.
 */
export async function reinforce(combat: any, meetings: { npc: any; pc: any }[]): Promise<void> {
  const inIt = [...(combat.combatants ?? [])].map((c: any) => String(c.tokenId));
  const zone = zoneOf(combat);
  if (!zone) return joinFight(combat, latecomers(inIt, meetings));
  const outsiders = [...(combat.scene?.tokens ?? [])].filter(
    (t: any) => canFight(t) && !inIt.includes(String(t.id)),
  );
  await joinFight(
    combat,
    joiners(
      outsiders,
      (t) => inZone(zone, middle(t), measure),
      (t) => gone.has(`${combat.id}:${t.id}`),
      meetings,
      (m) => distance(m.npc, m.pc) <= zone.reach,
    ),
  );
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

let working = false;

async function check(): Promise<void> {
  timer = null;
  // One at a time: two checks at once would enlist the same creature twice.
  if (working) return schedule();
  working = true;
  try {
    await look();
  } finally {
    working = false;
  }
}

async function look(): Promise<void> {
  const scene = viewedScene();
  if (!scene || !isPrimaryGM() || !setting(SETTINGS.combatAutoStart)) return;
  const now = sightings(scene);
  const before = seen.get(scene.id) ?? new Set<string>();
  seen.set(scene.id, new Set(now.map(pairKey)));
  if ((game as any).paused) return;
  const running = combatOn(scene);
  if (running) {
    if (!running.started) return;
    await reinforce(running, now);
    await showPerceived(running);
    return;
  }
  const fresh = now.filter((p) => !before.has(pairKey(p)));
  if (!fresh.length) return;
  debug("combat entry: new sightings", { pairs: fresh.map(pairKey) });
  // The closest pair sets it off: the fight is where they met.
  const [first] = [...fresh].sort((p, q) => distance(p.npc, p.pc) - distance(q.npc, q.pc));
  const reason = game.i18n.format("NOODLR.Combat.Spotted", {
    npc: first.npc.name,
    pc: first.pc.name,
  });
  await startCombatAround(scene, [first.npc, first.pc], reason);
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
  Hooks.on("deleteCombatant", (c: any) => gone.add(`${c?.parent?.id}:${c?.tokenId}`));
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
