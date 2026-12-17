// Streaming chat client for OpenAI-compatible /chat/completions endpoints
// (OpenRouter or any custom base URL). Parses Server-Sent Events incrementally and
// surfaces errors clearly. Runs in Foundry's browser context: uses fetch + ReadableStream.

import { type ChatMessage, type FeatureProviderConfig, resolveBaseUrl } from "./types";
import { MODULE_ID, MODULE_TITLE } from "../constants";
import { bumpStats } from "../util/stats";

/** Record token usage from a completion's `usage` object into diagnostics counters. */
function recordUsage(usage: unknown): void {
  const u = usage as { prompt_tokens?: number; completion_tokens?: number } | null | undefined;
  if (!u) return;
  bumpStats({
    promptTokens: Number(u.prompt_tokens) || 0,
    completionTokens: Number(u.completion_tokens) || 0,
  });
}

export interface ChatCompletionOptions {
  messages: ChatMessage[];
  /** Sampling temperature; omitted from the body when undefined. */
  temperature?: number;
  /** Max tokens to generate; omitted when undefined. */
  maxTokens?: number;
  /** Optional OpenRouter request plugins (e.g. the confidence-gated web-search fallback). */
  plugins?: unknown[];
  /** OpenRouter's reasoning control (e.g. `{effort: "low"}`); never sent to custom endpoints. */
  reasoning?: { effort?: "minimal" | "low" | "medium" | "high"; enabled?: boolean };
  /** Abort signal to cancel an in-flight stream. */
  signal?: AbortSignal;
}

/** Error carrying the HTTP status (when the failure came from the endpoint). */
export class ChatClientError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ChatClientError";
  }
}

function buildHeaders(cfg: FeatureProviderConfig): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = cfg.apiKey.trim();
  if (key) headers["Authorization"] = `Bearer ${key}`;
  if (cfg.provider === "openrouter") {
    // Optional attribution headers OpenRouter uses for app ranking: the project's public home, as
    // declared in module.json.
    headers["HTTP-Referer"] =
      game.modules?.get(MODULE_ID)?.url || "https://github.com/gobsmacked1/noodlr";
    headers["X-Title"] = MODULE_TITLE;
  }
  return headers;
}

async function readErrorBody(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return res.statusText;
    try {
      const json = JSON.parse(text);
      return json?.error?.message ?? json?.message ?? text;
    } catch {
      return text;
    }
  } catch {
    return res.statusText;
  }
}

/**
 * Stream a chat completion. Yields incremental content deltas as they arrive.
 * Throws ChatClientError on any failure (network, HTTP, or malformed stream).
 */
export async function* streamChatCompletion(
  cfg: FeatureProviderConfig,
  options: ChatCompletionOptions,
): AsyncGenerator<string, void, void> {
  const url = `${resolveBaseUrl(cfg)}/chat/completions`;
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: options.messages,
    stream: true,
    // Ask OpenAI-compatible servers to emit a final usage frame so we can track token spend.
    stream_options: { include_usage: true },
  };
  if (options.temperature !== undefined) body.temperature = options.temperature;
  if (options.maxTokens !== undefined) body.max_tokens = options.maxTokens;
  if (options.reasoning && cfg.provider === "openrouter") body.reasoning = options.reasoning;
  // Web-plugin control (OpenRouter only). If the caller opted into a fallback search, send its
  // spec. Otherwise EXPLICITLY DISABLE the web plugin: OpenRouter's dashboard can't fully turn
  // off an account-level "default plugin" (min results is 1, not 0), but a per-request
  // `{id:"web",enabled:false}` overrides the account default — so it never fires on our calls and
  // bloats tokens/latency. Noodlr thus becomes the sole arbiter of when a web search happens.
  // (Caveat: ineffective if the user enabled "Prevent overrides" for the web plugin.) Custom /
  // local OpenAI-compatible endpoints don't understand `plugins`, so we never send it to them.
  if (options.plugins && options.plugins.length > 0) {
    body.plugins = options.plugins;
  } else if (cfg.provider === "openrouter") {
    body.plugins = [{ id: "web", enabled: false }];
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: buildHeaders(cfg),
      body: JSON.stringify(body),
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    throw new ChatClientError(`Network error contacting ${url}: ${(err as Error).message}`);
  }

  if (!res.ok) {
    throw new ChatClientError(await readErrorBody(res), res.status);
  }
  if (!res.body) {
    throw new ChatClientError("Response contained no body to stream.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const contentType = res.headers.get("content-type") ?? "";
  let buffer = "";

  try {
    // Fallback: some OpenAI-compatible servers ignore `stream: true` and return a single
    // JSON completion. If the response isn't an event stream, accumulate and parse it whole
    // so the reply still reaches the user instead of vanishing.
    if (!contentType.includes("text/event-stream")) {
      let whole = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        whole += decoder.decode(value, { stream: true });
      }
      whole += decoder.decode();
      try {
        recordUsage(JSON.parse(whole)?.usage);
      } catch {
        /* not JSON with usage — ignore */
      }
      const failure = extractError(whole);
      if (failure) throw new ChatClientError(failure.message, failure.code);
      const text = extractCompletionText(whole);
      if (text) yield text;
      return;
    }

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // Normalize CRLF so frame/line splitting is robust to proxies that emit \r\n
      // (a bare "\n\n" scan misses "\r\n\r\n" frame boundaries).
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      // SSE frames are separated by a blank line. Process complete frames only.
      let sepIndex: number;
      while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        const { content, done: isDone, usage, error } = parseSseFrame(frame);
        if (usage) recordUsage(usage);
        if (content) yield content;
        if (error) throw new ChatClientError(error.message, error.code);
        if (isDone) return;
      }
    }
    // Flush any trailing frame that lacked a terminating blank line.
    buffer += decoder.decode();
    const tail = parseSseFrame(buffer.replace(/\r\n/g, "\n"));
    if (tail.usage) recordUsage(tail.usage);
    if (tail.content) yield tail.content;
    if (tail.error) throw new ChatClientError(tail.error.message, tail.error.code);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") return;
    if (err instanceof ChatClientError) throw err;
    throw new ChatClientError(`Error reading stream: ${(err as Error).message}`);
  } finally {
    reader.releaseLock();
  }
}

/**
 * Parse one SSE frame. Accumulates every `data:` content piece in the frame and reports
 * whether the terminating `[DONE]` sentinel appeared — critically WITHOUT discarding
 * content that happens to share a frame with `[DONE]` (the previous bug: reaching `[DONE]`
 * returned immediately and threw away already-parsed text, so nothing ever rendered).
 */
function parseSseFrame(frame: string): {
  content: string;
  done: boolean;
  usage?: unknown;
  error?: { message: string; code?: number };
} {
  let content = "";
  let done = false;
  let usage: unknown;
  let error: { message: string; code?: number } | undefined;
  for (const rawLine of frame.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith(":")) continue; // comment / keep-alive
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    content += extractDeltaContent(data);
    // The final usage frame typically has an empty choices array + a `usage` object. A provider
    // that fails mid-reply sends a top-level `error` (or finish_reason "error") instead of [DONE];
    // ignoring it would finalize a truncated reply as if it were complete.
    error ??= extractError(data);
    try {
      const u = JSON.parse(data)?.usage;
      if (u) usage = u;
    } catch {
      /* partial */
    }
  }
  return { content, done, usage, error };
}

/** A provider error carried inside a 200 response (mid-stream frame or JSON body), if any. */
function extractError(data: string): { message: string; code?: number } | undefined {
  try {
    const json = JSON.parse(data);
    const err = json?.error;
    if (err) {
      const message = typeof err === "string" ? err : String(err.message ?? "provider error");
      const code = Number(err.code);
      return { message, code: Number.isFinite(code) ? code : undefined };
    }
    if (json?.choices?.[0]?.finish_reason === "error") {
      return { message: "The provider ended the reply with an error." };
    }
  } catch {
    /* not JSON */
  }
  return undefined;
}

/** Extract streaming delta content from one SSE `data:` JSON payload. */
function extractDeltaContent(data: string): string {
  try {
    const json = JSON.parse(data);
    const piece = json?.choices?.[0]?.delta?.content;
    return typeof piece === "string" ? piece : "";
  } catch {
    return ""; // keep-alive / partial line
  }
}

/** Extract the full text from a non-streamed chat completion JSON body. */
function extractCompletionText(body: string): string {
  try {
    const json = JSON.parse(body);
    const choice = json?.choices?.[0];
    const text = choice?.message?.content ?? choice?.delta?.content ?? json?.content;
    return typeof text === "string" ? text : "";
  } catch {
    return "";
  }
}

/** Non-streaming convenience wrapper: accumulate the full completion text. */
export async function chatCompletion(
  cfg: FeatureProviderConfig,
  options: ChatCompletionOptions,
): Promise<string> {
  let out = "";
  for await (const delta of streamChatCompletion(cfg, options)) out += delta;
  return out;
}
