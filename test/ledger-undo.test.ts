import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
g.game ??= {};
const { applyUndo, vitalsUndo } = await import("../src/verbs/ledger");

test("a place in a fight that is over is skipped; anything else missing is still an error", async () => {
  g.fromUuid = async () => null;
  await applyUndo({ op: "create", documentName: "Combatant", parentUuid: "Combat.x", data: {} });
  await assert.rejects(
    applyUndo({ op: "create", documentName: "Item", parentUuid: "Actor.x", data: {} }),
    /no longer exists/,
  );
});

test("a removed creature's own hit points come back with it; a linked actor keeps its own", () => {
  g.game.system = { primaryTokenAttribute: "attributes.hp" };
  const hp = { value: 17, max: 26, formula: "4d10 + 4" };
  const actor = { uuid: "Scene.s.Token.t.Actor.a", _source: { system: { attributes: { hp } } } };
  assert.deepEqual(vitalsUndo({ actorLink: false, actor }), {
    op: "update",
    uuid: actor.uuid,
    data: { "system.attributes.hp": hp },
  });
  assert.equal(vitalsUndo({ actorLink: true, actor }), null);
  g.game.system = {};
  assert.equal(vitalsUndo({ actorLink: false, actor }), null, "a system without one");
});
