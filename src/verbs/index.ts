// The verb layer's public surface. Core verbs register at init; a verb pack (a separate module,
// e.g. noodlr-tools-dnd5e) registers either through `game.modules.get("noodlr").api.verbs.register`
// or by listening for the `noodlr.registerVerbs` hook, which fires once at `ready` with the same
// registrar. Detect and enhance: noodlr works with no pack installed.

import { registerCoreGmVerbs } from "./core-gm";
import { registerCorePlayerVerbs } from "./core-player";
import { runVerb } from "./executor";
import { listVerbs, registerVerb } from "./registry";
import type { ActResult, VerbDefinition } from "./types";

export const REGISTER_VERBS_HOOK = "noodlr.registerVerbs";

export interface VerbApi {
  /** Register one verb; false (with a console warning) when refused. */
  register(def: VerbDefinition): boolean;
  /** Names and audiences of every registered verb. */
  list(): { name: string; audience: string; summary: string }[];
  /**
   * Run one GM verb from a companion module's code (GM clients): checked, executed and written to the
   * action ledger with its undo, attributed to `source` (the module id). Hidden verbs run only here.
   */
  run(
    name: string,
    args: Record<string, unknown>,
    opts: { source: string; scene?: any },
  ): Promise<ActResult>;
}

export const verbApi: VerbApi = {
  register: registerVerb,
  list: () =>
    listVerbs()
      .filter((v) => !v.hidden)
      .map((v) => ({ name: v.name, audience: v.audience, summary: v.summary })),
  run: runVerb,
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
