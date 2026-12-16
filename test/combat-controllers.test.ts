import { test } from "node:test";
import assert from "node:assert/strict";

const { cancelOffer, offerTurn, registerTurnController } =
  await import("../src/combat/controllers");

const combat = { id: "c1" };
const goblin = { name: "Goblin" };

test("with no controller registered, nobody takes the turn", async () => {
  assert.equal(await offerTurn(combat, goblin), false);
});

test("a controller plays or declines a turn, and a throw counts as declining", async () => {
  registerTurnController({ id: "tactics", takeTurn: async () => true });
  assert.equal(await offerTurn(combat, goblin), true);
  registerTurnController({ id: "tactics", takeTurn: async () => false });
  assert.equal(await offerTurn(combat, goblin), false);
  registerTurnController({
    id: "tactics",
    takeTurn: async () => {
      throw new Error("no Midi");
    },
  });
  assert.equal(await offerTurn(combat, goblin), false);
});

test("a second controller is refused while the first stands", () => {
  assert.equal(registerTurnController({ id: "other", takeTurn: async () => true }), false);
});

test("a turn past its deadline is taken back, and the controller is told", async () => {
  let aborted = false;
  registerTurnController({
    id: "tactics",
    takeTurn: (_c, _t, ctx) =>
      new Promise<boolean>(() => {
        ctx.signal.addEventListener("abort", () => (aborted = true));
      }),
  });
  assert.equal(await offerTurn(combat, goblin, 20), false);
  assert.equal(aborted, true);
});

test("a turn that moves on cancels the controller at once", async () => {
  let aborted = false;
  registerTurnController({
    id: "tactics",
    takeTurn: (_c, _t, ctx) =>
      new Promise<boolean>(() => {
        ctx.signal.addEventListener("abort", () => (aborted = true));
      }),
  });
  const started = Date.now();
  const offer = offerTurn(combat, goblin, 60_000);
  setTimeout(cancelOffer, 10);
  assert.equal(await offer, false);
  assert.equal(aborted, true);
  assert.ok(Date.now() - started < 5_000, "did not wait for the deadline");
});
