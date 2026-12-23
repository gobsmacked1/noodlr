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
const { attackReport } = await import("../src/combat/attack-relay");
const { fightOver, isSameTurn, isStalemate, staysInFight, turnToRestore } =
  await import("../src/combat/runner");
const { latecomers } = await import("../src/combat/entry");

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
  assert.equal(attackReport({ ...base, token: { ...pc, actor: { hasPlayerOwner: false } } }), null);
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
