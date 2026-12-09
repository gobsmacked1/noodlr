// GM co-pilot chat panel: streaming DM chat with real Foundry dice. Built on
// ApplicationV2 + Handlebars (Foundry v14). The Handlebars template renders the static
// shell once; message bubbles and streaming deltas are applied to the DOM imperatively
// so we never re-render (and lose) the live transcript.
//
// The latest DM turn carries Retry/Reject controls with a 60 s window (see RETRY_WINDOW_MS):
// Retry regenerates the last prompt, Reject drops the exchange, and — on the GM's panel only —
// the turn is committed to the `chat` RAG silo when the window closes (players never write RAG).

import { MODULE_ID, RETRY_WINDOW_MS } from "../constants";
import { Conversation, TurnAbortedError } from "../chat/conversation";
import { getAssistantName, localizeWithAssistant } from "../chat/assistant";
import { ChatClientError } from "../providers/chat-client";
import { getFeatureConfig } from "../providers/config";
import { isConfigured } from "../providers/types";
import { renderMarkdown } from "../util/markdown";
import { sanitizeUserText } from "../util/sanitize";
import type { ResolvedRoll } from "../dice/roll-macros";
import { getNarratorVoice, getTtsAutoRead } from "../media/config";
import { speak, speakShared, warnSpeechFailed } from "../media/tts";
import { getRagClient, isRagEnabled, getEmbedOverride } from "../rag/config";
import { IMPORTANCE, withImportance } from "../rag/importance";
import { bumpStats } from "../util/stats";
import { log, warn } from "../constants";
import { undoLedgerEntry, type ActResult } from "../verbs";
import { NoodlrLedgerApp } from "./ledger-app";
import { speakerLabel, speakerNames, speakingTokens } from "../util/speaker";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** One rendered line of the visible transcript (kept separately from the model message list, which
 *  also contains internal roll-continuation turns we don't want to show). */
interface TranscriptEntry {
  role: "user" | "assistant" | "error";
  author: string;
  /** Rendered HTML when `html` is true, otherwise plain text. */
  content: string;
  html: boolean;
}

/** Mutable state for the most-recent (retry-able) turn. */
interface ActiveTurn {
  /** #transcript length and log child count captured before the user bubble was appended. */
  startTranscriptLen: number;
  startChildCount: number;
  /** The human prompt that produced this turn (for Retry + RAG commit). */
  promptText: string;
  promptAuthor: string;
  /** The selected tokens that spoke this turn; a Retry speaks as them again. */
  speakers: any[];
  /** Latest assistant final text (a roll continuation can produce more than one). */
  finalText: string;
  /** Latest assistant bubble container (where the controls are attached). */
  assistantMsgEl: HTMLElement | null;
  actionsEl: HTMLElement | null;
  disableTimer: number | null;
  commitTimer: number | null;
  /** GM-prep mode: keep this turn's output in the panel only (don't mirror to players). */
  hidden: boolean;
  /** The public chat-log message mirroring this turn's narration to players (null if hidden). */
  mirrorMsgId: string | null;
  /** Accumulated narration mirrored to players (grows across roll continuations). */
  mirrorText: string;
  /** Serializes create/update of the mirror message so rapid turns can't double-post. */
  mirrorChain: Promise<void>;
  /** Set when the turn is retried/rejected so an in-flight mirror create self-deletes. */
  retired: boolean;
  /** Actions this turn carried out; Retry and Reject undo the reversible ones first. */
  acts: ActResult[];
}

export class NoodlrChatPanel extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "noodlr-chat-panel",
    tag: "div",
    classes: ["noodlr", "noodlr-chat-panel"],
    window: {
      title: "NOODLR.ChatPanel.Title",
      icon: "fa-solid fa-dragon",
      resizable: true,
      controls: [
        {
          icon: "fa-solid fa-trash",
          label: "NOODLR.ChatPanel.Clear",
          action: "clearConversation",
        },
        {
          icon: "fa-solid fa-clock-rotate-left",
          label: "NOODLR.Ledger.Open",
          action: "openLedger",
        },
      ],
    },
    position: { width: 480, height: 640 },
    actions: {
      clearConversation: NoodlrChatPanel.#onClearConversation,
      openLedger: () => NoodlrLedgerApp.open(),
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/chat-panel.hbs` },
  };

  /** The assistant's configured name goes in the title, so it can't be a static option. */
  get title(): string {
    return localizeWithAssistant("NOODLR.ChatPanel.Title");
  }

  // Shared across panel instances so history survives closing/reopening the window (e.g. after
  // clicking another scene-control tool). The class is loaded once, so statics persist.
  static #conversation = new Conversation();
  static #transcript: TranscriptEntry[] = [];
  /** All pending GM commit timers, so Clear can cancel every scheduled memory write. */
  static #commitTimers = new Set<number>();

  #abort: AbortController | null = null;
  #streaming = false;
  /** The transcript entry for the assistant reply currently streaming (for live updates). */
  #liveEntry: TranscriptEntry | null = null;
  /** The current retry-able turn (only the latest turn carries controls). */
  #turn: ActiveTurn | null = null;

  /**
   * Closing the window stops a reply in flight. The conversation is shared across instances, so a
   * stream left running here would interleave with a turn started from a reopened panel.
   */
  _onClose(options: unknown): void {
    this.#abort?.abort();
    (super._onClose as ((o: unknown) => void) | undefined)?.call(this, options);
  }

  /** Typed accessor for the root element (base `element` is loosely typed `any`). */
  #root(): HTMLElement | null {
    return (this.element as HTMLElement | null) ?? null;
  }

  #log(): HTMLElement | null {
    return this.#root()?.querySelector<HTMLElement>('[data-role="log"]') ?? null;
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const version = game.modules.get(MODULE_ID)?.version ?? "0.1.0";
    return {
      moduleId: MODULE_ID,
      version,
      configured: isConfigured(getFeatureConfig("chat")),
      inputPlaceholder: localizeWithAssistant("NOODLR.ChatPanel.InputPlaceholder"),
      isGM: Boolean(game.user?.isGM),
    };
  }

  _onRender(_context: unknown, _options: unknown): void {
    const root = this.element as HTMLElement;

    // Rebuild the visible transcript from the persisted store (survives reopen). Controls are
    // NOT restored — the retry window is bound to the live turn, not to reopened history.
    const logEl = root.querySelector<HTMLElement>('[data-role="log"]');
    if (logEl) {
      logEl.replaceChildren();
      for (const entry of NoodlrChatPanel.#transcript) this.#renderBubble(entry);
      this.#scrollToBottom();
    }

    const input = root.querySelector<HTMLTextAreaElement>('[data-role="input"]');
    const sendBtn = root.querySelector<HTMLButtonElement>('[data-role="send"]');
    if (!input || !sendBtn) return;

    input.disabled = false;
    sendBtn.disabled = false;

    sendBtn.addEventListener("click", () => {
      if (this.#streaming) this.#abort?.abort();
      else void this.#onSend();
    });

    input.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        if (!this.#streaming) void this.#onSend();
      }
    });
  }

  static #onClearConversation(this: NoodlrChatPanel): void {
    if (this.#streaming) this.#abort?.abort();
    // Cancel every pending memory write and the live turn's timers.
    for (const t of NoodlrChatPanel.#commitTimers) clearTimeout(t);
    NoodlrChatPanel.#commitTimers.clear();
    this.#clearTurnTimers();
    this.#turn = null;
    NoodlrChatPanel.#conversation.reset();
    NoodlrChatPanel.#transcript.length = 0;
    this.#log()?.replaceChildren();
  }

  /** Badge a reply the players will never see or hear. */
  #markHidden(msgEl: HTMLElement | null): void {
    if (!msgEl) return;
    msgEl.classList.add("noodlr-chat__msg--hidden");
    const badge = document.createElement("span");
    badge.className = "noodlr-chat__hidden-badge";
    badge.textContent = game.i18n.localize("NOODLR.ChatPanel.HiddenBadge");
    msgEl.querySelector(".noodlr-chat__author")?.append(badge);
  }

  async #onSend(): Promise<void> {
    const input = this.#root()?.querySelector<HTMLTextAreaElement>('[data-role="input"]');
    if (!input) return;
    const text = sanitizeUserText(input.value, { maxLength: 8000 });
    if (!text) return;
    input.value = "";
    await this.#runSend(text);
  }

  /**
   * Run one turn: append the user prompt, stream the reply, and attach Retry/Reject at the end.
   *
   * `forcedHidden` carries an existing turn's secrecy through a Retry. Re-reading the checkbox there
   * would republish a hidden turn in front of the players, since submitting clears the box.
   */
  async #runSend(text: string, forcedHidden?: boolean, forcedSpeakers?: any[]): Promise<void> {
    if (this.#streaming) return;

    // Starting a new turn seals the previous one: strip its controls (you can only retry the
    // latest turn) but leave its commit timer to fire on schedule.
    this.#sealActiveTurn();

    // "Hide output" (GM only): keep this turn in the panel; don't mirror or speak it to players.
    const hideBox = this.#root()?.querySelector<HTMLInputElement>('[data-role="hide-output"]');
    const hidden = forcedHidden ?? Boolean(game.user?.isGM && hideBox?.checked);
    // One-shot by design. Left sticky, a box ticked once silently muted every later turn for the
    // whole table, and the GM's only clue was a checkbox they had stopped looking at.
    if (forcedHidden === undefined && hideBox?.checked) hideBox.checked = false;

    const speakers = forcedSpeakers ?? speakingTokens(game.user);
    const logEl = this.#log();
    const turn: ActiveTurn = {
      startTranscriptLen: NoodlrChatPanel.#transcript.length,
      startChildCount: logEl?.children.length ?? 0,
      promptText: text,
      promptAuthor: speakerLabel(game.user?.name ?? "You", speakers),
      speakers,
      finalText: "",
      assistantMsgEl: null,
      actionsEl: null,
      disableTimer: null,
      commitTimer: null,
      hidden,
      mirrorMsgId: null,
      mirrorText: "",
      mirrorChain: Promise.resolve(),
      retired: false,
      acts: [],
    };
    this.#turn = turn;

    this.#appendMessage({ role: "user", author: turn.promptAuthor, content: text, html: false });

    this.#setStreaming(true);
    this.#abort = new AbortController();

    let bodyEl: HTMLElement | null = null;
    let raw = "";
    try {
      await NoodlrChatPanel.#conversation.send(text, {
        speakerName: speakerNames(speakers) || game.user?.name,
        speakers,
        signal: this.#abort.signal,
        onAssistantStart: () => {
          raw = "";
          this.#liveEntry = {
            role: "assistant",
            author: getAssistantName(),
            content: "",
            html: false,
          };
          const rendered = this.#appendMessage(this.#liveEntry);
          bodyEl = rendered.bodyEl;
          turn.assistantMsgEl = rendered.msgEl;
          // Badge every reply the players will never see, so a hidden turn is obvious at a glance.
          if (turn.hidden) this.#markHidden(rendered.msgEl);
        },
        onDelta: (delta: string) => {
          raw += delta;
          if (this.#liveEntry) this.#liveEntry.content = raw;
          if (bodyEl) bodyEl.textContent = raw;
          this.#scrollToBottom();
        },
        onAssistantDone: (finalText: string, _rolls: ResolvedRoll[]) => {
          const html = renderMarkdown(finalText);
          if (this.#liveEntry) {
            this.#liveEntry.content = html;
            this.#liveEntry.html = true;
          }
          if (bodyEl) bodyEl.innerHTML = html;
          this.#scrollToBottom();
          // A hidden turn must stay local. Broadcasting it would read the GM's secret aloud on every
          // player's machine, and the stored file sits at a predictable, unauthenticated URL — the
          // text was hidden while the voice gave it away. `speak()` never leaves this tab.
          // The GM co-pilot's replies are read in the Gamemaster narrator's voice and style (the
          // assistant's own voice is for the players' Ask the Table answers).
          if (getTtsAutoRead()) {
            const narrator = getNarratorVoice();
            (turn.hidden ? speak(finalText, narrator) : speakShared(finalText, narrator)).catch(
              (err: unknown) => warnSpeechFailed(err),
            );
          }
          // Attach/refresh controls on the latest assistant bubble. The 60 s window (re)starts
          // here, so it always begins once the final rendered output is displayed.
          turn.finalText = finalText;
          this.#attachTurnControls(turn);
          // Mirror the narration to the players' shared chat log (unless the GM hid this turn).
          if (game.user?.isGM && !turn.hidden) this.#mirrorNarration(turn, finalText);
        },
        onActions: (results: ActResult[]) => {
          turn.acts.push(...results);
          if (turn.assistantMsgEl) this.#renderActions(turn.assistantMsgEl, results);
        },
      });
    } catch (err) {
      this.#turn = null;
      // A stopped turn is not an error: the partial text stays on screen as it was, and nothing
      // about it was finalized (see TurnAbortedError).
      if (!(err instanceof TurnAbortedError)) {
        const msg = err instanceof ChatClientError ? err.message : String(err);
        this.#appendMessage({ role: "error", author: "Error", content: msg, html: false });
      }
    } finally {
      this.#liveEntry = null;
      this.#setStreaming(false);
      this.#abort = null;
    }
  }

  /** Persist a transcript entry and render its bubble; returns its elements. */
  #appendMessage(entry: TranscriptEntry): { msgEl: HTMLElement; bodyEl: HTMLElement } {
    NoodlrChatPanel.#transcript.push(entry);
    return this.#renderBubble(entry);
  }

  /** Build a message bubble from an entry (no persistence); returns its elements. */
  #renderBubble(entry: TranscriptEntry): { msgEl: HTMLElement; bodyEl: HTMLElement } {
    const log = this.#log();
    const msg = document.createElement("div");
    msg.className = `noodlr-chat__msg noodlr-chat__msg--${entry.role}`;

    const header = document.createElement("div");
    header.className = "noodlr-chat__author";
    const authorSpan = document.createElement("span");
    authorSpan.textContent = entry.author;
    header.append(authorSpan);

    const body = document.createElement("div");
    body.className = "noodlr-chat__body";
    if (entry.html) body.innerHTML = entry.content;
    else body.textContent = entry.content;

    // Copy-to-clipboard button (assistant + user turns).
    if (entry.role !== "error") {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "noodlr-chat__copy";
      copyBtn.title = game.i18n.localize("NOODLR.ChatPanel.Copy");
      copyBtn.innerHTML = `<i class="fa-solid fa-copy"></i>`;
      copyBtn.addEventListener("click", () => {
        void navigator.clipboard?.writeText(body.innerText ?? body.textContent ?? "");
        ui.notifications?.info(game.i18n.localize("NOODLR.ChatPanel.Copied"));
      });
      header.append(copyBtn);
    }

    msg.append(header, body);
    log?.append(msg);
    this.#scrollToBottom();
    return { msgEl: msg, bodyEl: body };
  }

  // ---- Actions (verbs) ------------------------------------------------------------------------

  /** One line per action under the reply that caused it, with Undo where the ledger can reverse it. */
  #renderActions(msgEl: HTMLElement, results: ActResult[]): void {
    const box = document.createElement("div");
    box.className = "noodlr-chat__acts";
    for (const r of results) {
      const row = document.createElement("div");
      row.className = `noodlr-chat__act${r.ok ? "" : " noodlr-chat__act--failed"}`;
      const icon = document.createElement("i");
      icon.className = `fa-solid ${r.ok ? "fa-circle-check" : "fa-circle-xmark"}`;
      const text = document.createElement("span");
      text.textContent = r.summary;
      row.append(icon, text);
      if (r.ok && r.reversible && r.ledgerUuid) {
        const uuid = r.ledgerUuid;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "noodlr-chat__act-undo";
        btn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> ${game.i18n.localize("NOODLR.Ledger.Undo")}`;
        btn.addEventListener("click", () => {
          btn.disabled = true;
          undoLedgerEntry(uuid)
            .then(() => {
              r.reversible = false;
              btn.remove();
              row.classList.add("noodlr-chat__act--undone");
            })
            .catch((err: unknown) => {
              btn.disabled = false;
              const error = err instanceof Error ? err.message : String(err);
              ui.notifications?.error(game.i18n.format("NOODLR.Ledger.UndoFailed", { error }));
            });
        });
        row.append(btn);
      }
      box.append(row);
    }
    msgEl.append(box);
    this.#scrollToBottom();
  }

  /** Retry and Reject take the turn back, so its reversible actions go with it (newest first). */
  async #undoTurnActions(turn: ActiveTurn): Promise<void> {
    const undoable = turn.acts.filter((r) => r.ok && r.reversible && r.ledgerUuid).reverse();
    turn.acts = [];
    for (const r of undoable) {
      try {
        await undoLedgerEntry(r.ledgerUuid as string);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        if (error !== "Already undone.") {
          ui.notifications?.warn(game.i18n.format("NOODLR.Ledger.UndoFailed", { error }));
        }
      }
    }
  }

  // ---- Retry / Reject controls --------------------------------------------------------------

  /** Attach (or move) the Retry/Reject controls to the current turn's latest assistant bubble. */
  #attachTurnControls(turn: ActiveTurn): void {
    if (!turn.assistantMsgEl) return;
    // Remove any prior controls (e.g. from a roll continuation's earlier assistant message).
    turn.actionsEl?.remove();
    if (turn.disableTimer !== null) clearTimeout(turn.disableTimer);

    const actions = document.createElement("div");
    actions.className = "noodlr-artifact-actions";

    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "noodlr-artifact-btn noodlr-artifact-btn--retry";
    retry.innerHTML = `<i class="fa-solid fa-rotate-right"></i> ${game.i18n.localize("NOODLR.Artifact.Retry")}`;
    retry.title = turn.hidden
      ? game.i18n.localize("NOODLR.ChatPanel.RetryHiddenHint")
      : game.i18n.localize("NOODLR.Artifact.RetryHint");
    retry.addEventListener("click", () => void this.#retryTurn());

    const reject = document.createElement("button");
    reject.type = "button";
    reject.className = "noodlr-artifact-btn noodlr-artifact-btn--reject";
    reject.innerHTML = `<i class="fa-solid fa-trash-can"></i> ${game.i18n.localize("NOODLR.Artifact.Reject")}`;
    reject.title = game.i18n.localize("NOODLR.Artifact.RejectHint");
    reject.addEventListener("click", () => void this.#rejectTurn());

    actions.append(retry, reject);
    turn.assistantMsgEl.append(actions);
    turn.actionsEl = actions;

    // Disable the controls when the window closes.
    turn.disableTimer = window.setTimeout(() => {
      turn.actionsEl?.remove();
      turn.actionsEl = null;
      turn.disableTimer = null;
      if (this.#turn === turn) this.#turn = null;
    }, RETRY_WINDOW_MS);

    // GM only: commit the turn to memory when the window closes (players never write RAG).
    if (turn.commitTimer !== null) {
      clearTimeout(turn.commitTimer);
      NoodlrChatPanel.#commitTimers.delete(turn.commitTimer);
      turn.commitTimer = null;
    }
    if (game.user?.isGM && isRagEnabled()) {
      const timer = window.setTimeout(() => {
        NoodlrChatPanel.#commitTimers.delete(timer);
        turn.commitTimer = null;
        void this.#commitTurn(turn);
      }, RETRY_WINDOW_MS);
      turn.commitTimer = timer;
      NoodlrChatPanel.#commitTimers.add(timer);
    }
  }

  /** Clear the live turn's disable/commit timers (used before discarding the turn). */
  #clearTurnTimers(): void {
    const turn = this.#turn;
    if (!turn) return;
    if (turn.disableTimer !== null) clearTimeout(turn.disableTimer);
    if (turn.commitTimer !== null) {
      clearTimeout(turn.commitTimer);
      NoodlrChatPanel.#commitTimers.delete(turn.commitTimer);
    }
    turn.disableTimer = null;
    turn.commitTimer = null;
  }

  /** Seal the previous turn: drop its controls and disable timer; let its commit timer stand. */
  #sealActiveTurn(): void {
    const turn = this.#turn;
    if (!turn) return;
    turn.actionsEl?.remove();
    turn.actionsEl = null;
    if (turn.disableTimer !== null) clearTimeout(turn.disableTimer);
    turn.disableTimer = null;
    this.#turn = null;
  }

  /** Remove every bubble/transcript entry belonging to the current turn. */
  #removeTurnDom(turn: ActiveTurn): void {
    NoodlrChatPanel.#transcript.length = Math.min(
      turn.startTranscriptLen,
      NoodlrChatPanel.#transcript.length,
    );
    const log = this.#log();
    if (log) while (log.children.length > turn.startChildCount) log.lastElementChild?.remove();
  }

  async #retryTurn(): Promise<void> {
    const turn = this.#turn;
    if (!turn || this.#streaming) return;
    this.#clearTurnTimers();
    this.#removeTurnDom(turn);
    void this.#deleteMirror(turn);
    this.#turn = null;
    await this.#undoTurnActions(turn);
    const text = NoodlrChatPanel.#conversation.popLastUserTurn() ?? turn.promptText;
    // Inherit the original turn's secrecy: a retried GM-only turn must not become public.
    await this.#runSend(text, turn.hidden, turn.speakers);
  }

  async #rejectTurn(): Promise<void> {
    const turn = this.#turn;
    if (!turn) return;
    this.#clearTurnTimers();
    this.#removeTurnDom(turn);
    void this.#deleteMirror(turn);
    NoodlrChatPanel.#conversation.popLastUserTurn();
    this.#turn = null;
    await this.#undoTurnActions(turn);
  }

  // ---- Mirroring the narration to players ---------------------------------------------------

  /**
   * Mirror this turn's narration to the shared Foundry chat log so players see it (the DM's typed
   * prompt stays private). Serialized via the turn's promise chain so a roll continuation's second
   * chunk can't race the first into two separate messages; both accumulate into one message.
   */
  #mirrorNarration(turn: ActiveTurn, text: string): void {
    turn.mirrorChain = turn.mirrorChain.then(async () => {
      if (turn.retired) return;
      turn.mirrorText = turn.mirrorText ? `${turn.mirrorText}\n\n${text}` : text;
      const content = `<div class="noodlr-dm-narration">${renderMarkdown(turn.mirrorText)}</div>`;
      const ChatMessage = (globalThis as any).ChatMessage;
      try {
        if (turn.mirrorMsgId) {
          await (game.messages as any)?.get(turn.mirrorMsgId)?.update({ content });
          return;
        }
        const msg = await ChatMessage.create({
          content,
          speaker: { alias: getAssistantName() },
          flags: { [MODULE_ID]: { dmNarration: true } },
        });
        turn.mirrorMsgId = msg?.id ?? null;
        // If the turn was retired while the create was in flight, remove the orphan now.
        if (turn.retired && turn.mirrorMsgId) {
          await msg.delete();
          turn.mirrorMsgId = null;
        }
      } catch (err) {
        log("chat narration mirror failed:", err);
      }
    });
  }

  /** Remove the mirrored public message (Retry/Reject within the window). */
  async #deleteMirror(turn: ActiveTurn): Promise<void> {
    turn.retired = true;
    await turn.mirrorChain.catch(() => undefined);
    if (!turn.mirrorMsgId) return;
    try {
      await (game.messages as any)?.get(turn.mirrorMsgId)?.delete();
    } catch (err) {
      log("chat narration mirror delete failed:", err);
    }
    turn.mirrorMsgId = null;
  }

  /** GM-only: ingest the accepted DM turn (prompt + reply) into the `gm_chat` silo. */
  async #commitTurn(turn: ActiveTurn): Promise<void> {
    if (!game.user?.isGM || !isRagEnabled() || !turn.finalText.trim()) return;
    try {
      // GM co-pilot dialogue is GM-only prep (no player present) -> gm_chat.
      const text = `${turn.promptAuthor}: ${turn.promptText}\nGamemaster: ${turn.finalText}`;
      const res = await getRagClient().ingest(
        "gm_chat",
        [
          {
            text,
            metadata: withImportance({ source: "chat", ts: Date.now() }, IMPORTANCE.conversation),
          },
        ],
        getEmbedOverride(),
      );
      bumpStats({ ingestDocs: res?.inserted ?? 1, ingestChunks: res?.chunks ?? 0 });
    } catch (err) {
      warn("chat turn RAG commit failed:", err);
    }
  }

  #setStreaming(streaming: boolean): void {
    this.#streaming = streaming;
    const sendBtn = this.#root()?.querySelector<HTMLButtonElement>('[data-role="send"]');
    const icon = sendBtn?.querySelector("i");
    if (icon) {
      icon.className = streaming ? "fa-solid fa-stop" : "fa-solid fa-paper-plane";
    }
  }

  #scrollToBottom(): void {
    const log = this.#log();
    if (log) log.scrollTop = log.scrollHeight;
  }

  /** Convenience toggle used by the keybinding and scene-control button. */
  static toggle(): void {
    const existing = foundry.applications.instances?.get("noodlr-chat-panel") as
      NoodlrChatPanel | undefined;
    if (existing?.rendered) void existing.close();
    else new NoodlrChatPanel().render({ force: true });
  }
}
