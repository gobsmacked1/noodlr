// Shared client-side behavior for the "provider block" markup used in every config window:
//  - toggle the custom-base-URL row per provider, and
//  - add a "Browse…" button beside the model field (and, for TTS, the voice field) that opens a
//    searchable picker of what the provider offers — OpenRouter models filtered to the feature
//    (speech models for TTS, transparency-capable ones for tokens…) with their list prices. It
//    reads the values CURRENTLY TYPED in the form, so nothing needs saving first.

import {
  fetchOpenRouterModels,
  fetchCustomModels,
  fetchOpenRouterVoices,
  fetchOpenRouterImageModelIds,
  fetchOpenRouterSpeechModelIds,
  withPrices,
} from "../providers/models";
import { fetchVoiceList } from "../media/tts";
import { pickFromList, type PickItem } from "./picker";

/**
 * Map each feature's `data-feature` to the OpenRouter output modality + sort that surfaces its
 * viable slugs. Verified live against /api/v1/models. Unknown features fall back to text.
 */
const FEATURE_QUERY: Record<string, { modality: string; sort: string }> = {
  chat: { modality: "text", sort: "context-high-to-low" },
  tts: { modality: "speech", sort: "newest" },
  transcription: { modality: "transcription", sort: "newest" },
  embeddings: { modality: "embeddings", sort: "newest" },
  music: { modality: "audio", sort: "newest" },
  video: { modality: "video", sort: "newest" },
  rerank: { modality: "rerank", sort: "newest" },
};

function featureQuery(feature: string): { modality: string; sort: string } {
  return FEATURE_QUERY[feature] ?? { modality: "text", sort: "newest" };
}

/**
 * OpenRouter model ids for a feature. The image generators call the `/images` route, so their
 * lists come from its own catalog. Portrait offers only models that accept a starting image (its
 * editor can send the current picture as one); Token only models that return a real transparent
 * background, so the token shows the scene's floor around it. Read live, so new models appear.
 */
export async function openRouterModelsFor(feature: string): Promise<string[]> {
  if (feature === "portrait") return fetchOpenRouterImageModelIds("references");
  if (feature === "token") return fetchOpenRouterImageModelIds("transparency");
  if (feature === "image" || feature === "map") return fetchOpenRouterImageModelIds("any");
  // Speech: only models that can return audio every browser plays (mp3 or wav).
  if (feature === "tts") return fetchOpenRouterSpeechModelIds();
  const { modality, sort } = featureQuery(feature);
  return fetchOpenRouterModels(modality, sort);
}

/** Wire every feature block in a rendered window. */
export function wireProviderBlocks(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>("[data-feature]").forEach((block) => setupBlock(block));
}

function setupBlock(block: HTMLElement): void {
  const feature = block.getAttribute("data-feature") ?? "";
  const modelInput = block.querySelector<HTMLInputElement>('input[data-role="model"]');
  if (modelInput) {
    addBrowseButton(modelInput, "browse-models", async () => {
      const { provider, baseUrl, apiKey } = readBlockConfig(block);
      const picked = await pickFromList({
        title: game.i18n.localize("NOODLR.Picker.Models"),
        current: modelInput.value.trim(),
        load: async (): Promise<PickItem[]> =>
          provider === "custom"
            ? (await fetchCustomModels(baseUrl, apiKey)).map((value) => ({ value }))
            : withPrices(await openRouterModelsFor(feature)),
      });
      if (picked) setValue(modelInput, picked);
    });
  }

  // TTS: a voice picker. OpenRouter voices come from the model typed above; custom endpoints use
  // their /audio/voices.
  if (feature === "tts") {
    const voiceInput = block.querySelector<HTMLInputElement>('input[name="tts.voice"]');
    if (voiceInput) {
      addBrowseButton(voiceInput, "browse-voices", async () => {
        const { provider, baseUrl, apiKey } = readBlockConfig(block);
        const model = modelInput?.value?.trim() ?? "";
        const picked = await pickFromList({
          title: game.i18n.localize("NOODLR.Picker.Voices"),
          current: voiceInput.value.trim(),
          load: async () =>
            (provider === "custom"
              ? await fetchVoiceList(baseUrl, apiKey)
              : model
                ? await fetchOpenRouterVoices(model)
                : []
            ).map((value) => ({ value })),
        });
        if (picked) setValue(voiceInput, picked);
      });
    }
  }

  const sel = block.querySelector<HTMLSelectElement>('select[data-role="provider"]');
  if (sel) {
    const apply = () => applyProviderVisibility(block, sel);
    sel.addEventListener("change", apply);
    apply();
  }
}

function applyProviderVisibility(block: HTMLElement, sel: HTMLSelectElement): void {
  const isCustom = sel.value === "custom";
  block.querySelectorAll<HTMLElement>(".noodlr-custom-only").forEach((el) => {
    el.style.display = isCustom ? "" : "none";
  });
}

// ---- helpers -------------------------------------------------------------------------------

/** Set a field's value as if typed, so listeners and form serialization see it. */
export function setValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Read the provider/base-URL/api-key currently entered in a feature block. */
function readBlockConfig(block: HTMLElement): {
  provider: string;
  baseUrl: string;
  apiKey: string;
} {
  const provider =
    block.querySelector<HTMLSelectElement>('select[data-role="provider"]')?.value ?? "openrouter";
  const baseUrl =
    block.querySelector<HTMLInputElement>('input[name$=".baseUrl"]')?.value?.trim() ?? "";
  const apiKey =
    block.querySelector<HTMLInputElement>('input[name$=".apiKey"]')?.value?.trim() ?? "";
  return { provider, baseUrl, apiKey };
}

/** Insert a "Browse…" button after a field's input and wire its click. */
export function addBrowseButton(input: HTMLInputElement, role: string, onClick: () => void): void {
  const host = input.parentElement ?? input;
  if (host.querySelector(`[data-role="${role}"]`)) return;
  input.removeAttribute("list");
  const button = document.createElement("button");
  button.type = "button"; // never submit the settings form
  button.dataset.role = role;
  button.className = "noodlr-fetch-btn";
  button.innerHTML = `<i class="fa-solid fa-list"></i> ${game.i18n.localize("NOODLR.Provider.Browse")}`;
  input.insertAdjacentElement("afterend", button);
  button.addEventListener("click", () => onClick());
}
