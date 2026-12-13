# IDEAS / backlog

Parked tangents — one line each. Promote to the roadmap in AGENTS.md when picked up.

Pruned 2026-09-19: every rules-automation idea (hiding prerequisites, cover, ranged range, jumping,
action-economy gaps, spellcasting prerequisites, turn scripts, reinforcements) left with
`noodlr-hooks-55e`. Rules enforcement is the community modules' job; see the "READ FIRST" section of
`AGENTS.md` before adding anything of that shape here.

Pruned 2026-12-13 (user): map-to-scene work in every form (upscaling to battle maps, a layout-first map
painter, furnishing imported walled scenes). Mature projects already generate and import maps; noodlr's
Map generator makes player handouts, not walkable scenes. Do not re-propose it.

- **An environment snapshot for bug reports.** None of the diagnostics reports the world. One
  `api.surveyEnvironment()` returning Foundry / system / module versions, the active RAG backend and
  its reachability, the provider slugs in use (never keys), and a dump of our own settings would
  replace most of the back-and-forth on a report. Output as one flat printed block, not a nested
  object — a collapsed `Object {…}` in a pasted console is what gets reported.
- **Third-party lore importers (World Anvil / Dungeon Alchemist / etc.).** Deferred as low ROI:
  most of these either export to JSON/CSV — already covered by the generic structured import
  (rc5) — or produce maps/scenes (Dungeon Alchemist → images/UVTT), which is scene/map territory,
  not lore RAG. A bespoke API integration (e.g. World Anvil's API) is only worth it if a user
  actually asks and has a large existing world there. Until then, "export → drop the JSON/CSV in"
  is the supported path. World-scoped Journal ingest + a "dump current NPC state" button are the
  higher-value native additions to consider first.
- **Concurrent ingest jobs (a small worker count in the queue).** The queue serializes jobs strictly,
  and the rationale for that was the belief that concurrent ingests would halve each other's share of
  an account rate limit. That premise died on 2026-08-13, when the 429s turned out to be one upstream
  provider's saturation on a single-provider model. The queue keeps every other reason to exist (one
  writer, resume across a reload, visible progress, one job per pack), so this is a throughput idea
  rather than a fix: sixty packs run one at a time against a provider that could serve several. Would
  need the shared 429 gate to stay shared and each job to keep its own `resumeAt`. Low priority because
  `EMBED_BATCH_SIZE` 64 already cut requests 4x, and a healthy multi-provider model finishes a corpus
  quickly as it is.
- **Player-initiated media through the GM relay.** Image / music / video from a player client
  generates fine and then cannot persist or share (players lack `FILES_UPLOAD`; every media path ends
  in `FilePicker.upload`). Latent only because `allowPlayers` defaults off. Promoted 2026-09-20:
  it is the player verb subset, `AGENTS.md` READ FIRST item 5 step 3 — a media request becomes a
  verb whose `execute` runs on the GM client. Keep `userId` / `userName` on the payload so speaker
  context survives.
- **A rudimentary, system-agnostic NPC flee / surrender / mercy layer — after the basic roadmap.**
  User's direction 2026-12-13 (`AGENTS.md` READ FIRST item 8): built from verbs that exist (move a
  token, flip disposition, `say` banter); perception stays with the community modules. One gap they
  leave that an event-driven GM could fill: a spotted creature does not start initiative.
- **Host-level world snapshots as the last-resort undo.** A systemd timer + `rsync` of
  `Data/worlds/<id>/` before each session, kept N deep. Ops, not module code; write it into
  `DEPLOYMENT.md` in the memory repo (same host) when the headless GM (step 6) lands, because that is
  when an unattended bot can first make a mistake nobody watched.
- **Verb-pack conformance test.** Once `noodlr.registerVerbs` exists, a tiny harness script that
  loads a pack's manifest and asserts every verb has a schema, an audience, a precondition and a
  ledger-returning `execute`. Cheap, and it is the only thing that keeps a second pack honest.
