// Writes a playtest probe that tries a fight's area on the live scene without installing it:
//   node scripts/build-zone-probe.mjs <out.js>
// As the GM, the installed combat entry off for the while: the Fighter next to the Worg, a fight
// started between them; who is in it with what initiative; the Cleric at 70 ft, then at 45 ft; the
// Rogue shooting from outside. Then combat, chat lines, ledger pages, tokens and setting put back.

import { build } from "esbuild";
import { writeFileSync } from "node:fs";

const [out] = process.argv.slice(2);
const result = await build({
  stdin: {
    contents: `export { startCombatAround, reinforce, joinFight, sightings } from "./src/combat/entry";
export { drawnIn } from "./src/combat/attack-relay";
export { heldByFight, zoneOf, letOutsidersMove } from "./src/combat/zone";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  globalName: "NoodlrZone",
  target: "es2022",
  write: false,
  logLevel: "error",
});
writeFileSync(
  out,
  `async () => {
${result.outputFiles[0].text}
  const scene = canvas.scene;
  const g = scene.grid.size;
  const tok = (n) => scene.tokens.find((t) => t.name === n);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  if (game.combats.size) return { error: "a combat exists; not touching the scene" };
  const pcs = ["PT Fighter", "PT Cleric", "PT Rogue", "PT Wizard"].map(tok);
  const homes = pcs.map((t) => ({ t, x: t.x, y: t.y }));
  const auto = game.settings.get("noodlr", "combat.autoStart");
  const chat = new Set(game.messages.map((m) => m.id));
  const ledger = game.journal.find((j) => j.getFlag("noodlr", "ledger"));
  const pages = new Set(ledger?.pages.map((p) => p.id) ?? []);
  const worg = tok("Worg");
  const w = { i: Math.round(worg.x / g) + worg.width - 1, j: Math.round(worg.y / g) };
  const put = async (t, i, j) => { await t.move({ x: i * g, y: j * g, action: "displace" }, { animate: false }); await sleep(400); if (Math.round(t._source.x / g) !== i || Math.round(t._source.y / g) !== j) throw new Error(t.name + " did not get to " + i + "," + j); };
  const log = [];
  const who = (c) => c.turns.map((x) => x.name + " " + x.initiative + (x.hidden ? " (unseen)" : ""));
  try {
    await game.settings.set("noodlr", "combat.autoStart", false);
    const [fighter, cleric, rogue] = pcs;
    await put(fighter, w.i + 1, w.j);
    await sleep(800);
    await NoodlrZone.startCombatAround(scene, [worg, fighter], "Probe.");
    await sleep(1500);
    const c = game.combats.find((x) => x.scene?.id === scene.id);
    log.push("started " + c?.started + ", round " + c?.round + ", acting " + c?.combatant?.name + ", without initiative " + c?.turns.filter((x) => x.initiative === null).length);
    log.push("order: " + who(c).join("; "));
    const zone = NoodlrZone.zoneOf(c);
    const near = scene.tokens.filter((t) => t.actor && !c.combatants.some((x) => x.tokenId === t.id)).map((t) => t.name + " " + Math.round(Math.min(...zone.points.map((p) => canvas.grid.measurePath([p, { x: t.x + g / 2, y: t.y + g / 2 }]).distance))) + " ft");
    log.push("not in it: " + near.join("; "));
    log.push("held to turns: Fighter " + NoodlrZone.heldByFight(fighter) + ", Cleric " + NoodlrZone.heldByFight(cleric));
    const acting = c.combatant.id;
    await put(cleric, w.i + 1 + 14, w.j + 1);
    await NoodlrZone.reinforce(c, []);
    log.push("Cleric at 70 ft: in the fight " + c.combatants.some((x) => x.tokenId === cleric.id));
    await put(cleric, w.i + 1 + 9, w.j + 1);
    await NoodlrZone.reinforce(c, []);
    await sleep(500);
    const cc = c.combatants.find((x) => x.tokenId === cleric.id);
    log.push("Cleric at 45 ft: in the fight " + Boolean(cc) + ", initiative " + cc?.initiative + "; turn still with the same creature " + (c.combatant?.id === acting));
    const inIt = (t) => c.combatants.some((x) => x.tokenId === t.id);
    const drawn = NoodlrZone.drawnIn(rogue, [worg], inIt);
    await NoodlrZone.joinFight(c, drawn);
    log.push("Rogue shoots from outside: drawn in " + drawn.map((t) => t.name).join(", ") + ", initiative " + c.combatants.find((x) => x.tokenId === rogue.id)?.initiative);
    const hooks = () => Hooks.events.preMoveToken.filter((e) => String(e.fn).includes("NotYourTurn")).length;
    const before = hooks();
    NoodlrZone.letOutsidersMove();
    log.push("Not Your Turn! move tests: " + before + " before, " + hooks() + " unwrapped after; all move tests " + Hooks.events.preMoveToken.length);
  } catch (e) {
    log.push("ERROR " + e.stack);
  } finally {
    for (const c of [...game.combats]) await c.delete();
    for (const h of homes) await h.t.move({ x: h.x, y: h.y, action: "displace" }, { animate: false });
    await sleep(1500);
    const added = game.messages.filter((m) => !chat.has(m.id)).map((m) => m.id);
    if (added.length) await ChatMessage.deleteDocuments(added);
    const wrote = ledger?.pages.filter((p) => !pages.has(p.id)).map((p) => p.id) ?? [];
    if (wrote.length) await ledger.deleteEmbeddedDocuments("JournalEntryPage", wrote);
    await game.settings.set("noodlr", "combat.autoStart", auto);
  }
  log.push("put back: " + (homes.every((h) => h.t.x === h.x && h.t.y === h.y) && game.settings.get("noodlr", "combat.autoStart") === auto) + ", combats " + game.combats.size);
  return log;
}
`,
);
console.log(`wrote ${out}`);
