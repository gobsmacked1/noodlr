// Pop-out editor for per-creature-type TTS voices. Lists every creature type/subtype with a voice
// field and a Browse button (the endpoint's voice list); the GM assigns voices so NPCs/monsters
// speak distinctly. Its own window because the table is 30+ rows.

import { MODULE_ID, MODULE_TITLE } from "../constants";
import {
  CREATURE_TYPES,
  getCreatureVoiceTable,
  setCreatureVoiceTable,
  normalizeTypeKey,
  type CreatureVoice,
} from "../media/creature-voice";
import { listVoices } from "../media/tts";
import { installHeaderSaveButton } from "./header-save";
import { pickFromList } from "./picker";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class NoodlrCreatureVoiceApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "noodlr-creature-voices",
    tag: "form",
    classes: ["noodlr", "noodlr-settings"],
    window: {
      title: "NOODLR.Media.CreatureVoices.Title",
      icon: "fa-solid fa-masks-theater",
      resizable: true,
    },
    position: { width: 560, height: 720 },
    form: {
      handler: NoodlrCreatureVoiceApp.#onSubmit,
      submitOnChange: false,
      closeOnSubmit: true,
    },
    actions: {
      browseVoice: NoodlrCreatureVoiceApp.#onBrowseVoice,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/creature-voices.hbs` },
  };

  #root(): HTMLElement | null {
    return (this.element as HTMLElement | null) ?? null;
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const table = getCreatureVoiceTable();
    const creatures = CREATURE_TYPES.map((type, i) => {
      const match = Object.entries(table).find(
        ([k]) => normalizeTypeKey(k) === normalizeTypeKey(type),
      );
      return { i, type, voice: match?.[1]?.voice ?? "" };
    });
    return { moduleTitle: MODULE_TITLE, creatures };
  }

  _onRender(_context: unknown, _options: unknown): void {
    installHeaderSaveButton(this);
  }

  /** Pick a voice for one row from the speech model's own list (the assistant's model). */
  static async #onBrowseVoice(
    this: NoodlrCreatureVoiceApp,
    _event: Event,
    target: HTMLElement,
  ): Promise<void> {
    const input = this.#root()?.querySelector<HTMLInputElement>(
      `[name="creature.${target.dataset.row}.voice"]`,
    );
    if (!input) return;
    const picked = await pickFromList({
      title: game.i18n.localize("NOODLR.Picker.Voices"),
      current: input.value.trim(),
      load: async () => (await listVoices()).map((value) => ({ value })),
    });
    if (picked) input.value = picked;
  }

  static async #onSubmit(
    this: NoodlrCreatureVoiceApp,
    _event: SubmitEvent,
    _form: HTMLFormElement,
    formData: any,
  ): Promise<void> {
    const o = foundry.utils.expandObject(formData.object ?? {});
    // `creature.0.type` expands to an object keyed "0", "1", … — never an array.
    const rows: any[] = Object.values(o.creature ?? {});
    const table: Record<string, CreatureVoice> = {};
    for (const row of rows) {
      const type = String(row?.type ?? "").trim();
      const voice = String(row?.voice ?? "").trim();
      if (!type || !voice) continue; // only store assigned rows
      table[normalizeTypeKey(type)] = { voice };
    }
    await setCreatureVoiceTable(table);
    ui.notifications?.info(game.i18n.localize("NOODLR.Settings.Saved"));
  }
}
