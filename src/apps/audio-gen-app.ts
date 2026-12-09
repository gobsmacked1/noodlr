// Audio Generation: everything that produces or consumes sound — spoken narration (TTS), generated
// music, and voice transcription (push-to-log).

import { MODULE_ID, MODULE_TITLE, MEDIA_SETTINGS } from "../constants";
import { sanitizeUserText } from "../util/sanitize";
import { promptFieldView } from "../prompts/fields";
import { getProviderView, saveProviderFromForm, type ProviderFormData } from "../providers/config";
import { customKey, getFeatureConfig, getOpenrouterKey } from "../providers/config";
import { isConfigured, resolveBaseUrl, type FeatureProviderConfig } from "../providers/types";
import { fetchVoiceList, synthesizeSpeech, TtsError } from "../media/tts";
import {
  fetchCustomModels,
  fetchOpenRouterSpeechModelIds,
  fetchOpenRouterVoices,
  withPrices,
} from "../providers/models";
import { localizeWithAssistant } from "../chat/assistant";
import {
  getReadNarration,
  getTtsEnabled,
  getTtsVoice,
  getTtsAutoRead,
  getTtsBroadcast,
  getTranscriptionEnabled,
  getPushToLogConfig,
  getMusicConfig,
  getAmbientDirector,
  getActorVoiceAllowPlayers,
  getReadInCharacter,
} from "../media/config";
import { refreshPushToLogButton } from "../media/push-to-log";
import { NoodlrCreatureVoiceApp } from "./creature-voice-app";
import { pickFromList } from "./picker";
import { setValue } from "./provider-ui";
import { CONFIG_WINDOW_DEFAULTS, NoodlrConfigApp } from "./config-base";

const FEATURES = ["tts", "music", "transcription"] as const;
type AudioFeature = (typeof FEATURES)[number];

const LABEL: Record<AudioFeature, string> = {
  tts: "Tts",
  music: "Music",
  transcription: "Transcription",
};

export class NoodlrAudioGenApp extends NoodlrConfigApp {
  static DEFAULT_OPTIONS = {
    ...CONFIG_WINDOW_DEFAULTS,
    id: "noodlr-audio-gen",
    window: {
      title: "NOODLR.AudioGen.Menu.Name",
      icon: "fa-solid fa-volume-high",
      resizable: true,
    },
    form: {
      handler: NoodlrAudioGenApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: false,
    },
    actions: {
      testTts: NoodlrAudioGenApp.#onTestTts,
      fetchNarratorModels: NoodlrAudioGenApp.#onFetchNarratorModels,
      fetchNarratorVoices: NoodlrAudioGenApp.#onFetchNarratorVoices,
      testNarrator: NoodlrAudioGenApp.#onTestNarrator,
      openCreatureVoices: NoodlrAudioGenApp.#onOpenCreatureVoices,
      resetPromptField: NoodlrConfigApp.onResetPromptField,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/audio-gen.hbs` },
  };

  async _prepareContext(): Promise<Record<string, unknown>> {
    const view = (id: AudioFeature) => {
      const p = `NOODLR.Feature.${LABEL[id]}`;
      return {
        id,
        ...getProviderView(id),
        title: game.i18n.localize(`${p}.Title`),
        what: game.i18n.localize(`${p}.What`),
        requires: game.i18n.localize(`${p}.Requires`),
        without: game.i18n.localize(`${p}.Without`),
      };
    };
    const music = getMusicConfig();
    const push = getPushToLogConfig();

    return {
      moduleTitle: MODULE_TITLE,
      version: game.modules.get(MODULE_ID)?.version ?? "",

      // The provider block renders only the provider here; the model field sits in the assistant's
      // section, under her name.
      tts: { ...view("tts"), hideModel: true },
      music: view("music"),
      transcription: view("transcription"),

      ttsEnabled: getTtsEnabled(),
      ttsVoice: getTtsVoice(),
      ttsAutoRead: getTtsAutoRead(),
      ttsBroadcast: getTtsBroadcast(),
      ttsAllowPlayersVoice: getActorVoiceAllowPlayers(),
      ttsReadInCharacter: getReadInCharacter(),
      ttsReadNarration: getReadNarration(),
      assistantVoiceLabel: localizeWithAssistant("NOODLR.Media.TtsVoice.Name"),
      assistantVoiceIntro: localizeWithAssistant("NOODLR.Media.TtsVoice.Intro"),
      assistantModelLabel: localizeWithAssistant("NOODLR.Media.TtsVoice.Model"),
      assistantVoiceHint: localizeWithAssistant("NOODLR.Media.TtsVoice.Hint"),
      assistantNarratorHint: localizeWithAssistant("NOODLR.Media.Narrator.Hint"),
      narratorModel: String(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsNarratorModel) ?? ""),
      narratorVoice: String(game.settings.get(MODULE_ID, MEDIA_SETTINGS.ttsNarratorVoice) ?? ""),
      ttsInstructions: promptFieldView(MEDIA_SETTINGS.ttsInstructions),
      narratorInstructions: promptFieldView(MEDIA_SETTINGS.ttsNarratorInstructions),
      musicStyle: promptFieldView(MEDIA_SETTINGS.musicStyle),

      musicEnabled: music.enabled,
      musicChatTrigger: music.chatTrigger,
      musicAllowPlayers: music.allowPlayers,
      musicMinSec: music.minSec,
      musicMaxSec: music.maxSec,
      musicPlaylist: music.playlist,
      musicAmbientDirector: getAmbientDirector(),

      transcriptEnabled: getTranscriptionEnabled(),
      transcriptPostChat: push.postChat,
      transcriptSegment: push.segmentSeconds,
    };
  }

  static async #onSubmit(
    this: NoodlrAudioGenApp,
    _event: SubmitEvent,
    form: HTMLFormElement,
    formData: any,
  ): Promise<void> {
    const o = foundry.utils.expandObject(formData.object ?? {});
    const set = (k: string, v: unknown) => game.settings.set(MODULE_ID, k, v);

    for (const id of FEATURES) {
      await saveProviderFromForm(id, o[id] as ProviderFormData | undefined);
    }
    // Narration instruction + music style are prompt fields, collected from the DOM.
    await this.savePromptFields(form);

    await set(MEDIA_SETTINGS.ttsEnabled, Boolean(o.tts?.enabled));
    await set(MEDIA_SETTINGS.ttsVoice, String(o.tts?.voice ?? "").trim());
    await set(MEDIA_SETTINGS.ttsAutoRead, Boolean(o.tts?.autoRead));
    await set(MEDIA_SETTINGS.ttsBroadcast, Boolean(o.tts?.broadcast));
    await set(MEDIA_SETTINGS.ttsAllowPlayersVoice, Boolean(o.tts?.allowPlayersVoice));
    await set(MEDIA_SETTINGS.ttsReadInCharacter, Boolean(o.tts?.readInCharacter));
    await set(MEDIA_SETTINGS.ttsReadNarration, Boolean(o.tts?.readNarration));
    await set(MEDIA_SETTINGS.ttsNarratorModel, String(o.tts?.narratorModel ?? "").trim());
    await set(MEDIA_SETTINGS.ttsNarratorVoice, String(o.tts?.narratorVoice ?? "").trim());

    await set(MEDIA_SETTINGS.musicEnabled, Boolean(o.music?.enabled));
    await set(MEDIA_SETTINGS.musicChatTrigger, Boolean(o.music?.chatTrigger));
    await set(MEDIA_SETTINGS.musicAllowPlayers, Boolean(o.music?.allowPlayers));
    await set(MEDIA_SETTINGS.ambientDirector, Boolean(o.music?.ambientDirector));
    await set(MEDIA_SETTINGS.musicMinSec, Math.max(1, Number(o.music?.minSec) || 15));
    await set(MEDIA_SETTINGS.musicMaxSec, Math.max(1, Number(o.music?.maxSec) || 300));
    await set(
      MEDIA_SETTINGS.musicPlaylist,
      String(o.music?.playlist ?? "Noodlr Music").trim() || "Noodlr Music",
    );

    await set(MEDIA_SETTINGS.transcriptionEnabled, Boolean(o.transcription?.enabled));
    await set(MEDIA_SETTINGS.pushToLogPostChat, Boolean(o.transcription?.postChat));
    const seg = Number(o.transcription?.segment);
    await set(MEDIA_SETTINGS.pushToLogSegmentSeconds, seg >= 5 && seg <= 60 ? seg : 20);
    // Show/hide the floating mic button to match the toggle without a reload.
    refreshPushToLogButton();

    ui.notifications?.info(game.i18n.localize("NOODLR.Settings.Saved"));
    this.render();
  }

  /** A prompt field's text as currently typed (no save needed to test). */
  #typedPrompt(key: string): string | undefined {
    return (
      this.rootEl()?.querySelector<HTMLTextAreaElement>(`[data-prompt-field="${key}"]`)?.value ??
      undefined
    );
  }

  /** The narrator fields as currently typed (no save needed to test or browse). */
  #narratorDraft(): { model: string; voice: string; instructions: string | undefined } {
    const root = this.rootEl();
    const v = (name: string) =>
      root?.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value?.trim() ?? "";
    return {
      model: v("tts.narratorModel"),
      voice: v("tts.narratorVoice"),
      instructions: this.#typedPrompt(MEDIA_SETTINGS.ttsNarratorInstructions),
    };
  }

  #narratorStatus(text: string): void {
    const el = this.rootEl()?.querySelector<HTMLElement>('[data-role="narrator-status"]');
    if (el) el.textContent = text;
  }

  #narratorInput(name: string): HTMLInputElement | null {
    return this.rootEl()?.querySelector<HTMLInputElement>(`[name="${name}"]`) ?? null;
  }

  static async #onFetchNarratorModels(this: NoodlrAudioGenApp): Promise<void> {
    const input = this.#narratorInput("tts.narratorModel");
    if (!input) return;
    const cfg = this.#draftTtsConfig();
    const picked = await pickFromList({
      title: game.i18n.localize("NOODLR.Picker.Models"),
      current: input.value.trim(),
      load: async () =>
        cfg.provider === "custom"
          ? (await fetchCustomModels(resolveBaseUrl(cfg), cfg.apiKey)).map((value) => ({ value }))
          : withPrices(await fetchOpenRouterSpeechModelIds()),
    });
    if (picked) setValue(input, picked);
  }

  static async #onFetchNarratorVoices(this: NoodlrAudioGenApp): Promise<void> {
    const input = this.#narratorInput("tts.narratorVoice");
    if (!input) return;
    const cfg = this.#draftTtsConfig();
    const model = this.#narratorDraft().model || cfg.model;
    const picked = await pickFromList({
      title: game.i18n.localize("NOODLR.Picker.Voices"),
      current: input.value.trim(),
      load: async () =>
        (cfg.provider === "custom"
          ? await fetchVoiceList(resolveBaseUrl(cfg), cfg.apiKey)
          : await fetchOpenRouterVoices(model)
        ).map((value) => ({ value })),
    });
    if (picked) setValue(input, picked);
  }

  /** Speak the sample in the narrator voice and style as typed, on this machine only. */
  static async #onTestNarrator(this: NoodlrAudioGenApp): Promise<void> {
    const d = this.#narratorDraft();
    const text = game.i18n.localize("NOODLR.Media.Narrator.Sample");
    this.#narratorStatus(game.i18n.localize("NOODLR.Media.Narrator.Testing"));
    try {
      const blob = await synthesizeSpeech(text, {
        config: this.#draftTtsConfig(),
        model: d.model || undefined,
        voice: d.voice || undefined,
        instructions: d.instructions ?? "",
      });
      playBlob(blob);
      this.#narratorStatus("");
    } catch (err) {
      this.#narratorStatus(err instanceof Error ? err.message : String(err));
    }
  }

  static #onOpenCreatureVoices(): void {
    new NoodlrCreatureVoiceApp().render({ force: true });
  }

  /**
   * The speech provider as currently typed in the form, so Test needs no Save. A blank key field
   * means "the saved key": the shared OpenRouter key, or the saved custom-endpoint key.
   */
  #draftTtsConfig(): FeatureProviderConfig {
    const root = this.rootEl();
    const v = (name: string) =>
      root?.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)?.value?.trim();
    const saved = getFeatureConfig("tts");
    const provider = (v("tts.provider") ?? saved.provider) === "custom" ? "custom" : "openrouter";
    return {
      provider,
      model: v("tts.model") ?? saved.model,
      baseUrl: v("tts.baseUrl") ?? saved.baseUrl,
      apiKey: provider === "openrouter" ? getOpenrouterKey() : v("tts.apiKey") || customKey("tts"),
    };
  }

  /**
   * Synthesize a short phrase with the TTS settings AS TYPED (provider, model, voice) and report the
   * outcome inline under the field. TTS breaks in ways the provider can't tell you about from the
   * browser — a local endpoint that "works on its own" often fails here on mixed content (HTTPS page
   * -> HTTP endpoint) or CORS, so we detect the tell-tale fetch TypeError and explain it.
   */
  static async #onTestTts(this: NoodlrAudioGenApp): Promise<void> {
    const root = this.rootEl();
    const statusEl = root?.querySelector<HTMLElement>('[data-role="tts-test-status"]');
    const input = root?.querySelector<HTMLInputElement>('[data-role="tts-test-input"]');
    const setStatus = (kind: "pending" | "ok" | "warn" | "error", msg: string) => {
      if (!statusEl) return;
      statusEl.className = `noodlr-test-status noodlr-test-status--${kind}`;
      statusEl.textContent = msg;
    };

    const cfg = this.#draftTtsConfig();
    if (!isConfigured(cfg)) {
      setStatus("warn", game.i18n.localize("NOODLR.Media.TtsTest.NotConfigured"));
      return;
    }
    const voice =
      root?.querySelector<HTMLInputElement>('[name="tts.voice"]')?.value?.trim() || undefined;

    // An empty box would send nothing to synthesize and come back as a provider error, which reads
    // like a broken endpoint. Put the sample phrase back and show it, so the test stays meaningful.
    const sample = game.i18n.localize("NOODLR.Media.TtsTest.Sample");
    const text = sanitizeUserText(input?.value, { maxLength: 140, allowNewlines: false }) || sample;
    if (input && input.value.trim() !== text) input.value = text;
    const endpoint = `${resolveBaseUrl(cfg)}/audio/speech`;
    setStatus("pending", game.i18n.format("NOODLR.Media.TtsTest.Working", { endpoint }));

    try {
      const blob = await synthesizeSpeech(text, {
        config: cfg,
        voice,
        instructions: this.#typedPrompt(MEDIA_SETTINGS.ttsInstructions) ?? "",
      });
      const kb = Math.max(1, Math.round(blob.size / 1024));
      // Play it so the audio path is exercised end-to-end too.
      const objectUrl = URL.createObjectURL(blob);
      const audio = new Audio(objectUrl);
      audio.addEventListener("ended", () => URL.revokeObjectURL(objectUrl));
      void audio.play().catch(() => URL.revokeObjectURL(objectUrl));
      setStatus(
        "ok",
        game.i18n.format("NOODLR.Media.TtsTest.Ok", { kb, type: blob.type || "audio" }),
      );
    } catch (err) {
      if (err instanceof TtsError) {
        setStatus("error", err.message);
      } else if (err instanceof TypeError) {
        // fetch() rejects with TypeError for CORS / mixed-content / DNS / connection refused.
        setStatus("error", game.i18n.format("NOODLR.Media.TtsTest.Network", { endpoint }));
      } else {
        setStatus("error", String(err));
      }
    }
  }
}

/** Play a synthesized clip on this machine only (settings-window tests). */
function playBlob(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.addEventListener("ended", () => URL.revokeObjectURL(url));
  void audio.play().catch(() => URL.revokeObjectURL(url));
}
