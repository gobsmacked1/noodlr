import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;
const getProperty = (o: any, k: string) => k.split(".").reduce((a, p) => (a == null ? a : a[p]), o);
const setProperty = (o: any, k: string, v: unknown) => {
  const parts = k.split(".");
  let cur = o;
  for (const p of parts.slice(0, -1)) cur = cur[p] ??= {};
  cur[parts.at(-1)!] = v;
};
g.foundry = { utils: { getProperty, setProperty } };
const settings = new Map<string, unknown>([
  ["noodlr.portrait.allowPlayers", true],
  ["noodlr.token.allowPlayers", false],
  ["noodlr.tts.allowPlayersVoice", true],
  ["noodlr.image.mediaFolder", ""],
]);
const docs = new Map<string, any>();
g.window = { location: { origin: "https://table.example" } };
g.fromUuid = async (u: string) => docs.get(u) ?? null;
g.game = {
  world: { id: "keep" },
  settings: { get: (m: string, k: string) => settings.get(`${m}.${k}`) },
};

class Doc {
  flags: Record<string, any> = {};
  constructor(
    public uuid: string,
    public owners: string[],
    data: Record<string, unknown> = {},
  ) {
    Object.assign(this, data);
    docs.set(uuid, this);
  }
  async update(changes: Record<string, unknown>) {
    for (const [k, v] of Object.entries(changes)) setProperty(this, k, v);
  }
  getFlag(scope: string, key: string) {
    return getProperty(this.flags, `${scope}.${key}`);
  }
  async unsetFlag(scope: string, key: string) {
    delete this.flags?.[scope]?.[key];
  }
  testUserPermission(user: any) {
    return user.isGM || this.owners.includes(user.id);
  }
}

const { saveEdit, undoEdit, undoCount, mayEdit, isOwnMediaPath, actorVoiceOf, HISTORY_DEPTH } =
  await import("../src/actors/art");

const gm = { id: "gm", isGM: true, name: "GM" };
const ann = { id: "ann", isGM: false, name: "Ann" };
const scene = { active: true };

function goblin() {
  const base = new Doc("Actor.gob", [], {
    img: "gob.webp",
    prototypeToken: { texture: { src: "gobtok.webp" } },
  });
  const synthetic = new Doc("Scene.s.Token.t1.Actor.gob", [], { img: "gob.webp" });
  const token = new Doc("Scene.s.Token.t1", [], {
    name: "Goblin",
    actorId: "gob",
    actorLink: false,
    actor: synthetic,
    parent: scene,
    texture: { src: "gobtok.webp" },
  });
  g.game.actors = { get: (id: string) => (id === "gob" ? base : null) };
  return { base, synthetic, token };
}

function mira() {
  const base = new Doc("Actor.mira", ["ann"], {
    img: "mira.webp",
    prototypeToken: { texture: { src: "miratok.webp" } },
  });
  const token = new Doc("Scene.s.Token.t2", ["ann"], {
    name: "Mira",
    actorId: "mira",
    actorLink: true,
    actor: base,
    parent: scene,
    texture: { src: "miratok.webp" },
  });
  g.game.actors = { get: (id: string) => (id === "mira" ? base : null) };
  return { base, token };
}

test("a GM's portrait change touches only that goblin, and Undo puts it back", async () => {
  const { base, synthetic, token } = goblin();
  await saveEdit(
    token,
    "portrait",
    "worlds/keep/assets/noodlr-out/portraits/new.webp",
    false,
    "GM",
  );
  assert.equal(synthetic.img, "worlds/keep/assets/noodlr-out/portraits/new.webp");
  assert.equal(base.img, "gob.webp", "the sidebar goblin is untouched");
  assert.equal(undoCount(token, "portrait"), 1);
  await undoEdit(token, "portrait");
  assert.equal(synthetic.img, "gob.webp");
  assert.equal(undoCount(token, "portrait"), 0);
});

test("a player's token art updates the placed token and the sidebar prototype together", async () => {
  const { base, token } = mira();
  await saveEdit(token, "token", "worlds/keep/assets/noodlr-out/tokens/m2.webp", true, "Ann");
  assert.equal(token.texture.src, "worlds/keep/assets/noodlr-out/tokens/m2.webp");
  assert.equal(base.prototypeToken.texture.src, "worlds/keep/assets/noodlr-out/tokens/m2.webp");
  await undoEdit(token, "token");
  assert.equal(token.texture.src, "miratok.webp");
  assert.equal(base.prototypeToken.texture.src, "miratok.webp");
});

test("undo keeps the last five saves", async () => {
  const { token } = goblin();
  for (let i = 0; i < 7; i++) {
    await saveEdit(token, "token", `worlds/keep/assets/noodlr-out/tokens/${i}.webp`, false, "GM");
  }
  assert.equal(undoCount(token, "token"), HISTORY_DEPTH);
  for (let i = 0; i < HISTORY_DEPTH; i++) await undoEdit(token, "token");
  assert.equal(token.texture.src, "worlds/keep/assets/noodlr-out/tokens/1.webp");
  await assert.rejects(() => undoEdit(token, "token"), /Nothing to undo/);
});

test("a voice is stored on the actor, and a blank one removes it again", async () => {
  const { synthetic, token } = goblin();
  await saveEdit(
    token,
    "voice",
    { model: "google/gemini-tts", voice: "Puck", pitch: -10 },
    false,
    "GM",
  );
  assert.deepEqual(actorVoiceOf(synthetic), {
    model: "google/gemini-tts",
    voice: "Puck",
    pitch: -10,
  });
  await saveEdit(token, "voice", null, false, "GM");
  assert.equal(actorVoiceOf(synthetic), null);
  await undoEdit(token, "voice");
  assert.equal(actorVoiceOf(synthetic)?.voice, "Puck");
});

test("the GM side refuses what a player may not do", () => {
  const { token: gob } = goblin();
  assert.match(String(mayEdit(ann, gob, "portrait", false)), /own/, "not Ann's goblin");
  assert.equal(mayEdit(gm, gob, "token", true), null, "GMs always may");
  const { token } = mira();
  assert.equal(mayEdit(ann, token, "portrait", true), null);
  assert.match(
    String(mayEdit(ann, token, "token", false)),
    /not allowed/,
    "token editor off for players",
  );
  assert.equal(mayEdit(ann, token, "voice", true), null);
  token.parent = { active: false };
  assert.match(String(mayEdit(ann, token, "portrait", false)), /active scene/);
});

test("only images this module saved in this world can be saved onto a character", () => {
  assert.ok(isOwnMediaPath("worlds/keep/assets/noodlr-out/portraits/a.webp"));
  assert.ok(!isOwnMediaPath("https://evil.example/a.webp"));
  assert.ok(!isOwnMediaPath("worlds/other/assets/noodlr-out/portraits/a.webp"));
  assert.ok(!isOwnMediaPath("worlds/keep/assets/noodlr-out/../../../Config/options.json"));
  assert.ok(!isOwnMediaPath("data:image/png;base64,AAAA"));
});
