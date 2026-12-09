// Conversation orchestration: assembles the message payload, streams the assistant
// response, resolves {{roll:...}} macros against real Foundry dice, and (optionally)
// runs one bounded continuation so the DM can react to the authoritative results.

import { MODULE_ID, SETTINGS, debug, debugPayload } from "../constants";
import { getFeatureConfig } from "../providers/config";
import { ChatClientError, streamChatCompletion } from "../providers/chat-client";
import { type ChatMessage, type FeatureProviderConfig, isConfigured } from "../providers/types";
import { fetchOpenRouterContextLength } from "../providers/models";
import {
  areVerbsEnabled,
  getContextBudget,
  isChatMemoryWritesEnabled,
  isTipsterEnabled,
} from "../prompt/settings";
import {
  buildVerbManifest,
  executeActs,
  formatActResults,
  type ActResult,
  type VerbContext,
} from "../verbs";
import {
  type ResolvedRoll,
  formatRollResultsForModel,
  resolveRollMacros,
} from "../dice/roll-macros";
import { retrieveContext } from "../rag/retrieval";
import { buildWebFallbackPlugins } from "../rag/web-fallback";
import { assemblePrompt } from "../prompt/assembler";
import { defangDirectives, parseDirectives } from "../players/directives";
import { applyMemoryDirectives } from "../rag/memory-writes";
import { buildCombatStateBlock } from "../combat/tracker";
import { buildTipsterBlock } from "../tipster/scene";
import { bumpStats, noteContextEst } from "../util/stats";
import { estimateMessagesTokens } from "../util/tokens";

export interface SendHooks {
  /** Display name of the speaker: the speaking character's, else the user's. */
  speakerName?: string;
  /** The selected tokens speaking (speakingTokens); empty means the GM above the table. */
  speakers?: any[];
  /** Abort signal to cancel the whole turn. */
  signal?: AbortSignal;
  /** Fired when a new assistant message begins streaming. */
  onAssistantStart?(): void;
  /** Fired for each streamed content delta. */
  onDelta?(delta: string): void;
  /** Fired when an assistant message finishes (after roll resolution). */
  onAssistantDone?(text: string, rolls: ResolvedRoll[]): void;
  /** Fired after the reply's actions ran (only when it contained any). */
  onActions?(results: ActResult[]): void;
}

/** Max automatic continuation calls after a turn that contained dice rolls. */
const MAX_CONTINUATIONS = 1;

/**
 * Thrown by `send()` when its signal aborts (Stop, Clear, panel closed). The partial reply was
 * already streamed to the panel, but it is never finalized: no dice, no directives, no history,
 * no mirror to the players, no speech.
 */
export class TurnAbortedError extends Error {
  constructor() {
    super("The turn was stopped.");
    this.name = "TurnAbortedError";
  }
}

export class Conversation {
  /** User/assistant turns only; the system prompt is assembled fresh each request. */
  readonly messages: ChatMessage[] = [];

  /** Synthetic roll-continuation user turns (marked so Retry can skip past them). */
  #synthetic = new WeakSet<ChatMessage>();

  reset(): void {
    this.messages.length = 0;
  }

  /**
   * Roll history back to just before the most recent *human* user turn (skipping synthetic
   * roll-continuation turns), dropping that turn and everything after it. Returns the human
   * text so the caller can re-send it (Retry) or discard it (Reject). Null if none found.
   */
  popLastUserTurn(): string | null {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const m = this.messages[i];
      if (m.role === "user" && !this.#synthetic.has(m)) {
        const text = m.content;
        this.messages.length = i;
        return text;
      }
    }
    return null;
  }

  /**
   * Run one user turn end-to-end. Throws ChatClientError if the provider is not
   * configured or the request fails; callers surface this to the user.
   */
  async send(userText: string, hooks: SendHooks = {}): Promise<void> {
    const cfg = getFeatureConfig("chat");
    if (!isConfigured(cfg)) {
      throw new ChatClientError(
        "Chat provider is not configured. Set the provider, model, and (for OpenRouter) API key in the module settings.",
      );
    }

    // One-time-per-model/budget sanity check: warn if the context budget can't fit the model.
    maybeWarnBudgetVsModel(cfg);

    const userMsg: ChatMessage = { role: "user", content: userText };
    if (hooks.speakerName) userMsg.name = sanitizeName(hooks.speakerName);
    // History length before the step in flight: a failed or stopped step is rolled back to it, so a
    // dead user turn (or synthetic continuation) never stays in the context of the next request.
    let stepStart = this.messages.length;
    this.messages.push(userMsg);
    bumpStats({ chatTurns: 1 });
    try {
      await this.#run(cfg, userText, hooks, () => {
        stepStart = this.messages.length;
      });
    } catch (err) {
      if (this.messages.length > stepStart) this.messages.length = stepStart;
      throw err;
    }
  }

  async #run(
    cfg: FeatureProviderConfig,
    userText: string,
    hooks: SendHooks,
    markStep: () => void,
  ): Promise<void> {
    // Retrieve campaign memory once per user turn (graceful not-queried when disabled/offline).
    const rag = await retrieveContext(userText, hooks.signal);
    const ragBlock = rag.block ? defangDirectives(rag.block) : rag.block;
    // When memory came back empty/weak and the GM opted in, fold a one-shot web search into the
    // initial request only (OpenRouter chat provider; undefined otherwise). See rag/web-fallback.
    const webPlugins = buildWebFallbackPlugins(cfg, rag);
    if (webPlugins) bumpStats({ webFallbacks: 1 });
    // Ground-truth combat state (null outside combat).
    const combatState = buildCombatStateBlock();
    // Tipster: live scene briefing, rebuilt per turn and never stored (a cached briefing is a wrong
    // briefing as soon as anything moves). Combat state stays first — it's the authoritative block.
    const tipster = isTipsterEnabled("gm")
      ? buildTipsterBlock({
          caller: "gm",
          userName: game.user?.name,
          speakers: hooks.speakers ?? [],
        })
      : null;
    const foundryState =
      defangDirectives([combatState, tipster].filter(Boolean).join("\n\n")) || null;
    debug("gm-bot state blocks", {
      combat: Boolean(combatState),
      tipster: Boolean(tipster),
      tipsterEnabled: isTipsterEnabled("gm"),
      ragQueried: rag.queried,
      ragHits: rag.hitCount,
    });

    const allowContinuation =
      (game.settings.get(MODULE_ID, SETTINGS.chatContinueAfterRoll) as boolean) ?? true;
    let continuations = 0;

    for (;;) {
      // Rebuilt per request: a continuation after a move must see the scene as it is now.
      const verbs = verbContext();
      const payload = assemblePrompt({
        history: this.messages,
        scanText: userText,
        ragBlock,
        foundryState,
        verbManifest: verbs ? buildVerbManifest(verbs) : null,
      });
      // Record how big the prompt we're about to send is (estimator tokens), so Diagnostics can
      // show avg/peak against the context budget and the DM knows whether to raise the ceiling.
      noteContextEst(estimateMessagesTokens(payload));
      debugPayload(continuations === 0 ? "gm-bot prompt" : "gm-bot prompt (continuation)", payload);

      hooks.onAssistantStart?.();
      let raw = "";
      // Only ground the first request; roll continuations reason over dice results, not the web.
      for await (const delta of streamChatCompletion(cfg, {
        messages: payload,
        plugins: continuations === 0 ? webPlugins : undefined,
        signal: hooks.signal,
      })) {
        raw += delta;
        hooks.onDelta?.(delta);
      }
      if (hooks.signal?.aborted) throw new TurnAbortedError();

      // Strip any @@NOODLR memory directives first (so a {{roll}} inside one never rolls), then
      // resolve dice on what remains. Directives execute with the "gm" audience (enforced to
      // gm/player-writable silos + audited) when the toggle is on.
      const { text: withRolls, directives } = parseDirectives(raw);
      const { text: resolved, rolls } = await resolveRollMacros(withRolls);
      const assistantMsg: ChatMessage = { role: "assistant", content: resolved };
      this.messages.push(assistantMsg);
      markStep();
      hooks.onAssistantDone?.(resolved, rolls);

      if (isChatMemoryWritesEnabled() && directives.length > 0) {
        await applyMemoryDirectives("gm", directives);
      }

      // Actions run after the text is on screen. What happened is appended to the model's copy of
      // the reply (not the GM's), so later turns know the ogre already moved.
      let failed: ActResult[] = [];
      if (verbs && directives.some((d) => d.verb === "ACT")) {
        const results = await executeActs(directives, verbs);
        if (results.length) {
          assistantMsg.content = `${resolved}\n\n[Actions]\n${formatActResults(results)}`;
          hooks.onActions?.(results);
          failed = results.filter((r) => !r.ok);
        }
      }

      const rollCont = rolls.length > 0 && allowContinuation;
      if ((rollCont || failed.length > 0) && continuations < MAX_CONTINUATIONS) {
        continuations++;
        const parts: string[] = [];
        if (rollCont) parts.push(formatRollResultsForModel(rolls));
        if (failed.length) {
          parts.push(
            `[Action results]\n${formatActResults(failed)}\nTell the GM in a sentence which action did not happen and why; if a name was ambiguous, ask which one they meant.`,
          );
        }
        const cont: ChatMessage = {
          role: "user",
          content: `${parts.join("\n\n")}\n\nContinue from these results; do not repeat prior narration.`,
        };
        this.#synthetic.add(cont);
        markStep();
        this.messages.push(cont);
        continue;
      }
      break;
    }
  }
}

/**
 * The GM co-pilot's verb context, or null when it may not act: the toggle is off or this client
 * is not a GM. The scene is the one this GM is looking at.
 */
function verbContext(): VerbContext | null {
  if (!game.user?.isGM || !areVerbsEnabled("gm")) return null;
  return {
    audience: "gm",
    user: game.user,
    scene: (globalThis as any).canvas?.scene ?? null,
    source: "gm-chat",
  };
}

/** OpenAI message `name` fields disallow spaces/most punctuation; normalize. */
function sanitizeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 64) || "player";
}

// Remembers which (model:budget) combos we've already evaluated this session, so the check runs
// once per change instead of every turn.
const budgetChecked = new Set<string>();

/**
 * If the configured context budget exceeds the chosen OpenRouter model's real context window,
 * warn the GM once (per model+budget). Best-effort and non-blocking: only OpenRouter (whose
 * catalog exposes context_length), silent when the model/limit is unknown. Custom endpoints are
 * skipped — we have no reliable way to know their window.
 */
function maybeWarnBudgetVsModel(cfg: FeatureProviderConfig): void {
  if (cfg.provider !== "openrouter" || !cfg.model) return;
  const budget = getContextBudget();
  const key = `${cfg.model}:${budget}`;
  if (budgetChecked.has(key)) return;
  void fetchOpenRouterContextLength(cfg.model).then((limit) => {
    if (!limit) return; // unknown — leave unmarked so we can retry once the catalog loads
    budgetChecked.add(key);
    if (budget > limit) {
      ui.notifications?.warn(
        game.i18n.format("NOODLR.Chat.BudgetExceedsModel", {
          budget,
          limit,
          model: cfg.model,
        }),
      );
    }
  });
}
