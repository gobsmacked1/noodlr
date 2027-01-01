import { test } from "node:test";
import assert from "node:assert/strict";

const { beforeInitiative, cancelOffer, offerTurn, registerTurnController } =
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

test("a controller may mark the combatants before initiative, and take it back after", async () => {
  const takeTurn = async () => true;
  const cause = { kind: "met" as const };
  const done: string[] = [];
  registerTurnController({ id: "tactics", takeTurn });
  await (
    await beforeInitiative(combat, [goblin], cause)
  )();
  registerTurnController({
    id: "tactics",
    takeTurn,
    beforeInitiative: async (_c, tokens, why) => {
      done.push(`${why.kind} ${tokens.length}`);
      return async () => void done.push("cleared");
    },
  });
  const after = await beforeInitiative(combat, [goblin], cause);
  assert.deepEqual(done, ["met 1"]);
  await after();
  assert.deepEqual(done, ["met 1", "cleared"]);

  // One that throws, or takes too long, holds nobody up; late marks are taken off at once.
  registerTurnController({
    id: "tactics",
    takeTurn,
    beforeInitiative: async () => {
      throw new Error("no detection");
    },
  });
  await (
    await beforeInitiative(combat, [goblin], cause)
  )();
  registerTurnController({
    id: "tactics",
    takeTurn,
    beforeInitiative: () =>
      new Promise((r) => setTimeout(() => r(async () => void done.push("late")), 30)),
  });
  await (
    await beforeInitiative(combat, [goblin], cause, 5)
  )();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(done.at(-1), "late");
});
