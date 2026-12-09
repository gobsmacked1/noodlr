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
  fetchOpenRouterModels,
  fetchOpenRouterVoices,
  imageModelTakesReferences,
  imageModelTransparency,
} from "../providers/models";
import { fetchVoiceList, speak, warnSpeechFailed } from "../media/tts";
import { getTtsPitchSupported } from "../media/config";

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
  #voice: ActorVoice = { model: "", voice: "", pitch: 0 };
  #alsoSidebar = !game.user?.isGM;
  #useSheet = true;
  #useStarter = true;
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
    const pitch = q<HTMLInputElement>("voice-pitch");
    if (model && voice && pitch) {
      this.#voice = {
        model: model.value.trim(),
        voice: voice.value.trim(),
        pitch: Number(pitch.value) || 0,
      };
    }
    const sample = q<HTMLInputElement>("voice-sample");
    if (sample) this.#sample = sample.value;
    const also = q<HTMLInputElement>("also-sidebar");
    if (also) this.#alsoSidebar = also.checked;
    const sheet = q<HTMLInputElement>("use-sheet");
    if (sheet && !sheet.disabled) this.#useSheet = sheet.checked;
    const starter = q<HTMLInputElement>("use-starter");
    if (starter && !starter.disabled) this.#useStarter = starter.checked;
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
              pitch: own.pitch,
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
      pitchSupported: getTtsPitchSupported(),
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
    const src = String(currentValue(token, this.mode) ?? "");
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
    if (this.mode !== "voice" || !this.#selected) return;
    void this.#fillModels(false);
    if (getFeatureConfig("tts").provider !== "custom") void this.#fillVoices();
  }

  /** The chosen (or world) model's voices from OpenRouter's catalog, or the custom endpoint's. */
  async #fillVoices(): Promise<number> {
    const dl = this.#root()?.querySelector<HTMLDataListElement>("#noodlr-ae-voices");
    if (!dl) return 0;
    const cfg = getFeatureConfig("tts");
    const voices =
      cfg.provider === "custom"
        ? await fetchVoiceList(resolveBaseUrl(cfg), cfg.apiKey)
        : await fetchOpenRouterVoices(this.#voice.model || cfg.model);
    fill(dl, voices);
    return voices.length;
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
    this.#voice = actorVoiceOf(token?.actor) ?? { model: "", voice: "", pitch: 0 };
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
        this.#voice = actorVoiceOf(this.#token()?.actor) ?? { model: "", voice: "", pitch: 0 };
      }
    });
  }

  /** Fill the model list: OpenRouter's speech models, or the custom endpoint's when asked. */
  async #fillModels(onDemand: boolean): Promise<number> {
    const dl = this.#root()?.querySelector<HTMLDataListElement>("#noodlr-ae-models");
    if (!dl || (!onDemand && dl.childElementCount)) return dl?.childElementCount ?? 0;
    const cfg = getFeatureConfig("tts");
    const models =
      cfg.provider === "custom"
        ? onDemand
          ? await fetchCustomModels(resolveBaseUrl(cfg), cfg.apiKey)
          : []
        : await fetchOpenRouterModels("speech", "newest");
    fill(dl, models);
    return models.length;
  }

  static async #onFetchModels(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const n = await this.#fillModels(true);
    this.#flash(game.i18n.format("NOODLR.Provider.FetchOk", { count: n }));
  }

  static async #onFetchVoices(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const n = await this.#fillVoices();
    this.#flash(game.i18n.format("NOODLR.Provider.FetchOk", { count: n }));
  }

  static async #onTest(this: NoodlrActorEditorApp): Promise<void> {
    this.#readInputs();
    const text = (this.#sample || game.i18n.localize("NOODLR.Media.TtsTest.Sample")).slice(0, 140);
    const v = this.#voice;
    try {
      await speak(text, {
        voice: v.voice || undefined,
        pitch: v.pitch,
        model: v.model || undefined,
      });
    } catch (err) {
      warnSpeechFailed(err);
    }
  }

  /** Status text without a re-render (keeps the datalists just filled). */
  #flash(text: string): void {
    this.#status = text;
    const el = this.#root()?.querySelector<HTMLElement>(".noodlr-ae__status");
    if (el) el.textContent = text;
  }
}

function fill(dl: HTMLDataListElement, values: string[]): void {
  dl.replaceChildren(
    ...values.map((v) => {
      const o = document.createElement("option");
      o.value = v;
      return o;
    }),
  );
}
