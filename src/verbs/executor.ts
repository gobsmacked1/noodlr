// Dispatch of `@@NOODLR ACT {"verb": ..., ...}` directives. Runs on a GM client only: the GM who
// gave the order in their chat panel, or the primary GM answering a relayed player question. The
// trust boundary is here, in code: a verb runs only for the audience it was registered for, and
// the audience comes from who is asking (the socket sender / the GM's own client), never from the
// model's text.

import { warn } from "../constants";
import type { Directive } from "../players/directives";
import { writeLedger } from "./ledger";
import { getVerb, validateArgs } from "./registry";
import { VerbError, type ActResult, type VerbContext } from "./types";

/** More than this in one reply is a model running away with itself, not an instruction. */
const MAX_ACTS_PER_TURN = 8;
const GENERIC_PLAYER_FAILURE = "That didn't work.";

function fail(verb: string, summary: string, playerMessage: string): ActResult {
  return { verb, ok: false, summary, playerMessage, reversible: false };
}

async function runOne(data: Record<string, unknown>, ctx: VerbContext): Promise<ActResult> {
  const name = String(data.verb ?? "")
    .trim()
    .toLowerCase();
  const def = getVerb(name);
  if (!def) return fail(name || "?", `Unknown action "${name}".`, GENERIC_PLAYER_FAILURE);
  if (def.audience !== ctx.audience) {
    const who = ctx.audience === "player" ? "players" : "the GM co-pilot";
    return fail(name, `"${name}" is not available to ${who}.`, GENERIC_PLAYER_FAILURE);
  }
  if (ctx.allow && !ctx.allow.includes(name)) {
    return fail(name, `"${name}" is not available here.`, GENERIC_PLAYER_FAILURE);
  }
  if (def.hidden && !ctx.internal) {
    return fail(name, `Unknown action "${name}".`, GENERIC_PLAYER_FAILURE);
  }
  try {
    const args = validateArgs(def, data);
    const refusal = def.precondition?.(args, ctx);
    if (refusal) throw new VerbError(refusal, refusal);
    const outcome = await def.execute(args, ctx);
    const ledgerUuid = await writeLedger(
      {
        verb: name,
        args,
        by: { id: String(ctx.user?.id ?? ""), name: String(ctx.user?.name ?? "?") },
        audience: ctx.audience,
        source: ctx.source,
        summary: outcome.summary,
      },
      outcome.undo,
    );
    return {
      verb: name,
      ok: true,
      summary: outcome.summary,
      playerMessage: outcome.playerSummary ?? outcome.summary,
      ledgerUuid: ledgerUuid ?? undefined,
      reversible: outcome.undo.length > 0 && Boolean(ledgerUuid),
      modelNote: outcome.modelNote,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // A verb pack cannot import VerbError: any error carrying a playerMessage is a refusal too.
    const said = (err as { playerMessage?: unknown })?.playerMessage;
    const refusal = err instanceof VerbError || typeof said === "string";
    if (!refusal) warn(`verbs: ${name} failed: ${msg}`);
    const player =
      err instanceof VerbError
        ? (err.playerMessage ?? GENERIC_PLAYER_FAILURE)
        : typeof said === "string"
          ? said
          : GENERIC_PLAYER_FAILURE;
    return fail(name, msg, player);
  }
}

/** Execute every ACT directive in order. Other directive verbs are ignored here. */
export async function executeActs(directives: Directive[], ctx: VerbContext): Promise<ActResult[]> {
  if (!game.user?.isGM) return [];
  const acts = directives.filter((d) => d.verb === "ACT");
  if (acts.length > MAX_ACTS_PER_TURN) {
    warn(`verbs: ${acts.length} actions in one reply; only the first ${MAX_ACTS_PER_TURN} run`);
  }
  const results: ActResult[] = [];
  for (const d of acts.slice(0, MAX_ACTS_PER_TURN)) results.push(await runOne(d.data, ctx));
  return results;
}

/**
 * Run one GM verb from a companion module's own code (`api.verbs.run`): checked, executed and
 * ledgered like any other, attributed to `source` ("pack:<module id>"). GM clients only.
 */
export async function runVerb(
  name: string,
  args: Record<string, unknown>,
  opts: { source: string; scene?: any },
): Promise<ActResult> {
  if (!game.user?.isGM) return fail(name, "Only a Gamemaster's client runs actions.", "");
  const def = getVerb(String(name ?? "").toLowerCase());
  if (def && def.audience !== "gm")
    return fail(name, `"${name}" is a player action; only GM actions run this way.`, "");
  const source = `pack:${String(opts?.source ?? "unknown").slice(0, 60)}`;
  const ctx: VerbContext = {
    audience: "gm",
    user: game.user,
    scene: opts?.scene ?? (globalThis as any).canvas?.scene ?? null,
    source,
    autonomous: true,
    internal: true,
  };
  return runOne({ ...(args ?? {}), verb: name }, ctx);
}

/** One line per result, for the model's history and the roll/act continuation. */
export function formatActResults(results: ActResult[]): string {
  return results
    .map((r) => {
      const note = r.modelNote ? ` [${r.modelNote}]` : "";
      return `- ${r.verb}: ${r.ok ? "done" : "FAILED"} — ${r.summary}${note}`;
    })
    .join("\n");
}
