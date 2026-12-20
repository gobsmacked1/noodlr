// Text Generation: the chat provider, the assistant's name, every text prompt, and the context
// controls that shape what gets sent with each request.
//
// This window owns the three chat prompts (GM co-pilot, players' bot, and the GM-side adjudicator)
// plus the injection slots. The scalars and toggles here used to sit in Foundry's own settings list,
// where they were separated from the prompts they modify.

import { MODULE_ID, MODULE_TITLE, SETTINGS } from "../constants";
import { promptFieldView } from "../prompts/fields";
import { ASSISTANT_NAME_MAX_LENGTH, getAssistantName } from "../chat/assistant";
import { sanitizeUserText } from "../util/sanitize";
import { getProviderView, saveProviderFromForm, type ProviderFormData } from "../providers/config";
import { getFeatureConfig } from "../providers/config";
import { chatCompletion, ChatClientError } from "../providers/chat-client";
import { isConfigured } from "../providers/types";
import {
  getAuthorNoteDepth,
  getContextBudget,
  isChatMemoryWritesEnabled,
  isTipsterEnabled,
  areVerbsEnabled,
} from "../prompt/settings";
import { CONFIG_WINDOW_DEFAULTS, NoodlrConfigApp } from "./config-base";
import {
  detectedSystemLabel,
  getRulesetName,
  rulesetChoice,
  RULESET_AUTO,
  RULESET_CHOICES,
  RULESET_CUSTOM,
  RULESET_DEFAULT,
  RULESET_NAME_MAX_LENGTH,
} from "../system/ruleset";

export class NoodlrTextGenApp extends NoodlrConfigApp {
  static DEFAULT_OPTIONS = {
    ...CONFIG_WINDOW_DEFAULTS,
    id: "noodlr-text-gen",
    window: {
      title: "NOODLR.TextGen.Menu.Name",
      icon: "fa-solid fa-comments",
      resizable: true,
    },
    form: {
      handler: NoodlrTextGenApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: false,
    },
    actions: {
      resetPromptField: NoodlrConfigApp.onResetPromptField,
      testConnection: NoodlrTextGenApp.#onTestConnection,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/text-gen.hbs` },
  };

  override _onRender(context: unknown, options: unknown): void {
    super._onRender(context, options);
    const root = this.rootEl();
    const select = root?.querySelector<HTMLSelectElement>('[data-role="ruleset-choice"]');
    const custom = root?.querySelector<HTMLElement>('[data-role="ruleset-custom"]');
    if (!select || !custom) return;
    const apply = () => {
      custom.style.display = select.value === "custom" ? "" : "none";
    };
    apply();
    select.addEventListener("change", apply);
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const p = "NOODLR.Feature.Chat";
    const choice = rulesetChoice();
    return {
      moduleTitle: MODULE_TITLE,
      version: game.modules.get(MODULE_ID)?.version ?? "",

      chat: {
        id: "chat",
        ...getProviderView("chat"),
        title: game.i18n.localize(`${p}.Title`),
        what: game.i18n.localize(`${p}.What`),
        requires: game.i18n.localize(`${p}.Requires`),
        without: game.i18n.localize(`${p}.Without`),
      },
      continueAfterRoll: game.settings.get(MODULE_ID, SETTINGS.chatContinueAfterRoll) as boolean,

      assistantName: getAssistantName(),
      assistantNameMax: ASSISTANT_NAME_MAX_LENGTH,

      ruleset: {
        choice,
        custom: game.settings.get(MODULE_ID, SETTINGS.rulesetCustom) as string,
        customMax: RULESET_NAME_MAX_LENGTH,
        detected: detectedSystemLabel(),
        resolved: getRulesetName(),
        // Marked so the picker can pre-select without a Handlebars equality helper.
        options: RULESET_CHOICES.map((name) => ({ name, selected: name === choice })),
        isAuto: choice === RULESET_AUTO,
        isCustom: choice === RULESET_CUSTOM,
      },

      chatPrompt: promptFieldView(SETTINGS.chatSystemPrompt),
      playersPrompt: promptFieldView(SETTINGS.playersSystemPrompt),
      adjudicationPrompt: promptFieldView(SETTINGS.adjudicationPrompt),
      authorNote: promptFieldView(SETTINGS.authorNote),
      postHistory: promptFieldView(SETTINGS.postHistory),
      combatReminder: promptFieldView(SETTINGS.combatReminder),

      authorNoteDepth: getAuthorNoteDepth(),
      contextTokenBudget: getContextBudget(),
      memoryWrites: isChatMemoryWritesEnabled(),
      tipsterGm: isTipsterEnabled("gm"),
      tipsterPlayers: isTipsterEnabled("players"),
      verbsGm: areVerbsEnabled("gm"),
      verbsPlayers: areVerbsEnabled("players"),
      hostUnpause: Boolean(game.settings.get(MODULE_ID, SETTINGS.hostUnpause)),
      hostRepause: Boolean(game.settings.get(MODULE_ID, SETTINGS.hostRepause)),
      hostAnnounce: Boolean(game.settings.get(MODULE_ID, SETTINGS.hostAnnounce)),
      hostSpectators: String(game.settings.get(MODULE_ID, SETTINGS.hostSpectators) ?? ""),
      autopilotEnabled: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotEnabled)),
      autopilotArrival: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotArrival)),
      autopilotRegion: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotRegion)),
      autopilotDoor: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotDoor)),
      autopilotChat: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotChat)),
      autopilotIdle: Boolean(game.settings.get(MODULE_ID, SETTINGS.autopilotIdle)),
      autopilotIdleMinutes:
        Number(game.settings.get(MODULE_ID, SETTINGS.autopilotIdleMinutes)) || 10,
      autopilotMaxPerHour: Number(game.settings.get(MODULE_ID, SETTINGS.autopilotMaxPerHour)) || 60,
      combatAutoStart: Boolean(game.settings.get(MODULE_ID, SETTINGS.combatAutoStart)),
      combatHostileOnAttack: Boolean(game.settings.get(MODULE_ID, SETTINGS.combatHostileOnAttack)),
      combatRunUnattended: Boolean(game.settings.get(MODULE_ID, SETTINGS.combatRunUnattended)),
      combatNpcTurnSeconds:
        Number(game.settings.get(MODULE_ID, SETTINGS.combatNpcTurnSeconds)) || 6,
    };
  }

  static async #onSubmit(
    this: NoodlrTextGenApp,
    _event: SubmitEvent,
    form: HTMLFormElement,
    formData: any,
  ): Promise<void> {
    const o = foundry.utils.expandObject(formData.object ?? {});
    const set = (k: string, v: unknown) => game.settings.set(MODULE_ID, k, v);

    await saveProviderFromForm("chat", o.chat as ProviderFormData | undefined);
    await set(SETTINGS.chatContinueAfterRoll, Boolean(o.chat?.continueAfterRoll));

    // ASCII only: this string lands in window titles and ChatMessage speaker aliases.
    const name = sanitizeUserText(o.assistantName, {
      maxLength: ASSISTANT_NAME_MAX_LENGTH,
      allowNewlines: false,
    }).replace(/[^\x20-\x7e]/g, "");
    await set(SETTINGS.assistantName, name);

    const choice = String(o.rulesetChoice ?? RULESET_DEFAULT);
    const known: string[] = [RULESET_AUTO, RULESET_CUSTOM, ...RULESET_CHOICES];
    await set(SETTINGS.rulesetChoice, known.includes(choice) ? choice : RULESET_DEFAULT);
    await set(
      SETTINGS.rulesetCustom,
      sanitizeUserText(o.rulesetCustom, {
        maxLength: RULESET_NAME_MAX_LENGTH,
        allowNewlines: false,
      }).replace(/[^\x20-\x7e]/g, ""),
    );

    await this.savePromptFields(form);

    const depth = Number(o.authorNoteDepth);
    await set(SETTINGS.authorNoteDepth, depth >= 0 && depth <= 50 ? Math.round(depth) : 3);
    const budget = Number(o.contextTokenBudget);
    await set(
      SETTINGS.contextTokenBudget,
      budget >= 1000 && budget <= 1_000_000 ? Math.round(budget) : 64000,
    );
    await set(SETTINGS.chatMemoryWrites, Boolean(o.memoryWrites));
    await set(SETTINGS.tipsterGm, Boolean(o.tipsterGm));
    await set(SETTINGS.tipsterPlayers, Boolean(o.tipsterPlayers));
    await set(SETTINGS.verbsGm, Boolean(o.verbsGm));
    await set(SETTINGS.verbsPlayers, Boolean(o.verbsPlayers));
    await set(SETTINGS.hostUnpause, Boolean(o.hostUnpause));
    await set(SETTINGS.hostRepause, Boolean(o.hostRepause));
    await set(SETTINGS.hostAnnounce, Boolean(o.hostAnnounce));
    await set(SETTINGS.hostSpectators, String(o.hostSpectators ?? "").trim());
    await set(SETTINGS.autopilotEnabled, Boolean(o.autopilotEnabled));
    await set(SETTINGS.autopilotArrival, Boolean(o.autopilotArrival));
    await set(SETTINGS.autopilotRegion, Boolean(o.autopilotRegion));
    await set(SETTINGS.autopilotDoor, Boolean(o.autopilotDoor));
    await set(SETTINGS.autopilotChat, Boolean(o.autopilotChat));
    await set(SETTINGS.autopilotIdle, Boolean(o.autopilotIdle));
    const idle = Math.round(Number(o.autopilotIdleMinutes));
    await set(SETTINGS.autopilotIdleMinutes, idle >= 1 && idle <= 240 ? idle : 10);
    const perHour = Math.round(Number(o.autopilotMaxPerHour));
    await set(SETTINGS.autopilotMaxPerHour, perHour >= 1 && perHour <= 600 ? perHour : 60);
    await set(SETTINGS.combatAutoStart, Boolean(o.combatAutoStart));
    await set(SETTINGS.combatHostileOnAttack, Boolean(o.combatHostileOnAttack));
    await set(SETTINGS.combatRunUnattended, Boolean(o.combatRunUnattended));
    const turnSeconds = Math.round(Number(o.combatNpcTurnSeconds));
    await set(
      SETTINGS.combatNpcTurnSeconds,
      turnSeconds >= 1 && turnSeconds <= 300 ? turnSeconds : 6,
    );

    ui.notifications?.info(game.i18n.localize("NOODLR.Settings.Saved"));
    this.render();
  }

  static async #onTestConnection(this: NoodlrTextGenApp): Promise<void> {
    const cfg = getFeatureConfig("chat");
    if (!isConfigured(cfg)) {
      ui.notifications?.warn(game.i18n.localize("NOODLR.Settings.TestNotConfigured"));
      return;
    }
    ui.notifications?.info(game.i18n.localize("NOODLR.Settings.Testing"));
    try {
      const reply = await chatCompletion(cfg, {
        messages: [{ role: "user", content: "Reply with the single word: pong." }],
        maxTokens: 16,
      });
      if (reply.trim().length > 0) {
        ui.notifications?.info(game.i18n.format("NOODLR.Settings.TestOk", { model: cfg.model }));
      } else {
        ui.notifications?.warn(game.i18n.localize("NOODLR.Settings.TestEmpty"));
      }
    } catch (err) {
      const msg = err instanceof ChatClientError ? err.message : String(err);
      ui.notifications?.error(game.i18n.format("NOODLR.Settings.TestFail", { error: msg }));
    }
  }
}
