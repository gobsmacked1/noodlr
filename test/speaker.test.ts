import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
const bianca = { id: "bianca", name: "Bianca", isGM: false };
const owns = (ids: string[]) => ({
  testUserPermission: (user: any, level: string) => level === "OWNER" && ids.includes(user?.id),
});
const token = (id: string, name: string, owners: string[]) => ({ id, name, actor: owns(owners) });
const lily = token("LilyNightshade01", "Lily Nightshade", ["bianca"]);
const huntress = token("HuntressWizard01", "Huntress Wizard", ["bianca"]);
const goblin = token("GoblinBoss000001", "Goblin Boss", []);
const all = [lily, huntress, goblin];
const scene = { tokens: { get: (id: string) => all.find((t) => t.id === id) } };
g.canvas = { tokens: { controlled: [] as any[] } };

const { selectedTokenIds, speakerLabel, speakerNames, speakingTokens } =
  await import("../src/util/speaker");

test("the selected character is the speaker, labelled with its player", () => {
  const speakers = speakingTokens(bianca, { scene, ids: ["LilyNightshade01"] });
  assert.deepEqual(speakers, [lily]);
  assert.equal(speakerLabel("Bianca", speakers), "Lily Nightshade (Bianca)");
});

test("nothing selected: the player speaks above the table, not their assigned character", () => {
  const speakers = speakingTokens(bianca, { scene, ids: [] });
  assert.deepEqual(speakers, []);
  assert.equal(speakerLabel("Bianca", speakers), "Bianca");
});

test("a relayed selection keeps only tokens the player owns, by well-formed id", () => {
  const ids = ["GoblinBoss000001", "LilyNightshade01", "LilyNightshade01", "../x", 7, "nope"];
  assert.deepEqual(speakingTokens(bianca, { scene, ids }), [lily]);
  assert.deepEqual(speakingTokens(bianca, { scene, ids: "LilyNightshade01" }), []);
  assert.deepEqual(speakingTokens(undefined, { scene, ids: ["LilyNightshade01"] }), []);
});

test("two selected characters speak together", () => {
  const speakers = speakingTokens(bianca, { scene, ids: ["LilyNightshade01", "HuntressWizard01"] });
  assert.equal(speakerNames(speakers), "Lily Nightshade and Huntress Wizard");
});

test("the local selection is read from the canvas, owned tokens only (a GM owns all)", () => {
  g.canvas.tokens.controlled = [{ document: goblin }, { document: lily }];
  assert.deepEqual(selectedTokenIds(), ["GoblinBoss000001", "LilyNightshade01"]);
  assert.deepEqual(speakingTokens(bianca), [lily]);
  assert.deepEqual(speakingTokens({ id: "gm", isGM: true }), [goblin, lily]);
  g.canvas.tokens.controlled = [];
});
