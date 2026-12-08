// The verb layer's public surface. Core verbs register at init; a verb pack (a separate module,
// e.g. noodlr-tools-dnd5e) registers either through `game.modules.get("noodlr").api.verbs.register`
// or by listening for the `noodlr.registerVerbs` hook, which fires once at `ready` with the same
// registrar. Detect and enhance: noodlr works with no pack installed.

import { registerCoreGmVerbs } from "./core-gm";
import { registerCorePlayerVerbs } from "./core-player";
import { listVerbs, registerVerb } from "./registry";
import type { VerbDefinition } from "./types";

export const REGISTER_VERBS_HOOK = "noodlr.registerVerbs";

export interface VerbApi {
  /** Register one verb; false (with a console warning) when refused. */
  register(def: VerbDefinition): boolean;
  /** Names and audiences of every registered verb. */
  list(): { name: string; audience: string; summary: string }[];
}

export const verbApi: VerbApi = {
  register: registerVerb,
  list: () => listVerbs().map((v) => ({ name: v.name, audience: v.audience, summary: v.summary })),
};

export function registerCoreVerbs(): void {
  registerCoreGmVerbs();
  registerCorePlayerVerbs();
}

/** Let verb packs register. Called once from noodlr's `ready`. */
export function announceVerbRegistry(): void {
  Hooks.callAll(REGISTER_VERBS_HOOK, verbApi);
}

export { buildVerbManifest } from "./manifest";
export { executeActs, formatActResults } from "./executor";
export { undoLedgerEntry, listLedger, LEDGER_HOOK } from "./ledger";
export type { ActResult, VerbContext, VerbDefinition } from "./types";
