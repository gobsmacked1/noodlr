// Model calls for companion modules: noodlr's own chat provider (the shared OpenRouter key, or the
// GM's custom endpoint) with a model the caller chooses, so a module never handles a key itself.

import { chatCompletion } from "./chat-client";
import { getFeatureConfig } from "./config";
import { isConfigured, type ChatMessage } from "./types";
import { bumpStats } from "../util/stats";

export interface LlmRequest {
  /** Model slug; blank or absent means the chat model configured in noodlr. */
  model?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  /** OpenRouter's reasoning control, e.g. `{effort: "low"}` for a fast decision. */
  reasoning?: { effort?: "minimal" | "low" | "medium" | "high"; enabled?: boolean };
  signal?: AbortSignal;
}

/** One completion as text. Gamemaster clients only: everything a model call spends is the GM's. */
export async function llmComplete(req: LlmRequest): Promise<string> {
  if (!game.user?.isGM) throw new Error("noodlr: model calls are made from a Gamemaster's client");
  const base = getFeatureConfig("chat");
  const model = String(req.model ?? "").trim();
  const cfg = model ? { ...base, model } : base;
  if (!isConfigured(cfg)) throw new Error("noodlr: the chat provider is not configured");
  const text = await chatCompletion(cfg, {
    messages: req.messages,
    maxTokens: req.maxTokens,
    temperature: req.temperature,
    reasoning: req.reasoning,
    signal: req.signal,
  });
  bumpStats({ chatTurns: 1 });
  return text;
}
