// Noodlr entry point. Wires lifecycle hooks, registers settings + keybindings, exposes a
// small module API, routes the module socket, and provides launch points for the chat panels.
// Everything here is our own clean-room code written against Foundry v14's public API.

import { MODULE_ID, KEYBINDINGS, SOCKET, debug, log, warn } from "./constants";
import { registerSettings } from "./settings";
import { registerStatsSettings } from "./util/stats";
import { sanitizeUserText } from "./util/sanitize";
import { NoodlrChatPanel } from "./apps/chat-panel";
import { NoodlrPlayerPanel } from "./apps/player-panel";
import { localizeWithAssistant } from "./chat/assistant";
import { NoodlrTextGenApp } from "./apps/text-gen-app";
import { NoodlrAudioGenApp } from "./apps/audio-gen-app";
import { NoodlrImageGenApp } from "./apps/image-gen-app";
import { NoodlrSecurityApp } from "./apps/security-app";
import { registerNoodlrPartials } from "./apps/partials";
import { replacePlaceholderPrompts, retireOldDefaults, seedPromptDefaults } from "./prompts/fields";
import { NoodlrMemoryApp, rebuildIngestTask } from "./apps/memory-app";
import { restoreIngestQueue } from "./rag/ingest-queue";
import { isRagEnabled } from "./rag/config";
import { isPrimaryGM } from "./util/gm";
import { NoodlrLorebookApp } from "./apps/lorebook-app";
import { NoodlrRagBrowserApp } from "./apps/rag-browser-app";
import { speak, speakShared, stopSpeaking, warnSpeechFailed } from "./media/tts";
import { speakForActor } from "./media/creature-voice";
import { createAndShareImage } from "./media/scene-art";
import { createAndPlayMusic, createAndShareVideo } from "./media/av-gen";
import { ensureMediaFolder, scopeMediaFolder } from "./media/storage";
import {
  getImageChatTrigger,
  getImageAllowPlayers,
  getMusicConfig,
  getVideoConfig,
  getTtsEnabled,
  IMAGE_KINDS,
  IMAGE_KIND_META,
  type ImageKind,
} from "./media/config";
import { refreshPushToLogButton, pushToLog } from "./media/push-to-log";
import { registerArtifactHooks, handleArtifactSocket } from "./output/artifacts";
import { initChatSniffer } from "./log/chat-sniffer";
import { initAdjudicationCapture } from "./players/adjudication";
import { trackMoves } from "./tipster/moves";
import { surveyPlayed } from "./util/played-survey";
import { announceVerbRegistry, registerCoreVerbs, verbApi, type VerbApi } from "./verbs";
import { PLAYER_KNOWLEDGE, answerCharacterKnowledge } from "./players/knowledge";
import { initAmbientDirector } from "./media/ambient";
import { initInCharacterSpeech } from "./media/ic-voice";
import { botInChargeSince, initHostedBot, isHostedBot } from "./host/bot";
import { initAutopilot } from "./host/autopilot";
import { registerDescribeBehavior } from "./host/region-describe";
import { detects, initCombatEntry } from "./combat/entry";
import { letOutsidersMove } from "./combat/zone";
import { registerTurnController, type TurnController } from "./combat/controllers";
import { llmComplete, type LlmRequest } from "./providers/llm-api";
import { COMBAT_ATTACK, handleAttackReport, initAttackRelay } from "./combat/attack-relay";
import { initCombatRunner } from "./combat/runner";
import {
  copilotReset,
  copilotSend,
  playersAsk,
  undoAction,
  type AskResult,
  type CopilotResult,
} from "./testing/api";
import { LITE_SILO_CHANGED, invalidateSilo } from "./rag/local/store";
import { isSiloId, type SiloId } from "./rag/silos";
import { recallTexts } from "./rag/retrieval";
import { ART_OP, ART_RESULT, handleArtOpSocket, handleArtResultSocket } from "./actors/relay";
import { playersAllowed, type EditKind } from "./actors/art";
import { NoodlrActorEditorApp } from "./apps/actor-editor-app";
import { NoodlrLedgerApp } from "./apps/ledger-app";
import {
  PLAYER_ASK,
  PLAYER_ACK,
  PLAYER_ACK_HOOK,
  handlePlayerAsk,
  handlePlayerAckSocket,
  playerAskFromSocket,
  type PlayerAckPayload,
  type PlayerBotFlag,
  type SocketSender,
} from "./players/relay";

/** Public surface other code (macros, console, future features) can call. */
export interface NoodlrApi {
  openChat(): void;
  openPlayerChat(): void;
  /** Alias for `openTextGen()` — kept so existing macros keep working. */
  openSettings(): void;
  openTextGen(): void;
  openAudioGen(): void;
  openImageGen(): void;
  openSecurity(): void;
  openMemory(): void;
  openLorebook(): void;
  openRagBrowser(): void;
  /**
   * Speak text on this client. With an actor, token, or a uuid of either (automation, NPC banter),
   * it speaks as that actor: its own voice, else its creature type's, else the assistant's.
   */
  speak(text: string, as?: unknown, opts?: { shared?: boolean }): void;
  stopSpeaking(): void;
  generateSceneImage(description: string): Promise<void>;
  generateMusic(description: string): Promise<void>;
  generateVideo(description: string): Promise<void>;
  togglePushToLog(): void;
  surveyPlayed(): Record<string, unknown>;
  /** Register verbs from a verb pack; list what is registered. */
  verbs: VerbApi;
  /** For a companion module that plays NPC turns while the hosted bot runs a combat unattended. */
  combat: { registerTurnController(c: TurnController): boolean };
  /**
   * Whether this client is the hosted bot and runs the table right now (no other GM online): then
   * nobody else answers what the game asks of the NPCs, such as their reaction prompts.
   */
  host: { inCharge(): boolean };
  /** Whether `viewer` perceives `target` (token documents or canvas tokens) through Foundry's detection. */
  perception: { detects(viewer: any, target: any): boolean };
  /** A completion from noodlr's chat provider with the caller's model (Gamemaster clients). */
  llm: { complete(req: LlmRequest): Promise<string> };
  /**
   * Campaign memory texts from the named silos (default `gm_npc_state`), best first (Gamemaster
   * clients; an empty list when memory is off or nothing matched).
   */
  memory: {
    recall(
      query: string,
      opts?: { silos?: string[]; limit?: number; signal?: AbortSignal },
    ): Promise<string[]>;
  };
  /** The action ledger with Undo buttons (GM). */
  openLedger(): void;
  /** Entry points for automated playtests: the same paths a person drives, on this client. */
  testing: {
    copilot(text: string): Promise<CopilotResult>;
    resetCopilot(): void;
    ask(text: string, timeoutMs?: number): Promise<AskResult>;
    undo(ledgerUuid: string): Promise<void>;
  };
}

const api: NoodlrApi = {
  openChat: () => {
    // Reuse the existing panel (bring to front) instead of stacking duplicates.
    const existing = foundry.applications.instances?.get("noodlr-chat-panel");
    if (existing) void existing.render({ force: true });
    else new NoodlrChatPanel().render({ force: true });
  },
  openPlayerChat: () => {
    const existing = foundry.applications.instances?.get("noodlr-player-panel");
    if (existing) void existing.render({ force: true });
    else new NoodlrPlayerPanel().render({ force: true });
  },
  openSettings: () => {
    new NoodlrTextGenApp().render({ force: true });
  },
  openTextGen: () => {
    new NoodlrTextGenApp().render({ force: true });
  },
  openAudioGen: () => {
    new NoodlrAudioGenApp().render({ force: true });
  },
  openImageGen: () => {
    new NoodlrImageGenApp().render({ force: true });
  },
  openSecurity: () => {
    new NoodlrSecurityApp().render({ force: true });
  },
  openMemory: () => {
    new NoodlrMemoryApp().render({ force: true });
  },
  openLorebook: () => {
    new NoodlrLorebookApp().render({ force: true });
  },
  openRagBrowser: () => {
    new NoodlrRagBrowserApp().render({ force: true });
  },
  speak: (text: string, as?: unknown, opts: { shared?: boolean } = {}) => {
    // Shared speech plays on every client; it is the table's TTS, so it follows the TTS switch.
    if (opts.shared && !getTtsEnabled()) return;
    const doc = typeof as === "string" ? (globalThis as any).fromUuidSync?.(as) : as;
    const actor = (doc as any)?.actor ?? ((doc as any)?.documentName === "Actor" ? doc : null);
    if (actor) void speakForActor(text, actor, { shared: Boolean(opts.shared) });
    else void (opts.shared ? speakShared(text) : speak(text)).catch(warnSpeechFailed);
  },
  stopSpeaking: () => stopSpeaking(),
  generateSceneImage: (description: string) => createAndShareImage({ description }),
  generateMusic: (description: string) => createAndPlayMusic({ description }),
  generateVideo: (description: string) => createAndShareVideo({ description }),
  togglePushToLog: () => pushToLog.toggle(),
  /** Which character each connected user is actually playing, versus the one Foundry falls back to. */
  surveyPlayed: () => surveyPlayed(),
  verbs: verbApi,
  combat: { registerTurnController },
  host: { inCharge: () => isHostedBot() && botInChargeSince() !== null },
  perception: {
    detects: (viewer: any, target: any) => {
      const v = viewer?.object ?? viewer;
      const t = target?.object ?? target;
      return Boolean(v && t && detects(v, t));
    },
  },
  llm: { complete: llmComplete },
  memory: {
    recall: (query, opts = {}) => {
      const silos = (opts.silos ?? ["gm_npc_state"]).filter((s): s is SiloId => isSiloId(s));
      return recallTexts(String(query ?? ""), silos, opts);
    },
  },
  openLedger: () => NoodlrLedgerApp.open(),
  testing: {
    copilot: copilotSend,
    resetCopilot: copilotReset,
    ask: playersAsk,
    undo: undoAction,
  },
};

Hooks.once("init", () => {
  log(`initializing (Foundry ${game.version ?? "?"})`);
  registerSettings();
  registerStatsSettings();
  registerKeybindings();
  // Shared Handlebars partials for the config windows. Handlebars throws on a missing partial, so
  // this has to finish before a window can render — `init` is early enough that it always does.
  void registerNoodlrPartials();

  // Expose the API on the module entry so it's reachable as
  // game.modules.get("noodlr").api during development.
  const mod = game.modules.get(MODULE_ID);
  if (mod) mod.api = api;

  registerCoreVerbs();
  // "Noodlr: describe on entry" region behaviour; registered before Foundry localises data models.
  registerDescribeBehavior();
});

Hooks.once("ready", () => {
  log("ready");
  // Verb packs register now; their verbs are offered from the next request on.
  announceVerbRegistry();

  // GM receives relayed messages from player clients: push-to-log transcripts, requests to retire
  // (delete + clean up) an AI-output artifact card, and players-only "Ask the Table" requests.
  // Foundry's server appends the authenticated sender's user id to every module socket message
  // (`emit(event, data, this.user.id)` in its handleCustomSocket). That id is the only identity
  // trusted below; ids and names inside `data` are written by the sending client.
  game.socket?.on(
    SOCKET,
    (data: { type?: string } & Record<string, unknown>, senderId?: string) => {
      const sender: SocketSender | undefined =
        typeof senderId === "string" ? (game.users as any)?.get(senderId) : undefined;
      // The GM's receipt for a player question is handled on EVERY client (the asking player needs it
      // to know the request crossed the socket), so it must be routed before the GM-only gate.
      if (data?.type === PLAYER_ACK) {
        handlePlayerAckSocket(data as unknown as PlayerAckPayload, sender);
        return;
      }
      // A GM's answer to a player's actor-editor request; the asking client resolves it.
      if (data?.type === ART_RESULT) {
        handleArtResultSocket(data, sender);
        return;
      }
      if (!game.user?.isGM) return;
      if (!sender) {
        warn(`ignoring a "${String(data?.type)}" socket message with no known sender`);
        return;
      }
      debug("socket received", { type: data?.type, from: sender.name });
      if (data?.type === ART_OP) {
        void handleArtOpSocket(data, sender);
        return;
      }
      if (data?.type === LITE_SILO_CHANGED) {
        // Another GM rewrote a RAG Lite silo file; drop our cached copy so we never write it back.
        const silo = String(data.silo ?? "");
        if (sender.isGM && isSiloId(silo)) invalidateSilo(silo);
        return;
      }
      if (data?.type === COMBAT_ATTACK) {
        // A character's attack, relayed from the attacker's client; the primary GM re-checks it.
        void handleAttackReport(data, sender);
        return;
      }
      if (data?.type === PLAYER_KNOWLEDGE) {
        // Once for the table: every GM receives it, the primary answers.
        if (isPrimaryGM() && !sender.isGM) void answerCharacterKnowledge(sender, data.tokenIds);
        return;
      }
      if (data?.type === "transcript") pushToLog.handleRelayedTranscript(data, sender);
      else if (data?.type === "artifact-retire") handleArtifactSocket(data, sender.id);
      else if (data?.type === PLAYER_ASK) {
        const ask = playerAskFromSocket(data, sender);
        if (!ask) {
          warn(`ignoring a malformed player question from ${sender.name}`);
          return;
        }
        // Deliberately not debug-gated: whether a player's question reaches the GM at all is the one
        // fact worth having in the log by default when this feature misbehaves.
        log(`player question relayed from ${ask.userName}`);
        void handlePlayerAsk(ask);
      }
    },
  );

  Hooks.on(PLAYER_ACK_HOOK, (requestId: string) => NoodlrPlayerPanel.acknowledged(requestId));

  // Adopt players-only "Ask the Table" results into any open player panel (all clients). The
  // result rides a public ChatMessage (Foundry mirrors it), so this fires everywhere.
  // The flag is only honoured on a GM-authored message: any user can create a message carrying
  // arbitrary `flags.noodlr.*`, and the real answer is always posted from the GM's client.
  Hooks.on("createChatMessage", (message: any) => {
    if (!message?.author?.isGM) return;
    const flag =
      message?.getFlag?.(MODULE_ID, "playerBot") ?? message?.flags?.[MODULE_ID]?.playerBot;
    if (flag && typeof flag.answer === "string") NoodlrPlayerPanel.receive(flag as PlayerBotFlag);
  });

  // Retry/Reject controls + deferred RAG commit for AI-generated media outputs.
  registerArtifactHooks();
  // In-character chat read aloud in the character's voice (self-gates: toggle, TTS, primary GM).
  initInCharacterSpeech();
  // noodlr-host's always-on GM client: pause/unpause and hand-over lines (only in that browser),
  // and the unattended GM reacting to table events (also only there, and only when switched on).
  initHostedBot();
  initAutopilot();
  // Combat entry: a hostile NPC spotting a character, or a character's attack (via Midi), starts
  // combat (primary GM acts); unattended NPC turns run down a timer (hosted bot only).
  initCombatEntry();
  letOutsidersMove();
  initAttackRelay();
  initCombatRunner();

  // Floating push-to-log button (bottom-center) — only when transcription is enabled.
  refreshPushToLogButton();

  // Ensure the media output folder exists (GM only — creating dirs needs upload permission).
  if (game.user?.isGM) {
    // Ordered: move a pre-0.7.5 world onto its own folder BEFORE creating one, or the first thing
    // this load does is create the shared folder we are moving away from. Primary GM only — it
    // writes two world settings, and once per table is the rule for those.
    void (async () => {
      if (isPrimaryGM()) await scopeMediaFolder();
      await ensureMediaFolder();
    })();
    // One-time: fill prompt fields left empty under the old "empty means use the default" rule,
    // then swap any field still holding the retired TBD placeholder for its real default.
    void seedPromptDefaults().then(replacePlaceholderPrompts).then(retireOldDefaults);
    // Native Foundry chat-log capture -> unfiltered_chat silo (only the primary GM records; the
    // handler self-gates on the enable toggle + primary-GM check).
    initChatSniffer();
    // Players-bot adjudication: capture player rolls from chat to resolve pending checks.
    initAdjudicationCapture();
    // Each token's latest move, for the briefings ("last moved 3 squares north, 20 seconds ago").
    trackMoves();
    // Music for a newly activated scene (self-gates on its toggle and the primary GM).
    initAmbientDirector();
    // Pick up an ingest queue that a reload interrupted. Primary GM only, and only when memory is
    // still switched on: the expected behaviour is a GM queueing a shelf of compendia and going off
    // to play, so a refresh hours later must not quietly abandon a half-ingested world. Silent
    // unless something was actually adopted — nobody needs a toast about an empty queue.
    if (isPrimaryGM() && isRagEnabled()) {
      const resumed = restoreIngestQueue(rebuildIngestTask);
      if (resumed > 0) {
        ui.notifications?.info(
          game.i18n.format("NOODLR.Rag.Queue.Resumed", { count: String(resumed) }),
        );
      }
    }
  }
});

// Chat-command triggers for generative media. Returning false swallows the command so the
// literal text isn't posted as a chat message.
//   "Generate Image: <scene>"      -> one-off scene art (broadcast to all)
//   "Generate Portrait: <subject>" -> waist-up portrait (keyed for continuity, .webp)
//   "Generate Token: <subject>"    -> top-down actor token (keyed, 400x400 .webp)
//   "Generate Map: <scene>"        -> walkable map (.webp)
//   "Generate Music: <mood>"       -> music to a Foundry Playlist
//   "Generate Video: <scene>"      -> short clip broadcast to all
Hooks.on("chatMessage", (_log: unknown, message: string): boolean => {
  const text = (message ?? "").trim();

  const gate = (allowPlayers: boolean): boolean => {
    if (game.user?.isGM || allowPlayers) return true;
    ui.notifications?.warn(game.i18n.localize("NOODLR.Media.Image.GMOnly"));
    return false;
  };

  // --- Image generators (scene / portrait / token / map) ---
  for (const kind of IMAGE_KINDS) {
    const meta = IMAGE_KIND_META[kind];
    const re = new RegExp(`^generate\\s+${meta.trigger}\\s*:`, "i");
    if (!re.test(text)) continue;
    if (!getImageChatTrigger(kind)) return true;
    if (!gate(getImageAllowPlayers(kind))) return false;
    const desc = sanitizeUserText(text.replace(re, ""), { maxLength: 2000 });
    if (desc) {
      // Keyed kinds (portrait/token) use the subject text as the continuity key + title.
      const entityKey = meta.keyed ? desc : undefined;
      void createAndShareImage({ description: desc, entityKey, title: entityKey }, kind);
    }
    return false;
  }

  // --- Music ---
  if (/^generate\s+music\s*:/i.test(text)) {
    const cfg = getMusicConfig();
    if (!cfg.enabled || !cfg.chatTrigger) return true;
    if (!gate(cfg.allowPlayers)) return false;
    const desc = sanitizeUserText(text.match(/^generate\s+music\s*:\s*([\s\S]+)$/i)?.[1], {
      maxLength: 2000,
    });
    if (desc) void createAndPlayMusic({ description: desc });
    return false;
  }

  // --- Video ---
  if (/^generate\s+video\s*:/i.test(text)) {
    const cfg = getVideoConfig();
    if (!cfg.enabled || !cfg.chatTrigger) return true;
    if (!gate(cfg.allowPlayers)) return false;
    const desc = sanitizeUserText(text.match(/^generate\s+video\s*:\s*([\s\S]+)$/i)?.[1], {
      maxLength: 2000,
    });
    if (desc) void createAndShareVideo({ description: desc });
    return false;
  }

  return true;
});

// Add a dedicated Noodlr control group (dragon icon) to the canvas toolbar.
//
// Foundry v13+ passes `controls` as a Record<string, SceneControl> keyed by name. A custom
// group MUST define `activeTool` (a valid tool name) or Foundry throws when switching
// controls; each tool needs an `order` and uses `onChange` (buttons resolve immediately).
// (min compatibility is v13, so we target the record shape only.)
Hooks.on("getSceneControlButtons", (controls: Record<string, any>) => {
  if (!controls || typeof controls !== "object") return;
  try {
    const isGM = Boolean(game.user?.isGM);

    // Each role gets exactly one chat entry point: GMs the co-pilot, players the table bot. A GM
    // who wants to inspect the players' panel can still call api.openPlayerChat() from the console.
    const tools: Record<string, any> = {
      // Not rendered (visible: false), but still the group's activeTool. Foundry requires activeTool
      // to name a tool that exists, and it must not be one of the real buttons: whichever tool is
      // active is skipped on click, so the chat button would stop re-opening a panel you had closed.
      // Keeping it hidden removes the dead dragon icon from the flyout without giving that up.
      home: {
        name: "home",
        title: "NOODLR.Controls.GroupTitle",
        icon: "fa-solid fa-dragon",
        order: 0,
        visible: false,
        onChange: () => {},
      },
      chat: {
        name: "chat",
        title: localizeWithAssistant("NOODLR.ChatPanel.Title"),
        icon: "fa-solid fa-comments",
        order: 1,
        button: true,
        visible: isGM,
        onChange: () => api.openChat(),
      },
      playerChat: {
        name: "playerChat",
        title: localizeWithAssistant("NOODLR.Players.Tool"),
        icon: "fa-solid fa-masks-theater",
        order: 2,
        button: true,
        visible: !isGM,
        onChange: () => api.openPlayerChat(),
      },
    };
    // Character editors: portrait, token art and voice for a token on the active scene. GMs always;
    // players when the matching "Allow players" toggle is on (they edit only what they own).
    const editors: [EditKind, string][] = [
      ["portrait", IMAGE_KIND_META.portrait.icon],
      ["token", IMAGE_KIND_META.token.icon],
      ["voice", "fa-solid fa-microphone-lines"],
    ];
    let editorOrder = 3;
    for (const [kind, icon] of editors) {
      tools[`edit-${kind}`] = {
        name: `edit-${kind}`,
        title: `NOODLR.ActorEditor.${cap(kind)}.Tool`,
        icon,
        order: editorOrder++,
        button: true,
        visible: isGM || playersAllowed(kind),
        onChange: () => NoodlrActorEditorApp.open(kind),
      };
    }
    if (isGM) {
      // Free-form generators (scene art, map). Portraits and tokens are made in the editors above;
      // "Generate Portrait:" / "Generate Token:" in chat still make art for any subject.
      let order = editorOrder;
      for (const kind of IMAGE_KINDS) {
        if (kind === "portrait" || kind === "token") continue;
        const meta = IMAGE_KIND_META[kind];
        tools[`image-${kind}`] = {
          name: `image-${kind}`,
          title: `NOODLR.Media.Kind.${cap(kind)}.Title`,
          icon: meta.icon,
          order: order++,
          button: true,
          visible: true,
          onChange: () => void promptImage(kind),
        };
      }
      if (getMusicConfig().enabled) {
        tools.music = {
          name: "music",
          title: "NOODLR.Media.MusicPromptTitle",
          icon: "fa-solid fa-music",
          order: order++,
          button: true,
          visible: true,
          onChange: () => void promptMusic(),
        };
      }
      if (getVideoConfig().enabled) {
        tools.video = {
          name: "video",
          title: "NOODLR.Media.VideoPromptTitle",
          icon: "fa-solid fa-film",
          order: order++,
          button: true,
          visible: true,
          onChange: () => void promptVideo(),
        };
      }
      // Session-time knowledge tools (periodic use → toolbar, not buried in config).
      tools.lorebook = {
        name: "lorebook",
        title: "NOODLR.Lorebook.Title",
        icon: "fa-solid fa-book",
        order: order++,
        button: true,
        visible: true,
        onChange: () => api.openLorebook(),
      };
      tools.ragBrowser = {
        name: "ragBrowser",
        title: "NOODLR.RagBrowser.Title",
        icon: "fa-solid fa-magnifying-glass-chart",
        order: order++,
        button: true,
        visible: true,
        onChange: () => api.openRagBrowser(),
      };
    }

    controls.noodlr = {
      name: "noodlr",
      title: "NOODLR.Controls.GroupTitle",
      icon: "fa-solid fa-dragon",
      order: Object.keys(controls).length,
      visible: true,
      activeTool: "home",
      tools,
    };
  } catch (err) {
    log("could not add scene control buttons:", err);
  }
});

/** Capitalize an image-kind id for its localization key ("portrait" -> "Portrait"). */
function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Prompt the GM for a subject/scene description, then generate + display art for `kind`. */
async function promptImage(kind: ImageKind): Promise<void> {
  const meta = IMAGE_KIND_META[kind];
  const { text, hideOutput } = await promptDescription(
    `NOODLR.Media.Kind.${cap(kind)}.Title`,
    `NOODLR.Media.Kind.${cap(kind)}.Prompt`,
    `NOODLR.Media.Kind.${cap(kind)}.Button`,
  );
  if (!text) return;
  const entityKey = meta.keyed ? text : undefined;
  await createAndShareImage(
    { description: text, entityKey, title: entityKey, hidden: hideOutput },
    kind,
  );
}

/**
 * Prompt for a description in a DialogV2 textarea with a "Hide output" toggle (off by default —
 * output normally mirrors to all players; checking it keeps the result GM-only for prep). Returns
 * the trimmed text ("" if cancelled) and the hide flag.
 */
async function promptDescription(
  titleKey: string,
  hintKey: string,
  okKey: string,
): Promise<{ text: string; hideOutput: boolean }> {
  try {
    const value = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize(titleKey) },
      content:
        `<p>${game.i18n.localize(hintKey)}</p>` +
        `<textarea name="desc" rows="3" style="width:100%"></textarea>` +
        `<label class="noodlr-hide-output"><input type="checkbox" name="hideOutput" /> ` +
        `${game.i18n.localize("NOODLR.Media.HideOutput")}</label>` +
        `<p class="notes">${game.i18n.localize("NOODLR.Media.HideOutputHint")}</p>`,
      ok: {
        label: game.i18n.localize(okKey),
        callback: (_ev: Event, button: any) => ({
          text: button.form?.elements?.desc?.value ?? "",
          hideOutput: Boolean(button.form?.elements?.hideOutput?.checked),
        }),
      },
    });
    return {
      text: sanitizeUserText((value as any)?.text, { maxLength: 2000 }),
      hideOutput: Boolean((value as any)?.hideOutput),
    };
  } catch {
    return { text: "", hideOutput: false };
  }
}

/** Prompt the GM for a music description, then generate + play it via a Foundry Playlist. */
async function promptMusic(): Promise<void> {
  const { text, hideOutput } = await promptDescription(
    "NOODLR.Media.MusicPromptTitle",
    "NOODLR.Media.MusicPromptHint",
    "NOODLR.Media.MusicPromptButton",
  );
  if (text) await createAndPlayMusic({ description: text, hidden: hideOutput });
}

/** Prompt the GM for a video description, then generate + broadcast it. */
async function promptVideo(): Promise<void> {
  const { text, hideOutput } = await promptDescription(
    "NOODLR.Media.VideoPromptTitle",
    "NOODLR.Media.VideoPromptHint",
    "NOODLR.Media.VideoPromptButton",
  );
  if (text) await createAndShareVideo({ description: text, hidden: hideOutput });
}

function registerKeybindings(): void {
  game.keybindings.register(MODULE_ID, KEYBINDINGS.toggleChatPanel, {
    name: "NOODLR.Keybindings.ToggleChatPanel.Name",
    hint: "NOODLR.Keybindings.ToggleChatPanel.Hint",
    editable: [{ key: "KeyN", modifiers: ["Control", "Shift"] }],
    onDown: () => {
      // Open the chatbot appropriate to this user's role: GM/AGM get the co-pilot; Players and
      // Trusted Players get the players-only "Ask the Table" panel.
      if (game.user?.isGM) NoodlrChatPanel.toggle();
      else NoodlrPlayerPanel.toggle();
      return true;
    },
    restricted: false,
  });
}
