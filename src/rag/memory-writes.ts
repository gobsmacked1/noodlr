// Bot-driven memory writes (REMEMBER / UPDATE / FORGET), executed on the GM's client only and
// enforced against the access matrix (silos.ts). A bot can never mutate a silo it isn't entitled to;
// the players-bot in particular has zero write access to gm_*. Every write is audited to the GM.
//
// UPDATE/FORGET target a memory by a fuzzy `match` query (the model doesn't know internal ids): we
// retrieve the best candidates in that silo and act on the first that shares most of the match's
// words (`matchesWords`). If none does, we no-op rather than guess — destructive actions never fall
// back to "delete something arbitrary".

import { getEmbedOverride, getRagClient, isRagEnabled } from "./config";
import { IMPORTANCE, withImportance } from "./importance";
import { canWrite, isSiloId, writableSilos, type MemoryAudience } from "./silos";
import { RagClientError } from "./client";
import type { Directive } from "../players/directives";
import { auditToGM } from "../util/audit";
import { bumpStats } from "../util/stats";
import { sanitizeUserText } from "../util/sanitize";
import { log } from "../constants";

export interface WriteResult {
  ok: boolean;
  /** Short human summary (also audited). */
  message: string;
}

const MAX_WRITE_CHARS = 2000;

/** Provenance for a bot-authored row: a deliberate write, but below anything a human curated. */
function writeMetadata(audience: MemoryAudience): Record<string, unknown> {
  return withImportance(
    { source: "bot-write", audience, ts: Date.now() },
    IMPORTANCE.assistantWrite,
  );
}

/**
 * Execute one memory directive with matrix enforcement + audit. `audience` is the bot acting
 * ("gm" or "player"). Returns a result; never throws (failures are logged/audited).
 */
export async function applyMemoryDirective(
  audience: MemoryAudience,
  directive: Directive,
): Promise<WriteResult> {
  if (!["REMEMBER", "UPDATE", "FORGET"].includes(directive.verb))
    return { ok: false, message: "not a memory write" };
  if (!isRagEnabled()) return { ok: false, message: "memory disabled" };

  const data = directive.data ?? {};
  const siloRaw = String((data as any).silo ?? "");
  if (!isSiloId(siloRaw)) {
    return reject(`unknown silo "${siloRaw}"`, audience, directive.verb);
  }
  const silo = siloRaw;
  const op =
    directive.verb === "REMEMBER" ? "insert" : directive.verb === "UPDATE" ? "update" : "delete";

  if (!canWrite(audience, silo, op)) {
    return reject(`${audience} bot may not ${op} ${silo}`, audience, directive.verb);
  }

  const client = getRagClient();
  const embed = getEmbedOverride();
  const text = sanitizeUserText(String((data as any).text ?? ""), { maxLength: MAX_WRITE_CHARS });
  const match = sanitizeUserText(String((data as any).match ?? ""), {
    maxLength: 400,
    allowNewlines: false,
  });

  try {
    if (directive.verb === "REMEMBER") {
      if (!text) return reject("empty REMEMBER text", audience, directive.verb);
      const res = await client.ingest(silo, [{ text, metadata: writeMetadata(audience) }], embed);
      bumpStats({ ingestDocs: res?.inserted ?? 1, ingestChunks: res?.chunks ?? 0 });
      return audit(true, `${audience} remembered → ${silo}: ${clip(text)}`);
    }

    // UPDATE / FORGET both need to find the target row first. Ranking alone always returns
    // *something* from a non-empty silo (and favours recent, important rows), so a candidate must
    // also share most of the match's words before a destructive write may touch it.
    if (!match) return reject(`${directive.verb} requires "match"`, audience, directive.verb);
    const found = await client.query(
      { collections: [silo], searchText: match, topK: 5, hybrid: true, embed },
      undefined,
    );
    const hit = (found.hits ?? []).find((h) => h?.id && matchesWords(match, h.text ?? ""));
    if (!hit?.id)
      return audit(false, `${directive.verb} on ${silo}: no match for "${clip(match)}"`);

    if (directive.verb === "FORGET") {
      await client.delete(silo, { ids: [hit.id] });
      return audit(true, `${audience} forgot from ${silo}: ${clip(hit.text ?? match)}`);
    }

    // UPDATE = replace: delete the matched row, insert the new text, and put the old row back if
    // the insert fails (delete first: the service skips text whose hash is already stored).
    if (!text) return reject("empty UPDATE text", audience, directive.verb);
    await client.delete(silo, { ids: [hit.id] });
    let res;
    try {
      res = await client.ingest(silo, [{ text, metadata: writeMetadata(audience) }], embed);
    } catch (err) {
      await client
        .ingest(silo, [{ text: hit.text ?? "", metadata: hit.metadata ?? {} }], embed)
        .catch(() => undefined);
      throw err;
    }
    bumpStats({ ingestDocs: res?.inserted ?? 1, ingestChunks: res?.chunks ?? 0 });
    return audit(true, `${audience} updated ${silo}: ${clip(text)}`);
  } catch (err) {
    const msg = err instanceof RagClientError ? err.message : String(err);
    log("memory write failed:", msg);
    return audit(false, `${directive.verb} on ${silo} failed: ${msg}`);
  }
}

/** Apply every write directive in a list; adjudication/GM turns can produce several. */
export async function applyMemoryDirectives(
  audience: MemoryAudience,
  directives: Directive[],
): Promise<void> {
  for (const d of directives) {
    if (d.verb === "ADJUDICATE" || d.verb === "ACT" || d.verb === "PRIVATE") continue; // not a memory write
    await applyMemoryDirective(audience, d);
  }
}

function reject(reason: string, audience: MemoryAudience, verb: string): WriteResult {
  return audit(false, `${audience} ${verb} denied: ${reason}`);
}

function audit(ok: boolean, message: string): WriteResult {
  void auditToGM(message);
  return { ok, message };
}

/** Words of 3+ letters/digits, lowercased — enough to tell "the same fact" from "a nearby row". */
function words(s: string): string[] {
  return s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
}

/**
 * True when a candidate row contains at least half of the match's distinct words (and at least
 * one). Deliberately lexical and backend-independent: a vector score's scale differs between the
 * service and RAG Lite, and hybrid ranking boosts recency and importance over relevance.
 */
export function matchesWords(match: string, candidate: string): boolean {
  const wanted = [...new Set(words(match))];
  if (wanted.length === 0) return false;
  const have = new Set(words(candidate));
  const hits = wanted.filter((w) => have.has(w)).length;
  return hits >= Math.max(1, Math.ceil(wanted.length / 2));
}

function clip(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 120 ? `${t.slice(0, 120)}…` : t;
}

/**
 * A compact capability block telling a bot it MAY manage long-term memory via directives. Injected
 * as a separate system message (so the verbatim DM prompt is untouched). Only lists silos the given
 * audience can actually write, and stresses "durable state, not chatter/rules".
 */
export function buildMemoryToolsPrompt(audience: MemoryAudience): string {
  const silos = writableSilos(audience).join(", ");
  return (
    "# Memory tools (optional)\n" +
    "You may durably RECORD, REVISE, or REMOVE concrete world-state facts in long-term memory by " +
    "ending your reply with one or more directive lines. Players never see them (they are stripped " +
    "before display). Use these ONLY for durable state worth recalling across sessions — a fact " +
    "established, an item gained/lost, an NPC's status change, a quest step, a revealed or newly " +
    "hidden secret. NEVER for rules explanations, brainstorming, general chat, or transient narration.\n" +
    '- Record:  @@NOODLR REMEMBER {"silo":"<silo>","text":"<one concise fact>"}\n' +
    '- Revise:  @@NOODLR UPDATE {"silo":"<silo>","match":"<text identifying the fact>","text":"<corrected fact>"}\n' +
    '- Remove:  @@NOODLR FORGET {"silo":"<silo>","match":"<text identifying the fact>"}\n' +
    "Route by WHO KNOWS the fact: gm_* = no player knows it yet (secrets, villain plans, unrevealed " +
    "truths); player_* = at least one player already knows it. Emit nothing if there is no durable " +
    "change.\n" +
    `Writable silos: ${silos}.`
  );
}
