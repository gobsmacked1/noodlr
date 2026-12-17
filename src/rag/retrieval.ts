// Retrieval at prompt-assembly time: query the configured silos, budget the results by
// token estimate, and format a single labeled context block. Degrades gracefully — if
// the service is unreachable the module keeps playing (no memory) and says so once.

import { MODULE_ID, RAG_SETTINGS, log } from "../constants";
import {
  getEmbedOverride,
  getQuerySilos,
  getRagClient,
  getRagTuning,
  isRagEnabled,
  isRerankEnabled,
  getRerankTopN,
} from "./config";
import { decomposeQuery } from "./agent-mode";
import { rerankDocuments } from "../providers/rerank";
import { bumpStats } from "../util/stats";
import type { RagHit } from "./client";
import { isCombatActive } from "../combat/tracker";
import {
  isSiloId,
  precedenceRank,
  retrievalKind,
  RETRIEVAL_KIND_LABEL,
  type SiloId,
} from "./silos";
import { isRetracted } from "./retraction";

/** Rough token estimate (~4 chars/token) — good enough for budgeting. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

let offlineNotified = false;

/**
 * Result of a retrieval pass. `block` is the labeled context (null when nothing usable was
 * produced). `queried` distinguishes "we actually ran a query" from "we skipped it" (disabled,
 * not GM, empty query, or the service was offline) — the web-search fallback must only consider
 * confidence when we genuinely queried and came up short.
 */
export interface RetrievalResult {
  block: string | null;
  /** Best relevance score among returned hits (backend-scaled); null when there were no hits. */
  topScore: number | null;
  hitCount: number;
  queried: boolean;
}

const NOT_QUERIED: RetrievalResult = { block: null, topScore: null, hitCount: 0, queried: false };

/**
 * Retrieve a labeled memory block for the given query. See {@link RetrievalResult}. Degrades
 * gracefully — a disabled/offline/empty case returns a not-queried result and the caller plays on.
 */
export async function retrieveContext(
  query: string,
  signal?: AbortSignal,
  opts: { silos?: SiloId[] } = {},
): Promise<RetrievalResult> {
  if (!isRagEnabled()) return NOT_QUERIED;
  // GM-only gate: memory is a GM-gated resource. Only the GM's client ever contacts
  // noodlr-memory, so the shared secret stays off player machines and shared chat isn't
  // written N times over. A player-initiated generation simply runs without a memory block.
  // (The players-only bot runs ON the GM's client via the relay, so this still holds — but it
  // must pass `opts.silos = PLAYER_QUERY_SILOS` so gm_* is never queried on a player's behalf.)
  if (!game.user?.isGM) return NOT_QUERIED;
  const trimmed = query.trim();
  if (!trimmed) return NOT_QUERIED;

  const client = getRagClient();
  // Copy: getQuerySilos()/the shared query consts are mutated below; never mutate the source.
  const silos = [...(opts.silos ?? getQuerySilos())];
  // During combat, always consult the rules silo (adjudication is frequent).
  if (isCombatActive() && isSiloId("system_rules") && !silos.includes("system_rules")) {
    silos.push("system_rules");
  }
  const { topK, hybrid, tokenBudget } = getRagTuning();
  const embed = getEmbedOverride();
  const agentMode = (game.settings.get(MODULE_ID, RAG_SETTINGS.agentMode) as boolean) ?? false;

  let searchTexts = [trimmed];
  let entities: string[] = [];
  if (agentMode) {
    const decomposed = await decomposeQuery(trimmed);
    searchTexts = decomposed.searchTexts;
    entities = decomposed.entities;
  }

  let hits: RagHit[];
  try {
    const result = await client.query(
      { collections: silos, searchTexts, entities, topK, hybrid, embed },
      signal,
    );
    // Known errors a GM retracted are kept in the store for audit, never fed back to a bot.
    hits = (result.hits ?? []).filter((h) => !isRetracted(h));
    bumpStats({ ragQueries: 1, ragHits: hits.length });
    offlineNotified = false;
  } catch (err) {
    if (!offlineNotified) {
      offlineNotified = true;
      log("memory service unreachable; continuing without long-term memory:", err);
      ui.notifications?.warn(game.i18n.localize("NOODLR.Rag.Offline"));
    }
    return NOT_QUERIED;
  }

  // Confidence signal for the web-search fallback: the best raw hit score (pre-budget/pre-dedupe).
  const topScore = hits.length ? Math.max(...hits.map((h) => Number(h.score) || 0)) : null;

  if (hits.length === 0) {
    return { block: null, topScore: null, hitCount: 0, queried: true };
  }
  hits = await maybeRerank(trimmed, hits, signal);
  const block = formatContextBlock(hits, tokenBudget);
  if (block) bumpStats({ ragInjectedChars: block.length });
  return { block, topScore, hitCount: hits.length, queried: true };
}

/**
 * Plain memory texts for a companion module (`api.memory.recall`): only the named silos (no rules
 * silo added in combat, no agent-mode decomposition), retracted rows dropped, best first. GM
 * clients only; an empty list when memory is off, offline, or nothing matched.
 */
export async function recallTexts(
  query: string,
  silos: SiloId[],
  opts: { limit?: number; signal?: AbortSignal } = {},
): Promise<string[]> {
  const trimmed = query.trim().slice(0, 500);
  if (!isRagEnabled() || !game.user?.isGM || !trimmed || silos.length === 0) return [];
  const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? 4)), 12);
  const { hybrid } = getRagTuning();
  try {
    const result = await getRagClient().query(
      {
        collections: silos,
        searchTexts: [trimmed],
        entities: [],
        topK: limit,
        hybrid,
        embed: getEmbedOverride(),
      },
      opts.signal,
    );
    const hits = (result.hits ?? []).filter((h) => !isRetracted(h));
    bumpStats({ ragQueries: 1, ragHits: hits.length });
    const seen = new Set<string>();
    const texts: string[] = [];
    for (const h of hits) {
      const text = (h.text ?? "").trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      texts.push(text);
    }
    return texts.slice(0, limit);
  } catch (err) {
    log("memory recall failed:", err);
    return [];
  }
}

/**
 * Refine hit ordering with a cross-encoder rerank model (if enabled), keeping the top N. A
 * failed/absent rerank leaves the original hybrid ranking untouched.
 */
async function maybeRerank(query: string, hits: RagHit[], signal?: AbortSignal): Promise<RagHit[]> {
  if (!isRerankEnabled() || hits.length <= 1) return hits;
  const docs = hits.map((h) => (h.text ?? "").trim());
  const ranked = await rerankDocuments(query, docs, getRerankTopN(), signal);
  if (!ranked || ranked.length === 0) return hits;
  const kept = ranked.map((r) => hits[r.index]).filter((h): h is RagHit => Boolean(h));
  bumpStats({ rerankCalls: 1, rerankKept: kept.length });
  return kept;
}

function formatContextBlock(hits: RagHit[], tokenBudget: number): string | null {
  const header =
    "# Retrieved campaign memory\n" +
    "Authoritative reference retrieved from the campaign's memory. Use it to stay consistent; quote only when it matters.\n" +
    "Each entry is tagged with what it is. Where a [character sheet] entry and a [rulebook] entry " +
    "disagree about a specific creature, character, or item, the sheet wins: it is this table's " +
    "deliberate customization, and the rulebook is the generic default it was customized away from.\n";
  let used = estimateTokens(header);
  const lines: string[] = [];
  const seen = new Set<string>();

  // Sheets first, relevance order preserved inside each group (Array#sort is stable). A precedence
  // that held only when everything fit in the budget would be no precedence at all — so when the
  // budget runs out it is published rules that get trimmed, never the table's own sheets.
  const ordered = [...hits].sort(
    (a, b) => precedenceRank(a.collection) - precedenceRank(b.collection),
  );

  for (const hit of ordered) {
    const text = (hit.text ?? "").trim();
    if (!text || seen.has(text)) continue;
    const source =
      typeof hit.metadata?.sourceName === "string" ? ` (${hit.metadata.sourceName})` : "";
    const tag = RETRIEVAL_KIND_LABEL[retrievalKind(hit.collection)];
    const line = `- [${tag}] ${text}${source}`;
    const cost = estimateTokens(line);
    if (used + cost > tokenBudget) break;
    used += cost;
    seen.add(text);
    lines.push(line);
  }

  if (lines.length === 0) return null;
  return `${header}\n${lines.join("\n")}`;
}
