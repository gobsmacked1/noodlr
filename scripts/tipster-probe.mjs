// Writes a playtest probe that prints the live briefing (Tipster) a player and a GM would get with
// a given token speaking. Read-only.   node scripts/tipster-probe.mjs <out.js> "<token>" "<user>"
import { build } from "esbuild";
import { writeFileSync } from "node:fs";

const [out, tokenName = "PT Cleric", userName = "Guest1"] = process.argv.slice(2);
const result = await build({
  stdin: {
    contents: 'export { buildTipsterBlock } from "./src/tipster/scene";',
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  globalName: "NoodlrTipsterProbe",
  target: "es2022",
  write: false,
  logLevel: "warning",
});
writeFileSync(
  out,
  `async () => {
${result.outputFiles[0].text}
  const token = canvas.scene.tokens.find((t) => t.name === ${JSON.stringify(tokenName)});
  const user = game.users.getName(${JSON.stringify(userName)});
  const player = NoodlrTipsterProbe.buildTipsterBlock({ caller: "player", userName: user?.name, speakers: [token], askUser: user });
  const gm = NoodlrTipsterProbe.buildTipsterBlock({ caller: "gm", userName: game.user.name, speakers: [token] });
  return { player, gm };
}
`,
);
console.log(`wrote ${out}`);
