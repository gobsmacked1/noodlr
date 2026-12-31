import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
g.CONST = { TOKEN_DISPOSITIONS: { HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 } };

// Stand-ins for Foundry's perception classes, recording what the code under test asks of them.
const asked: string[] = [];
let lastSourceData: any = null;
class FakeVisionSource {
  blinded: Record<string, boolean> = {};
  isBlinded = false;
  constructor(_opts: unknown) {}
  initialize(data: any) {
    lastSourceData = data;
  }
}
const mode = (id: string, sees: boolean) => ({
  testVisibility: () => {
    asked.push(id);
    return sees;
  },
});
g.CONFIG = {
  specialStatusEffects: { DEFEATED: "dead" },
  Canvas: {
    visionSourceClass: FakeVisionSource,
    detectionModes: {
      basicSight: mode("basicSight", false),
      lightPerception: mode("lightPerception", true),
      darkvision: mode("darkvision", false),
    },
  },
};
g.canvas = {
  dimensions: { maxR: 9999 },
  effects: { lightSources: [] },
  visibility: { _createVisibilityTestConfig: () => ({ tests: [] }) },
};

const { detects, perceptionModes, ORDINARY_EYES } = await import("../src/combat/entry");
const { attackReport, drawnIn } = await import("../src/combat/attack-relay");
const { heldByFight, inZone } = await import("../src/combat/zone");
const {
  afterChange,
  fightOver,
  isSameTurn,
  isStalemate,
  staysInFight,
  stillActing,
  turnToRestore,
} = await import("../src/combat/runner");
const { joiners, latecomers } = await import("../src/combat/entry");

test("a turn is known by who is acting: initiative rolled meanwhile only shifts its number", () => {
  const c = { started: true, round: 1, turn: 3, combatant: { id: "worg" } };
  assert.equal(isSameTurn(c, 1, "worg"), true);
  assert.equal(isSameTurn({ ...c, combatant: { id: "cleric" } }, 1, "worg"), false);
  assert.equal(isSameTurn({ ...c, round: 2 }, 1, "worg"), false);
  assert.equal(isSameTurn(null, 1, "worg"), false, "the combat is gone");
});

test("creatures joining mid-turn do not take the turn from whoever is acting", () => {
  const hexer = { id: "hexer" };
  const warrior = { id: "warrior" };
  const c = { id: "c", started: true, round: 1, combatant: warrior, turns: [warrior, hexer] };
  const was = { combatId: "c", round: 1, combatantId: "hexer" };
  assert.equal(turnToRestore(c, was), 1);
  assert.equal(turnToRestore({ ...c, combatant: hexer }, was), null, "still its turn");
  assert.equal(turnToRestore({ ...c, round: 2 }, was), null, "a new round");
  assert.equal(turnToRestore({ ...c, turns: [warrior] }, was), null, "it left the fight");
  assert.equal(turnToRestore({ ...c, id: "other" }, was), null);
  assert.equal(turnToRestore(c, null), null);
});

test("a turn change moves the note on, whichever of Foundry's two events comes first", () => {
  const c = { id: "c" };
  const flumph = { combatId: "c", round: 2, combatantId: "flumph" };
  const guard = { combatId: "c", round: 2, combatantId: "guard" };
  const wizard = { combatId: "c", round: 2, combatantId: "wizard" };
  const change = [
    { round: 2, combatantId: "flumph" },
    { round: 2, combatantId: "guard" },
  ] as const;
  assert.deepEqual(afterChange(flumph, c, ...change), guard, "not noted yet");
  assert.deepEqual(afterChange(guard, c, ...change), guard, "noted already");
  assert.deepEqual(afterChange(wizard, c, ...change), wizard, "a late event changes nothing");
  assert.equal(afterChange(null, c, ...change), null);
});

test("whose turn it is stands until the round moves on or the creature leaves", () => {
  const c = { id: "c", round: 2, turns: [{ id: "hexer" }, { id: "boss" }] };
  const was = { combatId: "c", round: 2, combatantId: "boss" };
  assert.equal(stillActing(c, was), true);
  assert.equal(stillActing({ ...c, round: 3 }, was), false);
  assert.equal(stillActing({ ...c, turns: [{ id: "hexer" }] }, was), false);
  assert.equal(stillActing(c, null), false);
});

test("whoever comes into a fight's area joins; one who left it only by meeting an enemy", () => {
  const zone = { points: [{ x: 0, y: 0, elevation: 0 }], reach: 60 };
  const measure = (a: any, b: any) => Math.hypot(a.x - b.x, a.y - b.y);
  assert.equal(inZone(zone, { x: 60, y: 0, elevation: 0 }, measure), true);
  assert.equal(inZone(zone, { x: 61, y: 0, elevation: 0 }, measure), false);

  const near = { id: "near" };
  const far = { id: "far" };
  const fled = { id: "fled" };
  const inArea = (t: any) => t !== far;
  const left = (t: any) => t === fled;
  const ids = (list: any[]) => list.map((t) => t.id);
  const all = [near, far, fled];
  assert.deepEqual(ids(joiners(all, inArea, left, [], () => true)), ["near"]);
  const met = [{ npc: far, pc: fled }];
  assert.deepEqual(ids(joiners(all, inArea, left, met, () => true)), ["near", "far", "fled"]);
  assert.deepEqual(ids(joiners(all, inArea, left, met, () => false)), ["near"], "too far apart");
});

test("taking a hand in a fight from outside brings you into it", () => {
  const pc = (id: string) => ({ id, disposition: 1, actor: { hasPlayerOwner: true } });
  const orc = (id: string) => ({ id, disposition: -1, actor: { hasPlayerOwner: false } });
  const inIt = new Set(["orc", "cleric"]);
  const fighting = (t: any) => inIt.has(t.id);
  const ids = (list: any[]) => list.map((t) => t.id);
  assert.deepEqual(ids(drawnIn(pc("archer"), [orc("orc")], fighting)), ["archer"]);
  assert.deepEqual(ids(drawnIn(pc("healer"), [pc("cleric")], fighting)), ["healer"]);
  assert.deepEqual(ids(drawnIn(pc("healer"), [pc("bard")], fighting)), [], "both outside");
  assert.deepEqual(ids(drawnIn(pc("healer"), [pc("healer")], fighting)), [], "on themselves");
  assert.deepEqual(ids(drawnIn(orc("orc"), [pc("bard")], fighting)), ["bard"], "shot at");
  assert.deepEqual(ids(drawnIn(pc("cleric"), [orc("orc")], fighting)), [], "already in");
  const npc = (id: string, disposition: number) => ({ ...orc(id), disposition });
  assert.deepEqual(ids(drawnIn(orc("orc"), [npc("knight", 1)], fighting)), ["knight"], "a friend");
  assert.deepEqual(ids(drawnIn(orc("orc"), [npc("guard", 0)], fighting)), ["guard"], "a bystander");
  assert.deepEqual(
    ids(drawnIn(npc("knight", 1), [orc("orc")], fighting)),
    ["knight"],
    "lends a hand",
  );
  assert.deepEqual(ids(drawnIn(orc("orc"), [orc("goblin")], fighting)), [], "its own side");
});

test("a fight holds those in it to their turns, and everyone when the GM set it up by hand", () => {
  const scene = { id: "s" };
  const zone = { points: [{ x: 0, y: 0, elevation: 0 }], reach: 60 };
  const fight = (flags: any) => ({ started: true, scene, flags, combatants: [{ tokenId: "in" }] });
  g.game ??= {};
  g.game.combats = [fight({ noodlr: { zone } })];
  assert.equal(heldByFight({ id: "in", parent: scene }), true);
  assert.equal(heldByFight({ id: "out", parent: scene }), false);
  g.game.combats = [fight({})];
  assert.equal(heldByFight({ id: "out", parent: scene }), true);
  g.game.combats = [];
  assert.equal(heldByFight({ id: "in", parent: scene }), false);
});

test("a hostile meeting a character mid-fight joins once; one already fighting does not", () => {
  const m = (id: string) => ({ npc: { id }, pc: { id: "pc" } });
  assert.deepEqual(
    latecomers(["worg"], [m("worg"), m("captain"), m("captain")]).map((t) => t.id),
    ["captain"],
  );
  assert.deepEqual(latecomers(["worg"], [m("worg")]), []);
});

test("a fight without contact is called off after three full rounds", () => {
  assert.equal(isStalemate(1, 1), false);
  assert.equal(isStalemate(1, 3), false);
  assert.equal(isStalemate(1, 4), true);
  assert.equal(isStalemate(4, 5), false, "contact in round 4 starts the count again");
});

test("a hidden NPC that acted lately is lurking, not gone; one idle and unseen a full round leaves", () => {
  assert.equal(staysInFight(3, 3), true, "acted this round (it hid during its turn)");
  assert.equal(staysInFight(2, 3), true, "acted last round");
  assert.equal(staysInFight(1, 3), false, "idle and unseen since round 1");
  assert.equal(staysInFight(undefined, 1), false, "never acted (hidden from the start)");
});

const placeable = (hasSight: boolean, modes?: Record<string, any>) => ({
  id: "viewer",
  sourceId: "Token.viewer",
  hasSight,
  w: 100,
  h: 100,
  center: { x: 0, y: 0 },
  document: { detectionModes: modes },
  _getVisionSourceData: () => ({ radius: 30, lightRadius: 0, visionMode: "darkvision", angle: 90 }),
  _getVisionBlindedStates: () => ({ blind: false }),
});

test("a viewer without vision perceives with ordinary eyesight: what is lit, all around", () => {
  asked.length = 0;
  assert.equal(detects(placeable(false), placeable(true)), true);
  assert.deepEqual(
    asked,
    ["basicSight", "lightPerception"],
    "core's order, stopping at the first hit",
  );
  assert.equal(lastSourceData.radius, 0, "no sight in the dark");
  assert.equal(lastSourceData.lightRadius, 9999, "but everything lit");
  assert.equal(lastSourceData.angle, 360);
});

test("a viewer with vision uses its own modes and its own vision source", () => {
  asked.length = 0;
  const own = { darkvision: { id: "darkvision", enabled: true, range: 60 } };
  assert.equal(detects(placeable(true, own), placeable(true)), false);
  assert.deepEqual(asked, ["darkvision"]);
  assert.equal(lastSourceData.radius, 30, "the token's own source data");
  assert.equal(
    perceptionModes(true, {}),
    ORDINARY_EYES,
    "vision on but no modes still sees by light",
  );
  assert.equal(perceptionModes(false, own), ORDINARY_EYES);
});

test("a Midi workflow is a deliberate strike only with one target, no template and an attack", () => {
  const pc = { id: "lily", parent: { id: "scene1" }, actor: { hasPlayerOwner: true } };
  const guard = { id: "guard", disposition: 1, actor: { hasPlayerOwner: false } };
  const base = { token: pc, targets: new Set([guard]), activity: { type: "attack" } };
  assert.equal(attackReport(base)?.single, true);
  assert.equal(
    attackReport({ ...base, templateUuid: "Scene.x.MeasuredTemplate.y" })?.single,
    false,
    "area effect",
  );
  assert.equal(
    attackReport({ ...base, activity: { type: "save" } })?.single,
    false,
    "not an attack roll",
  );
  assert.equal(
    attackReport({ ...base, targets: new Set([guard, { id: "orc", actor: {} }]) })?.single,
    false,
    "two targets",
  );
  assert.equal(attackReport({ ...base, token: { ...pc, actor: null } }), null, "no creature");
  assert.equal(attackReport({ ...base, targets: new Set() }), null, "no target");
});

test("a fight is over once no undefeated hostile is left in it", () => {
  const c = (isNPC: boolean, disposition: number, isDefeated: boolean) => ({
    isNPC,
    isDefeated,
    token: { disposition },
  });
  assert.equal(fightOver([c(true, -1, true), c(false, 1, false)]), true, "all hostiles defeated");
  assert.equal(fightOver([c(true, -1, true), c(true, -1, false)]), false);
  assert.equal(fightOver([c(false, 1, false)]), true, "every hostile left the fight");
});
