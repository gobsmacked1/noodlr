// The actor editors behind the Portrait, Token and Voice toolbar buttons: pick one token on the
// active scene (thumbnails, alphabetical), preview a change, Save it, or Undo the last five saves.
// All writes go through actors/relay.ts, which runs them here for a GM and on the primary GM for a
// player. Scope and undo rules live in actors/art.ts.

import { MODULE_ID } from "../constants";
import {
  actorVoiceOf,
  currentValue,
  editableTokens,
  undoCount,
  type ActorVoice,
  type EditKind,
} from "../actors/art";
import { runArtOp } from "../actors/relay";
import { getFeatureConfig } from "../providers/config";
import { isConfigured, resolveBaseUrl } from "../providers/types";
import {
  fetchCustomModels,
  fetchOpenRouterSpeechModelIds,
  fetchOpenRouterVoices,
  imageModelTakesReferences,
  imageModelTransparency,
  withPrices,
} from "../providers/models";
import { fetchVoiceList, speak, warnSpeechFailed } from "../media/tts";
import { pickFromList } from "./picker";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const FALLBACK_IMG = "icons/svg/mystery-man.svg";
const MODE_KEY: Record<EditKind, string> = { portrait: "Portrait", token: "Token", voice: "Voice" };

export class NoodlrActorEditorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    tag: "div",
    classes: ["noodlr", "noodlr-actor-editor"],
    window: { resizable: true, icon: "fa-solid fa-user-pen" },
    position: { width: 520, height: 720 },
    actions: {
      select: NoodlrActorEditorApp.#onSelect,
      generate: NoodlrActorEditorApp.#onGenerate,
      save: NoodlrActorEditorApp.#onSave,
      undo: NoodlrActorEditorApp.#onUndo,
      fetchModels: NoodlrActorEditorApp.#onFetchModels,
      fetchVoices: NoodlrActorEditorApp.#onFetchVoices,
      test: NoodlrActorEditorApp.#onTest,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/actor-editor.hbs` },
  };

  readonly mode: EditKind;
  #selected: string | null = null;
  #preview: string | null = null;
  #descriptions = new Map<string, string>();
  #voice: ActorVoice = { model: "", voice: "" };
  #alsoSidebar = !game.user?.isGM;
  #useSheet = true;
  #useStarter = true;
  /** Token art usually starts from the character's portrait. */
  #starterSource: "portrait" | "token" = "portrait";
  #sample = "";
  #status = "";
  #busy = false;

  constructor(mode: EditKind) {
    super({ id: `noodlr-actor-editor-${mode}` } as any);
    this.mode = mode;
  }

  /** Open (or bring forward) the editor for one mode. */
  static open(mode: EditKind): void {
    const existing = foundry.applications.instances?.get(`noodlr-actor-editor-${mode}`);
    if (existing) void existing.render({ force: true });
    else void new NoodlrActorEditorApp(mode).render({ force: true });
  }

  get title(): string {
    return game.i18n.localize(`NOODLR.ActorEditor.${MODE_KEY[this.mode]}.Title`);
  }

  #root(): HTMLElement | null {
    return (this.element as HTMLElement | null) ?? null;
  }

  #token(): any {
    return this.#selected ? (globalThis as any).fromUuidSync?.(this.#selected) : null;
  }

  /** Keep what the user typed across re-renders. */
  #readInputs(): void {
    const root = this.#root();
    if (!root) return;
    const q = <T extends HTMLElement>(role: string) =>
      root.querySelector<T>(`[data-role="${role}"]`);
    const desc = q<HTMLTextAreaElement>("description");
    if (desc && this.#selected) this.#descriptions.set(this.#selected, desc.value);
    const model = q<HTMLInputElement>("voice-model");
    const voice = q<HTMLInputElement>("voice-name");
    if (model && voice) this.#voice = { model: model.value.trim(), voice: voice.value.trim() };
    const sample = q<HTMLInputElement>("voice-sample");
    if (sample) this.#sample = sample.value;
    const also = q<HTMLInputElement>("also-sidebar");
    if (also) this.#alsoSidebar = also.checked;
    const sheet = q<HTMLInputElement>("use-sheet");
    if (sheet && !sheet.disabled) this.#useSheet = sheet.checked;
    const starter = q<HTMLInputElement>("use-starter");
    if (starter && !starter.disabled) this.#useStarter = starter.checked;
    const source = root.querySelector<HTMLInputElement>('[data-role="starter-source"]:checked');
    if (source) this.#starterSource = source.value === "token" ? "token" : "portrait";
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const tokens = editableTokens(game.user);
    if (this.#selected && !tokens.some((t: any) => t.uuid === this.#selected)) {
      this.#selected = null;
      this.#preview = null;
    }
    const counts = new Map<string, number>();
    for (const t of tokens) counts.set(t.name, (counts.get(t.name) ?? 0) + 1);
    const seen = new Map<string, number>();
    const labelOf = (t: any): string => {
      if ((counts.get(t.name) ?? 0) < 2) return t.name;
      const n = (seen.get(t.name) ?? 0) + 1;
      seen.set(t.name, n);
      return `${t.name} #${n}`;
    };
    const imgOf = (t: any): string =>
      (this.mode === "token" ? t.texture?.src : t.actor?.img) || FALLBACK_IMG;
    const views = tokens.map((t: any) => ({
      uuid: t.uuid,
      label: labelOf(t),
      img: imgOf(t),
      selected: t.uuid === this.#selected,
    }));

    let sel: Record<string, unknown> | null = null;
    const token = this.#token();
    if (token) {
      const label = views.find((v) => v.uuid === token.uuid)?.label ?? token.name;
      const own = actorVoiceOf(token.actor);
      sel = {
        label,
        linkedNote:
          token.actorLink && this.mode !== "token"
            ? game.i18n.localize("NOODLR.ActorEditor.LinkedNote")
            : "",
        currentSrc: (currentValue(token, this.mode) as string) || FALLBACK_IMG,
        previewSrc: this.#preview,
        description: this.#descriptions.get(token.uuid) ?? token.name,
        voice: this.#voice,
        voiceSummary: own
          ? game.i18n.format("NOODLR.ActorEditor.VoiceCurrent", {
              model: own.model || getFeatureConfig("tts").model,
              voice: own.voice || "—",
            })
          : game.i18n.localize("NOODLR.ActorEditor.VoiceDefault"),
        undo: undoCount(token, this.mode),
      };
    }

    const isArt = this.mode !== "voice";
    const avail = isArt && token ? await this.#availability(token) : null;
    return {
      useSheet: this.#useSheet && Boolean(avail?.sheet),
      useStarter: this.#useStarter && Boolean(avail?.starter),
      sheetAvailable: Boolean(avail?.sheet),
      starterAvailable: Boolean(avail?.starter),
      sheetNote: avail?.sheetNote ?? "",
      starterNote: avail?.starterNote ?? "",
      transparencyNote: avail?.transparencyNote ?? "",
      mode: this.mode,
      intro: game.i18n.localize(`NOODLR.ActorEditor.${MODE_KEY[this.mode]}.Intro`),
      emptyText: game.i18n.localize(
        (game as any).scenes?.active ? "NOODLR.ActorEditor.NoTokens" : "NOODLR.ActorEditor.NoScene",
      ),
      tokens: views,
      sel,
      isArt,
      isVoice: !isArt,
      busy: this.#busy,
      status: this.#status,
      alsoSidebar: this.#alsoSidebar,
      canSave: Boolean(sel) && !this.#busy && (isArt ? Boolean(this.#preview) : true),
      worldModel: getFeatureConfig("tts").model,
      isToken: this.mode === "token",
      starterFromPortrait: this.#starterSource === "portrait",
      sample: this.#sample || game.i18n.localize("NOODLR.Media.TtsTest.Sample"),
    };
  }

  /**
   * Whether the two Generate options can apply, and why not. Reading the sheet needs a chat model
   * to write the prompt; a starting image needs a picture that is not a default icon and an
   * OpenRouter image model that accepts one.
   */
  async #availability(token: any): Promise<{
    sheet: boolean;
    starter: boolean;
    sheetNote: string;
    starterNote: string;
    transparencyNote: string;
  }> {
    const L = (k: string) => game.i18n.localize(`NOODLR.ActorEditor.${k}`);
    const sheet = isConfigured(getFeatureConfig("chat"));
    const cfg = getFeatureConfig(this.mode as "portrait" | "token");
    // The picture that would start it: a token may start from the portrait or its own art.
    const source = this.mode === "token" ? this.#starterSource : this.mode;
    const src = String(currentValue(token, source) ?? "");
    let starter = false;
    let starterNote = L("UseStarterHint");
    if (!src || /\.svg(\?|$)/i.test(src) || /^icons\//.test(src))
      starterNote = L("StarterDefaultIcon");
    else if (cfg.provider !== "openrouter") starterNote = L("StarterCustom");
    else if (!(await imageModelTakesReferences(cfg.model))) {
      starterNote = game.i18n.format("NOODLR.ActorEditor.StarterModel", { model: cfg.model });
    } else starter = true;
    // Tokens: a model without real transparency gives a white, grey or painted-checkerboard
    // background; say so here rather than let the result explain it.
    let transparencyNote = "";
    if (this.mode === "token") {
      const ok =
        cfg.provider === "openrouter" && (await imageModelTransparency(cfg.model)).transparent;
      transparencyNote = ok
        ? ""
        : game.i18n.format("NOODLR.ActorEditor.NoTransparency", { model: cfg.model });
    }
    return {
      sheet,
      starter,
      sheetNote: sheet ? L("UseSheetHint") : L("SheetNoChat"),
      starterNote,
      transparencyNote,
    };
  }

  _onRender(_context: unknown, _options: unknown): void {
    // Switching the starting picture changes whether it can be used (a default icon cannot).
    this.#root()
      ?.querySelectorAll<HTMLInputElement>('[data-role="starter-source"]')
      .forEach((radio) =>
        radio.addEventListener("change", () => {
          this.#readInputs();
          void this.render();
        }),
      );
  }

  async #run(status: string, task: () => Promise<void>): Promise<void> {
    this.#readInputs();
    this.#busy = true;
    this.#status = status;
    await this.render();
    try {
      await task();
    } finally {
      this.#busy = false;
      await this.render();
    }
  }

  static #onSelect(this: NoodlrActorEditorApp, _ev: Event, target: HTMLElement): void {
    this.#readInputs();
    const uuid = target.dataset.uuid ?? null;
    if (uuid === this.#selected) return;
    this.#selected = uuid;
    this.#preview = null;
    this.#status = "";
    const token = this.#token();
    this.#voice = actorVoiceOf(token?.actor) ?? { model: "", voice: "" };
    // Several identical goblins look the same here; show which one this is on the map.
    const canvas = (globalThis as any).canvas;
    if (token && canvas?.ready && canvas.scene?.id === token.parent?.id) {
      void canvas.ping?.(token.object?.center ?? token.getCenterPoint());
    }
    void this.render();
  }

  static async #onGenerate(this: NoodlrActorEditorApp): Promise<void> {
    const token = this.#token();
    if (!token || this.mode === "voice") return;
    // What the boxes show now: a greyed-out box is unchecked, whatever was remembered.
    const on = (role: string) => {
      const box = this.#root()?.querySelector<HTMLInputElement>(`[data-role="${role}"]`);
      return Boolean(box && box.checked && !box.disabled);
    };
    const useSheet = on("use-sheet");
    const useStarter = on("use-starter");
    await this.#run(game.i18n.localize("NOODLR.ActorEditor.Generating"), async () => {
      const r = await runArtOp({
        op: "generate",
        kind: this.mode,
        tokenUuid: token.uuid,
        description: this.#descriptions.get(token.uuid) ?? token.name,
        useSheet,
        useStarter,
        starterSource: this.mode === "token" ? this.#starterSource : "portrait",
      });
      if (r.ok && r.path) {
        this.#preview = r.path;
        const used = [
          r.usedSheet ? game.i18n.localize("NOODLR.ActorEditor.UsedSheet") : "",
          r.usedStarter ? game.i18n.localize("NOODLR.ActorEditor.UsedStarter") : "",
          r.transparent ? game.i18n.localize("NOODLR.ActorEditor.UsedTransparent") : "",
        ].filter(Boolean);
        const missed = [
          useSheet && !r.usedSheet ? game.i18n.localize("NOODLR.ActorEditor.MissedSheet") : "",
          useStarter && !r.usedStarter
            ? game.i18n.localize("NOODLR.ActorEditor.MissedStarter")
            : "",
        ].filter(Boolean);
        this.#status = [
          game.i18n.localize("NOODLR.ActorEditor.Previewing"),
          used.length
            ? game.i18n.format("NOODLR.ActorEditor.Used", { what: used.join(", ") })
            : game.i18n.localize("NOODLR.ActorEditor.UsedTextOnly"),
          ...missed,
        ].join(" ");
      } else {
        this.#status = game.i18n.format("NOODLR.ActorEditor.Failed", { error: r.error ?? "?" });
      }
    });
  }

  static async #onSave(this: NoodlrActorEditorApp): Promise<void> {
    const token = this.#token();
    if (!token) return;
    await this.#run(game.i18n.localize("NOODLR.ActorEditor.Saving"), async () => {
      const r = await runArtOp({
        op: "save",
        kind: this.mode,
        tokenUuid: token.uuid,
        path: this.#preview ?? undefined,
        voice: this.mode === "voice" ? this.#voice : undefined,
        alsoSidebar: this.#alsoSidebar,
      });
      if (r.ok) {
        this.#preview = null;
        this.#status = game.i18n.localize("NOODLR.ActorEditor.Saved");
      } else {
        this.#status = game.i18n.format("NOODLR.ActorEditor.Failed", { error: r.error ?? "?" });
      }
    });
  }

  static async #onUndo(this: NoodlrActorEditorApp): Promise<void> {
    const token = this.#token();
    if (!token) return;
    await this.#run(game.i18n.localize("NOODLR.ActorEditor.Undoing"), async () => {
      const r = await runArtOp({ op: "undo", kind: this.mode, tokenUuid: token.uuid });
      this.#preview = null;
      this.#status = r.ok
        ? game.i18n.localize("NOODLR.ActorEditor.UndoneMsg")
        : game.i18n.format("NOODLR.ActorEditor.Failed", { error: r.error ?? "?" });
      if (r.ok && this.mode === "voice") {
        this.#voice = actorVoiceOf(this.#token()?.actor) ?? { model: "", voice: "" };
      }
    });
  }

  /** Pick this character's speech model: OpenRouter's playable speech models (priced), or the custom endpoint's. */
  static async #onFetchModels(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const cfg = getFeatureConfig("tts");
    const picked = await pickFromList({
      title: game.i18n.localize("NOODLR.Picker.Models"),
      current: this.#voice.model,
      load: async () =>
        cfg.provider === "custom"
          ? (await fetchCustomModels(resolveBaseUrl(cfg), cfg.apiKey)).map((value) => ({ value }))
          : withPrices(await fetchOpenRouterSpeechModelIds()),
    });
    if (!picked) return;
    this.#voice = { ...this.#voice, model: picked };
    void this.render();
  }

  /** Pick a voice of the chosen (else the world's) model. */
  static async #onFetchVoices(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const cfg = getFeatureConfig("tts");
    const picked = await pickFromList({
      title: game.i18n.localize("NOODLR.Picker.Voices"),
      current: this.#voice.voice,
      load: async () =>
        (cfg.provider === "custom"
          ? await fetchVoiceList(resolveBaseUrl(cfg), cfg.apiKey)
          : await fetchOpenRouterVoices(this.#voice.model || cfg.model)
        ).map((value) => ({ value })),
    });
    if (!picked) return;
    this.#voice = { ...this.#voice, voice: picked };
    void this.render();
  }
  static async #onTest(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const text = (this.#sample || game.i18n.localize("NOODLR.Media.TtsTest.Sample")).slice(0, 140);
    const v = this.#voice;
    try {
      // A character speaks as itself: its voice, no narration style.
      await speak(text, {
        voice: v.voice || undefined,
        model: v.model || undefined,
        instructions: "",
      });
    } catch (err) {
      warnSpeechFailed(err);
    }
  }
}
