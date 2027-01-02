# AGENTS.md: noodlr (repo folder `noodlr-main`)

Loaded into every chat, so it stays short: goals, rules, decisions, the current state. Rewritten
2026-12-31 from a 184 KB version that is kept word for word in two files. **Search them (grep), do not
read them whole:**

- `docs/history.md`: every decision with its reasoning, each playtest and what it taught, measured facts
  about Foundry, dnd5e, Midi QoL and Gambit's Premades, how the host was set up.
- `docs/reference.md`: what each folder does, the noodlr-memory contract, provider / media / voice facts,
  the Tipster, release details, all invariants with their causes, accepted risks.

Before changing an area, grep both for its name. Add new measured facts and run write-ups to
`docs/history.md`; change this file only when a rule, a decision or the current state changes. This repo is
**public**: no secrets, no hostname, no world id, no user ids.

## Now (2027-01-01)

- Released: **noodlr 0.20.0**, **noodlr-tools-dnd5e 0.25.0**. Server: Foundry 14.371, dnd5e 6.1.2, Midi QoL
  14.7.5, DAE 14.6.14, Gambit's Premades, cat, Polyglot 2.11.2.
- Playtests: runs before 0.14.5 say nothing about difficulty (the party marched 30 ft apart). Since then 10 wins in 10:

  | | Fights | Rounds | Fights with someone down | Lowest at the end |
  | --- | --- | --- | --- | --- |
  | With a leader | 6 | 4 to 7 | 3 | 0/38, 1/37, 8/37 |
  | Without | 4 | 5 to 10 | 1 | 0/37, then 19/33 at worst |

  A leader does not cost the party more hit points in all; it puts them on one character. The five hostiles are worth
  1,750 XP, under the 2024 "low" budget for four level 5 characters (2,000): the party winning is as it should be.
- Not yet seen live: an ability paid for by another feature (0.15.6); walking round a wall to a target close by
  (0.14.4); no healing of the dead, Parry answered (0.14.5); a friendly creature that is attacked getting its turns
  (noodlr 0.19.3).
- **Combat is proven enough (user, 2026-12-31):** quick, easy fights are fine; do not scale the difficulty up.
- **The work in hand (user, 2027-01-01), one release and playtest each, for creatures and emulated characters alike:**
  1. Surprise and doors in a fight: **done, seen live** (party 1 with `--ambush`, 0.17.0: the party rolled with
     disadvantage, the Flumph opened its door; won in 7 rounds, nobody down).
  2. Ground and movement: built. Seen live: flying (0.18.0); the party going round "Lava" and straight over "Difficult
     Terrain" where that is no longer (0.19.0). **Not seen live:** either of them in a fight, climbing, jumping.
     Staging Area has since 2027-01-01 a hostile Giant Spider and Pixie and a friendly Blink Dog; the hostiles are worth
     2,000 XP now.
  3. Things in the scene: **stairs, ladders and levers are put off (user, 2027-01-01):** Stairways 0.12.2 breaks on
     Foundry 14. Foundry's own "Teleport Token" region behaviour would do for stairs, if the user places a pair.
     Traps that are regions count as dangerous ground.
  4. Teleporting, summoning, companions that follow: built (0.19.0, `summons.ts`). Seen live: the Blink Dog's teleport,
     the Steel Defender and its turns. Spiritual Weapon, twice. **Not seen live:** Misty Step (offered, not chosen),
     following out of combat. Find Familiar is left to people: dnd5e asks which creature.
  5. Flanking: **done, seen live** (0.20.0, `party/flank.ts`, party 2: six times, both sides).
  6. Rests (0.24.0, `rests.ts`). **The user's rules (2027-01-01):** never during a fight or in hostile territory; the
     clock moves 1 or 8 hours for everybody, whoever agreed; every actor on the scene rests, hostiles too; at most two
     short rests a day, none owed; 8 hours for every species. At 1 a.m. game time everyone on the active scene sleeps,
     asked or not (not within 16 hours of the last long rest; tried again every 10 minutes). A day without a long rest
     costs a level of exhaustion unless immune, and the sixth kills: do not soften this. The game clock runs at real
     speed (Calendaria). A human GM who moves the clock on tells of a journey: a safe, fed long rest for everyone on
     the active scene, never exhaustion. What a rest gives is Rest Recovery's business. Seen live: the short rest through Polly, the night (waited for a fight to end).
     The button and the questions to
     the other players too (`--rest`). **Not seen live:** a journey, exhaustion.
  7. Ready: built (0.25.0, `ready.ts`), tried on a scene of its own, **not seen live**. **The user's rules:** the player
     types action and trigger to Polly, who judges it; when the trigger comes the player is asked, and no answer means
     no; any perceivable trigger; creatures only when they can reach nobody.
  8. Then legendary and lair actions: the user puts a low-CR legendary creature on Staging Area.
- Later: the rest of roadmap item 5; push-to-log and lorebook / author's note /
  post-history injection have never been checked at a table.

## Working with the user

- Solo developer, server and Linux background, Windows PowerShell workstation (no heredocs; chain with `;`).
- **The loop:** I fix, release to GitHub and deploy the playtest; the user updates the modules, restarts
  Foundry, signs in as "Spectator" and says "Updated, restarted, and spectating", which means *start the run*.
  Then I report briefly in plain words: what happened, what was fixed, what is needed from them.
- **Keep Cursor tokens low (user, 2026-12-31).** Run `playtest.mjs` in the background, end the turn, and read
  only its digest. Open raw logs only for a question the digest raises, and only those lines. No polling.
- **Tell the user before anything runs on Staging Area.** New combat code is tested on a scene of its own
  (`noodlr-tools-dnd5e/scripts/build-turn-probe.mjs`), never with test creatures near the party.
- No GM probe during an unattended run: each GMTest sign-in takes the table from the bot.
- `noodlr-maint on|off` is the user's switch. Only `noodlr-maint status` is ours.
- Pushes, releases, scp and ssh may need an approval card: retry the identical command with the exact block
  reason. Keep local edits, builds, scp and ssh in separate steps.
- Never read or copy the server's `Config/` (license, admin keys) or `worlds/` (API keys). Never print
  `.env`. Never `pkill -f` / `pgrep -f` a pattern that is in your own command line.
- Nothing destructive without approval.

## READ FIRST: direction and decisions

(Comments in the code cite these numbers; keep them.)

1. **Platform:** Foundry v14 and the latest official dnd5e release only. No shims, no version branches. Midi
   QoL caps the dnd5e version it runs on (6.1.x now): check it before updating dnd5e.
2. **Goal: an AI game master that runs the table**, unattended if need be: a persistent world on a headless GM
   client, players coming and going, a human GM optional. The model's judgement was never the problem; it
   lacked hands. It gets them as **verbs**.
3. **Three separations.**
   - *Judgement / hands / dice.* The model decides what happens. Verbs execute it through Foundry's own API.
     Rules resolution (hits, damage, saves, conditions) belongs to the system and the automation modules. A
     verb carries out an instruction and never reads a die. Exceptions the user sanctioned, all in
     noodlr-tools-dnd5e: the party's skill actions, first aid, doors and dealings (a roll against a DC).
   - *Trust is code, not prompt.* Only `isGM` speech reaches GM verbs. Player text is quoted fiction.
   - *Undo replaces confirmation.* Every change is in the ledger and reversible in a click. Only deleting an
     Actor, Scene, JournalEntry, Item or Playlist from the world asks first.
4. **The verb layer** (`src/verbs/`): one directive, `@@NOODLR ACT {json}`; fixed registry with an audience and
   coded preconditions; names resolve or fail closed (ambiguous = ask); executed on the GM client; ledger in a
   GM-only journal. noodlr stays system-agnostic: anything that needs a dnd5e path lives in
   `noodlr-tools-dnd5e`, which registers through `api.verbs`.
5. **Roadmap.** (1) verbs + ledger: built, passed by the automated checklist. (2) dnd5e verb pack: only partly
   (XP and coin inside NPC outcomes; no award / rest / damage verbs yet). (3) player verbs: built; media as a
   player verb is open. (4) naming the world, Tipster perception: first slice built. (5) event-driven GM: built
   (arrivals, regions, doors, idle, chat). (6) headless host: built. (7) unattended combat: built, being tuned
   by playtests.
   *1.0.0* = steps 1–4 proven at the table with a human GM. *2.0.0* = an evening without one.
6. **Rejected after measurement; do not propose again:** a rules compiler or model-written rule descriptors;
   macros generated from prose; 5e rules inside noodlr; Midi as a dependency of noodlr; "knowledge packs" of
   API docs or rules in the prompt; native tool calling; re-tuning noodlr-memory's rate limits.
7. **Community modules** are detected and used, never required. Creature turns by the model need Midi QoL; with
   it absent the turn timer runs. Read a module's own `module.json` for its supported versions.
8. **`noodlr-hooks-55e` is gone** (deleted by the user). References to it, to `noodlr-vtt` or to `_research` are
   stale.

## What the user asked combat and creatures to be

The test for all of it: **human players must not feel the hostiles cheat or decide foolishly.**

- **By the 2024 rules, for creatures and characters alike**, through one engine: speed honoured, no walking
  through walls, no ending on an occupied square, action economy, one spell slot a turn, right creature types.
- **Starting a fight:** a hostile that perceives *and could walk to* a PC, or a deliberate attack. PCs may sneak
  past or ambush. Surprise is judged one by one (`surprise.ts`): who has noticed no foe, with no companion within 30 ft
  to warn them, has disadvantage on initiative; no free round. Nobody is teleported to force a fight. Everyone within 60 ft of where it breaks out rolls
  initiative at once; others move freely until they enter the area, attack or are attacked.
- **Ending it:** no hostile left standing. Neutral and friendly creatures caught in it need not be slain; they
  keep out of the way.
- **Archetypes** (Artillery, Brute, Soldier, Skirmisher, Lurker, Controller, plus Support) are read from the
  sheet, change what a creature does, and are visible to the GM (whisper, token HUD).
- **Leader (user, 2026-12-31; `leader-rules.ts`, `leader.ts`):** one per hostile band, elected in code as each fight
  starts: a score of CR (3), Int + Cha (2) and hit points (1), each against the band's best; draws by lot; Int
  6 or more and a companion who understands it. On its turn it names a target and a stance for each; those who
  hear and understand it get the order as advice. Orders are shouted in the band's own language, tagged for
  Polyglot, and not read aloud unless in Common. It falls: the next one by the same formula; only creatures of
  tier 3 or lower are shaken, for one round. Abilities for allies are "Support", a separate mark.
  **Whom it goes for (user, 2026-12-31):** the glass cannon first, then the healer, the controller, and so on, one
  after the other, as a veteran human GM would. The players are not to be babied: do not soften this. It judges by
  armour, weapons in hand and what it has seen them do (`deeds.ts`), not by their sheets.
- **Minds:** nine Intelligence tiers set how cleverly a creature plays. Badly hurt ones may flee, surrender or,
  once the party has stopped fighting for a full round, show mercy. Mindless kinds never yield.
- **Hiding:** creatures choose at world launch or scene activation whether to wait in ambush. An attack gives
  a hidden creature away.
- **The party's options:** six skill actions in combat (intimidate, persuade, deceive, perform, ambush,
  distract) with brief effects, never ones that end the encounter; Help in three forms; bribe / parley /
  insight / recruit out of combat, from the PC's own token HUD, only right next to the creature with no wall
  between; one hireling per player.
- **Doors:** search, pick, force. DC = 10 + the highest proficiency bonus on the scene.
- **No interaction through a wall or closed door without magic.** Hearing someone is not reaching them.
- **Idle life:** creatures stay, wander or patrol near home, greet, and answer when spoken to.
- **Speech is occasional, not slop:** banter by its formula, PG-13; spoken lines capped per hour.
- **Roll privacy is the world's:** a blind roll's result is never told in public. World events are never
  whispered.
- **Prompts are answered** (roll dialogs, reactions, choices) by the model or the default button when no human
  GM is there; nothing waits for a timer.
- **Exploring is by technique, not by the model:** a coded party controller walks, keeps order and works doors;
  the model talks and picks between branches.
- Emulated players and creatures use a cheap model (`deepseek/deepseek-v4.1-flash-1214`), separate from Polly's. A
  hostile leader uses Polly's, for its orders and its own turns, for as long as it leads (user, 2026-12-31);
  asked again, and for reactions, which have only seconds, the cheap one.

## Repositories (all under `C:\Project\`, GitHub `gobsmacked1/…`)

| Repo | What | Where it runs |
| --- | --- | --- |
| `noodlr-main` (public, repo `noodlr`) | the core module, system-agnostic | Foundry module `noodlr` |
| `noodlr-tools-dnd5e` (public) | dnd5e: creature turns, roles, dealings, doors, party controller | Foundry module, optional |
| `noodlr-host` (public) | headless GM client "Noodlr" | `/opt/noodlr-host`, unit `noodlr-gm` |
| `noodlr-memory` | vector memory service | `/opt/noodlr-memory`, own unit |
| `noodlr-playtest` (private) | emulated GM and players | `/opt/noodlr-playtest`, on demand |

Server: `ssh demiurge` (has grep, not rg). Foundry's readable source: `/opt/foundryvtt/app/{client,common}`;
systems and modules: `/opt/foundryvtt/data/Data/{systems,modules}`. **Check an API there before coding against
it**; avoid regexes over minified bundles (one hung the box). The bot's log is `journalctl -u noodlr-gm`: lines
starting `Noodlr |`, the dnd5e module's `Noodlr | tools:`; a line repeated within 10 minutes appears once.

**noodlr-tools-dnd5e, turn engine:** `sheet.ts` reads the sheet → `snapshot.ts` adds what it perceives and can
reach → `menu.ts` offers options and validates the choice → `act.ts` carries it out through Midi. `rules.ts`
2024 rules, `area.ts` aiming, `roles.ts` / `doctrine.ts` archetypes, `party/battle.ts` walking in a fight,
`party/runtime.ts` exploring, `turn.ts` the creature's turn. Players' clients: `api.turns.read / play`.

## Playtests

Accounts: GMTest (emulated GM), Guest1–4 (players), Noodlr (the bot), Spectator (the user watching). World scene:
Staging Area. Thirteen level 5 PCs named "PT <Class>"; those not in the party stay benched where they stand.

| `--party` | Members (first leads) |
| --- | --- |
| 1 | Fighter, Cleric, Rogue, Wizard |
| 2 | Barbarian, Monk, Bard, Druid |
| 3 | Paladin, Ranger, Sorcerer, Warlock, Artificer |

```
ssh demiurge 'cd /opt/noodlr-playtest; PLAYWRIGHT_BROWSERS_PATH=/opt/noodlr-host/browsers node playtest.mjs --party 1 --minutes 45 --rounds 20 --budget 1'
```

`--no-leader`: the hostiles without a leader for that run; `--ambush`: all of them hidden first; `--night`: the clock starts at 00:56; `--rest`: the party only rests; `--ready`: two players ask Polly for Ready. It reads the table, runs, restores, compares the table, and prints a digest (also `digest.md` in the run's
folder): automatic checks, plus a reviewer on OpenRouter (2 to 4 cents). The reviewer is a first pass, not a
judge: it missed Turn Undead used on goblins. Table left wrong: `node restore.mjs runs/<folder>`. Stop a run
with `kill -TERM` on `expedition.mjs`; it restores first. One snippet as the GM: `node probe.mjs probes/<file>.js`
(cut off at 180 s, before any `finally`). Deploy by scp; commit in the repo.

## Building and releasing

- `npm run check`, `npm run lint`, `npm test`, `npm run build`. Prettier width 100, LF, UTF-8.
- Release: bump `package.json` and `module.json` (version *and* download URL), user-facing entry in
  `changelog.md`, `notes-X.md`, `scripts/package.ps1` (with `pwsh`, never `powershell`), commit, tag, push `main` and the tag,
  `gh release create vX module.zip module.json --notes-file notes-X.md`. Then check that
  `releases/latest/download/module.json` shows the new version and its zip answers 200 (it can lag 20 s).
- noodlr's zip must contain `models/` (about 27 MB; 13 MB means it is missing).
- Clean-room: never copy code from other modules or GPL projects; techniques only.

## Traps that cost days (more in `docs/reference.md`, "Hard-won invariants")

- Where a token stands is `_source.x/y`; `x/y` and the placeable lag while it slides. `move()` can resolve
  false or stop short in silence: check where it ended.
- `game.users.activeGM` is the one election. Anything done once per table goes through `isPrimaryGM()`. With the
  bot down, the Spectator becomes the GM and Midi's work runs in that browser.
- A user's assigned character is selected at sign-in and decides what their canvas shows.
- Identity comes from the socket's sender id, never from the payload. Flags on a chat message are written by
  its author.
- Midi refuses a use (cover, range, two-handed behind a shield) without starting a workflow; a dialog nobody
  answers holds a turn. dnd5e and Midi do not check creature types.
- dnd5e rolls new hit points for every unlinked token created; undo must restore them.
- A stored prompt field is the whole truth: no `stored || DEFAULT`. `"socket": true` stays in `module.json`.
- `flags.dnd5e.roll` is gone in dnd5e 6: a roll's kind is the message's `type`.
- API keys and the lorebook are readable by players, and RAG Lite's files are public by path: accepted risks.
