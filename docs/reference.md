## Provenance rules (clean-room — do not break)

1. Never copy code from the legacy third-party module that was once at `C:\Project\noodlr` (the
   folder is empty now). Not a line, not a regex. Work from behavioral descriptions only.
2. Everything in `noodlr-memory` and everything in this repo is ours.
3. Record provenance-relevant decisions here with dates.

## Design principles

0. **No third-party module is ever a dependency.** Every feature works with nothing installed
   but Foundry and a game system. Detect another module to *enhance* (e.g. read a calendar
   module's richer time components by duck typing); never require one. Prefer signals core cannot
   take away.
1. **No hardcoded game-system rules.** Rules live in the `system_rules` RAG silo (ingest any
   system's books / compendia) and in the model's own competence. The module ships zero rules
   logic. (Item 2 of READ FIRST is this principle restated after the experiment that violated it.)
2. **Mechanics belong to mechanics modules; hands belong to noodlr.** Noodlr narrates, remembers,
   adjudicates socially, and **acts** — it presses every button a GM can press, through verbs
   that call Foundry's own API. It never resolves a die, a hit, a save or a condition rule. "Move
   the ogre", "award 300 XP", "open that door" are verbs; "did the ogre's claw hit" is not, and
   never will be (READ FIRST item 3).
2a. **Judgement is the model's, execution is code, and the two never swap.** The model may only
   *select* and *parameterise* a verb from a fixed registry; it never writes code, a macro or a
   rule. A verb never infers what the model should have said. Everything a verb changes is
   ledgered and reversible.
3. **Two provider shapes, period:** OpenRouter (one shared API key) or any hand-entered
   OpenAI-compatible base URL + optional key. Applied uniformly to Chat, Embeddings, TTS, Image,
   Transcription, Music, Video, Rerank.
4. **Foundry is the source of truth.** HP, initiative, conditions, scene state come from
   Foundry's APIs and are injected as authoritative state. Dice are **never** model-rolled — a
   `{{roll:XdY}}` macro executes a real Foundry `Roll` and the result is fed back.
5. **SillyTavern-informed prompt architecture:** siloed data banks, keyword-activated lorebook
   entries with position and budget, author's note at depth, post-history instructions.
6. **TypeScript + esbuild**, strict, with a real build step.
7. **A capability that switches itself off must say so in the interface** (a greyed control or an
   advisory), never only in a comment. Every stand-aside or degradation in this repo follows that.

## What ships today (v0.9.x) — by folder

- `src/actors/` + `apps/actor-editor-app.ts` (0.9.2) — the **Portrait / Token / Voice editors**
  on the toolbar (they replaced the free-form portrait/token buttons; `Generate Portrait:` /
  `Generate Token:` chat commands still do free-form). Decided 2026-12-08: the unit is a **placed
  token on the active scene** (thumbnails alphabetical, ties by position, selection pings it), so
  identical goblins can differ. **GM default: that token only** (an unlinked token's portrait and
  voice go into its ActorDelta, art onto the token); **player default: token + sidebar actor**
  (`prototypeToken.texture.src`, base `img`, base voice flag); a checkbox flips either. A linked
  token's portrait/voice *are* the sidebar actor's — the window says so. Voice = actor flag
  `flags.noodlr.voice {model, voice}` (blank = removed); `speakForActor` prefers it over the
  creature-type table, and `synthesizeSpeech` takes a per-utterance `model`. Undo: the prior value
  of every field a save wrote, as snapshots on the **token's** flags
  (`flags.noodlr.editHistory.<kind>`, 5 deep) — not the verb ledger (these are human UI edits,
  not bot verbs). Players: gated by the Portrait / Token generators' "Allow players" and the new
  `tts.allowPlayersVoice`; their Generate / Save / Undo relay to the primary GM (`art-op` /
  `art-result`; players cannot upload), which re-checks `mayEdit` (active scene, owns every
  document written, toggle on), accepts only paths in this world's media folder
  (`isOwnMediaPath`), and rate-limits generation to one per player per 15 s. Voice Test plays on
  the player's own client. Toggle changes re-render every client's toolbar (`onChange` →
  `ui.controls.render({reset: true})`).
  **0.9.3 — Generate inputs (decided 2026-12-09):** two boxes, both on by default, each greyed with
  the reason when it cannot apply. *Use the character sheet*: `actors/sheet.ts` walks the actor's
  DataModel schema for labelled `StringField` / `HTMLField` prose (skipping ids, paths, colours,
  choice fields, formulas, `@` refs, lowercase single-word keys like `dex` / `ft`, and every
  `.secret` section) plus an inventory line (equipped first, physical items preferred); the
  chat model rewrites description + sheet with the generator's expansion prompt +
  `SHEET_NOTES_INSTRUCTION` (armour / clothing worn, one or two weapons). Needs a chat model;
  forces that one rewrite even with the generator's expansion off. *Start from the current
  picture*: the editor's current image, scaled to ≤1024 px and inlined as a webp data URL (an
  https URL as-is if the canvas is tainted; default `.svg` / `icons/` skipped), sent as
  `input_references: [{type: "image_url", image_url: {url}}]` with `STARTING_IMAGE_NOTE` leading
  the prompt — only to an OpenRouter model whose `/images/models` entry lists `input_references`.
  Both off: the typed description + the generator's own prompts, exactly as before. Portrait and
  Token model lists show only models accepting a starting picture (64 of 68 on 2026-12-09); Scene
  Art and Map lists now come from `/images/models` too (the route they call), not the chat
  catalog's image modality. Live read-only check on Staging Area: Lily's notes carry red skin,
  horns, tail, studded leather, sickle, dagger.
- **Token transparency (0.9.5, decided 2026-12-09):** most image models cannot output alpha; asked
  for "transparent" they paint a checkerboard, and a "plain background" style gives white or grey.
  So the Token generator's model list shows only `/images/models` entries whose `background`
  values include `"transparent"` (13 on 2026-12-09: gpt-image 2.5/2.6, gpt-5-image, Seedream 5.x,
  MAI-Image 2.7, Riverflow 2.5/2.6 — all also take `input_references`), read live so new ones
  appear; nothing is hardcoded and the default model is unchanged. On such a model a token request
  adds `background: "transparent"`, `output_format` png (else webp) when listed, and
  `TRANSPARENT_BACKGROUND_NOTE` after the style prompt (code, so existing worlds get it without
  touching their stored prompt). Nothing is asked of a model without it. The Token editor and the
  Token settings warn when the selected model cannot. The webp re-encode keeps alpha. Rejected:
  a magenta chroma key + in-browser key-out for opaque models (user chose real transparency only).
- `media/ic-voice.ts` (0.9.4) — **Read in-character chat aloud** (`tts.readInCharacter`, default
  off). On `createChatMessage` the primary GM speaks public `CHAT_MESSAGE_STYLES.IC` lines with a
  speaking actor through `speakForActor(…, {shared: true})` (own voice → creature type → default),
  cut near 400 chars at a sentence end. Not spoken: EMOTE / OOC, whispers, blind, rolls, any
  message carrying `flags.noodlr` (the `say` verb already spoke its card). The actor is
  `ChatMessage.getSpeakerActor(speaker)` only — never the `speakerActor` getter, whose fallback to
  the author's assigned character misattributes. Foundry 14 has no `/say` command (`/ic`, `/ooc`,
  `/emote`|`/em`|`/me`, `/w`, `/gm`, `/reply`, `/players`, rolls, `/macro`); a `/say` error comes
  from another module.
  **0.9.6:** the default voice (`tts.voice`) is now labelled as the assistant's ("Polly Histor's
  voice": her replies, Ask the Table answers, and characters without a voice). A separate
  **Gamemaster narrator voice** (`tts.narratorModel` / `tts.narratorVoice` / `tts.narratorInstructions`,
  blank = the default voice) speaks the GM's untagged narration when `tts.readNarration` is on
  (default off). **Corrected in 0.9.9 — Foundry 14 `ChatLog#processMessage`:** plain typed text
  (no `/command`) becomes `/ic` when `core.messageMode` is "ic" — which throws "You cannot chat
  in-character without an identified speaker" for a GM with no token — and `/ooc` (style OOC,
  speaker deleted) in every other mode. So a GM's typed narration is stored as **OOC**, identical
  to an explicit `/ooc`. `narrationLine` = GM author, style OTHER **or OOC**, public, no rolls, no
  speaking actor, `type` "base", no card markup, no `flags.noodlr`. A `chatMessage` hook
  (`narrationIntent`, raw text before parsing; only while `tts.readNarration` is on) marks an
  explicit `/ooc` with `flags.noodlr.ooc` so it stays silent table talk, and turns In-Character
  mode + no token into a posted narration line (style OTHER, `flags.noodlr.narration`, spoken
  there) instead of Foundry's error. **Other modules' flags are not a skip
  reason**: Polyglot tags typed IC/OOC chat with `flags.polyglot.language`. Both readers skip a line
  whose Polyglot language is not Polyglot's `defaultLanguage` (else "common") — speaking it would
  undo Polyglot's scrambling for players who don't know the language.
  **0.9.7:** the narrator is its own settings section (not inside the assistant's), and the
  assistant's Test sits under her voice and uses the provider / model / voice **as typed**
  (`synthesizeSpeech({config})`; a blank key = the saved one). **Speech formats:** OpenRouter returns
  a 400 for a `response_format` a model doesn't list; Gemini TTS lists pcm/wav (no mp3), HeyGen pcm
  only (44.1 kHz; most others' pcm is 24 kHz). `synthesizeSpeech` asks for mp3 if listed, else wav,
  and refuses a pcm-only model with a reason before any paid call; custom endpoints get mp3.
  Every speech-model list (TTS provider, Voice editor, narrator) is `fetchOpenRouterSpeechModelIds`
  = `/audio/speech/models` entries offering mp3 or wav (44 of 46 on 2026-12-09). Raw pcm is never
  wrapped: its sample rate differs by provider and guessing plays voices at the wrong speed.
  **0.9.8 — who speaks in which voice (decided by the user 2026-12-09):**

  | Speech | Voice + narration style |
  | --- | --- |
  | GM co-pilot chat-panel replies (`tts.autoRead`) | Gamemaster narrator (`getNarratorVoice()`) |
  | GM's typed narration in Foundry chat (`tts.readNarration`) | Gamemaster narrator |
  | Ask the Table answers to players | assistant (Polly): world model + `tts.voice` + `tts.instructions` |
  | Automation with no speaker (`api.speak(text)`) | assistant |
  | Anything spoken *as an actor* (IC chat, `say` verb, `api.speak(text, actor)`, future NPC banter) | `voiceFor()`: own voice → creature-type voice (both with **no style**) → nothing defined: the assistant's voice **and** style |

  `SpeechOptions.instructions`: undefined = the assistant's style, "" = none, text = that style.
  Defaults: assistant style after Loki, narrator style after Crom (`NARRATOR_INSTRUCTIONS_DEFAULT`,
  prompt field `tts.narratorInstructions`). `RETIRED_PROMPT_DEFAULTS` + `retireOldDefaults()`
  (primary GM, every load) move a field still holding a *replaced shipped default, verbatim* to
  the new default — never edited text; this is the sanctioned way to update a default in existing
  worlds. Audio Generation is three sections (Speech: enable, provider, broadcast, IC reading,
  players' voices, creature voices / the assistant's voice: her model slug, voice, style, Test /
  Gamemaster narrator: model, voice, style, Test, both read-aloud toggles); the provider-block
  partial takes `hideModel` so the model slug renders under the assistant's name. Tests use the
  typed (unsaved) fields, style included.
- **Model and voice pickers (0.9.8):** every Fetch button is now **Browse…** (`apps/picker.ts`,
  a `DialogV2.wait` with its own search box) — the browser's datalist only showed entries
  matching the field's current text, so a filled field showed nothing. OpenRouter rows carry the
  list price (`fetchOpenRouterPrices`: `/models?output_modalities=…` `pricing` per 1M tokens —
  in / out / audio in / image out, + per-request; `/videos/models` `pricing_skus` per second in
  cents or dollars, else per video token). A listed $0 is shown as nothing, not "free" (music and
  video list $0 there and bill elsewhere), unless the slug is `:free`. Live 2026-12-09: chat
  463/475, speech 44/44, portrait 64/64, token 13/13, video 31/32 priced.
- **Token editor starting picture (0.9.8):** "Start from the current picture" picks *either* the
  character's portrait (default — tokens are usually made from it) *or* the current token art;
  `ArtOptions.starterSource`, relayed and clamped on the GM (portrait art always starts from the
  portrait).
- `src/verbs/` (0.9.0) — the hands: registry, fail-closed resolver, executor, ledger + undo,
  tiered manifest, 16 core GM verbs and 5 player verbs (READ FIRST items 4–5). `apps/ledger-app.ts`
  is the undo window.

- `src/providers/` — per-feature `{provider, baseUrl, apiKey, model}` config; one shared
  OpenRouter key (`SETTINGS.openrouterApiKey`, world scope, write-only in the DOM); streaming SSE
  chat client (`chat-client.ts`) with CRLF-safe frame parsing, a JSON fallback for servers that
  ignore `stream:true`, and mid-stream `error` frames raised as errors (never finalized as a
  reply); OpenRouter model catalog filtered by output modality (`models.ts`); per-model voice
  lists (`supported_voices` on `/models?output_modalities=speech`); rerank (`rerank.ts`, 8 s cap).
- `src/chat/` — the GM co-pilot conversation (`conversation.ts`): retrieval → assembler → stream →
  roll macros → one bounded auto-continuation → memory directives. Assistant name setting
  (`assistant.ts`, default "Polly Histor").
- `src/apps/` — ApplicationV2 windows: chat panel, player panel, five config windows (Memory,
  Text Generation, Audio Generation, Image Generation, Security) on `NoodlrConfigApp`, memory
  manager, memory browser, lorebook, diagnostics, creature voices. Header-only Save button
  (`header-save.ts`).
- `src/prompt/` — context assembler (one token budget, fixed blocks never truncated, history
  trimmed oldest-first), lorebook (world-setting JSON array, keyword/regex/constant activation,
  top/bottom position), author's note at depth, post-history slot with an automatic combat
  reminder when `game.combat?.started`.
- `src/prompts/` — `index.ts` holds every default prompt text (the verbatim DM system prompt,
  mirrored in `prompts/dm-system-prompt.md`; the players' bot and adjudication prompts; per-image-
  generator style / negative / expansion defaults; author's note; post-history), and `fields.ts` is
  the single registry of every editable prompt field. No field ships a placeholder any more
  (2026-12-07); `replacePlaceholderPrompts()` swaps the retired `TBD_IGNORE_ME_FOR_NOW` for the real
  default wherever a world still stores it, and touches nothing else.
- `src/system/ruleset.ts` — the "which game are we playing" setting (`rulesetChoice`: curated
  list + `auto` + `custom`; default "Dungeons & Dragons Fifth Edition (2024)"); injected into every
  generation path as `buildRulesetBlock()` after the system prompt and `rulesetEcho()` in the
  post-history slot.
- `src/rag/` — `MemoryBackend` interface with two implementations: `RagClient` (HTTP to
  noodlr-memory) and `LocalMemory` (RAG Lite, in-browser MiniLM embeddings via transformers.js /
  ORT-WASM, JSON silo files under the world's media folder). Retrieval with silo scoping,
  precedence ranking, retraction filtering, optional rerank and optional web-search fallback.
  Ingest queue with resume and reload survival. Structured import (JSON / YAML / CSV). Prose
  cleaning (`prose.ts`). Memory-write directives with a rights matrix.
- `src/players/` — the players-only bot: socket relay to the primary GM, player-scoped retrieval,
  `@@NOODLR VERB {json}` directives, bot-to-bot adjudication with a real captured Foundry roll.
  `knowledge.ts` (0.9.0): "What does my character know?" — panel button → socket
  (`player-knowledge`) → primary GM summarises player_* memory only → whispered to the asker and
  the GMs; one per player per minute.
- `src/combat/tracker.ts` — the ⚔️ ground-truth state block rebuilt from `game.combat` each turn
  (PC exact HP, enemy HP tiers, conditions, defeated). Prompt material, not rules.
- `src/tipster/scene.ts` — live scene briefing (T1: ambience, time, light, regions; header
  `Token/Object Speaking:`).
- `src/media/` — TTS (`/audio/speech`, shared broadcast + local), image (four generators with
  continuity ledger), music (`/chat/completions` with audio modality), video (async
  `/videos` + poll), transcription, push-to-log, persistent media storage, creature-type voices.
  0.9.0: video has its own style / negative / expansion fields (it borrowed Scene Art's before);
  music has a style prefix; TTS has a narration instruction sent only to models whose
  `/audio/speech/models` entry lists `instructions` (14 of 46 on 2026-12-07; the default
  `microsoft/mai-voice-2` does not) or to a custom endpoint when filled. `ambient.ts`: on scene
  activation (primary GM, toggle `music.ambientDirector`, default off) the chat model picks a
  track from the GM's playlists, else generates a looping one; stands aside for a scene with its
  own playlist; ledgered. The Map generator makes **handouts for players, not scenes** (user,
  2026-12-13): the 0.9.0 "Create scene" button and the disabled 4x-upscale placeholder were removed
  in 0.11.0. Map-to-scene work in any form is out of scope (`IDEAS.md`, pruned).
- `src/log/chat-sniffer.ts` — native chat log → `unfiltered_chat` silo, primary GM only.
- `src/dice/roll-macros.ts`, `src/util/` (`gm.ts` `isPrimaryGM`, `speaker.ts`, `audit.ts`,
  `stats.ts`, `markdown.ts`, `tokens.ts`).

## noodlr-memory — contract and operating facts

Standalone Node >= 22 HTTP service (LanceDB SDK requirement since 1.3.6); the module talks to it
over HTTP only. Deploys are `git pull` then `npm ci` (never `npm update` on the host — the
lockfile is what CI tested). Dependencies are refreshed in the repo, audited (`npm audit`), and
released; LanceDB upgrades are checked with `scripts/lance-compat-probe.mjs` (write a fixture with
the old version, read it with the new). Status: complete,
tested (node:test), MIT.

- **Collections (silos), 35, independently resettable:** `system_rules`, `docs`, `unfiltered_chat`,
  and sixteen topics each split `player_*` / `gm_*` (`locations, npc_state, calendar, chat, history,
  lore, quests, macguffin, puzzle, goals, story_arc, factions, reputations, effects, sheets,
  inventory`). Mirrored in `noodlr-memory/src/collections.js` and `noodlr-main/src/rag/silos.ts`.
  Access matrix (per-bot SELECT/INSERT/UPDATE/DELETE): `noodlr-memory/scripts/RAG_Collections_Access-Order-Intent.csv`,
  encoded as `SILO_RIGHTS` / `canWrite()` in `silos.ts`. `PLAYER_QUERY_SILOS` is the hard
  whitelist for the players' bot; `gm_*` is unreachable at the retrieval layer.
- **Backends:** `lancedb` (default, embedded Node SDK, one table per collection, only one process
  may write the directory), `vectra`, `qdrant`, `chroma` (`VECTOR_BACKEND`).
- **Embeddings:** `openrouter` (default model **`qwen/qwen3-embedding-8b`** — three provider
  endpoints; the old `perplexity/pplx-embed-v1-4b` had one and its saturation was our 429s),
  `custom` (any OpenAI-compatible `/v1/embeddings`), `transformers` (in-process), `mock`.
  **Changing the model changes the vector width; a LanceDB table's width is fixed at first write,
  so a switch means purge-all + full re-ingest.** `scripts/probe-rate.mjs routing <slug>` reports
  a model's provider count with no key — ask it before adopting a slug.
- **Chunker:** prose/table-aware; roll tables and stat blocks stay atomic; `kind:"event"` docs
  atomic.
- **Retrieval:** dense + BM25 fused by RRF, then **scaled** by `importance` (0–10), `recency` and
  entity overlap — multipliers (+25 % / +15 % / +20 % at full weight), not addends (v1.3.5; as
  addends one importance point outweighed the whole relevance signal). A candidate with zero BM25
  gets no BM25 credit. Multi-query fusion (Agent Mode). Every hit carries `collection`. RAG Lite
  ranks the same way.
- **The server's `EMBED_API_KEY` goes only to the server's own embedding target** (v1.3.5). A
  request naming another provider or base URL must carry its own key; otherwise any caller could
  point the service at a host they control and collect the key.
- **Retraction and edits** (memory browser, UPDATE directives) are `/delete` then `/ingest`, with the
  original re-ingested if the second step fails. `/delete` invalidates the stored-hash cache, which
  is what lets identical text land again. `/insert` is a never-skipping upsert nothing currently
  calls; its row ids are always derived from the text. A document shorter than the chunk minimum
  is still stored whole (short facts used to vanish).
- **HTTP API** under `/v1`: `health`, `collections`, `ingest`, `ingest-file` (TXT/PDF; optional
  `importance`), `insert`, `query`, `list`, `delete`, `purge`, `purge-all`. Shared-secret header
  `x-noodlr-secret`. Binds 127.0.0.1:3010 by default; TCP and an optional Unix socket
  (`NOODLR_MEMORY_SOCKET`) run together; `NOODLR_MEMORY_PORT=0` opts out of TCP. CORS reflects
  Origin and answers OPTIONS. `DEPLOYMENT.md` has the Linux/systemd guide.
- **Ingest efficiency (keep):** `batchSize` 64, `EMBED_MAX_CHARS_PER_REQUEST` 48k, identical
  chunks embedded once per batch (`groupIdentical`, keyed on text not hash), already-stored hashes
  skipped on `/ingest` (`freshItems` + `knownHashes` LRU, invalidated by `/delete`, `/purge`,
  `/purge-all`). `/insert` deliberately does NOT skip stored hashes — it is the retraction/edit
  path. `/ingest` returns `{inserted, chunks, skipped, alreadyStored, repeats}`; zero inserted
  means finished, not broken.
- **Rate limits (settled, do not re-tune):** retries with `Retry-After` / `X-RateLimit-Reset` /
  exponential backoff from 500 ms; process-wide pause on 429; service holds a request at most 45 s
  then hands the 429 back so the module's visible 20-minute countdown does the waiting; hedging
  only for single-text requests. Adaptive pacing exists but is **off by default** (`EMBED_PACE_MAX_MS=0`)
  and must stay off. 401/402/400 never retry. `limiterOf()` distinguishes OpenRouter's own limit
  (headers present; credits help) from an upstream provider's (no headers; credits do not).
- **Diagnostic CLI:** `scripts/seed.mjs` (health / collections / seed / query / selftest / purge).
- **Query route bug to remember:** hybrid retrieval once returned zero hits for months because
  `clampInt` was called with a missing `max` → `NaN` → LanceDB `k must be positive`, swallowed to
  `[]`. Lesson: routes need their own tests, not only store tests.

### Module-side integration contract

1. `RagClient` / `LocalMemory` behind `MemoryBackend`; `getRagBackend()` / `getRagClient()` in
   `rag/config.ts`. Setting `rag.backend` defaults **`lite`**. `isRagEnabled()` is backend-aware.
2. **Memory access is GM-gated.** Only the GM client contacts noodlr-memory; `retrieveContext`
   returns null for non-GM. The shared secret is **client-scoped** (stays on the GM's machine);
   URL and tuning are world-scoped.
3. Two target modes (`rag.targetMode`): `direct` (full URL, default `http://127.0.0.1:3010`) or
   `proxy` (a path such as `/memory` resolved against `location.origin`). Loopback-URL-with-remote-
   Foundry and HTTP-on-HTTPS are detected before any request (`inspectRagTarget()`). Both
   normalizers strip a trailing `/v1`.
4. **RAG is pre-injected context, not a model-chosen tool.** `retrieveContext()` runs before the
   LLM call and the block is baked into the prompt. `chat-client.ts` sends
   `plugins:[{id:"web",enabled:false}]` on every OpenRouter chat request; the only web search is
   the opt-in confidence-gated fallback (`rag/web-fallback.ts`, off by default).
5. Graceful degradation: service down → play without long-term memory, warn once.
6. **Importance is written on every path** (`rag/importance.ts`): curated 8, ingested 7,
   assistantWrite 6, artifact 5, conversation 3, transcript 3, incidental 2, diagnostic 1.
7. **Retraction** (`rag/retraction.ts`): delete + re-insert with `metadata.retracted`; the browser
   shows it struck through; retrieval filters it. Works on both backends.
8. **Precedence:** `precedenceRank()` in `silos.ts` hoists character-sheet hits above rulebook
   hits above campaign memory inside `formatContextBlock`, before the budget loop. Silo array
   order is documentation only — every silo goes into one fused query.
9. **Ingest is a queue** (`rag/ingest-queue.ts`): module-level singleton, keyed `pack:<id>:<silo>`
   so a pack cannot be queued twice, `resumeAt` advanced only once a batch is stored, painted
   imperatively (never `render()` on progress), persisted so it survives a reload (primary GM
   writes and resumes; other GMs' jobs are carried), visible per-second countdown during waits.
10. `rag/failure.ts` tells a provider refusal apart from a broken service and names the remedy for
    the active backend only (`ingestFailureAdvice()` is the single dispatcher). Lite advice names
    Lite's two real failures: an incomplete install (no `models/`) and `FilePicker.upload` without
    `FILES_UPLOAD`.
11. `documentToText()` in `rag/ingest.ts` reads RollTable `results` and an actor's embedded Items,
    not only `system.description`; `ingestCompendium` warns with a census of documents that
    ingested as only their own name. `rag/prose.ts` drops `<section class="secret">` asides that
    talk about the software (Foundry tooling vocabulary) and keeps every other hidden section — a
    GM's own secrets are marked the same way. **Consequence for existing stores: purge, then
    re-ingest**, because scrubbed text is a new hash.

## The Dungeon Master core and prompt architecture

The default Chat system prompt is preserved verbatim in `prompts/dm-system-prompt.md`
(~1,050 tokens). Read it before touching assembly. Doctrines that shape the module:

- **Echoed combat tracker:** the module rebuilds the ⚔️ block from the real tracker every turn
  (`combat/tracker.ts`) and injects it as ground truth in the assembler's `foundryState` slot,
  concatenated with the Tipster block (combat first).
- **External dice only:** `{{roll:...}}` → real `Roll.evaluate()`, replaced inline as
  `[formula = total]`; one bounded auto-continuation (`chatContinueAfterRoll`).
- **Post-history instructions:** always-last slot; combat reminder swapped in automatically;
  `rulesetEcho()` rides there too.
- **Author's note** at configurable depth; **lorebook** entries keyword/regex/constant-activated.
- **Ruleset statement:** `buildRulesetBlock()` immediately after the system prompt in every
  generation path (assembler, `players/answer.ts`, `players/adjudication.ts`). Any new generation
  path must include it — the module once adjudicated in PF2e terms because nothing had told the
  model which system Foundry was running.
- **Memory tools:** the GM co-pilot emits `@@NOODLR REMEMBER/UPDATE/FORGET` directives
  (`rag/memory-writes.ts`, gated by `chatMemoryWrites`, every write audited to GMs). The players'
  bot uses the same syntax with `audience:"player"`.
- Chronicle (a 📜-line review queue) was removed 2026-07-27 as redundant with directives + the
  memory browser. Do not re-add.

## Remaining roadmap (noodlr only)

The ordered sequence is READ FIRST item 5; this list is the same work with the smaller items that
ride alongside it.

1. ~~v0.8.0 — remove the rules-module integration~~ — done 2026-09-19 (READ FIRST done record).
2. **Step 1 — verb kernel, core GM verbs, ledger + undo** (`src/verbs/`). **Built in 0.9.0;
   remaining: the table smoke test** (every GM verb once with Midi/DAE/AC5e active, each undone;
   one Retry over a turn that acted; two GMs online). Read-only live check 2026-12-07
   (the since-deleted harness's verb check bundled `src/verbs` into the GM session; the playtest
   checklist `scenarios/verbs.mjs` supersedes it): every core API present,
   resolver and manifests correct on Staging Area. Facts verified for it, so nobody re-derives
   them: `TokenDocument#move` returns
   `Promise<boolean>` and resolves `false` silently on four paths (verify `_source.x/y` after);
   `action: "displace"` is core's teleport and ignores walls and cost by construction; `Document.create`
   / `createEmbeddedDocuments` accept `keepId: true` for restores; status names come from
   `CONFIG.statusEffects` at runtime, never a list; `game.togglePause(paused, {broadcast: true})`
   (the boolean second argument is deprecated since 13, removed in 15; a world launches paused);
   `foundry.documents.collections.Journal.show(doc, {force, users})` and `.showImage(src, {users,
 title})` (both take a user-id list; `[]` = everyone), `Scene#pullUsers(ids)`; **a token
 `update({x, y})` is a walk, constrained by walls, and an `action` key in the update data does not
 change that** — the inferred waypoint takes `displace` only from the *options* `isUndo` /
 `isPaste` / (deprecated) `teleport` (`TokenDocument.#inferMovementWaypoints`, measured
 2026-12-16: a GM's `update({x, y, action: "displace"})` stopped at a wall). So the ledger replays
 every update with `isUndo: true`, as core's `revertRecordedMovement` does (it also keeps the
 change off the canvas Ctrl+Z stack and out of movement history); a scripted teleport is
 `doc.move({x, y, action: "displace"})`. Core does not pathfind a scripted walk: a straight line
 into a wall stops there, doors elsewhere notwithstanding. A new token's `level` defaults to
 `scene.initialLevel`. **dnd5e blocks walks through creatures** (measured 2026-12-16): with
 `dnd5e.movementAutomation` = "full", `Token5e#constrainMovementPath` stops a creature at the
 first space held by a creature of *different disposition* within one size step (hidden, SECRET,
 controlled and Tiny-in-modern-rules tokens excepted), ignoring `ignoreWalls`; only its own
 constrain option `ignoreTokens` (what the GM's unconstrained-movement tool adds) skips it — the
 walk then resolves `false` within milliseconds with nothing moved. **Decision (user,
 2026-12-16):** noodlr stays system-agnostic and does not pass `ignoreTokens`; instead a GM's
 `move_token` walk that Foundry *answers* with no movement at all is redone as a displacement and
 reported "Placed … (it could not walk there: the way was blocked)". A walk still pending after
 the wait (a Region paused it) is never teleported over. Players' `move_my_token` gets no such
 fallback: their characters obey the system's movement rules.
 **Model notes (0.13.4):** a `VerbOutcome.modelNote` rides only in the GM co-pilot's history
 (`formatActResults`, `[…]` after the summary), never in the ledger, chat or a player's view.
 `place_token` uses it for the new token's id: with the scene's name list placed *before* the
 history, the model repeatedly read the listed token as one that existed before its own
 placement and asked for an id, despite the list saying an unmarked name is unique (0.13.2's
 wording fixed one run of three).
3. **Step 2 — `noodlr-tools-dnd5e` verb pack** (new repo). `dnd5e.applications.Award.awardXP` /
   `.awardCurrency` are statics `(amount, destinations, {each, origin})`; `actor.initiateRest({type,
   dialog:false, chat})`; `actor.applyDamage(damages, options)`. All verified in the 6.0.3 corpus
   and unchanged through 6.1.2 (6.1 added an "ALL" option to applyDamage's ignore/downgrade
   handling, same signature). The pack's `relationships.systems` minimum is **the latest dnd5e release
   at the time the pack ships** (6.1.2 today), raised with every dnd5e release it is verified
   against. One concrete reason not to go lower: before 6.0.4 a short or long rest expired effects
   that had no expiry event (fixed in `Actor5e#_rest`, dnd5e #7492), so a `rest` verb on 6.0.3
   would delete effects nobody asked it to. Exhaustion level is
   `system.attributes.exhaustion`, derived from the exhaustion effect's `system.level` since 6.0.4.
   An ActiveEffect created without an `_id` is no longer reclassified as a condition (6.0.4), so
   create status effects with `toggleStatusEffect` and restore them with `keepId: true` and no
   workaround. Since 6.0.6, bulk updates on a synthetic (unlinked-token) actor can no longer pass
   an unclean `_id` — another reason to apply damage/healing through the system's own
   `applyDamage` rather than hand-built updates. 6.0.6 also back-fills the exhaustion effect's
   `system.level` from the legacy `flags.dnd5e.exhaustionLevel` flag.
4. **Step 3 — player verb subset** — built in 0.9.0 (READ FIRST item 5); table smoke test
   pending. Still to do from it: the old "player-initiated media through the GM relay" item —
   media requests become verbs whose `execute` runs on the GM client, which has `FILES_UPLOAD`.
5. **Step 4 — naming the world + Tipster T2–T5** (speaker/party incl. `user.targets`, perceived
   others with the trust boundary and name/HP leak guards, GM omniscient view, terrain escape
   hatch). Perception is computed on the asking player's client (`token.isVisible` is authoritative
   there) and validated on the GM. The resolver reads Regions / Notes / Drawings by name. Since
   dnd5e 6.0.4 a token's sense-derived `sight` also carries the vision mode's own defaults; a
   hand-built vision source (as the deleted hooks module's `sight.ts` built) must read the token's prepared `sight`,
   never `_source.sight`.
6. ~~Prompt defaults~~ — done 2026-12-07 (v0.8.4): every field has real default text, each image
   generator its own. The verb manifest is a *new* prompt block, not one of these fields.
7. **Verify in-app what has never been verified:** push-to-log MediaRecorder cycling and the
   transcript relay; lorebook / author's note / post-history injection at the table.
7a. ~~Known gaps from the 2026-12-07 review~~ — **all fixed in 0.9.1 / noodlr-memory 1.3.7
   (2026-12-08)**; the facts each fix rests on, so nobody re-derives them:
   - **Image size** (`media/dimensions.ts`): on OpenRouter a "WxH" preset becomes the model's
     nearest `aspect_ratio` (log distance) plus the nearest `resolution` tier it lists; pixels go
     only to a model whose `/images/models` entry has `size` and no `aspect_ratio`. Census
     2026-12-08: 66 of 67 image models list `aspect_ratio`, 31 `resolution`, 4 `size`; the
     default `gemini-3.1-flash-lite-image` takes 14 ratios and only `1K`. Fields are top-level
     snake_case. Custom endpoints still get pixels.
   - **Video** snaps duration / ratio / resolution to the model's `/videos/models`
     `supported_durations` / `_aspect_ratios` / `_resolutions` and notifies what changed; the Image
     Generation window shows what the selected model accepts. Veo 3.1 Fast: 4/6/8 s, 16:9 or 9:16,
     720p/1080p/4K.
   - **Music**: `mp3` first (Lyria), `pcm16` for `openai/*` and as the one retry when a provider
     refuses the format; PCM16 (24 kHz mono LE, OpenAI's layout — OpenRouter's guide does not
     state it) is wrapped in a WAV header. Before this a `pcm16` reply was labelled `audio/wav`
     with no header and played nowhere.
   - ~~Creature-type voices: nothing calls `speakForActor`~~ — the `say` verb does (0.9.0),
     broadcast when TTS is on. Narration itself stays in the default voice.
   - **RAG Lite, two GMs** (`rag/local/store.ts` `mutate`): every write re-reads the silo file,
     applies its change, uploads, and emits `lite-silo-changed` so other GMs drop their cache.
     Writes are serialized per silo per client; two GMs writing the same silo in the same instant
     can still race — real multi-GM tables belong on noodlr-memory.
   - **Content hashes**: noodlr-memory `contentHash` is 53-bit — bit 52 set, 20 bits of djb2,
     the old FNV-1a/32 as the low 32 bits — so it never equals a pre-1.3.7 hash and
     `legacyHash()` recognises rows stored before (`freshItems` checks both); no purge. LanceDB
     stores `hash` as Float64 (probe: `scripts/hash-width-probe.mjs`), exact to 2^53; Qdrant ids
     are u64. RAG Lite's hash is 16 hex digits (FNV-1a + djb2), old 8-digit djb2 still recognised
     (`isStored`). Lite row *ids* were always random.
   - **Error objects in log lines**: `log` / `warn` / `debug` now print any Error argument as
     `errorText(err)` (message + top 4 stack frames), so the 32 call sites and future ones are right.
   - **Tooling**: esbuild 0.28.2 (clears the last `npm audit` finding), ESLint 10 +
     typescript-eslint 8.75, Prettier 3.10. **TypeScript 7.0.2 is the type checker**
     (`typescript7` alias, `npm run check`); the plain `typescript` package stays on **6.0.x**
     only because typescript-eslint parses with it and supports `<6.1` (plus 7.1 *dev* builds via
     `@typescript/native`). Drop the 6.0 pin when typescript-eslint supports 7.0 stable. npm 12
     blocks install scripts by default; esbuild works without its postinstall (it only verifies
     the platform binary).
8. **1.0.0** at the definition above (steps 1–4 smoke-tested).
9. **Steps 5–6 — event-driven GM, headless host process; 2.0.0.**
   **Unattended-world facts, verified 2026-12-13 against 14.371 / dnd5e 6.1.2 / installed modules:**
   - Without *any* GM client connected, players cannot: create a Combat (Combat create defaults
     to ASSISTANT; players may add their own combatants, roll their own initiative and end their
     own turn), cross scenes through a Teleport Token region (the jump runs on a designated user
     with TOKEN_CREATE + TOKEN_DELETE — a GM client — which then `pullUsers`), receive dnd5e
     awards (`Award` refuses non-GMs), unpause, or use anything routed through socketlib
     `executeAsGM` (Midi, Item Piles, Lock & Key…), which fails "because no GM is connected".
     Ask the Table needs the primary GM client too. **A connected GM client is the
     precondition for an open world, before any autonomy.**
   - Players *can* view any scene with `navigation: true` and at least LIMITED permission by
     clicking it in the scene bar; one Scene is `active` (the default landing), each user views
     their own (`viewedScene`), so two players on two scenes is normal.
   - Token→Region membership is computed at document level (`TokenDocument#_identifyRegions` in
     the update), so region events should fire on a client with `core.noCanvas`; behaviours
     conditioned on light/darkness and wall-constrained movement use the canvas — measure.
   - Server: unauthenticated `GET /api/status` → `{active, version, world, system,
     systemVersion, users, uptime}` (`active:false` when no world is up). Login is `POST /join`
     `{action: "join", userId, password}` (user **id**, not name) → session cookie. World
     auto-launch is `options.json` `world`; it only fires when the world's verified core
     version ≥ the running one (`World#canAutoLaunch`), so after a core update the world stays
     down until a human launches (and migrates) it once.
   - **Dungeon Flow** (`dungeon-flow-foundry` 0.4.0, closed source, needs a $6/mo Pro account,
     procedural — no AI): imports a dungeon designed on dungeonflow.app as a Scene (background,
     grid) + Walls (doors, secret doors) + AmbientLights + JournalEntries + Notes, re-importable.
     No tokens, Regions, sounds or tiles — encounters / traps / treasure arrive as journal
     text. No public API or hooks; its endpoints are a private paired-account API — noodlr must
     not drive it. It is the table's source of walled dungeon scenes; noodlr builds nothing on top
     of imported scenes (map-to-scene work dropped 2026-12-13).
10. **Step 7 — unattended combat**: Midi QoL 14.6.0 declares dnd5e 6.x (2026-10-04), so the
    trigger has fired; it still follows steps 1–6. Then, if at all, a rudimentary
    system-agnostic flee / surrender / mercy layer (READ FIRST item 8) executing through the verb
    layer; perception stays with the community modules. Combat entry rules and the NPC
    tactics-by-role plan (seven roles) are in READ FIRST item 5, step 7.

Parked ideas live in `IDEAS.md`. Rules-automation ideas were removed from it on 2026-09-19.

## Tech stack, conventions, release discipline

- TypeScript (strict) + esbuild → `dist/noodlr.js` (ESM, sourcemap, unminified — console stack
  traces from play are the primary diagnostic channel). `module.json` id **`noodlr`**,
  `"socket": true`. Self-authored ambient Foundry types in `src/types/foundry.d.ts` (no community
  types package). Only ApplicationV2 (`HandlebarsApplicationMixin`).
- `npm run check` (TypeScript 7) + `npm run lint` + `npm test` + `npm run build` before commit; prettier printWidth 100,
  LF via `.gitattributes`. Small commits at working checkpoints.
- **Release:** every shipped change is a normal incremented release (no `-rc`; GitHub excludes
  prereleases from `releases/latest`). Bump `version` in `package.json` + `module.json`, point
  `module.json.download` at the new tag, run **`npm run package`** (`scripts/package.ps1` asserts
  versions agree, runs check/lint/format:check/tests/clean-build (since 0.9.1 — CI's gates, so
  a release cannot be cut with failing tests), checks for dangling chunk references, zips, and
  re-opens the zip to confirm `module.json`, `dist/noodlr.js`, the ORT asyncify wasm, `lang`,
  `styles`, `templates/partials/` and the ONNX weights are inside). Commit, tag,
  `gh release create <tag> module.zip module.json` (notes via `--notes-file`). Add the entry to
  `changelog.md` (lowercase filename — Big Bad Module Manager reads it; keep it user-facing).
- **Verify the release's ASSETS, not just the tag.** `gh release view <tag> --json assets` must
  list both files, and `https://github.com/gobsmacked1/noodlr/releases/latest/download/module.json`
  must return the new version with a `download` URL that returns 200. An assetless release makes
  the newest release the broken one and blocks every update.
- **RAG Lite's model path is root-relative, its ORT path absolute — never swap them.**
  transformers.js 4 checks a local model's files only when `localModelPath` is NOT an http(s) URL;
  given an absolute URL (as it was from 2026-07-25 to 0.8.5) it reports the tokenizer missing and
  every embed throws `this.tokenizer is not a function` in any browser without a warm cache.
  `wasmPaths` stays absolute (ORT dynamic-imports its glue). **After any transformers.js or
  onnxruntime-web change, run `node run.mjs` in `tools/lite-embed-check/`** (after `npm run build`;
  its own `npm install` + `npx playwright install chromium` once; passed 2026-12-17 in Chromium): it bundles `src/rag/local/embedder.ts` unchanged, serves the repo under
  `/modules/noodlr/`, and embeds in headless Firefox. Nothing else exercises the in-browser embedder.
- **`models/` must be in the zip.** RAG Lite's embedder sets `allowRemoteModels = false`; an asset
  without the weights 404s for manifest installs. A correct zip is ~27 MB (25.6 MiB, 60 entries at
  v0.8.3); ~13 MB means the model is missing. The build wipes `dist/` first (code-splitting chunk names are content-hashed and
  stale chunks used to ship).
- Windows host gotcha: the file-write tool occasionally emits UTF-16LE; verify new files are UTF-8.
- Never store secrets in this file or in setting defaults.

## Deployment facts (the user's server)

- Host `DEMIURGE` (Linux). Foundry runs as `superuser` from `/opt/foundryvtt`; data at
  `/opt/foundryvtt/data/Data`; module installs to `.../Data/modules/noodlr`. `noodlr-memory`
  deploys to `/opt/noodlr-memory` (systemd unit; `journalctl -u noodlr-memory` is its log).
  Intended memory URL is `https://<host>/memory` behind nginx.
- **The Data tree is served to the internet with no authentication** (measured). Anything a
  diagnostic writes under `assets/` or `worlds/<id>/assets/` is public by filename (directory
  listing is refused). Generated media is deliberately referenced by path so players' browsers can
  fetch it; never write a console log or anything with tokens there. A narrow nginx deny for
  diagnostic subtrees (`survey/`, `logs/`) is the remedy if one is ever needed.
- **One host, two worlds, one memory index — fixed in v0.7.5.** The media folder setting
  registers **empty** and resolves to `worlds/<id>/assets/noodlr-out` (`defaultMediaFolder()`;
  `getMediaFolder()` is the only reader). RAG Lite silos live under it, so two campaigns no longer
  share one index. A module MAY `FilePicker.upload` into `worlds/<id>/` — the FilePicker *UI*
  refuses, the server does not. Files were not moved; old chat-card paths still resolve. **No
  legacy read-through anywhere**: a world with an unreadable `game.world.id` reads and writes
  nothing rather than falling back.

### Diagnostics on the live world — `noodlr-playtest`

The old local GM harness (`noodlr-vtt/harness`, deleted 2026-12-17) is replaced by the private
playtest repo on DEMIURGE: `node probe.mjs probes/<file>.js` logs in as GMTest and prints what a
snippet returns (its console lands in `runs/probe-gm.log`); `run.mjs`, `explore.mjs` and
`npc-live.mjs` drive scenarios with emulated players. Probes run on the server, so they see the
installed versions; **never run one during an unattended playtest** (each GMTest login hands the
table back). A probe that moves tokens restores them in a `finally`. MediaRecorder (push-to-log)
still needs checking in a stock browser by hand.

### What each diagnostic channel can see

- Module code is browser-only ESM; **nothing it logs reaches the server.** `journalctl` cannot
  show a client-side error.
- The **chat log** is server-side (messages are world documents) and carries any failure card the
  module posts.
- `noodlr-memory`'s log is server-side by nature.
- The hosted bot's `Noodlr |` log lines and page errors are forwarded to `journalctl -u noodlr-gm`
  (companion modules log as `Noodlr | tools:` so they are forwarded too).

## Durable facts by area

### Providers and OpenRouter (verified live 2026-07; re-verified 2026-12-07)

- **2026-12 re-check:** every route we call still exists (`/images` and its alias
  `/images/generations`, `/audio/speech`, `/audio/transcriptions`, `/videos`, `/rerank`,
  `/embeddings`, `/chat/completions`), and every default model slug in `providers/config.ts` is
  still served. OpenRouter is `v1` only, changes continuously, and tags breaking changes in its
  API changelog (`https://openrouter.ai/docs/changelog.md`; index at `/docs/llms.txt`). The one
  breaking change touching us (2026-11-19): image responses may carry a signed `url` instead of
  `b64_json` — `image.ts` already reads either. New and useful: public `GET /audio/speech/models`
  (each TTS model's voices, formats, speed range), `GET /images/models` and `/videos/models`
  (per-model `supported_parameters`: aspect ratios, resolutions, durations). The TTS `voice` field
  rejects `""` — a blank setting now resolves to the model's first `supported_voices` entry.

- `GET /api/v1/models?output_modalities=<m>` filters server-side: text=all(343), image, audio,
  embeddings, speech, transcription, rerank, video. Chat is left unfiltered on purpose (every model
  outputs text). Catalog is public; no key is sent for it.
- Rerank: `POST /api/v1/rerank {model, query, documents[], top_n}` → `results[{index,
  relevance_score}]`. A 404 "no endpoints matching your guardrail restrictions and data policy" is
  the account's privacy setting, not our bug; warned once per distinct reason.
- Music: `/chat/completions` with `modalities:["text","audio"]`, streamed; concatenate all base64
  audio then decode ONCE. Video: `POST /api/v1/videos` → poll `polling_url` (deadline 20 min,
  cadence 6 s) → `unsigned_urls[0]`, which points back at the API host and **requires the bearer
  token** — download with the key attached only when the URL is on the API host, reject sub-1 KB
  payloads, save locally, display the local path.
- `/audio/speech` has no pitch field. **Pitch was removed everywhere in 0.9.8** (settings, creature table, Voice editor, narrator): almost no speech API accepts it, so it silently did nothing; stored pitch values are ignored. Do not re-add it.
- A local HTTP endpoint from an HTTPS Foundry page is mixed-content blocked whatever the API
  shape; proxy it behind nginx. The TTS test surfaces this as the fetch `TypeError` case.
- **API keys are player-readable — accepted risk (2026-07-31).** Provider settings are world-
  scoped, so any player can read the OpenRouter key from the console. It is a spend credential
  only; the credential that gates concealed knowledge (the memory secret) is client-scoped.
  Mitigation is operational: a dedicated key with a credit limit, rotated. Do not "fix" by moving
  keys to client scope without revisiting.

### Chat panel and conversation

- Transcript and model history are **static** on `NoodlrChatPanel` / `Conversation` so they
  survive close/reopen; DOM is imperative (no re-render mid-stream); `.noodlr-chat__body` is
  selectable; copy buttons per bubble.
- **"Hide from players" is one-shot** and travels with the turn: Retry must pass the original
  turn's `hidden` flag, never re-read the checkbox. Hidden turns use local `speak()`, never
  `speakShared()`.
- `stream_options.include_usage` feeds `util/stats.ts` (tokens, RAG hits, injected chars, rerank,
  ingest, media) shown in Diagnostics.

### Players' bot ("Ask the Table")

- Privilege lives at the access layer, not in the prompt: `game.user.isGM` is the boundary.
  Player input → `module.noodlr` socket → **primary GM** client does retrieval (player silos only)
  + the LLM call → public `ChatMessage` flagged `flags.noodlr.playerBot`, adopted by any open panel.
- `sendPlayerAsk()` checks `game.users.activeGM` and tells the player when no GM is online.
- Directives are provider-agnostic `@@NOODLR VERB {json}` lines (native tool calling is unreliable
  on custom endpoints). `ADJUDICATE` registers a pending check keyed by userId; the player's REAL
  Foundry roll (a `createChatMessage` with `rolls`, matched by author) is consumed; the GM-side
  adjudicator retrieves `GM_SECRET_SILOS`, rolls a real d20 for NPC opposition, and posts a tiered
  player-facing result. The secret never leaves the GM client except as the earned reveal.
- Verified at the table 2026-07-31: hide → Stealth roll → spotted → initiative, unprompted.

### Media

- Images are persisted via `FilePicker.upload` and shared by **path** — Foundry strips base64
  `data:` URLs from chat HTML, which is why the first image pipeline showed nothing.
- Four generators (`IMAGE_KINDS`): scene art 1536×640, portrait 896×1192 keyed, token 512×512
  keyed, map 1024×1024 (custom sizes clamped 8–8192 per side). `.webp` via canvas transcode; maps
  transcode at the returned resolution (no in-browser upscale). Sizes go to the provider as
  explicit pixels, which OpenRouter calls provider-dependent; the default image model advertises
  only `aspect_ratio` + `resolution` (see Remaining roadmap). Continuity ledger `image.ledger` (entityKey →
  seed/prompt/model/path). Chat triggers `Generate Image:` / `Generate Portrait: Name: desc`,
  gated by `image.chatTrigger` and `image.allowPlayers` (default off).
- Broadcast speech filenames are namespaced by user id (two GMs both start at slot zero).
- Creature-type → {voice} table in `media/creature-voice.ts` reads dnd5e
  `system.details.type` when present and omits otherwise.
- Push-to-log: floating mic for all participants, ~N-second MediaRecorder segments → local
  transcription → GM posts to chat + session JournalEntry + periodic `player_chat` ingest; players
  relay transcript **text** over the socket. Gated by `transcription.enabled`.

### Tipster (live scene briefing)

- Built on demand at assembly time into the existing `foundryState` slot; **ephemeral by
  construction** (never written to history); self-capped (~180 tokens, nearest-N with a `+N more`
  tail) because the assembler never truncates fixed blocks.
- **Who is speaking (user's rule, 0.9.9):** the selected token(s) the user owns; nothing selected
  means the player or GM *above the table* — never the assigned character or another owned token
  (the old `resolvePerspectiveToken` fallback chain made a GM's co-pilot speak as the first token
  on the scene, and made Bianca's question about her selected Lily come out as Huntress, because
  selection is client-local and the GM side fell through to "first owned"). One helper,
  `util/speaker.ts` `speakingTokens(user, {scene?, ids?})`: no `ids` reads this client's
  `canvas.tokens.controlled`; relayed requests (Ask the Table, "What does my character know?")
  carry `selectedTokenIds()` and the GM keeps only well-formed ids of tokens on the asker's viewed
  scene that the asker owns. Used by both Tipster speaker lines, the user message `name`, the
  posted card and panel bubble (`speakerLabel` → "Lily Nightshade (Bianca)"), the adjudication's
  default `pc`, and player verbs (`myToken`: named → the one selected → the only one owned → ask;
  no assigned-character guess). The GM co-pilot's speakers ride on the turn, so Retry speaks as
  the same character. `playedTokens` survives only for the `played-survey` diagnostic. Two world
  toggles `tipsterGm` / `tipsterPlayers` (default on).
- API facts not to re-derive: z is `token.elevation` (`sort` is draw order); `token.disposition`
  has SECRET; doors are `wall.door` 0/1/2(secret) and `wall.ds` 0/1/2(locked); real distances are
  `grid.size`/`grid.distance`/`grid.units`; `game.time.components`/`.calendar` exist in v13+ and
  calendar modules subclass `CONFIG.time.worldCalendarClass` (read by duck typing, never
  `instanceof`). `user.targets` and `token.displayName` / `displayBars` are the T2/T3 leak guards.
- Trust boundary for T3: the player client narrows (perception), the GM client validates (drops
  `hidden` and SECRET tokens), so a forged snapshot buys nothing.

### Debug channel

`SETTINGS.debugLogging` (client-scoped, in Foundry's native settings list). `debug()`,
`debugPayload()` (collapsed console group per message with role and token estimate — the tool for
"did the RAG / lorebook / Tipster block reach the request"), `warn()`, `isDebugEnabled()`.

## Hard-won invariants

- **Identity comes from the socket, never the payload** (fixed 2026-12-07 after a full review). Foundry's
  server appends the authenticated sender's user id to every module socket message
  (`emit(event, data, this.user.id)` in its `handleCustomSocket`), so `game.socket.on(SOCKET,
  (data, senderId) => …)` gets it as the second argument. Every GM-side handler acts on that id:
  `playerAskFromSocket` rebuilds a question from the sender, acks are accepted only from GMs,
  transcripts are signed with the sender's name, and an artifact retire must come from the card's
  real author. Any `userId` / `by` / `speaker` inside `data` is client-written and ignored.
- **`flags.noodlr.*` on a chat message are written by whoever created it**, and any player may
  create a message with arbitrary flags. They are trusted only when the message's real author
  matches: `playerBot` answers only from a GM author; an `artifact` flag only when its `authorId`
  is the message's author, its commit only for a GM author or a player-writable silo, its playlist
  cleanup only for a GM author. Importance on a committed artifact is always ours.
- **Model output that a player could have steered never gets GM rights.** The adjudicator's
  directives run as `player` (its prompt carries fields written from player text). A destructive
  memory directive (FORGET / UPDATE) acts only on a row sharing most of the `match`'s words
  (`matchesWords`), never on "the top hit".

- **A prompt field's stored value is the whole truth.** Every prompt setting ships pre-filled
  with its default (`src/prompts/fields.ts` is the registry) and is read verbatim. An emptied field
  means "send nothing"; the way back is per-field Reset. Never reintroduce
  `stored.trim() || DEFAULT`. Textareas carry `data-prompt-field` and **no `name`** (dotted keys
  collide with the form serializer); saved through `sanitizeUserText(..., {preserveLayout: true})`.
  `seedPromptDefaults()` runs once per world (`promptDefaultsSeeded`); do not re-seed on version
  change. **Corollary:** improving a shipped default reaches only new worlds; before spending
  anything on a prompt change, compare the stored text against
  `game.settings.settings.get("noodlr.<key>").default`, diff, back up to
  `C:\Project\noodlr-playtest\prompt-backups\` (private repo), and reset only if the diff is purely
  additive.
- **`"socket": true` must stay in `module.json`**, and a change to it needs a world restart.
  Without it every `game.socket.emit("module.noodlr", …)` is silently dropped and only the GM's
  own paths appear to work (cost several release cycles).
- **`isGM` is a role several clients can hold.** Anything that must happen once for the table
  (journal writes, ingestion, deleting a message, shared files) must also pass `isPrimaryGM()`
  (`src/util/gm.ts`, reads Foundry's own `Users#activeGM` — do not build a second election).
- **Every chat card goes through `util/speaker.ts`** (`speakerFor(subject)` / `narrator()`). An
  unsigned card, or one with an empty alias, is signed by core with the author's assigned
  character, which may be a different actor. `playedTokens(user)` is plural on purpose; test
  ownership with `testUserPermission`, never `ownership[id] === 3`.
- **The Noodlr control group's `activeTool` names an inert hidden `home` tool.** Foundry skips the
  active tool on click, so pointing it at a real button stops that button reopening its panel.
- Never name a `data-action` after one of core's own verbs (`tab`, `close`, `submit`,
  `toggleDisabled`).
- **Window text selection:** `.noodlr .window-content, .noodlr .window-content * { user-select:
  text !important }` — core's `user-select: none` shifts between patch releases.
- Register only the modern hook name on v13+ (`renderChatMessageHTML`); registering the legacy
  `renderChatMessage` emits the deprecation warning by itself.
- **Diagnostics print a flat block and return a count.** A nested object pasted from a console is
  a collapsed line that answers nothing.
- **A progress indicator that only updates on completion is not one**; a wait has to be visible
  or it reads as a hang.
- **An Error must reach a log line as text** (a console, and the harness log, render a raw Error
  argument as its class name). Since 0.9.1 `log` / `warn` / `debug` convert Error arguments with
  `errorText()` themselves; anything that bypasses them (`console.*`, a notification) interpolates
  `.message` or `errorText(err)`.
- **A retry policy written as a whitelist of transient statuses fails closed on every status it
  has not met.** Classify by reading the body, and default unknown to transient.

## Open decisions / accepted risks

- **RAG Lite stores every silo, `gm_*` included, as a JSON file under
  `worlds/<id>/assets/noodlr-out/memory/` — downloadable by anyone who knows the world id, since
  the Data tree is served unauthenticated. Accepted 2026-12-07 by the user:** this is a
  cooperative game, the exposure is GM lore and future player trust, not a security boundary, and
  encryption + key management would add failure points. Do not "fix" it with crypto without
  revisiting. GMs who want secrets truly private use `noodlr-memory`.
- **The lorebook is a world setting, so every client (players included) can read it from the
  console. Accepted 2026-12-07 on the same reasoning.** Same class as the API keys below.
  **Its role versus the silos (reviewed 2026-12-08):** deterministic, never-truncated injection
  of a few hand-written must-know entries on a keyword / regex / constant trigger, GM co-pilot
  only; the silos are similarity retrieval under a budget. Not a duplicate, and not a separate
  store (one world setting, like every other noodlr setting). The reserved `vector` field —
  "activate by similarity through noodlr-memory" — was removed in 0.9.2 because it would have
  been exactly that duplicate. Do not re-add vector activation to the lorebook.

- **Players do not get `FILES_UPLOAD` by default**, and every media path ends in `saveMedia` →
  `FilePicker.upload`, so a player-initiated image would generate and then fail to persist or
  share. Latent (media `allowPlayers` defaults off). The fix is the player verb subset (READ
  FIRST item 5, step 3): the request relays, the GM client executes.
- **Multi-GM permissions** for silo resets and memory review are unmodelled beyond `isPrimaryGM`.
- **Verb layer, built in 0.9.0 (decided 2026-09-20):** the ledger is a GM-only `JournalEntry`; the
  player subset's preconditions are code, not prompt; deletes of Actor / Scene / JournalEntry /
  Item / Playlist are the only confirmation gates; the bot User is ASSISTANT role so the human GM
  wins the `activeGM` election. Known limit: the co-pilot's judgement of *when* to act is the
  model's — a player line quoted into the GM bot's context is defanged and labelled fiction in
  the manifest, but a model that chooses to act on it anyway is caught only by the GM's ledger and
  Undo; that is the co-pilot contract until step 5. Open: whether an ASSISTANT can execute every core verb on the
  live world (defaults allow it — see item 5 step 6), and whether a headless Firefox renders the canvas
  well enough for Region containment tests — both to be measured at step 6, not assumed.
- **The bot's verbs and the community mechanics modules will touch the same documents** (a
  `move_token` during a Midi workflow, a status applied while AC5e watches). Midi, DAE and AC5e
  all run on the target world now (READ FIRST item 7), so this is live the moment step 1 ships.
  The rule is principle 0: detect and stand aside per operation, never require; smoke-test every
  core verb with Midi active.
- **Safety tooling** (lines-and-veils / X-card) is not in the DM prompt; undecided whether it
  becomes a feature.
- **LanceDB single-writer:** noodlr-memory must be the only writer of `LANCEDB_URI`.
- **Chat sniffer target fields** are best-effort text; no universal "target" exists on
  ChatMessage.
