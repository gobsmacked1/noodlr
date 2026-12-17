// Bot-to-bot adjudication (P3). When the players-bot decides a request needs privileged truth it
// asks the player to roll and emits an ADJUDICATE directive; the GM client registers a PENDING
// adjudication keyed to that user. The player then rolls from their sheet -> a real Foundry chat
// message -> we capture the total (from the chat-log we already sniff), reconcile it with the
// gm_* secret memory the players-bot cannot see, run a real d20 for any NPC opposition, and post the
// tier-appropriate result back to the party. The whole thing runs on the GM's client; the secret
// never leaves it except as the earned reveal. Every adjudication is audited to the GM.

import { MODULE_ID, log } from "../constants";
import { getFeatureConfig } from "../providers/config";
import { chatCompletion } from "../providers/chat-client";
import { isConfigured, type ChatMessage } from "../providers/types";
import { retrieveContext } from "../rag/retrieval";
import { GM_SECRET_SILOS } from "../rag/silos";
import { ADJUDICATION_RULES, getAdjudicationPrompt } from "./prompts";
import { firstDirective, parseDirectives } from "./directives";
import { applyMemoryDirective } from "../rag/memory-writes";
import { postPlayerResult, stripRefs } from "./relay";
import { sanitizeUserText } from "../util/sanitize";
import { auditToGM } from "../util/audit";
import { userAndGms } from "../util/gm";
import { sheetNotes } from "../actors/sheet";
import { buildRulesetBlock } from "../system/ruleset";

/** How long a pending check stays open awaiting the player's real roll. */
const PENDING_TTL_MS = 180_000;

export interface PendingAdjudication {
  requestId: string;
  userId: string;
  askUserName: string;
  pc: string;
  target: string;
  skill: string;
  question: string;
  /** The token the check is about, when the players' bot named one the asker perceives. */
  targetUuid?: string;
  expiresAt: number;
}

const SHEET_CHARS = 1500;

/** What the target token really is, for the adjudicator's eyes only; null when unknown. */
function targetIdentity(uuid?: string): { name: string; text: string } | null {
  if (!uuid) return null;
  const doc = (globalThis as any).fromUuidSync?.(uuid);
  if (!doc?.actor) return null;
  const actorName = String(doc.actor.name ?? "");
  const name = String(doc.name ?? actorName);
  const notes = sheetNotes(doc.actor)?.slice(0, SHEET_CHARS) ?? "";
  const text =
    `The target is the token "${name}"${actorName && actorName !== name ? `, a "${actorName}"` : ""}.` +
    (notes ? `\nIts sheet says:\n${notes}` : "");
  return { name: actorName || name, text };
}

// Keyed by the asking user's id — at most one open check per player at a time (a new one supersedes).
const pending = new Map<string, PendingAdjudication>();
let captureHooked = false;
/** Chat message ids of rolls that answered a pending check (newest last, capped). */
const claimed: string[] = [];

/** True when this roll answered a check the players' bot asked for: its result is posted here. */
export function claimedByAdjudication(messageId: string): boolean {
  return claimed.includes(messageId);
}

/** Register a pending check for a user (called when the players-bot emits an ADJUDICATE directive). */
export function registerPendingAdjudication(p: Omit<PendingAdjudication, "expiresAt">): void {
  pending.set(p.userId, { ...p, expiresAt: Date.now() + PENDING_TTL_MS });
  log(`adjudication pending for ${p.askUserName}: ${p.skill} vs ${p.target}`);
}

/** Install the GM-side roll-capture hook. Idempotent; call once on ready (GM clients). */
export function initAdjudicationCapture(): void {
  if (captureHooked) return;
  captureHooked = true;
  Hooks.on("createChatMessage", (message: unknown) => {
    try {
      void onChatMessage(message as ChatMessageLike);
    } catch (err) {
      log("adjudication capture error:", err);
    }
  });
}

interface ChatMessageLike {
  id?: string;
  author?: { id?: string } | null;
  user?: { id?: string } | null;
  rolls?: Array<{ total?: number | null; dice?: Array<{ faces?: number }> }>;
  flags?: Record<string, unknown>;
  whisper?: string[];
  blind?: boolean;
}

async function onChatMessage(message: ChatMessageLike): Promise<void> {
  // Not gated on isPrimaryGM(): `pending` only ever holds checks THIS client registered, and a
  // standby GM that took a question over is the one holding its check.
  if (pending.size === 0) return;
  if (message?.flags && Object.prototype.hasOwnProperty.call(message.flags, MODULE_ID)) return;
  const rolls = Array.isArray(message?.rolls) ? message.rolls : [];
  if (rolls.length === 0) return;

  const userId = message?.author?.id ?? message?.user?.id ?? "";
  if (!userId) return;
  const p = pending.get(userId);
  if (!p) return;
  if (Date.now() > p.expiresAt) {
    pending.delete(userId); // the moment passed; silently drop
    return;
  }

  // Only a d20 test answers a check; a damage roll (or `/r 1d1+40`) leaves it pending.
  const first = rolls[0];
  if (!first?.dice?.some((d) => d?.faces === 20)) return;
  const total = Number(first.total);
  if (!Number.isFinite(total)) return;
  pending.delete(userId);
  if (message.id) {
    claimed.push(String(message.id));
    if (claimed.length > 50) claimed.shift();
  }

  // The outcome is as private as the roll: a blind or whispered roll (the world's roll-privacy
  // settings, e.g. Blind Skill Rolls or Midi QoL) gets an outcome only the roller and the GMs see.
  const privateRoll = Boolean(message.blind) || (message.whisper ?? []).length > 0;
  await adjudicateAndPost(p, total, privateRoll);
}

async function adjudicateAndPost(
  p: PendingAdjudication,
  playerTotal: number,
  privateRoll: boolean,
): Promise<void> {
  const to = privateRoll ? userAndGms(p.userId) : undefined;
  const cfg = getFeatureConfig("chat");
  if (!isConfigured(cfg)) {
    await postPlayerResult(
      {
        requestId: p.requestId,
        askUserId: p.userId,
        askUserName: p.askUserName,
        question: p.question,
        answer: game.i18n.localize("NOODLR.Players.GenFailed"),
      },
      to,
    );
    return;
  }

  // GM-eyes-only ground truth (gm_* + system_rules). The players-bot can never query these. When the
  // check names a token, its real identity leads the search ("unidentified figure" finds nothing).
  const identity = targetIdentity(p.targetUuid);
  const rag = await retrieveContext(
    `${identity ? `${identity.name}, ` : ""}${p.target}: ${p.question}`,
    undefined,
    { silos: [...GM_SECRET_SILOS] },
  );
  const npcD20 = await rollD20();

  const truth = [identity?.text, rag.block].filter(Boolean).join("\n\n");
  const facts =
    `Character: ${p.pc}\n` +
    `Target (as the player describes it): ${p.target}\n` +
    `Skill rolled: ${p.skill}\n` +
    `Question to resolve: ${p.question}\n` +
    `Player's REAL total (their roll + their modifiers): ${playerTotal}\n` +
    `Raw d20 for any NPC opposition (add the NPC's modifier from the ground truth/rules): ${npcD20}\n\n` +
    (truth
      ? `GM-EYES-ONLY GROUND TRUTH (secret — decide the outcome from this, never reveal it beyond what the result earns):\n${truth}`
      : `GM-EYES-ONLY GROUND TRUTH: (nothing relevant retrieved — treat as nothing concealed unless the established fiction plainly says otherwise)`);

  const adjudicatorPrompt = getAdjudicationPrompt();
  const messages: ChatMessage[] = [];
  if (adjudicatorPrompt) messages.push({ role: "system", content: adjudicatorPrompt });
  messages.push({ role: "system", content: ADJUDICATION_RULES });
  // This call decides success against a DC, so the system it thinks it's in changes the answer.
  messages.push({ role: "system", content: buildRulesetBlock() });
  messages.push({ role: "user", content: facts });

  let raw: string;
  try {
    raw = await chatCompletion(cfg, { messages });
  } catch (err) {
    log("adjudication generation failed:", err);
    await postPlayerResult(
      {
        requestId: p.requestId,
        askUserId: p.userId,
        askUserName: p.askUserName,
        question: p.question,
        answer: game.i18n.localize("NOODLR.Players.GenFailed"),
      },
      to,
    );
    return;
  }

  const { text, directives } = parseDirectives(raw);

  // Execute any memory writes the adjudicator emitted, always with the PLAYERS' rights. Its prompt
  // carries fields a model wrote from player text, so letting it pick GM rights by naming a gm_*
  // silo would make player text a source of instruction for a GM-level write (AGENTS.md, READ
  // FIRST item 3). Enforcement lives in applyMemoryDirective: a gm_* silo is denied + audited.
  for (const d of directives) {
    if (d.verb === "ADJUDICATE") continue;
    await applyMemoryDirective("player", d);
  }

  // What a creature says or does in the open is the whole table's, even when the roll was private.
  const pub = firstDirective(directives, "PUBLIC");
  const seenByAll = pub ? stripRefs(sanitizeUserText(pub.data.text, { maxLength: 1200 })) : "";
  let answer = text.trim() || (seenByAll ? "" : game.i18n.localize("NOODLR.Players.GenFailed"));
  if (seenByAll && !to) answer = [answer, seenByAll].filter(Boolean).join("\n\n");
  if (answer) {
    await postPlayerResult(
      {
        requestId: p.requestId,
        askUserId: p.userId,
        askUserName: p.askUserName,
        question: game.i18n.format("NOODLR.Players.CheckResult", { skill: p.skill }),
        answer,
        check: p.skill,
      },
      to,
    );
  }
  if (seenByAll && to) {
    await postPlayerResult({
      requestId: `${p.requestId}:public`,
      askUserId: p.userId,
      askUserName: p.askUserName,
      question: game.i18n.localize("NOODLR.Players.SeenByAll"),
      answer: seenByAll,
    });
  }

  void auditToGM(
    `Adjudicated ${p.skill} for ${p.pc} vs ${p.target}${identity ? ` [${identity.name}]` : ""} — ${rulingLine(
      playerTotal,
      npcD20,
      firstDirective(directives, "RULING")?.data,
    )}.`,
  );
}

/**
 * The audit's verdict: the player's total, what the adjudicator compared it with and the tier it
 * gave (its RULING line, model-written, GM eyes only), and the raw d20 it had for any opposition.
 */
export function rulingLine(
  playerTotal: number,
  npcD20: number,
  ruling?: Record<string, unknown>,
): string {
  const clip = (v: unknown) =>
    String(v ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
  const against = clip(ruling?.against);
  const result = clip(ruling?.result);
  if (!against && !result) return `player ${playerTotal}, NPC d20 ${npcD20}`;
  return `player ${playerTotal}${against ? ` against ${against}` : ""} (NPC d20 ${npcD20})${result ? `: ${result}` : ""}`;
}

/** A REAL Foundry d20 (never a model-invented number). Falls back to Math.random if Roll is absent. */
async function rollD20(): Promise<number> {
  try {
    const RollCls = (globalThis as any).Roll;
    if (RollCls) {
      const r = await new RollCls("1d20").evaluate();
      const t = Number(r?.total);
      if (Number.isFinite(t)) return t;
    }
  } catch (err) {
    log("d20 roll failed, using fallback:", err);
  }
  return Math.floor(Math.random() * 20) + 1;
}
