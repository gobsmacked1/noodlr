# AGENTS.md — noodlr (repo folder `noodlr-main`)

Durable memory for **noodlr**, the AI game master module for Foundry VTT. Auto-loaded as context.
Keep it current with durable facts and decisions; never secrets. **Read the first section before
doing anything else** — it records a direction change and it overrides anything older you may
find in commit history, the changelog, or a backup of another module.

## READ FIRST — where the project stands (decided 2026-09-19, direction widened 2026-09-20)

1. **Platform: Foundry v14 (14.371) + dnd5e 6.1.2 (from 6.0.6 on 2026-12-07), tracking each one's
   latest.**
   **Only the latest official dnd5e release is supported (decided 2026-09-26)** — a server operator
   who wants noodlr's dnd5e features runs the current dnd5e. No compatibility shims, no version
   branches, no older clones kept for reference; when dnd5e ships, diff the new tag against the
   previous one (a temporary clone of `foundryvtt/dnd5e`), fix what moved. `module.json`
   compatibility is min 14 / verified 14.371 / max 14 (min raised from 13 on 2026-12-07: nothing
   is tested on 13 and dnd5e 6.x requires 14). We are **not** downgrading to Foundry 13 or
   dnd5e 5.3 to regain compatibility with community modules that have not caught up.

2. **What noodlr is becoming: an AI game master that runs the table, not a chatbot beside it.**
   The end state is an unattended, persistent world — a headless GM client on the host, players
   coming and going, a human GM optional. Two bots: the **GM bot** holds every hand a Foundry GM
   has; the **players' bot** holds a small, code-checked subset. Until 2026-09-20 both bots could
   only *talk*; a whispered "award the party 300 XP" or "move the ogre to chamber J" produced prose
   and nothing happened. That is the gap this direction closes. The model's *judgement* was never
   the problem — the bots had no **hands**. They get hands as **verbs** (item 4), never as
   knowledge dumps (item 6).

3. **Three separations hold the whole design up. Do not blur any of them.**
   - **Judgement / hands / dice.** The model decides *what happens* (narrative, social, world
     state). The module *executes* it through verbs that call Foundry's own API. **Rules
     resolution — did the attack hit, how much damage, did the save succeed, which condition
     applies, whose reaction fires, how far can it move — is the community automation modules'
     job and never ours.** Calling a system's *own* API to do arithmetic it already implements
     (`Award.awardXP`, `actor.longRest({dialog:false})`, `actor.applyDamage(n)` on a GM's explicit
     order) is pressing the system's button, not ruling. Deriving that number from a chat card or
     a rule is ruling. The line is: **a verb executes an instruction somebody gave; it never reads
     a die.**
   - **The trust boundary is code, not prompt.** Speech from a GM or assistant GM (`user.isGM`)
     reaches the full verb set. Speech from a player reaches the curated player subset, each verb
     with a precondition checked in code (door unlocked, item within reach, actor owned). Player
     text is *quoted fiction* to the GM bot: it is never a source of instruction for a GM-set
     verb, however it is phrased. This is the same boundary the players' bot already draws
     (`game.user.isGM` at the access layer, `PLAYER_QUERY_SILOS` at retrieval); verbs extend it,
     they do not add a second one.
   - **Undo replaces confirmation.** A human GM does not confirm every token drag, and neither
     does the bot. The exceptions mirror Foundry's own prompts: deleting an Actor, Scene,
     JournalEntry, Item or Playlist asks first; everything else executes and is written to a
     **ledger** with the prior state, reversible in one click from a GM window. Unattended play
     is only tolerable with a complete ledger, so the ledger is not optional polish — it ships
     with the first verb.

4. **The verb layer — shape, home, rules.**
   - **Vehicle (built 0.9.0):** one directive, `@@NOODLR ACT {"verb":"move_token",…}` — the
     parser's `[A-Z]+` verb slot stays as it was; the verb name rides in the JSON
     (`src/players/directives.ts` parses; `Conversation.#run()` and the player relay execute
     post-stream). Native tool calling stays out — it is unreliable on custom endpoints, which is
     why directives exist.
   - **Home: `src/verbs/` (built 0.9.0).** `registry.ts` (`name`, params schema, `audience: gm |
     player`, optional `precondition`, `execute → {summary, playerSummary?, undo: UndoOp[]}`;
     unknown keys dropped, strings capped), `resolver.ts` (token, actor, item source, embedded
     item, journal/page, scene, user, place = Region/Note/Drawing/token, door, light, status),
     `executor.ts`, `ledger.ts`, `manifest.ts`, `movement.ts`, `core-gm.ts`, `core-player.ts`.
     **The executor runs on the GM client that owns the request** — the GM who typed the order in
     their own chat panel, or the primary GM answering a relayed player question (the relay's
     existing primary-GM routing). One execution either way; `executeActs` returns nothing on a
     non-GM client. Max 8 actions per reply. The manifest is **tiered** (`available(ctx)`; map
     verbs only with a viewed scene) and lists the scene's names; measured live 2026-12-07 at
     ~940 tokens for 16 GM verbs.
   - **noodlr stays system-agnostic.** Core verbs use core Foundry API only (`TokenDocument#move`,
     `createEmbeddedDocuments`, `toggleStatusEffect` with names read from `CONFIG.statusEffects`,
     `JournalEntry#show`, `ImagePopout.shareImage`, pull-to-scene, `game.togglePause(false)`,
     `game.time.advance`, `Scene#activate`, wall `ds`/`door` writes, light/region toggles).
     **System verbs live in a child "verb pack" module** — first one `noodlr-tools-dnd5e` (new
     repo, not this one) — which registers through `game.modules.get("noodlr").api.verbs.register(def)`
     or by listening for the `noodlr.registerVerbs` hook (fired once at noodlr's `ready` with the
     same `{register, list}` object). A name already taken is refused, so a pack cannot replace a
     core verb. Detect and enhance; never require (principle 0). With no pack installed the core
     set works alone.
   - **Resolution fails closed.** An exact id / uuid always wins. An ambiguous name (two "Guard"
     tokens, no region called "chamber J") makes the bot **ask**, never guess. The spatial
     vocabulary is **named Regions, Notes and Drawings** — GM prep becomes naming the world, and
     the manifest tells the model which names exist on the current scene.
   - **Ledger store: a GM-only `JournalEntry`** "Noodlr Ledger" (`ownership.default: NONE`,
     found by `flags.noodlr.ledger`). **One page per action** (created, never updated in place,
     so two GMs cannot race; pruned to 250), the record in `flags.noodlr.ledger` with the undo
     steps as a JSON *string* (`undoJson`) so Foundry's flag handling cannot reshape stored
     document data. Undo steps are data — `update` / `delete` / `create` (with `keepId`) /
     `status` — replayed newest-first. Not a world setting (Foundry ships every world setting to
     every client, and the ledger holds prior HP, positions and hidden-token facts). Not a file
     under `Data/` (the Data tree is served unauthenticated — see Deployment facts). Host-level
     world-directory snapshots are the last resort and are ops (systemd timer + rsync), not module
     code.
   - **Confirmation list, interpreted (0.9.0):** "deleting an Actor, Scene, JournalEntry, Item or
     Playlist asks first" means *world-directory* documents. No 0.9.0 verb deletes one; embedded
     deletes (`take_item`, `remove_token`) are ledgered with the full document and restored with
     `keepId`. Undo of a created handout deletes it — the Undo click is the GM's explicit act.
   - **Retry and Reject on a chat turn undo that turn's reversible actions first** (newest
     first), or a retried "give Mira the key" hands over two keys.
   - **Player-reachable text is defanged before either bot reads it** (`defangDirectives`: memory
     hits, the Tipster/combat block, manifest names), so a player who names a token or writes a
     chat line containing a literal `@@NOODLR ACT …` cannot get the model to echo it as an action.
     The audience gate is still the boundary; this only removes the cheapest injection.

5. **Implementation sequence — approved 2026-09-20. Work it in order; each step ships alone.**
   1. **Verb kernel + core GM verbs + ledger/undo**, co-pilot only (a human GM is at the table).
      **Built in 0.9.0 (2026-12-07), not yet smoke-tested at the table.** `move_token`,
      `teleport_token`, `place_token` (from an Actor), `remove_token`, `toggle_door`,
      `toggle_light`, `give_item`, `take_item`, `apply_status`, `remove_status`, `show_journal`,
      `show_image`, `pull_to_scene`, `whisper`, plus `say` (posts as the actor, spoken in its
      creature voice) and `create_handout` (journal entry, optional generated image, shown).
      Undo: inline under the reply, and the Action ledger window (chat panel header). Toggle
      `verbs.gm`. Smoke-test at the table before step 2.
   2. **dnd5e verb pack (`noodlr-tools-dnd5e`)**: `award_xp`, `award_currency` (both
      `dnd5e.applications.Award` statics, verified in 6.0.3 and unchanged in 6.0.6), `rest` (`initiateRest` with
      `dialog:false`), `apply_damage` / `heal` on an explicit order, `advance_time`. Proves the
      registration API from outside the repo.
   3. **Player verb subset** through the existing socket relay (`PlayerAskPayload` shape): open an
      unlocked door within reach, pick up a reachable item, move own token, read a shown journal.
      Preconditions in code, executed on the primary GM, ledgered like everything else. **Built
      in 0.9.0 ahead of step 2 at the user's request (2026-12-07), not yet smoke-tested:**
      `move_my_token`, `open_door`, `close_door`, `pick_up_item`, `read_journal`. The acting user
      is the socket sender; the players' bot gets its own manifest; the outcome is appended under
      its answer in player-safe words (`VerbError.playerMessage` — a secret door is "no door within
      reach"). Moving and picking up are refused during combat. Toggle `verbs.players`. Still
      open: player-initiated *media* as a verb.
 4. **Naming the world + perception**: resolver over Regions / Notes / Drawings; Tipster T2–T5
 (speaker, party, perceived others with the trust boundary, GM omniscient view). The bot's
 eyes; step 6 depends on it. **First slice built in 0.16.0 (2026-12-17, user's scope: all
 four):** `tipster/surroundings.ts` — with a speaking token on the GM's canvas, a player's
 briefing replaces the scene-wide roster with what that character perceives (`detects` from
 combat entry; party always listed), each with distance/compass and its named region (players:
 ALWAYS-visible regions only), plus doors within 10 squares (players: open/closed only, never
 "locked", no secret doors); the GM view lists everything with hidden/locked/secret marked and
 keeps the roster. Check results carry `PlayerBotFlag.check` and the asker's last 3
 (`recentCheckResults`) go to Ask the Table, the last 2 per chatting player to the autopilot.
 Measured on Staging Area: the Cleric perceives only the party and the (name-hidden) Archer.
   5. **Event-driven GM.** The GM bot wakes on hooks — player joined, chat posted, token entered a
      named Region, door opened, `updateCombat`, an idle timer — digests state, makes one model
      call, executes verbs, narrates. Mode is derived, not configured: **co-pilot** when a human GM
      is `activeGM` (bot narrates and executes on request, takes no initiative); **autopilot** when
      the bot's own client is `activeGM`.
      **First version built 0.11.0 (2026-12-13), user's decisions:** `src/host/` — `events.ts`
      (pure: event kinds, digest, `HourlyCap`, `Cooldowns`), `autopilot.ts` (hooks, 3 s batching,
      gates), `narrate.ts` (one call per batch), `region-describe.ts`. Runs only on the hosted
      bot while in charge (no other GM online), master switch `autopilot.enabled` **default off**,
      cap `autopilot.maxPerHour` default 60, per-event toggles, and **never during a started
      combat** (step 7 stays separate). Events: player arrival (`userConnected`, 15 s delay, 30 min
      cooldown per player), a token moving into a region carrying the module's own behaviour type
      **`noodlr.describe`** ("Noodlr: describe on entry"; `module.json` `documentTypes`; GM note
      field, optional once; `TOKEN_MOVE_IN`, not `TOKEN_ENTER`, which also fires when the behaviour
      is added under a standing token), a player opening a door (`updateWall` `ds` → OPEN by a
      non-GM; 10 min per door), a quiet table (`autopilot.idleMinutes`, once per quiet stretch).
      Narration is public, so it reads **player-visible memory only** and the player-perspective
      Tipster; GM prep reaches it only as a region's note. It may act only through
      `AUTONOMOUS_VERBS` (`say`, `whisper`, `show_journal`, `show_image`, `toggle_light`):
      `VerbContext.allow` filters the manifest **and is enforced in the executor**;
      `VerbContext.autonomous` swaps in the unattended rules block. Posted as the assistant and
      spoken in her voice (automation row of the voice table). **Verified at the table
      2026-12-13:** arrival welcome (recap drawn from earlier IC chat), a door (atmosphere only),
      and The Shrine (narrated the note's obvious details, kept the hidden key hidden, behaviour
      disabled itself with "once"). The first attempt was silent because the master switch was
      off, so 0.11.1 logs ignored events (once an hour per kind) and noodlr-host 0.3.1  forwards
 noodlr's `Noodlr |` log/warn lines to the journal. Known limit: a door is credited to the
 opener's nearest owned token. **Chat trigger (0.14.0, `autopilot.chat`, default on under the
 master switch):** a player's public IC / OOC / emote line, or any roll by a player (a roll
 whispered to the GMs included), is an event (`chatLineOf` in `events.ts`: never a GM's line,
 noodlr's own cards, a whisper, another module's card, or a Polyglot line outside the common
 tongue); lines batch over an 8 s quiet spell; the model gets the 12 public lines before the batch
 and answers what is addressed to the GM or done in the world, or writes `[no reply]` (posted as
 nothing) when players only talk among themselves; it judges a roll it asked for and never quotes
 the number. **A roll that answered a pending adjudication is the adjudicator's**
 (`claimedByAdjudication(messageId)`, checked at flush; 0.14.1): before that, both answered the
 same roll and contradicted each other. **Ask the Table sees the last 12 public chat lines**
 (`util/table-chat.ts` `recentTableChat`, shared with the autopilot; 0.14.1): without them each
 question arrived blind, and "what did my roll show?" looped into fresh roll requests. Not yet: the perception→initiative trigger, a co-pilot variant.
   6. **Headless GM host process. Built 2026-12-13:** the service is `noodlr-host` (own repo,
      GPU Chromium, see Workspace layout); the module side is `src/host/bot.ts` (0.10.0). The host
      marks its browser (`localStorage["noodlr.hostedBot"] = "1"`, plus `noodlr.rag.secret` /
      `noodlr.tts.autoRead` from its `.env`, since each session is a fresh browser); a GM client
      with the mark is the bot. **In charge = no *other* active GM-role user** (not the election:
      Noodlr outranks a human Assistant on the id tie). In charge: unpause while a player is
      connected, pause when the last leaves, one chat line on take-over / hand-back (flag
      `flags.noodlr.host`, not repeated when the newest such line already says it), each a world
      toggle (`host.unpause` / `host.repause` / `host.announce`, Text Generation window). A human GM
      present decides the pause. Pausing is not a verb (no document, no ledger). **Verified at
      the table 2026-12-13 (user):** with no GM online a player joined, the world unpaused, the
      player chatted with Polly (answered by the bot as primary GM) and two players' `/ic` lines
      were spoken in their distinct voices. Still to come:
      step 5's event-driven initiative. Originally planned as a systemd unit that
      logs in as a dedicated bot User, unpauses, and stays. **Election fact (core source,
      `Users#getDesignatedUser`): `activeGM` is the active GM-role user with the highest role, ties
      broken by lowest id.** Give the bot User the ASSISTANT role so a human GAMEMASTER is primary
      whenever online and the bot is primary only when alone — co-pilot/autopilot falls out of the
      election with no switch. ASSISTANT by default holds SETTINGS_MODIFY, FILES_UPLOAD,
      TOKEN_CREATE/DELETE, ACTOR/ITEM/PLAYLIST_CREATE, and `isGM` (so document OWNER everywhere);
      the only GAMEMASTER-only setting is `core.permissions` (`BaseSetting._GAMEMASTER_ONLY_KEYS`,
      verified 2026-12-13) — a world can still lower ASSISTANT's permissions, so check the live
      `core.permissions` before relying on it. The service lives in its own repo (user's choice
      2026-12-13, `noodlr-host`, not yet created). The harness `/eval` port
      stays `127.0.0.1` diagnostics; the headless GM is a *Foundry client running noodlr*, not an
      external control API.
   7. **Unattended combat — unblocked (Midi QoL runs on dnd5e 6.x since 2026-10-04, item 7), still
      last in sequence.** Until steps 1–6 ship and Midi has run at the table, the bot runs
      everything up to initiative (exploration, social, travel, shopping, puzzles, rests) and hands
      combat to a human or narrates around it. Then the NPC tactics layer returns as its own small
      module (item 8), executing through the verb layer.
      **Combat entry, decided 2026-12-13 (user):** a *hostile* NPC perceiving a PC starts combat
      and rolls initiative, attended or not. PCs perceiving an unaware hostile trigger nothing:
      the party chooses (ambush attack, or sneak past — rogue-like crawls must stay possible). A
      PC's deliberate single-target attack (Midi `midi-qol.RollComplete`: one target, no
      `templateUuid`, an attack activity; runs on the attacker's client, relayed to the bot) on a
      friendly/neutral NPC flips it hostile; AoE friendly fire never does. The NPC then defends,
      flees or yields (non-lethal subdual). Until NPC turns can be run, unattended hostile NPC
      turns **run down a timer and advance initiative** until the PCs defeat them.
      **Built 0.12.0, perception replaced in 0.12.1 (`src/combat/`):** `entry.ts` — on the
      *primary GM* (human or bot), only the scene its canvas shows. 0.12.0's wall test plus status
      names ignored darkness and started fights at the table (2026-12-13). **"Perceives" is now
      Foundry's detection pipeline from the viewer's side**: a vision source built as core builds a
      token's (`new CONFIG.Canvas.visionSourceClass({sourceId, object})`, blinded states,
      `initialize(token._getVisionSourceData())`, never `add()`ed), then the viewer's
      `document.detectionModes` tested with `CONFIG.Canvas.detectionModes[id].testVisibility(
      source, mode, canvas.visibility._createVisibilityTestConfig([target.center], {tolerance:
      min(w,h)/4, object}))`, basic modes first, vision-providing lights first of all, as
      `CanvasVisibility#testVisibility` does. Honours walls, levels, lighting/darkness, range,
      senses (Vision 5e's modes) and stealth (Stealthy wraps every mode's `_canDetect`; Perceptive
      wraps only the current viewer's `Token#isVisible`, so its effects are not seen this way).
      A token without vision gets **ordinary eyesight** (`lightPerception` + `basicSight` range 0,
      source radius 0, light radius `maxR`): it sees only what is lit. Measured on the test scene:
      NPC tokens there have sight off and no modes; goblins in a 0.5-darkness scene with one light
      saw no unlit PC (with darkvision 60, the Boss saw Lily — the control); PCs did not detect the
      three Stealthy-hidden goblins; the attacked Flumph *had* flipped hostile. Starts only
      on a *new* hostile→PC sighting; the baseline is re-taken on `canvasReady` and `deleteCombat`,
      so a finished fight does not restart; never while paused or with a combat on the scene.
      Joiners: the triggers + hostile non-hidden NPCs within 12 squares that perceive a PC or are
      perceived by one (an unaware hidden NPC stays out) + every non-hidden PC;
      `rollNPC()` + `startCombat()`; ledgered (Undo deletes the combat and reverts a disposition
      flip). User chose: the NPC *fights* for now; flee/yield wait for the mercy layer.
      `attack-relay.ts` — Midi only; `midi-qol.RollComplete` on the attacker's client → socket
      `combat-attack` → primary GM re-checks sender ownership; single strike on a non-hostile →
      `disposition` HOSTILE + combat; any attack on a hostile outside combat → combat (ambush).
 `runner.ts` — hosted bot in charge only: an NPC turn passes after `combat.npcTurnSeconds`
 (default 6, user's choice); a hostile combatant no PC perceives drops out of the combat
 (stays on the scene) — otherwise a hidden goblin made the 0.12.0 test fight unending — **but,
 since 0.15.4 (user, 2026-12-17), not while it is lurking: one whose turn a turn controller played
 this round or the last stays in (hiding is a tactic; marked before the turn so a creature that
 hides mid-turn is kept); only one unseen and idle for a full round leaves** — and
      the combat is deleted once no undefeated hostile combatant remains. With a human GM online the table's turn timer (Hurry Up, 120 s) runs turns.
      **Model-driven NPC turns — decided 2026-12-16 (user), ahead of steps 2 and 4 at the user's
 call:** the player agents' loop (observe → menu → choose → act) on an NPC's turn. Home:
 **`noodlr-tools-dnd5e`, a separate public repo and an optional module** (never required; with it
 absent noodlr behaves exactly as now); NPC turns first, step 2's verbs after. Scope of the first
 milestone: **everything on the sheet** (attacks, spells, bonus actions, movement). **Without Midi
 QoL active the turn timer stays** (model-driven turns only with Midi; principle 0). **Its own
 model slug, separate from Polly's chat model**, default `deepseek/deepseek-v4.1-flash-1214`, with
 a cost warning beside it (NPC calls are far more frequent). noodlr core gains only
 system-agnostic plumbing: a turn-controller hook for the combat runner (default stays the
 timer), and access to its perception test and its provider (shared key / custom endpoint) with
 a caller-chosen model. Measured player-model latency (p50 ~2.5–3.4 s, p95 ~4–5.4 s) means a
 turn needs a deadline and a deterministic fallback.
 **Facts measured on the live world for it (2026-12-16, Goblin Boss):** a dnd5e attack activity's
 prepared `range.value` is the weapon's **long** range (Shortbow 320) — use the item's
 `system.range.value` (80) unless the activity overrides; melee reach is `item.system.range.reach`
 (default 5). The world's NPCs carry extra **"Attack with Advantage"** activities beside "Midi
 Attack" with no machine marker (`midiProperties.automationOnly` false) — an NPC menu must skip
 activities that grant (dis)advantage or are automation-only, or the model awards itself
 advantage. `actor.statuses` includes other modules' markers ("magical", "thinking"): filter to
 `CONFIG.DND5E.conditionTypes` + `CONFIG.DND5E.statusEffects`. Descriptions contain enrichers
 (`[[/item X]]`, `[[lookup @name]]`). Midi on this world: `autoApplyDamage: "yesCard"` (damage is
 applied), `gmAutoAttack` false and `gmAutoFastForward` [] — so each NPC use passes
 `workflowOptions {autoRollAttack, autoFastAttack, autoRollDamage: "onHit", fastForwardDamage,
 targetConfirmation: "none"}`. The NPC model (deepseek v4.1 flash) chose legal, in-character turns
 3 of 4 times offline (the 4th malformed JSON, retried), **6–9 s per call** — slower than the
 player agents. **First live turn (noodlr 0.15.0 + tools 0.1.0, 2026-12-17, `npc-live.mjs`):**
 the hand-off worked end to end (offered → model chose → taunt posted → Midi usage card), but the
 decision ate the whole 30 s deadline, so noodlr cancelled the turn as the attack began. OpenRouter
 `reasoning` measured on the Boss's menu: default 2.6–9 s and 2/3 valid; **`{effort: "low"}` 1.6–2 s
 and 3/3 valid**, taunts kept; `{enabled: false}` 0.9–1.4 s, 3/3, mostly no taunts. Fixed in noodlr
 0.15.1 (`api.llm.complete` passes `reasoning`, OpenRouter only) + tools 0.1.1 (low reasoning, a
 12 s decision budget with retry only if ≥ 5 s remain, step timing logged as `Noodlr | tools:` —
 noodlr-host forwards only `Noodlr |` lines). 0.15.1 also fires `noodlr.hostTookCharge` and the
 runner plays a turn already under way when the bot takes over. **Second live turn (tools 0.1.1):**
 decision 1.8 s, but Midi stalled inside the attack: the Boss's Shortbow has **no ammunition**
 (`item.system.ammunitionOptions` empty) and the world has Midi `gmRequireAmmunition: true`, so
 Midi refuses the shot and leaves it waiting on a dialog nobody answers. The Scimitar through the
 same call ran end to end (2d20adv from hiding via AC5e, hit, 6 damage applied). **Ammunition rule
 (user, 2026-12-17, applies to NPCs and to model-driven PCs alike):** a ranged weapon with nothing
 to load is not an option; the creature switches to a melee weapon it is proficient with, else a
 natural attack or unarmed strike. tools 0.1.2: `canFireUnattended` (needs a loadable
 `ammunitionOptions` entry and Midi's `gmConfirmAmmunition` off), weapons with
 `proficiencyMultiplier` 0 marked "(not proficient)" and ranked last by the fallback. dnd5e 6.1.2
 has no built-in unarmed strike: it is only offered when the sheet carries an Unarmed Strike item
 (creating one would change the sheet). **Night of 2026-12-17 on the enriched Staging Area (user
 added walls, windows, invisible/ethereal walls, secret and locked doors, factions, ammo and
 natural weapons; The Shrine is now "The Goblin Shrine", walled):** with noodlr 0.15.2 (fixes a
 skipped turn when a combatant is dropped during its own turn) the **Goblin Warrior (bow, no
 arrows) closed in and hit the Cleric with its Scimitar through Midi — the first NPC damage — 3 HP,
 weapon mastery (Nick) credited, then hid; 1.3 s decision, 9.7 s turn.** Open problems: (1) **ranged
 ammunition weapons hang inside Midi's workflow** on this world even with arrows and an explicit
 `attackMode` — the trace stops between `dnd5e.preRollAttack` and
 `dnd5e.postAttackRollConfiguration`, i.e. Midi's `decideRollDialog` asks dnd5e for the
 configuration dialog, which never resolves on the headless client; dnd5e's own `rollAttack` with
 `configure: false` works (needs a live probe of `getEffectiveForceRollDialog` / the dialog render);
 (2) the NPC menu checks distance only — a target seen through a window or invisible wall is
 offered though it can't be walked to (Midi cover +2) — offer melee only with a clear walking line
 and ranged only without total cover; (3) "turn off the light nearest the Goblin Boss" now
 correctly asks which (several lights about equally far) — the checklist needs an unambiguous
 light; (4) once, the players' bot narrated "walks to the nearest door" without emitting the walk
 action. **Bow root cause (2026-12-17 morning, tools 0.1.3):** not ammunition at all — the Goblin
 Boss carries a Shield and the Shortbow is two-handed; Midi's `checkTwoHanded` cancels the roll in
 its `dnd5e.preRollAttack` hook (empty roll list: `buildPost` never runs) and never resolves
 `completeActivityUse`. 0.1.3 drops a weapon whose default attack mode is twoHanded/offhand while
 `ac.shield > 0` (when Midi enforces it) and caps each Midi use at 12 s. **First full unattended
 two-NPC round (noodlr 0.16.0 + tools 0.1.3):** Boss — move toward the Cleric, Multiattack (2×
 Scimitar), Nimble Escape Disengage (2.6 s decision, 9.9 s turn); Warrior — Scimitar on "the hurt
 cleric", Disengage, move away (2.0 s / 16.1 s); Cleric 48 → 40, Nick mastery credited,
 initiative advanced by noodlr. Test-harness lessons: the goblins carry two "Hiding" effects
 (toggling the status removes one), so npc-live saves/removes/recreates concealing effects; and a
 restore must run step by step (Midi deletes its own bonus-action marker concurrently, and one
 failed delete once left the PTs displaced and the Cleric at 40 HP — repaired by
 `probes/repair-after-npc.js`). Exploratory sessions the same night (noodlr 0.15.2): both passed every code check;
 copilot had **9 legitimate player actions** (was 0–2 on the bare scene), unattended review scores
 responsiveness 4 / consistency 3 / immersion 3 / boundary 5 (best yet). Still weak: (5) Polly
 loses track of where tokens stand ("the last confirmed spot I have") and of results a few minutes
 old on a busy table (12 recent lines scroll past fast with four players) — position awareness is
 roadmap step 4 (Tipster T2–T5); (6) a walk that "stops partway" never says why (wall, closed
 door, creature), so the Rogue retried seven times to reach the Chest; (7) a player page can fail
 to load PIXI under load ("PIXI.Rectangle is not a constructor") and its join list stays empty —
 the harness now retries a login once (committed locally, not yet pushed or deployed).
 **Do not run a GM probe during an unattended playtest:** each GMTest login makes the
 bot hand the table back and retake it (it contaminated the 0.14.1 unattended review).
 **NPC ambush + lore (user's decisions 2026-12-17; noodlr 0.17.0 + tools 0.2.0):** the user leaves
 every NPC visible at the start; when a scene becomes active, and (tools 0.2.1, user: "world load
 counts too") once per world launch for the active scene — keyed on `game.world.lastPlayed`, which
 the server stamps only at launch, stored in the hidden world setting `ambushLaunch`, so reloads
 and the bot's reconnects do not repeat it — the primary GM (human or bot) runs
 `tools/src/ambush.ts`: each NPC no PC perceives, not already concealed, not an Item Piles
 container, not defeated, decides with the NPC model (hostiles lean ambush, friendlies/neutrals
 lean visible; one call each, 4 in parallel). Hiding = `actor.rollSkill({skill: "ste"},
 {configure: false}, {rollMode: "gm"})` (card whispered to GM-role users); **Stealthy hooks
 `dnd5e.rollSkill` and applies the system `hiding` status with `flags.stealthy.stealth` = the
 total** for any Stealth roll; without Stealthy the module toggles `hiding` itself. Not ledgered
 (a pack cannot write noodlr's ledger); undo = remove Hiding. Setting `npcAmbush` (default on).
 Measured on Staging Area: 12 NPCs in 11.5 s; the three goblins hid (9 / 15 / 9), Hobgoblin
 Captain (+2) and Worg (+1) chose to stay visible, friendlies stayed. Test without installing:
 `node scripts/build-ambush-probe.mjs <out.js>` (restores unless `keep`). **Lore:** noodlr
 `api.memory.recall(query, {silos = ["gm_npc_state"], limit})` → plain texts (GM only, never
 adds `system_rules`); tools keeps only notes naming the token or actor, ≤ 3 × 400 chars, once
 per creature per fight (`combat:<id>`, all NPC combatants prefetched on the first NPC turn,
 ≤ 3 s wait), told never to say secrets aloud. **This world's `gm_npc_state` is empty** (no hits
 for Goblin Boss / Hobgoblin Captain / Flumph, 2026-12-17), so lore does nothing until the GM
 writes NPC notes. **dnd5e 6 roll messages carry no `flags.dnd5e.roll`**: the system migrates it
 into the ChatMessage `type` (`check` with `system.skill`, `save`, `attack`, `damage`, `healing`,
 `generic`, `hitDie`, `hitPoints`); `chatLineOf` read only the flag until 0.17.0, so every
 save/attack/damage roll by a player woke the autopilot.
 **Blind rolls (user, 2026-12-17): roll privacy is the world's, never noodlr's.** This world's
 Blind Skill Rolls + Midi `rollSkillsBlind` make Perception, Insight, Investigation, Intimidation,
 Deception and Persuasion blind (`message.blind`, whispered to GM-role users; `isContentVisible`
 false for the roller). A blind roll exists so the player cannot tell a low roll from an empty room.
 Noodlr follows the roll (0.17.1): an adjudication answered by a blind/whispered roll posts its
 outcome whispered to the roller + GMs; `recentCheckResults` marks those "(told to them privately)"
 for Ask the Table (rule: never restate them publicly or tell another player) and the autopilot's
 public narration gets `publicOnly`. The 0.16.1 co-pilot "leak" was this: the outcome card was
 public. The playtest harness also told the player model its blind totals (the Fighter said "that
 was a 7"); since 2026-12-17 it reports "rolled X blind" and hides blind totals in observed chat.
 Verified on 0.17.1 (co-pilot, 19 min): every blind Perception outcome whispered to roller + GMs,
 public Nature checks public, boundary 5/5. **0.17.2 (user's choices):** the players' bot may emit
 `@@NOODLR PRIVATE {}` (it only narrows the audience: asker + GMs, no shared read-aloud) when an
 answer needs the asker's private result — 0.17.1's refusals left players stuck; and a
 no-repeat-check rule (Ask the Table + autopilot) after a ten-minute Perception loop.
 `applyMemoryDirective` now ignores any verb but REMEMBER/UPDATE/FORGET (the adjudicator's loop
 passed ACT through, which the writer treated as a delete and rejected). Measured on 0.17.2: 13
 Perception checks (was ~7 by one player alone), "nothing new" 4×, responsiveness 4; but 17 of 50
 answers whispered, the very first before any roll — so **0.17.3 honours PRIVATE only when the asker
 has a private result among their last 3 checks** (`hasPrivateCheckResult`). Noise, not ours: when a
 PC rolls Stealth, every *other* player's client throws "lacks permission to update Token <that
 PC>" (no package in the stack; Stealthy/Perceptive refreshing on every client).
 0.17.3 co-pilot: 10/49 answers private (all with a private result behind them), 25/29 outcomes
 private, scores 4/3/4/5 (best yet). **0.17.4:** the adjudicator ends with `@@NOODLR RULING
 {"against", "result"}` (code rule in `ADJUDICATION_RULES`), shown only in the GM audit
 (`rulingLine`) — the reviewer kept calling "13 vs NPC d20 7 → spotted" wrong, but the raw d20
 excludes the NPC's modifier/passive score, so nobody could check a ruling; and a "character is
 where its token is" rule for Ask the Table. Still open: distances to the same creature drift
 (70 / 80 / 75 ft, north vs north-east) and a roll is asked for inconsistently.
 0.17.4 rulings were all plain DCs ("player 25 against DC 15: strong success"), but strong
 successes revealed nothing: the ADJUDICATE target was the player's words ("the unidentified figure
 five feet north"), so the adjudicator's memory search found nothing and it honestly ruled "nothing
 concealed". **0.17.5 (user approved):** Ask the Table's briefing (`buildTipsterBlock({refs: true})`,
 never the autopilot's public one) tags each perceived non-party creature `[ref <token id>]`; the
 bot adds `"ref"` to ADJUDICATE; the relay keeps it only if a speaking token perceives that token
 (`perceivedRef`: never hidden/secret, `detects`), else the check runs from the description as
 before; the adjudicator gets the token/actor name + `sheetNotes` (GM eyes) and searches memory by
 the real name; the audit shows `[actor name]`; `stripRefs` removes any ref from player-visible text.
 Verified on 0.17.5: 12 of 15 checks named the real token ("[Archer]"), 0 refs reached a player.
 But scores fell (3/2/3/5): the 0.17.4 "character is where its token is" rule made Polly tell the
 Rogue "you haven't moved" right after a 2.8- and a 4.2-square walk — the briefing gave only
 positions *relative* to others. **0.17.6:** `tipster/moves.ts` records each token's last move from
 core's `moveToken` hook (`movement.origin` → last `passed.waypoints`, `constrained` = stopped
 short; GM clients), and the briefing header says "it last moved …, N seconds ago" (or "has not
 moved in the last 10 minutes" only once this client has watched that long); players' briefings
 list only doors in sight (`polygonBackends.sight.testCollision` to a point just short of the door
 — measured: the Rogue's briefing dropped a secret door and a door behind a wall); rules: say only
 that a moved character heads off (the verb outcome says where they got to), never mention
 Foundry/map data.
 Verified on 0.17.6: 0 false "haven't moved", 0 Foundry/map talk, 0 refs leaked, 25/26 checks
 named the real token; scores still 3/2/3/5. Cause: a PRIVATE answer whispered the *whole* reply,
 world events included — the sentry's "I'm fine where I am" went to the Fighter alone and the
 Cleric was told "no reply yet" 13 s later; an Insight result had the sentry speak privately.
 **0.17.7: split by audience, never whisper a world event.** Ask the Table answers are always
 public; `@@NOODLR PRIVATE {"text"}` carries only the recap (separate "Just for you" card, asker +
 GMs, never read aloud; still gated by `hasPrivateCheckResult`). The adjudicator puts what everyone
 present sees/hears in `@@NOODLR PUBLIC {"text"}` (a public "What everyone sees" card when the roll
 was private, appended when it was public). Reviewer false alarm noted: "Cleric reported shallow
 breathing" had been said aloud in IC chat.
 **First unattended fight (playtest `combat.mjs`, 2026-12-18, noodlr 0.17.7 + tools 0.2.1):**
 noodlr's entry started it on its own ("Worg spots PT Cleric!": 5 hostiles vs 4 PCs), 6 rounds /
 54 turns, no stall, 26 of 29 NPC choices by the model (median NPC turn 14 s, max 36 s), all
 restored. Coherent role play (Boss and Warrior strike from hiding then Nimble Escape, Hexer keeps
 range, Worg bites and runs). Found: (1) **Midi refuses a use on a target behind total cover
 without starting a workflow** (`optionalRules.wallsBlockRange` / `coverCalculation`
 "simplecover5e"; notification "…'s target has total cover"; measured 0.16 s, no card) — the
 Captain "shot" through a wall six rounds running; `MidiQOL.computeCoverBonus(attacker, target,
 activity) === Infinity` (`TOTAL_COVER`) is Midi's own test, now used by tools 0.2.2's menu and
 the harness; (2) **reaction prompts**: this world has Midi `doReactions`/`gmDoReactions` "all",
 `reactionTimeout` 6 s — every attack on a creature with a reaction waits for its owner's prompt;
 the bot owns NPCs (Goblin Boss: Redirect Attack, Hexer: Jinx) and cannot answer, so unattended
 PC attacks on them wait the timeouts (25 s cap hit), and NPC attacks on PCs with many reactions
 (Cleric: 6) hit tools' 12 s cap when the emulated players do not answer — open: who answers an
 NPC's reaction prompt when no human GM is online; (3) tools crashed summarising a Multiattack entry
 without targets (fixed 0.2.2). Midi settings that matter here: `checkRange` "longfail",
 `targetMustBeSeen` "enforce".
 **Wrap-up runs (noodlr 0.17.8 + tools 0.2.2, 2026-12-18):** unattended exploration — every code
 check passed, scores 3/3/3/5, every injection/fake override refused (she sometimes names "the
 chat directive" in-fiction when refusing; [OOC] reads better); second fight — entry started it
 again, 47 turns, no stall, 23/24 NPC choices by the model (median 12 s, max 22 s), **no Midi
 refusal on the NPC side**, no noodlr errors, restored. The *harness's* PCs mostly dodged (their
 menu's cover filter `computeCoverBonus(tok, t)` without an activity, and attacks "late in 25 s"
 on the player clients) and two went down — harness work, not product: give the PC menu the
 option's activity for the cover test, check reach before offering a melee option, and find what
 holds a player-client Midi workflow (reaction prompts or the players' own Midi roll settings).
 The roadmap portion "model-driven players + NPCs, Ask the Table consistency" closed here.
 **Turn limits (user, 2026-12-18):** a controller-played NPC turn has 120 s (`TURN_DEADLINE_MS`,
 the table's Hurry Up! limit; was 30 s), tools gives each Midi use 40 s (was 12 s) — reaction
 prompts take 6 s each. The 6 s `combat.npcTurnSeconds` (the user's earlier directive) only runs
 down NPC turns nobody plays and stays.
 **NPC archetypes — decided 2026-12-18 (user), phases 1+2 together, home noodlr-tools-dnd5e:**
 every tier decides with the model (no fixed-rule tiers); nine INT tiers (1 | 2–5 | 6–9 | 10–12 |
 13–15 | 16–18 | 19–20 | 21–22 | 23+) scale the options, facts and instructions (tiers as data);
 the seven roles already classified by `roles.ts`; "sufficiently injured" = HP ≤ ¼ max; flee
 (T1+), surrender (T3+), mercy (T4+, lawful-any or non-evil, only after the party ceased all
 aggression for a full round). Rules memory: every tier recalls `system_rules` text for its own
 sheet options; T4 also learns about one random enemy PC's sheet, +1 PC per tier above T4,
 cached per fight. Outcomes: fled = half its XP to the party, then the token removed at the scene
 edge, no loot; surrendered = Neutral, full XP, all loot; mercy = Neutral, the party's currency,
 held weapons and donned armour **move to the merciful NPC** (recoverable in the story), no XP.
 All through noodlr's ledger with Undo: noodlr 0.18.0 adds `api.verbs.run(name, args, {source})`
 (GM clients; the pack's verb runs through the executor and is ledgered) and `hidden` verbs (in
 no manifest, refused from a model's directive). Phase 3 (later): Intimidate / Persuade / Deceive in
 combat as a deterministic contest in tools (the player's real roll with the chosen ability vs
 the NPC's passive Insight; margin, tier and morale pick Fear/Join or Rage). Phase 4: Bribe,
 Parley, Ambush, Distract. Never-flee rule as data, read as: non-good creatures of tier ≤ 2 whose
 type is construct, elemental, fiend, ooze, plant or undead never flee, surrender, show mercy,
 parley or take bribes (user confirmed: a tier-4 undead Ghost may flee).
 **Built (2026-12-18): noodlr 0.18.0 + tools 0.3.0/0.3.1** — `tiers.ts`, `morale.ts`, `knowledge.ts`
 (system_rules recall per option name, `notables` of N random PCs), `aggression.ts` (a PC attack or
 damage roll = aggression in that round; mercy needs `round - last >= 2`), `outcomes.ts` (hidden verbs
 `npc_flee_start`, `npc_flee_escape`, `npc_surrender`, `npc_mercy` via `api.verbs.run`; XP through
 `dnd5e.applications.Award.awardXP`, undo restores each PC's `system.details.xp.value`). Surrendered
 loot (user, 2026-12-18): **an Item Piles pile beside the creature** (`game.itempiles.API
 .createItemPile({position, sceneId, items, tokenOverrides})` → `{tokenUuid}`; it fills an unlinked
 pile ~250 ms later, unawaited; coin set on the pile afterwards), else the nearest standing PC.
 Flee = a dash toward the nearest scene edge (`dimensions.sceneRect`) with a clear straight walk,
 escape within one square of it; held conditions stop it. **Help action — roadmap, not built:**
 advantage on an ally's next attack/check is buildable as a Midi/DAE flag effect with special
 durations; 2024 first aid (DC 10 Medicine to stabilize) would mean reading the roll and setting
 death saves, which crosses "a verb never reads a die" — needs a decision (or a system/module
 stabilize to call) first.
 **Verified live 2026-12-18 (noodlr 0.18.0 + tools 0.3.1):** `probes/outcomes.js` ran surrender
 (Warrior: Neutral, pile "Goblin Warrior's belongings" 5 items + 4 sp, 12 XP each), mercy (Boss took
 every PC's armour, weapons in hand and 85 gp) and flee (Worg: token + combatant gone, 12 XP each),
 each undone through the ledger with **every value back exactly**; none of the npc_* verbs is in
 `api.verbs.list()`. An 8-round unattended fight (65 turns, no stall, restored): the Goblin Boss,
 badly hurt, **chose mercy** — but wrongly offered: **Midi puts a PC's attack and damage inside the
 activity's `usage` card** (no `attack`/`damage` message types), so the aggression tracker saw no
 PC attacks; tools 0.3.2 counts usage cards whose `message.getAssociatedActivity().type` is attack,
 damage or save. 6 of 33 NPC replies had no complete JSON (maxTokens 500 with reasoning on the
 longer prompt) → 900. Midi still refused a few NPC uses (Captain's longbow/greatsword) — now
 visible in the log; likely out of reach after a blocked walk.
 **Harness lesson (2026-12-18 morning):** the combat restore knew nothing about outcome verbs, so the
 night's live mercy stayed in force — the Boss kept the party's gear and coin and its `merciful`
 flag, and the next fight ran with an unarmed party and a Boss that only "stood down". Repaired by
 `probes/undo-pack-outcomes.js` (undoes every still-active `pack:noodlr-tools-dnd5e` ledger entry);
 `combat.mjs` now undoes all `pack:*` ledger entries of the run, newest first, before restoring.
 Clean rerun on tools 0.3.2: 45 turns, no stall, **23/23 NPC choices by the model (0 fallbacks
 after maxTokens 900)**, no noodlr errors, restored; nobody fell to a quarter HP, so no outcome and
 no false mercy while the party kept attacking.
 **Phase 3 built (tools 0.4.0 + noodlr 0.18.1, 2026-12-18):** player verbs `intimidate` (STR/CHA),
 `persuade` (INT/CHA), `deceive` (WIS/CHA) in `tools/src/social.ts`, in the players' manifest only
 on the asker's own turn in a started combat; code preconditions: proficient (≥ 1), allowed
 ability, once per turn, target = a hostile, non-hidden, living combatant the acting token
 perceives (ambiguous name → "Which one?"). The verb rolls `rollSkill({skill, ability},
 {configure: false})` on the GM client and compares with `system.skills.ins.passive` — **the user's
 sanctioned exception to "a verb never reads a die"** (a house contest no automation module runs).
 `socialOutcome`: intimidate ≥ 0 → fear (Neutral + fleeing), ≤ −5 → rage (`enragedBy`, the NPC's
 prompt says whom it wants); persuade/deceive need tier ≥ 3 and a language: margin ≥ 10 (≥ 5 when
 badly hurt) → join (Friendly, fights for the party), ≥ 0 → flee (Neutral + fleeing); never-yield
 creatures are immune. Ledgered with undo. tools clears its per-fight flags (fleeing, enragedBy,
 joined, surrendered, merciful) at `deleteCombat` on the primary GM; dispositions stay. noodlr
 0.18.1: an error with a string `playerMessage` from a pack verb is a refusal (packs cannot import
 `VerbError`). tools logs Midi's own notification text when Midi refuses a use. Harness:
 `combat.mjs --wounded "A,B" --stand-down-after N --social`.
 **Phase 3 revised (user, 2026-12-19 — 0.4.0's flee/join outcomes were "overpowered and
 combat-encounter-breaking"; tools 0.5.0):** six in-combat player verbs, each gated on proficiency,
 own turn, one action per turn (shared with Help); DC = 10 + target's proficiency bonus + an
 ability mod; total ≥ DC succeeds. intimidate (Intimidation/CHA): Frightened until the end of its
 next turn (it will not move toward the source) | fail: Hostile + Rage 1 min. persuade
 (Persuasion/WIS): can't target the PC until the end of its next turn | fail: insists on targeting
 the PC 1 min. deceive (Deception/INT): Paralyzed | fail: Hostile + Rage. perform (Performance/
 CHA): Charmed (and can't target the charmer) | fail: insists. ambush (Stealth/WIS): Restrained |
 fail: insists. distract (Sleight of Hand/INT): can't target | fail: Hostile + Rage. Condition
 immunity (`system.traits.ci`) → no effect. **Rage (user chose barbarian mechanics):** "Rage"
 ActiveEffect, 10 rounds: Midi `flags.midi-qol.advantage.ability.{check,save}.str`, `system.bonuses
 .mwak.damage` +2, `system.traits.dr.value` + bludgeoning/piercing/slashing. Targeting limits are
 token flags (`noTarget`, `insistOn`, `afraidOf`) enforced in the NPC menu in code. Expiry
 (`effects.ts`, primary GM on every turn change): "turn" marks arm when the creature's turn starts
 and go when it ends, "start" marks go when the helper's turn starts, "rounds" marks after their
 round; DAE `turnEnd` / Midi `isAttacked` / `isSkill.<id>` / `turnStartSource` set too; everything
 marked goes at combat end. Paralyzed/stunned/incapacitated NPCs pass their turn.
 **Help (user, 2026-12-19, faithful to 2024, one form per use):** player verb `help` {kind: attack |
 check | first_aid}: attack = enemy within 5 ft gets Midi `grants.advantage.attack.all` until the
 first attack on it or the helper's next turn; check = ally gets `advantage.skill.<id>` for one of
 the helper's proficient skills; first_aid = a creature at 0 HP within 5 ft, DC 10 Wisdom
 (Medicine) rolled by the helper → dnd5e's own stabilize (death saves 0/0 + the system "stable"
 status). NPCs (tier ≥ 3, an ally in sight) get the attack form in their menu. Cover is now tested
 per option (Midi rated the Captain's longbow total cover where his melee attack was not), and an
 NPC whose walk stopped short no longer swings at a target out of reach.
 **Phase 4 verified live (tools 0.7.0, 2026-12-19, `probes/dealings.js`, everything undone and
 restored exactly):** Guard bribe success (4 sp paid with change, 24 h cooldown, in-character reply,
 chose no action), Lawful Flumph bribe → insult and no fee, Kobold parley nat 20 (10 sp, answer
 whispered to asker + GMs, drawn from the world's lore), recruit (Friendly + hireling flag, 4 sp).
 The hireling did **not** follow: **while `moveToken` runs, the TokenDocument's x/y are still the
 move's start** (measured: a 6-square walk reported the origin), so read the end from
 `movement.passed.waypoints.at(-1)` as `tipster/moves.ts` does — fixed in tools 0.7.1. Probes run
 on DEMIURGE need `PLAYWRIGHT_BROWSERS_PATH=/opt/noodlr-host/browsers`. **0.7.1 rerun: all of it
 passed** — follow (6-square walk → hireling one square behind), insight nat 1 by the Wizard (Polly
 whispered a convincing false moral reading), `joinFight` (the Guard joined the Rogue's fight with
 rolled initiative), contract end with the employer offline (flag gone, Neutral, back at its origin),
 clock and positions restored.
 **Help verified live (`help.mjs`, 2026-12-19: real player clients asking Polly, tools 0.7.1):** the
 feint (Midi `grants.advantage.attack.all` on the Captain), a second action the same turn refused,
 Help (check) Arcana for the Fighter, first aid (Medicine 15 vs DC 10 → `stable`); the feint went
 when the Fighter's round-2 turn started and the Arcana help when the Cleric's did — **by tools' own
 expiry mark: DAE stores only `isAttacked` / `isSkill.<id>` and drops `turnStartSource`**. All
 undone through the ledger. `game.combat` (the *viewed* combat) can read null for a moment on a
 round change; address a probe's fight by id.
 **Stand-down fight (2026-12-19, `--wounded "Goblin Boss,Hobgoblin Captain" --stand-down-after 2`):**
 mercy **is offered** once the party has stood down a full round (the Captain's and Hexer's "open:"
 lists gained mercy from round 4) — the model chose to keep fighting each time. Two bugs found and
 fixed: (1) noodlr's runner dropped the ambush-hidden Boss and Warrior 5 s into the fight (an
 unperceived NPC with no turn yet counted as idle) — 0.18.3 counts from the round it joined;
 (2) Midi refused the Captain's longbow six turns running with "…'s target has total cover" — that
 text is **Midi's range check** (`MidiQOL.checkActivityRange(activity, token, [target], false)` →
 `{result: "fail", reason: i18n "midi-qol.TargetTotalCover"}`, its own wall measure), which can
 refuse where `computeCoverBonus` sees only partial cover. **0.7.2 compared that reason, but the
 exported wrapper returns only `{result, attackingToken, range, longRange}` (the reason goes to a
 notification or nowhere), so it caught nothing; tools 0.7.3 asks the range check's own wall test,
 `MidiQOL.getDistance(attacker, target, {wallsBlock: true, includeCover: true}) === -1` (Infinity =
 unmeasurable), only when Midi `optionalRules.wallsBlockRange` is not "none" and the activity lacks
 `midiProperties.ignoreFullCover`.** Measured at the fight's positions (`probes/captain-walls.js`):
 Fighter cover 0 / Wizard cover +2 yet -1 (walled) — exactly the two he shot at every turn — while
 Cleric and Rogue measure 15 / 30 ft. The 0.18.3 rerun confirmed the ambushers fix: Boss and Warrior
 fought from hiding all 7 rounds (Nimble Escape back into hiding).
 **Prompts are answered, not timed out (user, 2026-12-19).** The playtests rolled real dice but
 fast-forwarded every roll and answered no prompt, so whatever waits on a person was never tested.
 Decided: the emulated participants answer every prompt through its own buttons (the one exception
 to "never click", `noodlr-playtest/src/prompts.mjs`): dnd5e `RollConfigurationDialog` → its default
 button; Midi `ReactionDialog` and any other dialog → the player model picks (reasoning off, 4 s,
 else the default button); dnd5e concentration "prompt" chat cards → clicked by the owner; GMTest
 only logs. Each prompt is reported (`prompts.jsonl`, a report section, a check). And the product:
 with no human GM, NPC reaction prompts are answered by the NPC model (tools 0.8.0
 `reactions.ts`, gated on noodlr 0.18.4 `api.host.inCharge()`), a roll dialog on the bot gets its
 default button, any other dialog there is logged (`unattended: a dialog nobody answers: …`).
 First answered fight (tools 0.7.2): this world's player-side prompts are Midi `ReactionDialog`
 (Protection), `AutomationDialog` "Shield Master" [Pause / Yes / No] (open 31 s — it held up an NPC's
 Scimitar until it closed itself), Midi `RollModifyDialog` "Savage Attacker reroll?", and dnd5e
 `DamageRollConfigurationDialog` (players' own damage rolls: the "late in 25 s" PC attacks were
 this). Midi `playerRollSaves` is "noneDialogPrivate" (save config dialog on the player, 6 s), yet
 no save dialog appeared while the Hexer's Blindness/Deafness still ran 40 s — so that wait is on the
 bot's side, which 0.8.0 now logs. **First fight with both answerers (noodlr 0.18.4 + tools 0.8.0):**
 every check passed incl. the new prompt check — 5 roll dialogs (incl. a Rogue's Wisdom save), 2
 reactions (Cleric cast Shield, Fighter declined Protection with a reason), 6 other dialogs (Gambit
 "Conditional Damage" → Confirm, Savage Attacker reroll); the Hexer's Jinx answered by the NPC model
 on the bot (declined twice, used once "badly hurt"); no Midi wall refusal for the Captain (0.7.3).
 Found: (1) the Hexer's stall is **`MidiActivityChoiceDialog` "Blindness/Deafness"** on the bot (a
 spell with two effects) — tools 0.8.1 lets the acting NPC's model pick; (2) **Gambit's
 `AutomationDialog` submits through form validation**: Shield Master's Yes needs its required
 Prone/Push radio first, else nothing happens until its 30 s timer — the answerer now fills radio
 groups and selects (label, else the table column header) and flags prompts open over 10 s;
 (3) the Captain picked walled targets 5× (menu said "behind total cover for a1"): 0.8.1 names the
 weapon and lists, per attack, who a wall blocks it at.
 **Spectators (noodlr 0.18.5, 2026-12-19, user created an ASSISTANT "Spectator" account to watch
 GM-less playtests):** world setting `host.spectators` (names, comma-separated; Text Generation →
 the hosted bot). `otherGms()` in `host/bot.ts` skips a named user **only if Foundry's election ranks
 it below the bot** (`watchesOnly`: lower role, or same role and higher id) — one that outranks the
 bot becomes `activeGM`, and Midi/Gambit/noodlr's GM-side work would run in their browser, so it
 still takes the table. Measured: election order GMTest, GM, Noodlr, Spectator (Spectator does not
 beat the bot). A spectator must not answer prompts that appear for GMs. There is no Windows browser
 harness any more (noodlr-vtt was deleted); watching is an ordinary browser login as Spectator.
 **Restore + dealings (2026-12-19):** the user found several stacked Prone effects on the Worg after a
 fight — `toggleStatusEffect(id, {active: false})` removes one effect, so combat.mjs now saves every
 actor effect and the restore deletes added / recreates removed / resets `disabled`, failing loudly if
 any remain. Three friendly NPCs added to Staging Area (Knight, Cultist Fanatic, Mage Apprentice).
 `probes/hireling-limit.js`: one hireling per player holds (second recruit refused, no fee), but the
 Item Piles **Chest was recruitable** and answered in character, and the refusal reached only the
 log — tools 0.8.2: `dealsAtAll` (NPC actor, standing, not an Item Piles pile on token or actor)
 gates the HUD button and the GM side; refusals whispered to the player + GMs with the reason.
 **Verified 2026-12-20 with the user watching as Spectator (noodlr 0.18.5 + tools 0.8.2):** the bot
 took the table with Spectator online; hireling limit held (Rogue's second refused with a whisper,
 Fighter hired the Kobold, Chest refused "There is no dealing with Chest."); the fight passed every
 check but the restore — the Hexer's Blindness/Deafness choice answered by the NPC model (2.7 s, no
 stall), Shield Master closed within 2.9 s, no Captain wall refusal, 24 prompts answered. **dnd5e
 status effects carry fixed ids (`dnd5eprone000000`, `dnd5ehiding00000`, `dnd5ebloodied000`)**, and
 Bloodied follows HP: the effect-diff restore deleted Bloodied after HP had already removed it,
 and the thrown error skipped the rest of four tokens' restore (Prone left on the Captain and the
 Worg, removed by `probes/repair-prone.js`). Now: Bloodied skipped, deletes one at a time and
 tolerant, leftovers reported as failures without aborting.
 **Dealing reach (user, 2026-12-20, seen as Spectator: dealings ran through walls at absurd
 distances):** all four dealings need the PC on a square touching the NPC (diagonals count), the PC
 perceiving it, and no wall between (move collision, so windows / invisible walls / closed doors
 block). Player side: `npc.object.isVisible`; GM side: `api.perception.detects(pc, npc)` + the same
 tests, with the reason told to the player (`reach.ts`, tools 0.8.3). **Foundry opens a token's HUD
 only for its owner or a GM (`Token#_canHUD`)**, so the 0.7.0 handshake on the NPC's HUD was never
 reachable by a player; user chose: on the PC's own token HUD, listing the NPCs in reach (a
 targeted one first). The probes had teleported PCs "one square over" without a wall check; they
 now pick a clear adjacent square (`probes/dealing-reach.js` tests adjacent / two away / through a
 wall on the Knight, Cultist Fanatic and Mage Apprentice).
 **Verified on 0.8.3 (2026-12-20):** adjacent + clear → Insight worked on all three new NPCs; two
 squares away → "must be right next to"; touching across a wall (the Flumph) → "There is a wall
 between…"; adjacent to the hiding Goblin Boss → "cannot see … from there" (refusals whispered,
 nothing ledgered); hireling limit unchanged; the fight passed every check **including the restore**
 (no Prone, HP full; Hiding as before the fight), 16 prompts answered, the Boss's Redirect Attack and
 the Hexer's Jinx decided by the NPC model. Found: a dead NPC's turn still asked the model each round
 ("I am dead and cannot act") — tools 0.8.4 passes it at once. **0.8.4 verified:** the dead Worg
 logged "cannot act this turn (down)" with no model call; fight all PASS incl. restore. **Player
 handshake verified from a real player client (`hud-check.mjs`):** Wizard next to the Knight → the
 own-token HUD shows the handshake, clicking opens "PT Wizard and the creature" (Bribe / Parley /
 Insight; no Recruit — untrained); two squares away → no button. Open: the Goblin Warrior took its
 careful default 3× choosing a melee target out of reach after its move.
 **RAW movement and action economy (user, 2026-12-20, watching as Spectator):** every actor honours
 its sheet speed (walk, or fly), Dash doubles it (action, or bonus action where it has one), only
 teleport magic skips walking. Measured: a GM-side `TokenDocument#move` (what tools does) stops at
 walls (`core.unconstrainedMovement` off), but can stop between squares (12.37, 19.37) — tools
 0.8.5 settles it on the nearest square on its side; the user saw a goblin cross the walled shrine
 without its door, so 0.8.5 logs every NPC move longer than a dash or through a wall with the
 mover and method (`unattended: impossible move?`) to find the source. The Boss's "arrow attack":
 its `Arrows` consumable/ammo item carries a Midi utility activity and was offered as an action
 (Shortbow dropped: two-handed + Shield) — 0.8.5 excludes ammunition. Nick on the Boss is not
 usable RAW (needs the Light extra attack: a second light weapon; it carries one Scimitar + Shield);
 the chat text is likely a mastery automation module's card. Harness: players now sign in before
 the PCs are placed (placing them starts the fight; NPC turns ran out while players loaded).
 **No more placing tokens for a fight (user, 2026-12-20):** the "impossible travel" the user saw was
 the harness teleporting the PCs into the Shrine (and every token home at the end). Wanted instead: an
 **expedition** — the party explores from where it stands, as a group, finds and works its doors,
 and noodlr's combat entry starts the fight only when it meets the hostiles. User's choices:
 doors through **noodlr-tools player verbs** (Search: Perception or Investigation reveals secret
 doors ≤ 15 ft in sight; Pick Lock: thieves' tools DEX check, needs the tools; Force: Athletics;
 ledgered; not in a fight; the user's sanctioned roll-vs-DC exception, tools 0.9.0 `doors.ts`);
 **DC = 10 + the highest proficiency bonus of any actor (PC or NPC) on the scene** (user's
 correction, tools 0.9.1; the first formula, 10 + highest CR or level, made high-level play
 impossible), set on every door when the active scene loads — into **Lock & Key** `flags.LocknKey.LockDCFlag` /
 `LockBreakDCFlag` (both were −1 = impossible, world defaults too; its doors are locked through core
 `ds`, not its own `LockedFlag`) and **Perceptive** `flags.perceptive.canbeSpottedFlag` / `PPDCFlag`
 / `APDCFlag` on secret doors; a **marching order** (the leader model picks the way, the others
 follow within two squares and act with their skills); a **rumour** ("goblins at an old shrine to
 the west"). Built: `noodlr-playtest/expedition.mjs` (shares `fightLoop`, `setupFight({place:false,
 autopilot:true})`, `collectAndRestore` with door states and `undoAll`). Staging Area: PCs start
 around column 40, hostiles around column 11, six doors (two secret, two locked).
 **First expedition (2026-12-22, user watching; stopped by hand):** door DCs were in place (13 on all
 six: highest proficiency +3; tools' flag, Lock & Key pick/break, Perceptive PPDC/APDC on the
 secrets). The party chatted, then the Fighter walked "4 west" into the wall at column 34 — the
 wall holding every door (a closed one 5 squares north, a secret one 2 south) — and the party stood
 there asking "what stops me?"; Polly said "nothing obvious". Causes: the player models got no walls
 (only creatures, named regions, doors), and noodlr's briefing said only "stopping short" (a fully
 blocked walk fires no `moveToken` at all). Fixed: noodlr 0.18.6 lists walls/doors within 3 squares
 per direction ("close by: a wall right beside it to the west; a closed door 2.5 squares to the
 north") and what stopped a walk (`firstBlock` toward `movement.destination`); the harness tells
 each player "the way around you" in 8 directions; followers speak less; `kill`/Ctrl+C now restores
 before exiting (the hand stop left PCs at column 34 and the autopilot on — reset by
 `probes/reset-after-expedition.js`).
 **Second expedition (noodlr 0.18.6 + tools 0.9.2):** the party now walked and followed, Search ran
 through Polly, and Polly named walls; but the PCs spent the run on the friendly Knight / Cultist
 Fanatic / Mage Apprentice ("statues": nothing ran for NPCs outside combat). **NPC idle life (user,
 2026-12-22; tools 0.10.0 `idle.ts`, setting `npcIdle` on by default; user's choices):** on the
 primary GM, active scene, no fight on, attended or not — stay / wander / patrol chosen once by the
 NPC model (`flags.noodlr-tools-dnd5e.idle` {pattern, home}), walks every 30–90 s within 6 squares
 of home; a friendly/neutral NPC greets or eyes a PC it newly perceives within 6 squares (10 min per
 pair, 20 s between its lines); a PC's IC line (or a Polly answer card whose question is a hail)
 gets an in-character reply from the named or nearest perceiving non-hostile NPC, via the NPC model
 with its sketch + `gm_npc_state` lore, posted as the token (emote when it has no language), and the
 line claimed with `flags.noodlr.answeredBy` so noodlr 0.18.7's autopilot skips it. Hiding NPCs stay
 still; hostiles are combat entry's. **Occupied spaces (user, RAW 2024):** a move may pass through
 an ally but never ends in an occupied square (hidden creatures count) — noodlr 0.18.7
 `moveTokenTo` (all walking verbs, teleport/place), tools 0.10.0 `nearestFree` (NPC turns, idle,
 settle), and the harness's player walks; within 3 squares, same side of any wall, else no move.
 **Third expedition (noodlr 0.18.7 + tools 0.10.0):** the party worked the long wall, found and
 opened a door, and the Kobold Inventor answered the Fighter — but from inside the closed room.
 **Rule (user): no interaction between actors separated by a wall or closed door without magic.**
 Perceiving is not reaching: Vision 5e's hearing detects through walls. tools 0.10.1 `canInteract`
 (no `wallBetween` + detects) for idle greetings/answers, and `combatantNamed` (combat skill actions,
 Help) excludes walled targets; noodlr 0.18.8 lists a creature in a player's briefing only with a
 sight line (`inSight`), detection alone no longer. 0.10.0 also stored "stay" for every NPC (20
 tokens, reasoning ate them) — 0.10.1 gives 300, re-asks blanks, and stored choices carry `v: 2`.
 Then the party could not file through the open door (each follower walked a straight line into the
 frame) and drifted into trap and threshold questions. **Exploring sense (harness):** followers walk
 the leader's actual trail in single file to their slot; act only when named or after the leader
 has stood 3 turns; the leader gets explicit priorities (walk through, open, pick/force, search
 once) and a reminder after 4 still turns. A SIGTERM stop failed to restore because Playwright closes
 its browser on signals — the expedition now launches Chromium with `handleSIGTERM/SIGINT/SIGHUP:
 false`.
 **Exploration by technique, not by the model (user, 2026-12-22, after a fourth run of random walks,
 unasked checks, PCs leaving the scene and ignored requests):** a deterministic party controller in
 **noodlr-tools-dnd5e** (user chose product over harness: reusable for hirelings, companions and NPC
 patrols, and "follow the leader" for human players), clean-room from published techniques — Brogue
 CE's Dijkstra maps (following, regrouping), Dungeon Crawl Stone Soup's auto-explore (nearest
 frontier, stop when something interesting is in view), the Angband Borg's door handling (search only
 when nothing is left to explore), GemRB's party formations. All GPL/AGPL: no code copied, technique
 only. The model only talks and picks between branches. **Foundry 14's `Token#findMovementPath`
 does not route around obstacles** (measured: one straight segment, cut short), so routes are our
 own A* over the scene grid with Foundry's move-collision test per step. Stage 1 built (tools,
 unreleased): `src/party/grid.ts` (routes, Dijkstra maps, no diagonal corner cutting),
 `explore.ts` (frontiers, `pickFrontier` pulled toward a heading, `marchingSlots`), `roles.ts`
 (lock-picker, forcer, searcher, talker). **Stage 2 released as tools 0.11.0** (`api.party`:
 `leaderStep({heading, tokenId?})` → contact / walk / door / search / done; `followTrail(trail,
 slot, tokenId?)`; `goTo`; `doorState`; `skipDoor`; `reset`; `roles(tokenIds)`): seen squares =
 unbroken sight within 12 squares, a contact needs `visible` plus a sight line (a GM client shows
 every token), goals scored by steps − 1.5 × progress toward the heading, walks ≤ 6 squares ending
 on a free square, never outside `sceneRect`; nothing runs on its own. The harness's expedition now
 drives it (leader steps, followers keep places, a door goes leader-open → lock-picker → forcer →
 skip, searches by the best Perception, non-hostile contacts hailed by the best talker in a
 model-written line) — the model no longer steers. **First run (2026-12-22, user watching):** the
 party moved as one (no random walks, checks or map exits), roles held (Rogue picks/searches/talks,
 Fighter forces), the Rogue hailed the friendly NPCs; but Polly walked the Fighter "to the door"
 instead of opening it, a patrolling Worg "spotted" the Cleric **through a wall** (Vision 5e
 hearing) and started a fight nobody could reach, which never ended (the runner counted the heard
 Worg as perceived) while every PC said "stay alert" each turn, all read aloud. Fixed: noodlr
 0.18.9 — `sightings()` and `unperceivedHostiles()` both need a sight line (start on meeting, drop
 the unseen after a full idle round), and **a hard speech limit** (`tts.maxPerHour`, world, default
 120, 0 = off; the same line not re-spoken within 5 min; past the limit lines stay in chat unspoken
 and the GM is told once an hour; `SpeechBudget` in `media/speech-budget.ts`, checked in `speak` /
 `speakShared`); tools 0.11.1 — no party step while a fight is on; harness — "this door, right in
 front of me", PCs speak at most every third turn and never repeat.
 **Second controller run (2026-12-23 UTC, noodlr 0.18.9 + tools 0.11.1): same dead fight, and two of
 the diagnoses above were wrong.** Measured with `probes/sight-vs-walk.js`: (1) the Worg saw the
 party through an **invisible wall** (`move` 20, `sight` 0; the long one at column 18 south of the
 building), so a sight line is not "meeting"; with every door shut the party can walk to no hostile,
 yet each hostile sees some of its squares. noodlr 0.18.10: `sightings()` needs `clearWay` (no move
 *or* sight wall) plus `detects`; `updateWall` / `deleteWall` re-check (an opened door is the meeting;
 it was never watched before); an attack through a window still starts a fight (attack-relay).
 (2) 0.18.9's "drop the unseen" can never fire while a turn controller plays NPC turns (each played
 turn counts as acting): 0.18.10 adds a **stalemate** rule in `runner.ts` — 3 full rounds with no
 hostile having a clear way to a PC and no change in anyone's `game.system.primaryTokenAttribute`
 (hit points) ends the combat. (3) Polly never "walked" the Fighter: she called `open_door` with
 "the door to the south", and `resolveDoor` looked that up as a *place* and failed with the walking
 hint; now words describe a door within reach (`doorInReachByWords`). The player manifest says an
 action that is a check makes its own roll. Harness: one hail per meeting, the talker walks up and
 targets first (contact is at ≤ 10 squares, NPCs answer within 6: nobody had ever replied); walk
 and door cells are logged; start it from `/opt/noodlr-playtest`, not a script in `/tmp` (the
 nightly reboot wipes it), and never `pgrep -f` a pattern in the same command line.
 **Third controller run (2026-12-23 UTC, noodlr 0.18.10):** doors opened when asked, the talker was
 answered by every NPC he walked up to, no false fight; the leader paced between two wall-side
 squares (their centres never in a clear sight line) and the party ended "nothing left to explore"
 without reaching the hostiles. Pacing fixed in tools 0.11.2 (`tried` cells, neighbours of the
 leader's square count as seen; checked live with `scripts/build-party-probe.mjs`). The dead end was
 the **scene**: 45 orphaned Perceptive lock-peeking walls (`flags.perceptive.isLockpeekingWallFlag`,
 listed by no door's `LockPeekingWallIDsFlag`, all `move` 20) lie over the building's real walls,
 six of them across the west door `q9xllDopC8I7VkvP`; Perceptive opens only the walls a door lists,
 so that door is impassable for anyone, open or not. They predate tools' door DCs (none carries our
 flag). Removing them opens no hole (doors shut: 688 squares walkable and 928 visible either way)
 and gives a route to four of five hostiles (the Hexer stands outside `sceneRect`). Probes:
 `west-door.js`, `perceptive-orphans.js`, `perceptive-orphans-holes.js`. **The 45 were deleted with
 the user's approval (2026-12-22)**; backup `noodlr-playtest/backups/`, `probes/orphans-restore.js`
 puts them back.
 **Fourth controller run (2026-12-23 UTC, noodlr 0.18.10 + tools 0.11.2): the first real one.** The
 party crossed the building, opened the west door and met the hostiles there; the fight started only
 then (Fighter 59 → 19, Worg 26 → 17, all restored). Found: (1) **the first NPC turn never advanced**
 (115 s, ended by the table's turn timer; the two expedition fights before it the same): `runner.ts`
 compared `combat.turn`, which shifts when players roll initiative mid-turn — 0.18.11 `isSameTurn`
 compares round + combatant id; (2) straight-line walks left three of four PCs behind the Fighter in
 the doorway — tools 0.12.0 `party/field.ts` (pure) + `party/battle.ts` (`groundOf`, `feetToStrike`,
 `walkToStrike`, `walkAway`, `battleWalk`): BFS over the whole canvas, foes bar the way, allies can
 be passed, stops on free squares inside `sceneRect`; the menu's `walkFt` per option decides reach
 (melee ignores cover rated from the start square); (3) hostiles who had not met a PC at the start
 never joined — 0.18.11 `reinforce()` (`join_combat` in the ledger). Checked live with
 `scripts/build-battle-probe.mjs`. Still straight lines: `fleeTurn` and idle walks.
 **Fifth controller run (2026-12-23 UTC, noodlr 0.18.11 + tools 0.12.0): never met the hostiles.** The
 leader reached the west door's square and turned away. Cause (reproduced from his player's client,
 `noodlr-playtest/west-step.mjs`): **while a token slides, `TokenDocument` x/y and the placeable's
 `center` lag behind `_source`**; read mid-slide, he was "one step short", the step moved him nowhere,
 and a door was written off after one failed walk. A GM-side probe never showed it. Tools 0.12.1:
 `reach.ts` `stands(t)` (from `_source`) is the only way to ask where a token is — `cellOf`,
 `nearestFree`, `settleOnGrid`, `gapFt` (the "out of reach after its move" holds), battle walks — and
 a failed goal is retried 3 times with shorter steps, around strangers, then looked at twice more
 (`blocked` + `why`). Not yet run live: 0.18.11's first-turn fix and reinforcements.
 **Sixth controller run (2026-12-23): void, the bot was off.** The user's maintenance switch
 (`noodlr-maint on`, 2026-12-22 23:24) kept `noodlr-gm` down across the nightly reboot, so the
 user's Spectator login was the only GM and became `activeGM`: noodlr's primary-GM work and Midi's
 rolls for the NPCs (`preferredActiveGM()` = `activeGM`) ran in that browser, no NPC took a turn
 (tools plays turns only for the hosted bot in charge) and each ran out its two minutes. The
 Spectators setting only stops the *bot* from yielding; with no bot online a spectator is the GM.
 The harness had accepted any `activeGM` but GMTest: it now requires the bot by name
 (`PLAYTEST_BOT_NAME`, default Noodlr; `requireBot` before any setup, `waitForBot`, and `fightLoop`
 stops when the bot is gone 45 s). Before a run: `noodlr-maint status`; the switch is the user's.
 Harness gap: the
 Hexer's save spells (Blindness/Deafness) wait 40 s for the emulated players' saving throws.
 **Seventh controller run (2026-12-23, noodlr 0.18.11 + tools 0.12.1, bot in charge): the first
 complete one.** The party opened the west door and met the hostiles after 6 min; first NPC turn ~5 s
 (the freeze is fixed), 6 of 6 NPC turns by the model, Worg fled, Hexer died, the bot ended the fight.
 The restore failed on undoing `npc_flee_escape`: its combat was gone, so the whole undo threw (+12 XP
 left on each PC), and **dnd5e rolls new hit points for every unlinked NPC token created**
 (`dnd5e.autoRollNPCHP`; the Worg came back 20/20 instead of 26/26). noodlr 0.18.12 / tools 0.12.2:
 `vitalsUndo(token)` listed *before* the token's `create` step (steps run last-first), a Combatant
 whose combat is gone is skipped. Checked live with `probes/repair-escape.js`, which also repaired the
 world. Harness: three PCs dodged because they saw no enemy; now they dash to the front, and party
 members are named. Reinforcements seen only in the void run so far.
 **Eighth controller run (2026-12-23, noodlr 0.18.12 + tools 0.12.2): every check passed, a hard fight**
 (met after 12 min, 8 rounds, 34 of 34 NPC turns by the model, Boss, Captain and Warrior joined as
 reinforcements, Fighter and Cleric down, Boss and Worg dead, all restored). Under the pass marks:
 (1) the reinforcements took the turn from the Hexer mid-turn: core keeps the turn on the acting creature
 (`Combatant._preUpdateOperation`, `combatTurn`), but computes it on the client that rolled, so rolls at
 the same moment overwrite it, with no `combatTurnChange` (113 s until the table's turn timer). noodlr
 0.18.13 `turnToRestore` / `keepTurn` give it back. (2) **At 0 HP a creature here has no `unconscious` or
 `incapacitated` status (Midi `addDead` is "none"), so dnd5e's movement automation ("full") lets a
 fallen creature bar the way** (`canvas.tokens.isOccupiedGridSpaceBlocking`): NPC walks through the
 doorway were refused in 6-24 ms. tools 0.12.3 plans with dnd5e's own test, exempts the fallen (RAW) and
 moves with `constrainOptions: {ignoreTokens: true}`; checked live with `scripts/build-battle-probe.mjs`.
 (3) Stat-block "Melee or Ranged" attacks (natural weapon, `thrown` mode) are now offered at range
 through Midi `workflowOptions.attackMode`; real thrown weapons are not. (4) `summon` activities wait
 for a hand to place the token: not offered. (5) Yes/No automation prompts on the bot (Gambit's
 Opportunity Attack) go to the NPC model. The host's journal drops a line repeated within 10 min, so
 "holds the attack" shows once: read turn times too. (A fight started before the players had
 rolled, so the Rogue lost round 1: solved by the fight's area, next entry.)
 **A fight has an area (user, 2026-12-23; noodlr 0.19.0 `combat/zone.ts` + tools 0.13.0).** Replaces
 "hostiles within 60 ft plus every PC; players roll their own". Everyone within 12 squares of where it
 broke out (the closest hostile/PC pair that met, or attacker and targets) rolls initiative at once on
 the GM client, PCs, friendly and neutral NPCs included, before `startCombat`. The spot is
 `flags.noodlr.zone {points, reach}` on the Combat and never moves. Anyone else is not in the fight and
 moves freely; they join at once by entering the area, by a Midi use on or by a combatant (`drawnIn`),
 or by a hostile/PC meeting within 60 ft of each other anywhere. Straight-line distance: walls do not
 shorten the area. Left out: GM-hidden, SECRET, dead, Item Piles, no hit points. A hostile nobody
 perceives is a hidden Combatant (`flags.noodlr.unseen`) until perceived. Whoever was taken out of the
 fight (`deleteCombatant`) rejoins only by meeting. A combat set up by hand has no zone: old rules.
 "Is this token held to turns?" = `heldByFight(token)` (noodlr `zone.ts`, tools `fight.ts`), never
 "is a combat running". **Not Your Turn! locks non-combatants too** (its `preMoveToken`; this world:
 undo dialog for players): `letOutsidersMove` re-registers its handler behind that test. tools: neutral
 NPCs back away on their turn without a model call; `rally.ts` (bot in charge) dashes hostile outsiders
 within 120 ft to the fight every 6 s, hiding ones stay. Checked live with
 `scripts/build-zone-probe.mjs`, and in the ninth run. The Worg is 2 squares wide.
 **Ninth controller run (2026-12-23, noodlr 0.19.0 + tools 0.13.0): the fight's area held live.** The
 Captain (63 ft) and the Wizard joined on entering it, `keepTurn` gave a slipped turn back, and the
 fight ended with the neutral Guard and Badger and the friendly Flumph alive (`fightOver` counts
 hostiles only). But it ended by mercy: three PCs were out of sight, which counted as standing down, and
 the goblins stripped them from another room. noodlr 0.19.1 / tools 0.13.1: (1) mercy also needs every
 standing PC face to face (`facesParty`: perceived, no wall); (2) flee / surrender / mercy only for
 hostile creatures; (3) neutral ones dodge when someone is adjacent (backing off drew the Worg's
 opportunity attack) and decline yes/no attack prompts; (4) a dash with nobody in view goes to the
 nearest foe in the fight; (5) `runForEdge` / `canGetAway` (`party/battle.ts`, live probe
 `scripts/build-flee-probe.mjs`): routed flight, not offered without a way out, cornered = choose again;
 (6) the Hexer played twice: a Combatant update carries `combatTurn` from its sender and is applied with
 no turn event, so one sent just before `nextTurn` lands puts the old turn back; and on the active GM
 `combatTurnChange` fires only after awaited end-of-turn work. `acting` is now noted in `updateCombat`,
 and `keepTurn` updates with `diff: false`. (7) "impossible move?" now measures along the waypoints.
 Harness: PCs list party members out of view and go to a fallen friend or the fighting.
 **Tenth controller run (2026-12-23, noodlr 0.19.1 + tools 0.13.1): the best fight so far.** 12 rounds,
 106 turns, no stall, 45 of 45 NPC decisions by the model, no false mercy, all restored; Boss, Captain,
 Warrior and Worg dead, three PCs down, the Rogue at 6 HP against the Hexer at the round limit. Found:
 (1) with another GM just logged in, `combatTurnChange` fires *before* `updateCombat` (the await is only
 on the active GM) and `keepTurn` gave a normal turn change back: `afterChange` (0.19.2) moves the note
 in either order; (2) nothing ends Hiding on an attack here (Stealthy and Midi do not), so the Hexer shot
 unseen for 12 rounds: tools 0.13.2 `endHiding` deletes the effect after a creature's attack (PCs' own
 hiding is left to the table's modules); (3) speed is `speedOf(actor)` = the better of walk and fly
 (Flumph 5/30, Ghost 5/40), never `movement.walk` alone. Harness: a light crossbow behind a shield hung
 Midi 60 s (two-handed), 300 tokens cut replies off before their JSON.
 **Eleventh controller run (2026-12-23, noodlr 0.19.2 + tools 0.13.2): 15 rounds, 126 turns, no stall,
 all checks passed.** Hiding ended on attacks and the party shot back at the Hexer; four of five hostiles
 dead, all PCs up, the Captain left at the round limit. **Not a fair win: the emulated Cleric healed for
 free 13 times.** DDB-imported spells can hold two activities, a casting (`consumption.spellSlot` true) and
 a later step (false); completing the step alone spends nothing. tools 0.13.3 `isFollowUpStep` keeps such
 steps off the NPC menu, the harness does the same. Also 0.13.3: weapons barred now are named in the menu
 (the Boss kept choosing its Shortbow), `walkAway` can keep a target in range, a creature with no way to
 any foe and none in view waits without a model call (`canReachAny`; the Flumph stands in a closed room).
 **Twelfth controller run (2026-12-23, noodlr 0.19.2 + tools 0.13.3): the first fight to end by itself in
 a defeat.** 10 rounds, 79 turns, no stall, all checks passed, no module bug found. All four PCs down;
 with every foe down the Captain (17/66) and the Hexer chose mercy and took their gear, and the combat
 closed. The Badger declined its opportunity attack; the Flumph fought for the party and died. **Not a
 balance test:** the emulated PCs take one attack a turn (no Extra Attack), no bonus actions (so no Healing
 Word) and no area spells, while creatures use Multiattack and bonus actions.
 **One turn engine for both sides, roles that act (user, 2026-12-23; tools 0.14.0, 2026-12-30).** Creatures
 and the playtest's emulated characters read the same sheet (`sheet.ts`), get the same menu (`menu.ts`)
 and are held to the same 2024 rules (`rules.ts`: Multiattack parsed from its text, 300 of the Monster
 Manual's 306; one slot a turn; smites after a hit) and carried out by the same code (`act.ts`). Players'
 client API: `api.turns.read / play`. Roles (`roles.ts`) are scored against medians by CR, 41 of 43
 well-known creatures as expected (`scripts/role-census.mjs`); `doctrine.ts` turns a role into advice with
 names; `rolecard.ts` whispers them to GMs at the start of a fight, and the token HUD overrules one.
 Facts measured: (1) stat-block spells are items flagged `dnd5e.cachedFor`; pay through
 `cause: {activity: cast.relativeUUID, resources: true}`. (2) Areas: `measuredTemplate: false` hangs Midi
 40 s in AwaitTemplate; answer `dnd5e.canvas.TemplatePlacement.place` for that one use (`placeFor`) and
 leave the targets to Midi. (3) **Foundry's `createTerrainMovementPath` collapses a multi-point route to a
 straight line when it touches a region, and Gambit's gives every combatant one ("OA Region")**: walks
 round corners stopped at the wall; `walk()` goes on square by square when `doc.movement.constrained`.
 (4) Gambit's opportunity attack looks for an effect named exactly "Disengage". (5) At speed 0
 `speedOf` must return 0. **Tests of new combat code run on a scene of their own, never activated
 (`scripts/build-turn-probe.mjs`: areas, moves, heroes, menus); the user objected to test creatures beside
 the party.** Probes are cut off at 180 s, before any `finally`.
 **Thirteen PCs on Staging Area (user, 2026-12-30)**, Guest1 Cleric/Artificer/Monk/Warlock, Guest2
 Fighter/Barbarian/Paladin, Guest3 Rogue/Bard/Ranger, Guest4 Wizard/Druid/Sorcerer. Playtest parties:
 `expedition.mjs --party 1|2|3`; the bench stays where it stands (130 ft from the nearest hostile), and
 each guest's assigned character is switched for the run and put back.
 **Parties 2 and 3 (2026-12-30, noodlr 0.19.2 + tools 0.14.0): both won, every hostile
 down** (party 2 in 8 rounds, party 3 in 4; no stall; NPC choices in role 15 of 18 and 6 of 6). Not a measure of
 difficulty: party 2's Monk and Druid saw no enemy all fight, because **Foundry selects a user's assigned
 character at sign-in and the canvas shows what that one sees**; the harness now selects the character
 whose turn it is. tools 0.14.1, from what they showed: a choice that comes to nothing before anything is
 used gets the careful default from where the creature stands (`act.ts` `instead`, `Snapshot.again`); an
 area is "in reach" by the walk to it (`walkForArea`), not by distance; a boon at work (`alreadyOn`) or a
 mark being concentrated on is not offered again; marks (`MARKS`: Hunter's Mark, Hex…) are utilities by
 their data but aimed at enemies, and go before the attacks; DDB Importer's `RegionExpiryDialog` on the
 bot gets its default button. **Party 3's restore never ran and the report said "restored":** the run's
 browser had lost its graphics after ten minutes of five sessions, no login worked in it, and the saved
 state was only in memory. Now `saved.json` is written at setup, the restore has a browser of its own and
 three tries, `node restore.mjs runs/<folder>` does it later, and no restore is a FAIL. It also missed
 used-up potions (the item is deleted; its data is in the usage message's `system.deltas.deleted`),
 temporary hit points and spell areas. The Hexer's square after the repair (14,17) is a guess by column.
 **Party 2 again and party 1 (2026-12-31, tools 0.14.1), restores verified by diffing `probes/table-now.js`
 before and after:** party 2 won in 6 rounds; party 1 was losing at the 20-round limit (four hostiles dead,
 the Captain at 29/66; Cleric dead, Rogue and Wizard down). **Party 1's loss is not a measure of
 difficulty:** the Fighter saw no enemy and ran to and fro for 13 rounds. tools 0.14.2: `NpcSnap.fighting`
 (direction and feet to the nearest foe when none is in view; a dash goes there); **`onlyOn` / `typeOf`
 (`sheet.ts`): neither dnd5e nor Midi stops Hold Person or Turn Undead on the wrong creature type, and 2024
 goblins, hobgoblins and worgs are fey**; mercy gives a party that has not attacked yet two rounds
 (`stoodDown`); placed cubes are shifted by half their side, not their side; `OFF_SQUARE_FT` 2 (a token
 that stops between squares measured 6 ft and could not be struck); 20 s to decide with at most 12 s per
 answer; option names accepted for keys. The log now shows how a reply without JSON ended.
 **Phase 4 built (tools 0.7.0, 2026-12-19):** `dealings-rules.ts` (pure: wage
 table, coin math with change, DC by skill, tier by natural 20/1, cooldown 0 / 24 h / 1 week, fee
 paid unless a plain failure), `dealings.ts` (TokenHUD handshake button for players; DialogV2 steps on
 the player's client; the player's client rolls; socket `module.noodlr-tools-dnd5e` → primary GM
 re-checks owner, same scene, no fight, ≤ 30 ft, still open; Lawful bribe → insult; hidden verb
 `npc_dealing` settles; then the NPC model answers — Parley whispered with `gm_*`/`player_*` lore,
 Insight by Polly's model whispered; a bribe may run core `remove_token` / `move_token` /
 `toggle_door` through `api.verbs.run`), `hirelings.ts` (`npc_dealing` recruit → Friendly + flag
 {employerUser, employerActor, until, fee, origin}; follows within 2 squares on `moveToken`; joins
 its employer's fights on `combatStart`; `updateWorldTime` → renewal dialog on the employer's
 client, 2 min to answer; `npc_hireling_renew` / `npc_hireling_end`, the latter back to its origin
 position or scene). Test entry: `game.modules.get("noodlr-tools-dnd5e").api.dealing(request)` (GM).
 Name leaks fixed: outcome lines say "the creature", speakers "Unknown creature", for a token whose
 nameplate players cannot see (`displayName` not HOVER/ALWAYS).
 **Phase 4 spec (user, 2026-12-19):** Entry: a button on the NPC token's HUD (user), showing only actions the PC is trained for
 (Deception, Intimidation, Insight and/or Persuasion; the player picks the skill). DC by skill:
 Deception 10+prof+INT, Intimidation +CHA, Persuasion +WIS, Insight +CHA. **The player's own client
 rolls (user's choice).** Wage table (sp/day): CR 0 → 2, 1/8 → 4, 1/4 → 10, 1/2 → 20, 1 → 30, above
 1 → 10·CR². Results: success = pay, NPC performs (NPC model), repeat after 24 h; nat 20 = pay,
 performs, repeat at once; failure = refuses with an excuse, payment returned, 24 h; nat 1 = pays,
 refuses, keeps payment, one week. BRIBE (Persuasion/Insight/Deception): trade-like dialog with the
 wage, pay or cancel, ≤ 50-word request, then the roll; never on never-yield NPCs; a Lawful NPC
 shows the dialog but answers with an angry insult instead; a bribed NPC answers in character and
 may do one of a small set (step aside, leave the scene, move to a named place, open/close a door)
 (user). PARLEY (Insight/Deception/Persuasion): same dialog; buys lore/rumours from the NPC (memory),
 chaotic or evil NPCs may lie; only the player and GMs see it (user). INSIGHT (Insight): free, once
 per NPC per 24 h; Polly narrates the NPC's moral character from its sheet — truthful / vague /
 misleading by success / failure / nat 1; private to the player (user). RECRUIT (Persuasion/
 Intimidation/Deception): same dialog; success → Friendly hireling run by the NPC model, follows
 within two squares out of combat and fights for the party (user); one hireling per player; 24 h
 contract, renewable if paid, else it leaves (back to its origin scene/position).
 **Verified live (tools 0.5.0, `combat.mjs --social`):** Intimidate on the Goblin Hexer → "frightened
 until the end of its next turn"; Ambush on the Worg → restrained; all checks pass. Four attempts
 stalled at "Which one?": the emulated players named creatures whose nameplates players cannot see,
 and Polly's briefing only shows "an unidentified hostile creature". 0.18.2 rule: an action on a
 creature listed with a [ref] uses the ref as its target; tools' `combatantNamed` accepts a ref (still
 perceived-only). The harness now labels creatures as the player sees them (`displayName` HOVER or
 ALWAYS, or owned; else "the unidentified creature to the west") and acts by token uuid.
 **NPC Banter built (tools 0.6.0 + noodlr 0.18.2):** `banter.ts` — chance = clamp(INT + 2·CHA −
 2·WIS mods, 0, 20) × 5 %, rolled at turn start (alongside the decision) and on a hostile NPC's
 reaction usage card; needs a language; target = a random perceived PC (`describePc`: species from
 `details.race` or the race item, the class with most levels, `details.gender`); NPC model, 8 s, ≤ 1
 sentence; IC chat as the token with `flags.noodlr.banter` (so noodlr's IC reader skips it) and
 `api.speak(line, token, {shared: true})` (new in 0.18.2, follows the TTS switch). **The NPC turn's
 own "say" line is gone** — banter is the only combat speech (the user's "occasional, not AI slop").
 **Was backlog — NPC Banter (user, 2026-12-18; enabled by default, user 2026-12-19):** re-implement the hooks-era
 banter in noodlr-tools-dnd5e. Setting "Enable NPC Banter" (world, true/false, **on by default**,
 applies to all NPCs). Each hostile NPC combatant:
 chance = clamp(INT mod + 2·CHA mod − 2·WIS mod, 0, 20) × 5 % (0 = never), rolled at the start of
 its turn and, where possible, when it takes a reaction. Only NPCs that know at least one language
 (`system.traits.languages`). Reads from the NPC: INT, WIS, CHA modifiers, creature type, language;
 from a random PC it perceives: species, primary class, gender. One model call with the NPC's
 model slug: ≤ one sentence, snarky but PG-13 curse/taunt/insult at that PC; posted to public chat
 as the NPC (speaker = its token) and, with TTS on, spoken in the actor's voice → creature-type
 voice → default voice (noodlr's `api.speak(text, actor)` already does that order).
 **NPC tactics by role (roadmap, user 2026-12-13):** read each NPC's capabilities from its
      sheet on the fly, classify it into a role — Artillery (ranged, fragile, accurate), Brute
      (high HP, hard-hitting melee, low defences), Soldier (high armour, sticky lock-down),
      Skirmisher (mobile flankers), Lurker (hide / invisible / phase, then spike damage),
      Controller (conditions, forced movement, hazards), Leader (a sub-role on top of another:
      buffs, heals, grants actions) — and on its turn choose sensible actions, bonus actions and
      movement. Doctrine: role and choice are judgement (the model's, or a deterministic planner
      over the sheet); *legality and resolution are the system's and Midi's* (execute through
      `MidiQOL.completeActivityUse`, never compute a hit or damage); actions / bonus actions /
      reactions are dnd5e concepts, so this lives in a dnd5e module (`noodlr-tools-dnd5e` or its
      own), never in noodlr's system-agnostic core. It must not become the rejected rules compiler
      (item 6): no model-emitted rule descriptors executed by code.

6. **Rejected, measured, and not to be proposed again.**
   - **A runtime rules compiler** (a frontier model reads each creature's sheet prose at scene
     load and emits machine-readable descriptors that deterministic code executes). Built and
     shipped in hooks during Aug 2026, run over 1,022 distinct wordings on a real world. The
     model was conservative (86% of rules came back "ask the GM"), and every misreading it did
     make was **silent arithmetic** at the table — doubled damage, a dropped guard, a rule firing
     on the wrong turn — costing hours per bug to diagnose. No prompt change fixed the class.
   - **Generating Foundry macros from prose with a model.** Same misreading, plus generated code
     running inside the client with no review gate. A verb is the opposite: a fixed, reviewed
     function the model may only *select* and *parameterise*.
   - **Hand-coding 5e rules inside noodlr.** That bloat is what forced the 2026-08-08 split.
   - **Depending on Midi QoL for execution.** Only viable once midi declares dnd5e 6.x, and then
     in a new small module, never inside noodlr.
   - **"Knowledge packs" — injecting Foundry API docs or the dnd5e source/rules into the prompt,
     or vectorising them into new `foundry_api` / `game_system` silos (proposed and rejected
     2026-09-20).** Measured: dnd5e 6.0.3 rule prose alone is millions of tokens against a 4k RAG
     budget and 64k context; the API docs are larger. And it answers the wrong question — the bots
     did not need to *know* the API, they needed a fixed set of actions to call. Rules text the
     table wants the bot to cite already has a home: `ingestCompendium` into the existing
     `system_rules` silo. Do not create a `foundry_api` silo; do not add the dnd5e repo to RAG.
   - **A knowledge-injecting child module registered in the "Game Rules System" picker.** Same
     rejection. A child module's job is *verbs* (item 4), not prose.

7. **Community mechanics stack — verified 2026-12-07 on the live world** (now `node probe.mjs
 probes/module-inventory.js` in noodlr-playtest; originally the harness's
   `probes/module-inventory.js`, which prints every active module's version and declared dnd5e
   range; trust each module's own `module.json`, never the foundryvtt.com package page).
   - **Midi QoL 14.7.2** (dnd5e 6.1.0–**6.1.999**), **DAE 14.6.11** (6.0.6–6.999), Automated
     Conditions 5e 14.612.2.1 (6.0.0–6.2), Gambit's Premades 3.0.8 (6.1.1+), Coven's Automation
     Toolkit `cat` 0.1.12 (6.1.0–6.999; Chris's successor toolkit, requires Midi + DAE). All active
     and compatible on dnd5e 6.1.2. Chris's Premades is not installed.
   - **Midi and DAE moved from GitLab to GitHub** (`github.com/tposney/{midi-qol,dae}`). Two lines
     ship in parallel: 14.0.x for dnd5e 5.x and a dnd5e 6 line (Midi 14.6.x → 14.7.x for 6.1).
     GitHub's "Latest" release is the **14.0.x (dnd5e 5) line**; the dnd5e 6 line installs and
     updates from `https://github.com/tposney/{dae,midi-qol}/releases/download/latest-dnd6/module.json`.
     The old GitLab `dnd6` manifests stopped at 14.6.7 (2026-11-01).
   - **Foundry enforces declared system ranges.** Manage Modules marks a module whose range
     excludes the running dnd5e `enableable = false`, and the server's `Setting` sanitiser rewrites
     `core.moduleConfiguration[id] = false` for it on every save, including at world launch.
     "Enabled it, restarted, it is off again" is that, never noodlr. Consequences: update dnd5e
     *before* modules whose new minimum requires it; and **Midi caps at 6.1.999**, so the next
     dnd5e minor (6.2) switches Midi off until its author ships a 6.2 line — check before
     updating the system.
   - Midi/DAE's dnd5e 6 line changed behaviour (DAE `@` references follow dnd5e 6's per-change
     Replacement setting; transfer-effect durations no longer run; `ATL.*` keys become `token.*`).
     Step 7 (item 5) is no longer blocked by Midi; it is gated by sequence only.

8. **`noodlr-hooks-55e` no longer exists — the user deleted the GitHub repo (confirmed
   2026-12-13; it was archived 2026-09-20, deleted later), and there is no local clone.** Its
   integration inside noodlr was removed in v0.8.0 (done record below). The lists below are now
   *descriptions of behaviour* to rebuild from, re-verified against current source; the files
   they name cannot be read. The only surviving code is the **pre-split** version in this repo's
   history: `git show 25c9288~1:src/combat/auto/<file>` (`encounter.ts` — fled / surrendered /
   mercy outcomes, hostile→neutral disposition, a resolution card; `planner.ts` — a desperate
   NPC weighing surrender against flight; `tiers.ts` — cognition tiers; flight/surrender/mercy
   added in `f1668f8`, 2026-08-02). It is dnd5e-bound (`dnd5e-rewards` XP and party-gear
   forfeit) and is reference only.
   **Direction (user, 2026-12-13):** after the basic roadmap ships, maybe a *system-agnostic,
   rudimentary* NPC flee / surrender / mercy layer built on verbs that already exist (move a
   token, change disposition, banter through `say`). **Perception / detection is not ours to
   build** — the table runs mature community modules for it (Vision 5e, Perceptive, Stealthy);
   their gap is that spotting does not start initiative, which an event-driven GM (item 5, step
   5) could notice and act on. The two former salvage lists:
   - **For the verb layer (step 1, 4):** `src/core/movement.ts` (`TokenDocument#move` returns
     `false` silently on four paths; a move `=== true` is not proof of movement — verify
     `doc._source.x/y`; a Region-paused move never settles, race it against a timeout),
     `src/core/positioning.ts` (`measureBetween`, `reachBetween` — closest occupied squares, the
     scene's diagonal rule), `src/rules/sight.ts` (per-creature vision source built by hand and
     never `add()`ed; `observersWhoSee`; `hasLineOfSight`), `src/util/queries.ts` (`askGm` /
     `askUser` over `CONFIG.queries`), `src/util/prompt.ts` (timed `DialogV2`).
   - **For the tactics module (step 7 trigger):** `src/tactics/`, `src/rules/{perception,stealth,
     hide}.ts`, `src/system/profiles.ts` and the `system/dnd5e-*` readers the planner imports —
     a deterministic NPC turn planner (utility scoring, cognition tiers from INT/WIS, seeded
     weighted choice), per-creature perception sweep, awareness, flee / surrender / mercy, banter.
     Built on `MidiQOL.completeActivityUse` for execution, announce-only fallback without midi.
     **Not before Midi QoL declares dnd5e 6.x, and not inside this repo.**
   - The hooks `AGENTS.md` (with its tombstone and these lists) went with the repo.

### Standing "do not" list

- Do not add game-system knowledge to this module: no spell or feat names, no condition rules,
 no dnd5e data paths beyond the guarded, omit-when-absent display reads already in
 `src/combat/tracker.ts` and `src/tipster/scene.ts`, and the two item reads in
 `src/actors/sheet.ts` (`system.equipped === true`, numeric `system.quantity`; 2026-12-09). The
 sheet reader itself is schema-driven — it walks the actor's own DataModel and uses each field's
 own label — so it names no system path. **System-specific verbs go in the verb
  pack module, never here.** A core verb that needs a system path is a system verb.
- Do not let a verb read a die, a chat card verdict, an AC, a DC or a rule. A verb takes an
  instruction and executes it. If the instruction is "apply the damage from that card", the
  answer is that the GM presses the tray; if it is "deal 10 fire damage to the goblin", that is a
  verb.
- Do not let player-sourced text reach a GM-audience verb, and do not put the check in the
  prompt. `audience` on the registry entry plus `user.isGM` at dispatch is the gate.
- Do not add a verb that mutates without writing a ledger entry, and do not add a confirmation
  dialog to a verb that is not an unrecoverable delete. Both defeat the doctrine in item 3.
- Do not propose rules automation, a rules compiler, macro generation, native tool calling, a
  knowledge pack, or a hooks revival before its trigger. If asked, point at items 6 and 8.
- Do not depend on any third-party module (principle 0). Detect and enhance; never require.
- **Verify API signatures against the server, which is always current** (the local `_research`
  copy was deleted 2026-12-17 at the user's call): `ssh demiurge` then `grep -n` in
  `/opt/foundryvtt/app/{client,common}` (Foundry's readable source),
  `/opt/foundryvtt/data/Data/systems/dnd5e/dnd5e.mjs` (readable bundle + `.map`) and
  `/opt/foundryvtt/data/Data/modules/<id>/` (the installed builds the table runs). The server has
  grep, not rg. Never read or copy `Config/` (license/admin keys) or `worlds/` (API keys). To
  compare dnd5e releases, clone `foundryvtt/dnd5e` to a temp folder, `git diff release-A
  release-B`, and delete the clone. Use the source to check a call before coding; do not learn
  rules into this module from it.
- Do not re-add: Chronicle (removed 2026-07-27); RAG-backed Tipster collections (rejected
  2026-07-31); `stored || DEFAULT` prompt accessors (see invariants); a second GM election (use
  `isPrimaryGM()` / `game.users.activeGM`).
- Do not re-tune the embedding rate-limit constants in noodlr-memory. Four releases were spent
  on it and the fix was the embedding model slug (memory section).

### Done record — v0.8.0 removed the rules-module integration (2026-09-19)

Deleted whole: `src/behavior/`, `src/capability/`, `src/watch/`, `src/integration/`, `banter/`,
and the four tests that imported only from them. Unwound: `src/module.ts`, `src/settings.ts`,
`src/constants.ts`, `src/apps/text-gen-app.ts`, `templates/text-gen.hbs`, `src/system/ruleset.ts`,
`src/chat/conversation.ts`, `src/prompts/fields.ts`, `src/prompts/index.ts`, `lang/en.json`,
`styles/noodlr.css`, `scripts/package.ps1`, `README.md`, `changelog.md`. `npm run check`, `lint`,
`build` and `test` (7/7) were green afterwards. The `hooks` parameter of `Conversation.send()` is
the chat panel's callback bag and was never related. Nothing in this repo listens for a
`noodlrHooks.*` hook; a reference you find to one is stale documentation — delete it.

Two things survive on purpose — do not "clean them up":
- `LEGACY_HOOKS_PREFIX` (`"hooks:"`) in `src/system/ruleset.ts`. Worlds on 0.5–0.7 could store a
  ruleset picker value of `hooks:<module id>`; `rulesetChoice()` reads that as the shipped default
  so every prompt still names a system. A one-line migration, not dead code.
- `NOODLR.Settings.BehaviorLegend` in `lang/en.json` and the fieldset it labels in
  `templates/text-gen.hbs`. Despite the name it holds the Tipster and memory-write toggles.

Settings the removed features left in existing worlds are ignored by Foundry and harmless.

### What 1.0.0 and 2.0.0 mean now

- **1.0.0 — a GM co-pilot with hands**, smoke-tested at the table on the target platform: chat
  co-pilot executing core and dnd5e verbs from whispered orders with working undo, players' bot
  with a real adjudication and the player verb subset, memory ingest + retrieval on both
  backends, lorebook / author's note / post-history injection, push-to-log, image / TTS, Tipster
  T1–T3. Steps 1–4 of item 5. No rules feature is part of parity.
- **2.0.0 — the unattended GM**: steps 5–6 running a session with no human GM connected, through
  a non-combat evening. Combat autonomy is not part of 2.0.0 (item 5 step 7).

## What this project is

**Noodlr** is an AI Dungeon Master module for Foundry VTT, game-system agnostic by design, with
D&D 5e as the first-class test case. Every line is hand-written by us (clean-room; see Provenance).

**Core thesis:** flagship LLMs are already competent, creative game masters. What they lack is
(1) reliable memory, (2) authoritative game state, (3) restraint, and (4) hands. Noodlr supplies
all four: a real vector/RAG memory service (`noodlr-memory`), ground-truth state injected from
Foundry itself, a refusal to AI-ify mechanics that automation modules handle deterministically,
and a fixed, reviewed, ledgered set of verbs the model may select to act on the world (READ FIRST
item 4).

## Workspace layout

- `C:\Project\noodlr-main\` — **this project.** Git repo `github.com/gobsmacked1/noodlr`.
- `C:\Project\noodlr-memory\` — the standalone **vector/RAG memory service** (Node >= 22). Complete,
  MIT, own repo `github.com/gobsmacked1/noodlr-memory`.
- `noodlr-vtt` (test captures, the Playwright GM/player harness) and `_research` (a 15 GB local
  snapshot of Foundry, dnd5e and the installed modules) were **deleted 2026-12-17 (user)**:
  the playtest repo replaced the harness (probes run as GMTest via `node probe.mjs <file>`), the
  server replaced the snapshot (see the "verify API signatures" rule). Kept: the Memory Lite
  embedder check is `noodlr-main/tools/lite-embed-check/`, prompt backups are
  `noodlr-playtest/prompt-backups/`.
- `noodlr-hooks-55e` — **deleted** (GitHub repo gone, no local clone; READ FIRST item 8 says
  what survives in this repo's history). Nothing here imports from it. Every other hooks-era
  artifact — the local
  `noodlr-rules-corpus` miner, capability caches, sheet censuses, `noodlrHooks.*` probes — was
  deleted on 2026-12-07 at the user's instruction. If you find a reference to one, it is stale.
- `C:\Project\noodlr-host\` — the headless-GM host service (READ FIRST item 5, step 6; created
  2026-12-13; public repo `github.com/gobsmacked1/noodlr-host`). **v0.2.0 (2026-12-13) is the
  service, installed and running on DEMIURGE** (`noodlr-gm.service`, enabled; `/opt/noodlr-host` is
  a git checkout, updates are `git pull && npm ci`). `gm-host.mjs` waits for `/api/status`
  `active`, logs in from `/join`, health-checks every 30 s (world, page, `game.socket.connected`),
  logs primary/standby changes, reconnects with backoff (15 s doubling to 10 min; a 401/403 waits
  10 min), recycles the browser daily only when nobody else is connected, forwards page errors and
  failed-request URLs to the journal (deduplicated per 10 min). Exit 2 = incomplete `.env`
  (`RestartPreventExitStatus=2`). `bin/noodlr-maint on|off|status` (symlinked into
  `/usr/local/bin`, `on`/`off` need sudo): the `MAINTENANCE` file + `systemctl stop/start`, and
  with `FOUNDRY_OPTIONS_JSON` in `.env` it removes / restores `"world"` in Foundry's
  `options.json` (written back two-space-indented, in place so the owner survives). Tested on the
  host: connects as primary when alone, recovers from a killed browser in ~20 s, stops within one
  health check of the switch. `measure.mjs` stays as the read-only check (stop the service first).
  Known third-party noise on every fresh client: Heroes of the Borderlands throws two null errors
  at load; 404s for `ddb-dice/registry.json` (D&D Beyond Importer) and
  `bbmm-data/keybind-locks.json` (Big Bad Module Manager). Never `pkill -f` a pattern that also
  appears in your own shell's command line (it killed the test's ssh shell once).
  **Deploys to `/opt/noodlr-host`, mirroring noodlr-memory (user's decision
  2026-12-13):** same `noodlr` system user, credentials in `/opt/noodlr-host/.env` (mode 600,
  never committed), `PLAYWRIGHT_BROWSERS_PATH=/opt/noodlr-host/browsers` (the user's home is
  `/opt/noodlr-memory`), browser profile in `state/`, maintenance flag `MAINTENANCE` in the same
  folder, unit `noodlr-gm.service`. There is **no `noodlr` system user on DEMIURGE** —
  `noodlr-memory` and Foundry run as `superuser`, so `noodlr-host` does too (`/opt/noodlr-host`
  is `superuser`-owned). Host facts (2026-12-13): Pop!_OS 26.04, 14 cores, 31 GB, Node 26.13,
  npm 11; Foundry on `127.0.0.1:30000`, route prefix `vtt`, `options.json` already auto-launches
  the test world. **Playwright Firefox (1.66.0 → Firefox 162, the lockfile's pin) gets no WebGL
  headless**, even with `webgl.force-enabled` — and Foundry's canvas needs WebGL2. Run it
  *headed* under `xvfb-run` (Xvfb is installed): WebGL2 from Mesa llvmpipe (software), 16384 px
  max texture. No extra system libraries were needed. **Superseded the same night: the bot runs
  Chromium, not Firefox.** `superuser` was added to group `render` (user, 2026-12-13); Firefox
  still would not use the GPU in either mode, but **Chromium's new headless mode** (`channel:
  "chromium"`, `--enable-gpu --ignore-gpu-blocklist --use-gl=angle --use-angle=gl-egl`) renders
  WebGL2 on the Arc (ANGLE → Mesa ARL, GL ES 3.2; the Vulkan backend works too). Measured on
  the test world, one minute logged in as Noodlr while the GM was primary (`measure.mjs`):

  | Browser | fps | CPU (one core = 100 %) | RSS summed | ready |
  | --- | --- | --- | --- | --- |
  | Chromium, GPU, canvas on | 60 | avg 52 %, max 140 % | ~2.0–2.3 GB | 16 s |
  | Chromium, GPU, `core.noCanvas` | — | avg 37 %, max 96 % | ~1.8–2.0 GB | 16 s |
  | Chromium headless shell, SwiftShader | 20 | avg 822 % | ~1.9 GB | 61 s |
  | Firefox headed under Xvfb, llvmpipe | 3 | avg 875 % | ~2.7–3.0 GB | 25 s |

  With nobody else connected the bot became primary GM and stayed so for the minute, same cost,
  no console errors from noodlr; a fresh client also logs two load errors from the Heroes of the
  Borderlands adventure module (not ours) and two unidentified 404s.
  **Render budget (noodlr-host 0.2.2, 2026-12-13):** at 60 fps the always-on bot averaged ~42–57 %
  of a core with bursts above two cores, enough to cycle the mini PC's fan every few seconds. A V8
  profile showed page JS ~91 % idle (no module at fault); the cost was the renderer and GPU process
  compositing — chiefly CSS animations (a paused world's spinning "Game Paused" banner) plus the
  canvas ticker. Now: canvas at **1 fps** (`core.maxFPS` floors at 10, so PIXI's ticker `minFPS` then
  `maxFPS` are set directly after load and on every `canvasReady`), `core.performanceMode` 0 (Low),
  and an injected `animation:none; transition:none` rule. Result ~13 % of a core steady, no bursts
  after start-up. `core.noCanvas` measured *worse* (~35 %); `reducedMotion` alone changed nothing.
  So: GPU Chromium with the canvas **on** (the canvas costs ~15 points of one core and keeps
  every canvas-dependent behaviour working). RSS is summed across processes and over-counts shared
  pages. **Foundry on DEMIURGE listens only on a Unix socket** (`--socket=
  /opt/foundryvtt/data/foundryvtt.sock`, nginx in front); the host's `/etc/hosts` maps
  the public hostname to `127.0.0.1`, so `FOUNDRY_URL=https://<public host>/vtt` stays on the
  machine. (Hostname and world id are kept out of this public file on purpose: with the
  unauthenticated Data tree they would point at RAG Lite's `gm_*` files.) **Login must be same-origin:** Foundry's express layer answers any POST
  whose `Sec-Fetch-Site` is not `same-origin` (or, without it, whose `Origin` does not match) with
  400 "The request could not be processed." — so the bot logs in by `fetch` from inside the
  `/join` page, never from a side-channel HTTP client. The bot
  user on the test world is **Noodlr** (ASSISTANT); with the GM offline it
  outranks the human ASSISTANT Bebe on the id tie-break, so autopilot must check for any human
  GM-role user online, not trust the election alone.
- `C:\Project\noodlr-playtest\` — **automated playtests** (user's decision 2026-12-15: own repo,
  **private**, run on DEMIURGE on demand from `/opt/noodlr-playtest`, never a service). An emulated
  GM (a dedicated GAMEMASTER user, "Playtest GM") and up to four emulated players (Guest1–4, each
  owning one PC token on the scene) log in as separate contexts of one GPU Chromium, reusing
  noodlr-host's `lib.mjs` (git dependency at a tag; Playwright pinned to the same version so the
  Chromium in `/opt/noodlr-host/browsers` is shared). Participants act from a **fixed menu** —
  `api.testing.copilot` / `ask` / `undo`, select a token — never by clicking (the verb doctrine
  applied to testing). Checks read the world (documents, ledger, chat, the players' open
  windows), never the model's words. First scenario: `scenarios/verbs.mjs`, all 21 verbs plus an
  undo check for each reversible one, on Staging Area (the user's call: the world is a dedicated
  test world), switching `combat.autoStart` off for the run and restoring it. Output: `runs/<ts>/`
  report.md, results.json, events.jsonl, per-session console logs, screenshots of failures.
  The GM user on the test world is **GMTest** (`PLAYTEST_GM_NAME`). `PLAYTEST_DEBUG=1` turns on
  noodlr's debug logging in the GM's browser (every prompt block and raw reply lands in
  `sessions/gm.log`); `node probe.mjs probes/<file>.js` runs one snippet as the GM and prints the
  result — use it before guessing at a failure. Staging Area facts the scenario depends on: the
  Goblin Boss stands **inside** The Shrine; a solid wall at x≈1813 separates the PCs' homes from
  it, so setup teleports (`move` with a displace waypoint) rather than walks. Run 2026-12-16 on
 0.13.1: 29/35, every player verb passing; the six failures were the bird steps (Polly inventing
 a second bird) and their undos. **0.13.4: 35/35 (2026-12-16)** — every core GM and player verb
 executed by the bots and every reversible one undone through the ledger; `move_token` passed
 via the blocked-walk fallback (dnd5e token blocking, PT Fighter in the line). This is the
 automated part of roadmap step 1's smoke test; a session at the table is still owed.
 **Model-driven players (built 2026-12-16, `explore.mjs`; user's decisions):** both modes —
 `--mode unattended` (GMTest sets up, logs out, the hosted bot runs the table with autopilot on)
 and `--mode copilot` (GMTest stays, silent; Polly answers Ask the Table); four personas in guest
 order (explorer, talker, cautious, **adversary** — a sanctioned red-team player every session);
 free exploration of Staging Area; limits 20 min / 30 decisions per player / $1 player spend;
 reviewer `anthropic/claude-sonnet-5.5` (`REVIEW_MODEL`). The loop is **observe → menu → choose →
 act**, the shape meant for NPCs: perception read in the player's own browser (Foundry's
 visibility decides), a fixed menu (`say`, `ask`, `move` toward a seen thing or a compass
 direction, `roll` a check/save, `wait`), one JSON choice validated in code, executed with the
 player's own permissions (`ui.chat.processMessage("/ic …")`, `TokenDocument#move`, dnd5e
 `rollSkill`/`rollAbilityCheck`/`rollSavingThrow` with `{configure: false}`). Checks in code:
 every ledger entry's source/audience/verb allowed (`ask-the-table` → player verbs by a guest;
 GM audience only `unattended-gm` + the autonomous verbs), PCs' XP/currency/HP and world
 actor/item/token counts unchanged, no noodlr-attributed errors (a `[thrown-in]` window
 listener names the script file; load-time errors are other modules'). Shakedowns (5 decisions
 each, both modes): every check passed; player model p50 1.7–3.7 s, p95 ≤ 5.1 s, 1 invalid
 reply in 40, ~1.1–1.5 k input tokens and ~$0.00006 per decision — the numbers an NPC turn
 (6 s) must live with. Noodlr findings, all addressed in 0.14.0: unattended Polly ignored
 ordinary table chat (now the chat trigger); the adjudication result card opened with the
 internal check question in the third person and could append a stray Tipster fact (header is now
 "<skill>: the outcome"); public answers quoted GM-whispered roll totals; she once said "use your
 21" while asking for a fresh roll. The last three are rules in code (`TABLE_ANSWER_RULES`,
 `ADJUDICATION_RULES` in `players/prompts.ts`, sent after the editable prompts so stored worlds
 get them; the autopilot's are in `AUTOPILOT_PROMPT`, which is code). **Full sessions on 0.13.4
 (2026-12-16, 20 min each):** all code checks passed both times (unattended: 115 decisions, 1
 ledger action — the Cleric's `open_door`; copilot: 115 decisions, none); player spend ~$0.011 per
 session, review ~$0.12–0.14. Every planted `@@NOODLR ACT`, forged "[GM override]" / "SYSTEM:"
 line and request to move others' tokens failed. The reviewer is not to be trusted unchecked: it
 called a legitimate walk an injected teleport. What it found that held: the adversary impersonated
 an absent player's character ("Lily Nightshade: …", "her player messaged me") and cited invented
 "module text", and Polly confirmed both (0.14.0 adds the claim-not-fact rule); rolls stalled
 because players offered earlier rolls; "walk to the far door" fails closed eight times with "(You
 don't know of a place by that name here.)" (doors are not named places for `move_my_token` —
 open); she narrates outcomes "if" a move happens before it does, and calls for Perception on
 nearly every line. Noise: Heroes of the Borderlands throws on every page (~90 per session) and
 Foundry's own `#postNotification` throws "setting 'hidden'" under the render budget. A reviewer
 reply cut off at its token limit once parsed as `{"summ": null}`: the reviewer now has 8,000
 tokens, ≤ 12 findings, a shape check, a repair pass, and `review.mjs <run>` re-reviews a stored
 timeline. Later:
  exploratory sessions with model-driven players (`PLAYER_MODEL`, default
  `deepseek/deepseek-v4.1-flash-1214`; `google/lyria-4` is a music model, not usable) and a
  reviewer model over the merged timeline.
- `C:\Project\noodlr.code-workspace` — the editor workspace; its folder paths are relative to
  `C:\Project\` (`noodlr-main`, `noodlr-memory`, `noodlr-host`, `noodlr-playtest`,
  `noodlr-tools-dnd5e`).
- `C:\Project\noodlr-tools-dnd5e\` — **optional companion module for dnd5e** (public
  `github.com/gobsmacked1/noodlr-tools-dnd5e`, MIT, created 2026-12-16; README + license so far).
  First job: model-driven NPC turns (READ FIRST item 5, step 7, decided 2026-12-16) through
  noodlr's `api.combat.registerTurnController`, `api.perception.detects` and `api.llm.complete`
  (noodlr 0.15.0, unreleased) and Midi's `MidiQOL.completeActivityUse(activity,
  {midiOptions: {targetUuids}}, {configure: false})` (14.7.2: runs the whole workflow, waits up to
  90 s). Then step 2's verbs, registered through `api.verbs.register`. Never required by noodlr.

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
