import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
g.CONST = { TOKEN_DISPOSITIONS: { HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 } };
// A wall along x = 500 blocks sight between the two halves of the map.
g.CONFIG = {
  specialStatusEffects: { INVISIBLE: "invisible", DEFEATED: "dead" },
  statusEffects: [{ id: "hiding" }, { id: "prone" }, { id: "invisible" }],
  Canvas: {
    polygonBackends: {
      sight: { testCollision: (a: any, b: any) => (a.x - 500) * (b.x - 500) < 0 },
    },
  },
};
g.canvas = {
  grid: {
    measurePath: ([a, b]: any[]) => ({ distance: (Math.hypot(a.x - b.x, a.y - b.y) / 100) * 5 }),
  },
};

const { sightings, isHostile } = await import("../src/combat/entry");
const { attackReport } = await import("../src/combat/attack-relay");
const { hostilesDefeated } = await import("../src/combat/runner");

const token = (id: string, x: number, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  x,
  y: 0,
  width: 1,
  height: 1,
  elevation: 0,
  hidden: false,
  disposition: -1,
  sight: { enabled: false, range: 0 },
  parent: { id: "scene1", grid: { size: 100 } },
  actor: { hasPlayerOwner: false, statuses: new Set<string>() },
  ...over,
});
const pc = (id: string, x: number, statuses: string[] = []) =>
  token(id, x, {
    disposition: 1,
    actor: { hasPlayerOwner: true, statuses: new Set(statuses) },
  });

test("a hostile NPC perceives a character in line of sight; walls, hiding and range stop it", () => {
  const scene = {
    tokens: [
      token("goblin", 100),
      token("sentry", 900),
      token("guard", 200, { disposition: 1 }),
      token("owl", 0, { sight: { enabled: true, range: 10 } }),
      pc("lily", 300),
      pc("huntress", 400, ["hiding"]),
    ],
  };
  const pairs = sightings(scene).map((p) => `${p.npc.id}>${p.pc.id}`);
  assert.deepEqual(
    pairs,
    ["goblin>lily"],
    "owl is out of range, sentry behind the wall, guard not hostile",
  );
});

test("an invisible character and a GM-hidden NPC never count", () => {
  const scene = {
    tokens: [
      token("goblin", 100),
      token("ambusher", 150, { hidden: true }),
      pc("lily", 300, ["invisible"]),
    ],
  };
  assert.deepEqual(sightings(scene), []);
});

test("a Midi workflow is a deliberate strike only with one target, no template and an attack", () => {
  const attacker = pc("lily", 0);
  const guard = token("guard", 100, { disposition: 1 });
  const base = { token: attacker, targets: new Set([guard]), activity: { type: "attack" } };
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
    attackReport({ ...base, targets: new Set([guard, token("orc", 200)]) })?.single,
    false,
    "two targets",
  );
  assert.equal(
    attackReport({ ...base, token: token("goblin", 0) }),
    null,
    "an NPC attacking is not a report",
  );
  assert.equal(attackReport({ ...base, targets: new Set() }), null, "no target");
});

test("a fight is won once every hostile NPC in it is defeated", () => {
  const c = (isNPC: boolean, disposition: number, isDefeated: boolean) => ({
    isNPC,
    isDefeated,
    token: { disposition },
  });
  assert.equal(hostilesDefeated([c(true, -1, true), c(true, -1, true), c(false, 1, false)]), true);
  assert.equal(hostilesDefeated([c(true, -1, true), c(true, -1, false)]), false);
  assert.equal(
    hostilesDefeated([c(true, 1, false), c(false, 1, false)]),
    false,
    "no hostiles at all",
  );
  assert.equal(isHostile({ disposition: -1 }), true);
});
