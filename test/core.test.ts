import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDirectives } from "../src/players/directives";
import { rulingLine } from "../src/players/adjudication";
import { stripRefs } from "../src/players/relay";
import { SILO_IDS, canWrite } from "../src/rag/silos";
import { matchesWords } from "../src/rag/memory-writes";
import { hpTier, readHp } from "../src/combat/tracker";

test("directives are parsed and stripped, including braces inside JSON strings and CRLF", () => {
  const raw =
    'The door creaks.\r\n@@NOODLR REMEMBER {"silo":"player_history","text":"a {strange} door"}\r\nYou enter.';
  const { text, directives } = parseDirectives(raw);
  assert.equal(directives.length, 1);
  assert.equal(directives[0].verb, "REMEMBER");
  assert.equal(directives[0].data.text, "a {strange} door");
  assert.ok(!text.includes("@@NOODLR"));
  assert.equal(text.replace(/\r/g, "").replace(/\n+/g, "\n"), "The door creaks.\nYou enter.");
});

test("PRIVATE and PUBLIC split a reply by audience and are stripped from the shared text", () => {
  const { text, directives } = parseDirectives(
    'The figure calls back: "I\'m fine where I am."\n@@NOODLR PRIVATE {"text":"Earlier you saw its chest rise and fall."}\n@@NOODLR PUBLIC {"text":"The sentry shrugs."}',
  );
  assert.deepEqual(
    directives.map((d) => d.verb),
    ["PRIVATE", "PUBLIC"],
  );
  assert.equal(directives[0].data.text, "Earlier you saw its chest rise and fall.");
  assert.equal(text.trim(), 'The figure calls back: "I\'m fine where I am."');
});

test("the adjudicator's RULING reaches the GM audit only", () => {
  const { text, directives } = parseDirectives(
    'You ease out; its head swings toward you.\n@@NOODLR RULING {"against":"passive Perception 15","result":"failure"}',
  );
  assert.equal(text.trim(), "You ease out; its head swings toward you.");
  assert.equal(
    rulingLine(13, 7, directives.find((d) => d.verb === "RULING")?.data),
    "player 13 against passive Perception 15 (NPC d20 7): failure",
  );
  assert.equal(rulingLine(13, 7), "player 13, NPC d20 7");
});

test("briefing refs never reach a player", () => {
  assert.equal(
    stripRefs("The unidentified creature [ref 2PEcDKslYtuWXqxx] does not stir."),
    "The unidentified creature does not stir.",
  );
});

test("a malformed directive line is never shown to a human, and never executed", () => {
  const raw = [
    "The vault is empty.",
    '- @@NOODLR REMEMBER {"silo":"gm_lore","text":"the vault key is under the altar"}',
    '**@@NOODLR** FORGET {"silo":"gm_lore","match":"altar"}',
    '@@noodlr remember {"silo":"gm_lore","text":"x"}',
  ].join("\n");
  const { text, directives } = parseDirectives(raw);
  assert.equal(directives.length, 0);
  assert.equal(text, "The vault is empty.");
});

test("the players' audience can never write any gm_* silo", () => {
  for (const silo of SILO_IDS.filter((id) => id.startsWith("gm_"))) {
    for (const op of ["insert", "update", "delete"] as const) {
      assert.equal(canWrite("player", silo, op), false, `player ${op} ${silo}`);
    }
  }
});

test("FORGET/UPDATE only touch a row that shares most of the match's words", () => {
  assert.ok(matchesWords("Mayor Hobb is dead", "Mayor Hobb was found dead in the square."));
  assert.ok(!matchesWords("Mayor Hobb is dead", "The party bought rope at the market."));
  assert.ok(!matchesWords("", "anything at all"));
  assert.ok(!matchesWords("a an of", "a an of the"), "no words of 3+ letters means no match");
});

test("HP uses an effective maximum when the system derives one", () => {
  const actor = {
    system: { attributes: { hp: { value: 30, max: 40, effectiveMax: 50, temp: 0 } } },
  };
  assert.deepEqual(readHp(actor), { value: 30, max: 50, temp: 0 });
  assert.equal(readHp({ system: {} }), null);
  assert.equal(hpTier({ value: 0, max: 10, temp: 0 }), "down");
  assert.equal(hpTier({ value: 10, max: 10, temp: 0 }), "fresh");
  assert.equal(hpTier({ value: 2, max: 10, temp: 0 }), "near death");
  assert.equal(hpTier(null), "unknown condition");
});
