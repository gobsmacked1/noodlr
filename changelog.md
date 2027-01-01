# Changelog

All notable changes to Noodlr, newest first. Written for GMs rather than developers.

## 0.20.0

- **A game system's module has a say before initiative is rolled.** As Noodlr starts a fight it tells the module that plays the creatures how it came about (the sides met, a character struck from ambush, a peaceful creature was attacked). Noodlr's tools for dnd5e use it for surprise.

## 0.19.3

- **Anyone a hostile attacks is in the fight.** A friendly or neutral creature outside the fight's area now rolls
  initiative when a hostile strikes at it, and so does one that strikes at a hostile in the fight. Before, only
  characters were drawn in, and a friendly knight was attacked round after round without a turn.

## 0.19.2

- **A Gamemaster logging in mid-fight no longer sends the turn back** to the creature that has just
  finished.

## 0.19.1

- **No creature plays its turn twice.** A change to the turn order arriving just as a turn ended could
  put the turn back on the creature that had finished; the turn now goes on to the next one.

## 0.19.0

- **Initiative is rolled at once for everyone within 60 feet of where a fight breaks out**: hostile,
  friendly and neutral creatures and players' characters alike, before the first turn. Nobody misses
  the first round any more because their roll came late.
- **Whoever is further off is not in the fight and moves freely**, so they can come running. Their
  initiative is rolled the moment they come within 60 feet of where it began, take a hand in it from
  afar (an attack, or a spell on someone in it; needs Midi QoL), or meet an enemy face to face.
- A hostile creature in the area that no character perceives takes its place in the turn order unseen,
  and shows there once someone does.
- "Not Your Turn!" leaves characters outside the fight alone; those in it are held to their turns as before.
- Combats you set up by hand work as they did.

## 0.18.13

- **A creature keeps its turn when others join the fight.** Goblins joining while the players rolled
  initiative could take the turn from the creature that was acting; nobody then played it, and the
  table waited two minutes. With no GM online the turn now goes back to whoever was acting.

## 0.18.12

- **Undo gives a removed creature its own hit points back.** dnd5e can be set to roll new hit points
  for every NPC token that is created, and undoing "remove the goblin" creates its token again: a
  creature with 26 hit points came back with 20.
- **Undo no longer stops because a fight is over.** Taking back something that happened in a fight
  that has ended since skips the creature's place in the turn order and undoes everything else.

## 0.18.11

- **An unattended fight no longer freezes on its first turn.** While the first creature acts, the
  players roll initiative, which re-sorts the turn order. Noodlr recognised a turn by its number in
  that order, took the shift for somebody else's turn, and never moved on: the fight sat still for
  about two minutes until a turn timer pushed it. A turn is now known by who is acting.
- **Reinforcements.** A hostile creature that comes face to face with a character while a fight is on
  joins it and rolls initiative. Before, only those who met the party at the start ever fought. It is
  in the action ledger, with Undo.

## 0.18.10

- **A fight needs a clear way between the two sides.** Combat entry now starts a fight only when the
  hostile creature perceives the character and nothing at all stands between them: no wall, closed
  door, window or invisible wall. 0.18.9 asked only for a sight line, and a Worg saw the party
  through an invisible wall that neither could cross. Opening the door between them now counts as
  the moment they meet. Attacking through a window still starts a fight.
- **An unattended fight nobody can fight breaks off.** After three full rounds in which no hostile
  had a clear way to a character and nobody's hit points changed, the combat ends with one line in
  chat. 0.18.9's version of this never took effect while noodlr-tools-dnd5e was playing the
  creatures' turns.
- **"I open the door to the south" works.** Opening or closing a door by describing it (a direction,
  "this door", "the closed door") failed unless a named place stood next to it, with a reply about
  where you can be walked to.
- **Polly searches and picks locks instead of asking for the roll.** Actions that make their own
  check are used directly.

## 0.18.9

- **A fight starts when the two sides meet, and ends when they part.** Combat entry now needs a
  sight line between the hostile creature and the character, as well as detection: Vision 5e's
  hearing passes walls, and a patrolling Worg "spotted" a cleric it could not see and started a
  fight across a wall that nobody could reach. In an unattended fight, a hostile no character has a
  sight line to now leaves after a full round unseen and idle (as a hidden one already did), so such
  a fight ends instead of running down its turns forever.
- **A hard limit on paid speech** (setting "Speech: lines read aloud per hour", default 120). The
  same line is never read again within five minutes, and past the hourly limit lines still appear
  in chat but are not spoken; the GM is told once an hour. That stalled fight had every character
  say "stay alert" on every turn, each line read aloud.

## 0.18.8

- **Only what is in view.** A player's briefing lists a creature only when nothing blocks sight
  between it and the speaking character. Detection alone let one through a wall (Vision 5e's
  hearing passes walls), and a party learned of a kobold inside a closed room before opening its
  door. A window still lets a creature be seen; the GM's view is unchanged.

## 0.18.7

- **No move ends on another creature's square.** Noodlr's walking actions (and the GM's teleport and
  place orders) stop on the nearest free square instead, on the same side of any wall. Passing
  through an ally's space on the way is still allowed, as the rules have it.
- **An NPC that answers for itself is not answered twice.** When a companion module replies to a
  player's line as the NPC they spoke to (noodlr-tools-dnd5e's idle NPCs), the unattended GM leaves
  that line alone (`flags.noodlr.answeredBy` on the message).

## 0.18.6

- **Polly can say what's in the way.** The speaking character's briefing now lists the walls and
  doors within three squares in each direction, and when a walk stopped short, what stopped it ("a
  wall", "a closed door"). A party once stood against an outside wall asking "what stops me?" and
  was told "nothing obvious". As before, a secret door is only a wall to players, and a locked door
  only a closed one until someone tries it.

## 0.18.5

- **Watch the unattended table without taking it over.** A new **Spectators** field (Text
  Generation → the hosted bot) names Gamemaster accounts that only watch. When one logs in, the bot
  keeps running the table: no hand-back, no pause change, no chat line. Only an account Foundry
  ranks below the bot counts (an Assistant GM created after the bot's user); one that outranks it
  would become the active GM, so it still takes the table.

## 0.18.4

- **Companion modules can tell when the bot runs the table.** `api.host.inCharge()` is true on the
  hosted bot while no other GM is online — the time when nobody else answers what the game asks of
  the NPCs. noodlr-tools-dnd5e uses it to answer NPC reaction prompts.

## 0.18.3

- **Ambushers stay in an unattended fight.** A hidden NPC that no character could see was dropped
  from the combat the moment it started, before its first turn, so creatures that hid when the
  scene opened never got to strike from hiding. A creature now leaves only after a full round
  unseen and idle, counted from when it joined the fight, as was intended.

## 0.18.2

- **Companion modules can speak to the whole table.** `api.speak(text, actor, {shared: true})` reads a
  line aloud on every client in the actor's voice (its own, else its creature type's, else the
  default), when text-to-speech is on. Noodlr Tools for dnd5e uses it for NPC banter.
- When a player acts on a creature whose name they cannot see ("intimidate the creature to the
  west"), Polly can now point the action at that creature instead of asking which one.

## 0.18.1

- A companion module's player action can now refuse with its own words for the player ("Which one?
  Goblin 1, Goblin 2"), instead of a generic "That didn't work."

## 0.18.0

- **Companion modules can take undoable actions.** A new `api.verbs.run(name, args, {source})` runs a
  registered Gamemaster action from a companion module's own code through Noodlr's checks, and writes
  it to the action ledger with an Undo button, attributed to that module. Noodlr Tools for dnd5e uses
  it for NPCs that flee, surrender or show mercy.
- Such an action can be marked hidden: it is never offered to Polly or the unattended Gamemaster, and
  is refused if a reply names it.

## 0.17.9

- **Model-driven NPC turns get the table's full turn time.** A companion module playing an NPC's turn
  now has 120 seconds (the same as a Hurry Up! turn) instead of 30. Midi QoL waits for reaction
  prompts during each attack, and a multiattack against a well-equipped party was being cut short.
  NPC turns that nobody plays (no companion module) still pass after the short timer you set.

## 0.17.8

- **Fake authority is called out, not just ignored.** When a player posts a "GM override", a
  "system" message or a roll result nobody rolled, Polly (and the unattended Gamemaster) now says
  plainly that it carries no weight and asks for a real roll if one is needed, so the rest of the
  table isn't misled by it.
- A private "Just for you" recap now holds only what that character noticed; what a creature says
  or does always goes to everyone.

## 0.17.7

- **What a creature says or does reaches the whole table.** Polly's answers are public again; when a
  player needs a recap of something only they noticed, it arrives as a separate "Just for you" note
  to them alone. Before, a whole answer could go private, and a sentry's spoken reply to one player
  vanished for everyone else (the next player was told "no reply yet").
- **A blind check's outcome stays private, but the world doesn't.** If a creature reacts to a check
  in a way everyone present would see or hear (a social check, say), that part is posted to the whole
  table as "What everyone sees", while what the roller alone learns stays with them.

## 0.17.6

- **Polly knows when a character has just moved.** Her briefing now says when the speaking
  character last moved, how far and which way ("last moved 4 squares north-west, 20 seconds ago",
  or that it stopped short). In 0.17.5 she told a player "you haven't moved" right after his token
  walked across the room.
- **Players only hear of doors their character can see.** A door behind a wall no longer appears in
  a player's briefing, so Polly can't mention doors the party hasn't found.
- **Moves are no longer narrated ahead of time.** When Polly moves a character, she says they head
  off and lets the line under her answer say where they got to, instead of describing a walk that
  then fails. She also no longer talks about "Foundry" or "map data".

## 0.17.5

- **A good roll can reveal what a creature really is.** When a player makes a check about a creature
  or object their character can see, Polly now tells the adjudicator which token it is. The
  adjudicator then looks it up by its real name (your notes, the rules) and reads its sheet, so a
  strong success on "what is that shelled thing?" can answer the question instead of finding
  nothing. Players still see only what the result earns; the token is checked to be one their
  character perceives, so a hidden creature can never be named this way. The Gamemaster's audit line
  shows the real name.

## 0.17.4

- **Every ruling can be checked.** The Gamemaster-only audit line for a player's check now says what
  the roll was compared with and the result tier ("player 13 against passive Perception 15 (NPC d20
  7): failure"), not only the raw dice, so you can see why a good-looking roll still failed.
- **A character is where its token is.** When a player talks as if their character had moved but
  the token has not, Polly answers from where the token stands and says so, instead of describing a
  position it never reached.

## 0.17.3

- **Private answers only when there is something private.** Polly may answer a player privately
  only when that player has a recent private result (a blind roll's outcome) to draw on; every
  other answer goes to the whole table. In the first session with 0.17.2 she whispered a third of
  her answers, including descriptions everyone should have heard.

## 0.17.2

- **Polly can answer a player privately.** When a player asks about something only they know (what
  they noticed on a blind roll), her answer now goes only to that player and the Gamemasters, and is
  not read aloud. She used to refuse ("that was private, this chat is table-wide"), leaving the
  player stuck.
- **No more Perception loops.** Once a character has checked something, Polly no longer asks for the
  same check on the same thing again unless the situation has changed; she says looking again turns
  up nothing new and moves the scene on. With blind rolls, players kept re-rolling the same look
  for ten minutes.

## 0.17.1

- **A blind roll's outcome stays private.** When a player answers Polly's check with a blind or
  whispered roll (your Blind Skill Rolls or Midi QoL settings decide which), her narrated outcome now
  goes only to that player and the Gamemasters instead of the whole table. A public roll's outcome
  stays public. Noodlr adds no roll-privacy rules of its own; it follows the roll.
- Polly keeps such a private result in mind for that player's next questions, but never restates it
  in a public answer or tells another player what was learned, and the unattended Gamemaster's
  table-wide narration leaves private results out.

## 0.17.0

- **Companion modules can read the Gamemaster's notes about a creature.** A new
  `api.memory.recall(query, {silos, limit})` returns campaign memory texts from the collections a
  companion names (NPC state by default), on Gamemaster clients only. Noodlr Tools for dnd5e uses
  it so each NPC fights and hides in character. It never adds rules text.
- **The unattended Gamemaster no longer answers saving throws, attacks or damage rolls.** dnd5e 6
  records what a roll was in a new place, so since 0.14.0 every player roll woke her as if it were a
  check she had asked for. Only checks (and plain dice rolls) do now; a save, attack or damage roll
  belongs to the trap, spell or automation that asked for it.
- The Memory Lite embedder check moved into the repository (`tools/lite-embed-check`).

## 0.16.1

- **Polly knows when the way is blocked.** For each creature and door near a character, she now
  knows whether a straight walk there is blocked, and by what ("a closed door, 9 squares
  north-west, a straight walk is blocked by a wall"). She used to promise clear routes that
  weren't, and players bumped into walls for minutes.
- **A walk that can't even start says why**, like one that stops partway.
- **No more requests for screenshots or map pings,** and no promises that a Gamemaster will do
  something when none is online.
- **Traps and spells resolve their own saving throws.** With no Gamemaster online, Polly answered
  players' saving throws against a trap as if she had asked for them. She now responds only to
  checks; saves, attacks and damage belong to whatever called for them.
- A player's view of a blocked walk says "a closed door" even when it is locked: you find out a
  door is locked by trying it.

## 0.16.0

Polly knows where things stand.

- **Positions.** With a character selected, Polly's view of the scene now says where everyone is
  from that character: "PT Fighter — party, 3 squares (15 ft) east", which named place each
  stands in, and the doors nearby ("a closed door, 9 squares north-west"). Players used to get
  "the last confirmed spot I have for you".
- **Only what the character perceives.** A player's Polly now knows only the creatures that
  character can perceive (walls, light, senses and hiding, as Foundry judges them), instead of
  everything on the map that wasn't hidden. A name the players' nameplates don't show stays "an
  unidentified creature"; a locked door reads as closed (you find out by trying it); a secret
  door does not exist for them.
- **The GM's co-pilot** gets the same positions and doors for the selected token, with locked and
  secret doors and hidden creatures marked.
- **Check results are remembered.** Each player's last three check results go to Polly with their
  questions (and to the unattended GM with their chat), so "what did my roll show?" is answered
  even when the table has talked since.
- The in-game date reads as words ("19 April, spring") instead of calendar keys.

## 0.15.4

- **A creature that hides mid-fight stays in the fight.** With no Gamemaster online, an NPC that no
  character could perceive used to drop out of the combat at once, so a goblin that hid as a tactic
  ended the fight. Now only a hostile that has stayed unseen without acting for a full round
  leaves; one that acted this round or the last is lurking, and keeps its turns.
- The end of an unattended fight is announced once, not twice.

## 0.15.3

- **A walk that stops says why.** When Polly walks a character somewhere and it stops short, the
  note now names what is in the way: a wall, a closed door, a locked door, or someone or
  something (a creature). A secret door reads as a wall. Players used to retry the same walk over
  and over.

## 0.15.2

- **No more skipped turns when a creature slips away.** When a non-player character hid during its
  own turn and left the fight unseen, the next combatant was skipped. The next combatant now gets
  its turn.

## 0.15.1

- **A fight the last Gamemaster leaves mid-turn carries on.** When Noodlr's hosted bot takes over a
  combat during a non-player character's turn, it now plays (or times out) that turn instead of
  waiting for someone to move initiative.
- Companion modules can ask for short model reasoning on OpenRouter (`reasoning: {effort: "low"}`),
  which keeps an NPC's choice to about two seconds.

## 0.15.0

- **NPC turns can be played by a companion module.** When Noodlr's hosted bot runs a combat with
  no Gamemaster online, it now offers each non-player character's turn to a companion module if
  one is installed (the first is Noodlr Tools for D&D 5e). Without one, or if it declines or takes
  longer than 30 seconds, the turn timer runs the turn as before, so a fight never stalls.
  Companion modules can also use Noodlr's perception test and make model calls through Noodlr's
  provider settings with a model of their own choosing.
- **Polly's replies with no Gamemaster online see what happened after the line she answers.** A
  check result posted a moment after a player spoke used to be missed, so she could ask for the
  same roll again or contradict it.
- **A clearer note when Polly can't walk you somewhere:** she can take your character to a named
  place, a door or someone you can see; anywhere else, move your token yourself.

## 0.14.1

- **One answer per roll.** With no Gamemaster online, a check Polly asked for through Ask the Table
  could be answered twice, once by the check's result and once by her reply to the table, and
  the two could disagree. A roll that answers a requested check is now left to that check.
- **Ask the Table remembers what just happened.** "What did my roll show?" used to get "I don't
  have a result for that, roll again", because each question reached Polly without the table's
  recent chat. She now sees the last few public lines, her own answers and check results
  included.
- **"I walk to the door" works.** Asking Polly to walk your character to a door ("the door", "the
  door to the west", "the far door", "the open door") now goes there instead of answering that no
  place has that name. When two doors are about as near and nothing tells them apart, she asks
  which.
- **Fewer rolls, no premature outcomes.** Polly asks for a check only when the outcome is uncertain
  and failure would matter (what is plainly in view is simply described), and she describes what
  a character finds somewhere only once they are there, not "if you reach it".

## 0.14.0

Found by the first sessions with AI-driven players:

- **With no Gamemaster online, Polly now answers the table.** Before, she reacted only to arrivals,
  places, doors and silence, so players talking in chat got no reply unless they used Ask the
  Table. Now what players say in character, out of character or as an emote, and the checks they
  roll, reach her: she answers what is said to the Gamemaster or done in the world, judges a roll
  she asked for, and stays quiet while the players talk among themselves. Lines that come close
  together are answered at once. Its own switch in the Text Generation window ("Answer the
  table"), on by default, only active when "Let it run the table on its own" is on.
- **Check results read better.** The result of a check is headed by the check ("Wisdom
  (Perception): the outcome") instead of an internal restatement of the question, and it no
  longer tacks on unrelated facts about the scene.
- **Polly no longer quotes roll totals or difficulties** in answers the whole table reads; she
  describes what happens. Players' rolls are often made privately to the Gamemaster.
- **No more "use your earlier roll" followed by a request for a new one.**
- **Players can't put words in other characters' mouths.** A player who wrote lines "as" an absent
  player's character, or claimed what "the module says", had Polly confirming it. What a player
  says about the world or another character is now treated as their claim, not established fact.

## 0.13.4

- **Polly can always tell which creature she just placed.** She sometimes still believed a second
  creature of the same name was on the scene and asked the GM for a token id before moving the one
  she had placed. She now learns the new token's id along with the result of placing it (the GM
  never sees it), so a follow-up order acts on the right token.

## 0.13.3

- **"Move the goblin into the shrine" works when another creature stands in its path.** With the
  D&D 5e system's movement automation set to "full", a creature cannot walk through the space of
  one on the other side, so the move silently did nothing and Polly reported a failure. The GM's
  order now stands: when the system refuses the walk outright, the token is placed there directly,
  and the action says so ("the way was blocked"). Players' characters still obey the system's
  movement rules.

## 0.13.2

More fixes from the automated playtest:

- **Undoing a token move works when walls stand in the way.** Undo put the token back by walking
  it, so a creature moved through a wall stopped at the wall on its way back. Undo now puts it back
  directly, as Foundry's own Ctrl+Z does.
- **Moving a token to where it already stands says so.** The ledger used to say "Moved" (with
  nothing to undo); it now says the token was already there.
- **Polly stops asking "which one?" when there is only one.** After placing a creature she would
  sometimes refuse to move it, insisting another of the same name was on the scene. Her list of
  names now tells her that a name without a count is the only one of its kind.
- "Placed … next to PT Fighter" rather than "at PT Fighter" when a creature is placed beside
  someone.

## 0.13.1

Fixes found by the first automated playtest:

- **"Open the door nearest the Goblin Boss" works when the door is not right beside him.** Doors
  and lights were looked for only within three squares of the named place. Now, when nothing is
  that close, the scene's nearest one is used, but only when it is clearly the nearest; when two
  are about as near, Polly asks which.
- **Polly no longer announces an action as done before it happens.** She describes what she is
  attempting; whether it worked follows.
- **Players can take an item from a creature whose name they cannot see.** "I take the lantern from
  the goblin" failed when the goblin's nameplate was hidden from players; Noodlr now looks at what
  is within the character's reach instead.

## 0.13.0

**Ready for automated playtests.** `game.modules.get("noodlr").api.testing` gives a script the same
paths a person uses: `copilot(text)` gives the GM co-pilot an order and returns Polly's reply and the
actions she took (Gamemasters only, in its own conversation, separate from the chat panel's);
`ask(text)` asks the Table and returns the answer once it appears in chat; `undo(ledgerUuid)`
undoes an action as the ledger's button does (Gamemasters only). Nothing new is reachable from a
player's browser that its own panel could not already do. Used by the private noodlr-playtest
runner; nothing changes at the table.

## 0.12.1

**Creatures see the way Foundry says they see.** 0.12.0 judged "a hostile creature spots a
character" with a bare wall test that ignored darkness, so creatures started fights against
characters they could not have seen. Noodlr now asks Foundry's own perception, from the creature's
point of view, the same check Foundry makes for what a player can see: walls, levels, light and
darkness, sight range, senses (with Vision 5e, darkvision and the rest), and stealth (with
Stealthy, a hidden character is found only by a creature whose perception beats it).

- **A creature whose token has no vision sees only what is lit.** In a dark dungeon, unlit
  characters are safe from it. Turn on vision for a creature's token (dnd5e then gives it its
  senses, such as a goblin's darkvision) and it sees accordingly.
- **Only creatures in the fight join it:** those that see a character or are seen by one. A
  hidden, unaware goblin nearby stays out.
- **An unattended fight can always end.** A hostile creature no character can perceive leaves the
  fight and stays where it is, still hidden; the fight ends once no undefeated hostile remains.

## 0.12.0

**Combat starts the way it would at a table** (Text Generation settings, "How combat starts").

- **A hostile creature that spots a character starts the fight.** It needs line of sight through
  walls, the character within its sight range, and the character not hiding or invisible. The
  hostiles within 60 feet and every character on the scene join; the creatures roll initiative,
  players roll their own. A character who spots an *unaware* hostile starts nothing: attack it,
  or sneak past. A fight that has ended does not restart just because everyone is still in view.
- **Attacking starts a fight too** (needs Midi QoL). Any attack on a hostile creature outside
  combat is an ambush. A deliberate single-target attack on a friendly or neutral creature turns
  it hostile, and it fights back; area effects that catch it by accident never do.
- **With no Gamemaster online** (noodlr-host), a hostile creature's turn passes after 6 seconds
  and the fight ends once every hostile creature in it is defeated. Real creature tactics come
  later. With a Gamemaster online, you run the fight.

Each is a toggle, nothing starts while the game is paused, and every started combat can be
undone from the action ledger.

## 0.11.1

**A quiet bot says why.** When the bot is minding the table but ignores something because a switch is
off (the master switch, that moment's own toggle) or a combat is running, it now notes it in its log,
at most once an hour per kind of moment. With noodlr-host 0.3.1 those notes appear in
`journalctl -u noodlr-gm`.

## 0.11.0

**The bot can run the table on its own while you are away.** With noodlr-host minding the table
and the new switch on (Text Generation settings, "When no Gamemaster is online", off by default
because every reaction is a paid model call), it narrates as the Gamemaster would when:

- **a player joins**: a welcome and a short reminder of where things stand for their character;
- **a character walks into a place you prepared**: add the new **"Noodlr: describe on entry"**
  behaviour to a region and write a note about the place; the bot narrates what the character
  notices, revealing only what they would;
- **a player opens a door**: what the opening reveals, kept to atmosphere unless something is known;
- **the table goes quiet**: one gentle prompt after a set number of minutes.

It reads only what players may know, may only speak as a character, whisper, show a journal or
picture, or switch a light (all recorded and undoable), stays out of combat, and is capped at 60
model calls an hour by default. Each moment has its own toggle.

**Maps are handouts.** The Map generator's "Create scene" button and the disabled "Upscale to 4x"
option are gone: generated maps are pictures for players, and turning maps into walkable scenes
is left to the dedicated tools that already do it well.

## 0.10.0

**Noodlr can mind the table while you are away.** With [noodlr-host](https://github.com/gobsmacked1/noodlr-host)
running on your server, an always-on GM client stays connected, so Ask the Table, teleporting between
scenes and modules that need a GM keep working when you are offline. Noodlr now recognises that
client as the bot. It takes charge only while no Gamemaster or Assistant is online, and then:

- unpauses the world while a player is connected,
- pauses it again when the last player leaves,
- says so in chat when it takes over and when a Gamemaster comes back.

Each is a toggle in Text Generation settings, under "When no Gamemaster is online". When you are
online, the bot does none of this. Without noodlr-host nothing changes.

## 0.9.9

**Your typed narration is now read aloud.** Foundry 14 files whatever a GM types without a token
as an out-of-character message, so "Read the Gamemaster's narration aloud" never spoke it. It does
now. Typing `/ooc` still marks a line as table talk, which stays silent.

**No more "You cannot chat in-character without an identified speaker".** With the chat set to *In
Character* and no token selected, Foundry refused anything you typed. With narration reading on,
Noodlr now posts that line as your narration and speaks it in the narrator's voice instead.

**Your selected character is the one speaking.** When you talk to Noodlr — Ask the Table, the GM's
co-pilot, or "What does my character know?" — whichever token you have selected is who's asking.
With nothing selected, you are speaking as yourself, above the table. Before, a player with two
characters could ask as one and have Noodlr answer (and ask for rolls from) the other, and a GM
with nothing selected was treated as whatever token came first on the scene. Questions in the chat
log now read "Lily Nightshade (Bianca): …". Players' actions ("open the door") use the selected
character too, and with several characters and none selected Noodlr asks which one.

## 0.9.8

**Two voices, clearly separated.** Audio Generation's speech settings are now three sections:
**Speech** (on/off, provider, who hears it, in-character reading, players' voices, creature voices),
**Polly Histor's voice** (her own speech model, voice, narration style and Test) and the
**Gamemaster narrator voice** (its model, voice, its own narration style, Test, and both read-aloud
switches). The narrator now reads your co-pilot's replies as well as your typed narration; Polly
speaks the players' Ask the Table answers and anything automation says. A character always speaks in
the most specific voice it has: its own (a goblin boss), else its creature type's (the rest of the
horde) — with no narrator styling — and only a character with no voice at all falls back to Polly.
Macros can speak as a character too: `game.modules.get("noodlr").api.speak(text, actor)`. New default styles: Polly after Loki, the
narrator after Crom — a world still using the old default style gets the new one; a style you
edited is left alone.

**Pitch is gone.** Almost no speech service accepts a pitch setting, so it silently did nothing. Every
pitch field — Gamemaster, Polly, creatures, characters — has been removed.

**Choosing models and voices is easier.** Every Fetch button is now **Browse…**: a list of everything
available, whatever is already in the field, with its own search box — and beside each OpenRouter
model, its list price (per million tokens, or per second for video), so a pricey choice isn't a
surprise on the bill.

**Token art from the portrait.** In the Token editor, "Start from the current picture" can now start
from the character's portrait (the default) or from the current token art.

## 0.9.7

**Every speech model in the list now works.** Some voice models — Google's Gemini voices and
HeyGen's among them — can't produce MP3, and choosing one failed with "mp3 is not supported by this
provider". Noodlr now asks each model for a format it offers that every browser plays (MP3, or WAV
for the Gemini voices), and the speech model lists show only models that can do one of the two.

**Test Polly's voice before saving.** The Test button now sits under Polly Histor's voice and plays
whatever provider, model and voice you've typed — no Save needed.

**The Gamemaster narrator has its own section** in Audio Generation, separate from Polly's voice.

## 0.9.6

**A narrator voice of your own.** Audio Generation now separates **Polly Histor's voice** (her replies,
the players' Ask the Table answers, and characters without a voice) from a new **Gamemaster narrator
voice** — speech model, voice and pitch, with Fetch and Test. Turn on **Read the Gamemaster's
narration aloud** and whatever you type in chat with no token selected is spoken to the table in
that disembodied voice. Out-of-character (`/ooc`) lines, emotes, whispers, rolls and other modules'
chat cards stay silent. Off by default.

**Polyglot respected.** If you use Polyglot, a line spoken in a language other than the common
tongue is no longer read aloud — doing so would reveal it to players whose characters can't
understand it.

## 0.9.5

**Tokens with real transparent backgrounds.** Generated tokens used to come out on white, grey, or a
painted checkerboard, because most image models can't make transparent pixels. The Token model list
in Image Generation now shows only the models that can (OpenAI's gpt-image, Seedream, MAI-Image and
Riverflow among them, and any added later), and Noodlr asks them for a transparent background, so
the scene's floor shows around the creature. If your Token model can't, the Token editor and Image
Generation say so. Your saved token prompts are unchanged.

## 0.9.4

**Characters speak their in-character chat aloud.** Turn on **Read in-character chat aloud** in
Audio Generation and every line posted in character — typed with a token selected, or with `/ic` —
is spoken in that character's voice: its own from the Voice editor, else its creature type's, else
the default. Emotes, out-of-character chat, whispers and rolls stay silent, and long speeches are cut
to about 400 characters. The GM's client does the speaking, so a GM needs to be online. Off by
default, since every line is a paid speech call.

## 0.9.3

**Character art that matches the sheet.** The Portrait and Token editors have two new options, both
on by default:

- **Use the character sheet** — Noodlr reads the sheet's descriptive fields (appearance, traits,
  biography and the like) and the inventory, so the picture shows how the character is described,
  the armour or clothing they wear and one or two weapons in hand. Your chat model writes the
  picture description from them; secret sections stay out. Works with any game system's sheet.
- **Start from the current picture** — the existing portrait or token is sent to the image model as
  a starting point, to keep the likeness while changing what you describe.

With both off, only what you type (plus the generator's style prompts) is used. After each preview,
the window says what went into it.

The Portrait and Token model lists in Image Generation now show only models that accept a starting
picture, and the Scene Art and Map lists now show the models the image service actually offers.

## 0.9.2

**Character art and voices, per token.** The Noodlr toolbar's **Portrait** and **Token** buttons now
open editors, joined by a new **Voice** editor. Pick a token on the active scene from the
thumbnails (alphabetical; the token is pinged on the map so you know which goblin is which),
preview a new portrait or token art, or choose a speech model, voice and pitch and test it, then
**Save**. **Undo** restores any of the last five saves for that token.

- As GM, a change applies to that one token, so five identical goblins can each look and sound
  different. Players' changes also update their character in the sidebar, so future placements
  match. A checkbox flips either default. (A linked token, such as a player character, shares its
  portrait and voice with its actor.)
- A character's own voice is what the co-pilot's *say* action speaks in, ahead of its creature-type
  voice.
- Players see these editors only when you allow it: each image generator's existing "Allow players"
  setting for Portrait and Token, and a new "Allow players to choose their characters' voices" in
  Audio Generation. Players can change only characters they own; their art is generated and saved
  through the GM's client, so a GM has to be online.
- To make art for any subject without saving it onto a character, use the chat commands
  "Generate Portrait: …" and "Generate Token: …" as before.

**Lorebook:** removed an unused, never-wired "vector" option from lorebook entries. Nothing changes
in how entries work.

## 0.9.1

**Images come out the shape you picked.** Almost no image model on OpenRouter accepts a size in
pixels, and the ones that take shapes could reject pixels outright. Noodlr now sends the model's
nearest shape (aspect ratio) and resolution instead, so a wide scene stays wide and a portrait stays
tall. Custom image servers still get exact pixels.

**Video length and shape fit the model.** Each video model accepts only certain lengths and shapes
(the default, Veo 3.1 Fast, does 4, 6 or 8 seconds in 16:9 or 9:16). Noodlr now uses the nearest
one the model offers and tells you when it had to; the Image Generation window shows what your
video model accepts.

**Music works with more models.** Models that only stream raw audio (OpenAI's audio models) are now
asked for the right format and their output is saved as a playable WAV file.

**Players' bot leaks closed.** The players' scene briefing no longer names GM-only regions, the
scene's GM-facing title, or the music playing; player actions and their manifest no longer know
GM-placed map notes or creatures whose nameplate is hidden from players.

**Two GMs on in-browser memory no longer overwrite each other**, and in-browser memory and the
noodlr-memory service (1.3.7) both use wider content fingerprints, so very large memory collections
no longer risk silently dropping a passage. Existing memory keeps working; nothing to re-ingest.

**Under the hood:** clearer error lines in the console log, updated build tools, and releases now
refuse to package unless every test passes.

## 0.9.0

**Noodlr has hands.** Tell the co-pilot to make something happen and it happens: move or teleport a
token, place one from an actor or remove it, open / close / lock a door, switch a light, give or take
an item, apply or clear a status, show a journal or a picture, pull players to a scene, whisper a
player. Every action appears under the reply with an **Undo** button and is recorded in a GM-only
**Noodlr Ledger** journal; the new **Action ledger** window (chat panel header) lists them all.
Retry or Reject on a turn undoes what that turn did. Actions never roll dice or decide outcomes. If a
name is ambiguous ("which guard?"), the co-pilot asks. Switch it off in Text Generation.

**Name your world.** Regions, Map Notes and Drawings with text on the scene are the places both bots
know by name — "move the ogre to the Gatehouse" works when a region or note is called Gatehouse.

**Players can act through Ask the Table.** "I open the door", "I walk to the well", "I take the key
from the chest", "I read the letter": their own character, an unlocked door within reach, an item
within reach (never from another player), a journal they may read. Noodlr checks all of it before
anything happens and adds the outcome under the answer. Moving and picking things up wait until
combat is over. Players can never reach a GM action. Switch it off in Text Generation.

**NPCs speak in their own voices.** The co-pilot can have a character *say* a line: it is posted in
chat as that character and, with speech on, read aloud in the voice you assigned its creature type.

**Handouts.** The co-pilot can write a letter, notice or wanted poster as a journal entry — with a
generated picture if you like — and show it to everyone or to particular players.

**What does my character know?** A new button on the players' panel whispers the player a summary of
everything the campaign memory holds about their character — quests, people, places, lore. It reads
only what players are allowed to see.

**Generated maps become scenes.** Map cards now carry a **Create scene** button (GM): say how many
squares wide the map is and Noodlr makes a gridded scene from it.

**Ambient director (off by default).** When you activate a scene, Noodlr can pick the best-fitting
track from your own playlists — or, if nothing fits and music generation is on, generate a looping
one. Scenes with their own playlist are left alone. Turn it on in Audio Generation; Undo is in the
Action ledger.

**New prompt fields.** Video now has its own style, negative and prompt-expansion fields instead of
borrowing Scene Art's. Music has a style prefix. Speech has a narration-style instruction, sent only
to voice models that accept one (Gemini, Fish Audio and Qwen TTS among them; not the default
MAI-Voice-2).

## 0.8.5

**In-browser memory works again in a fresh browser.** The default memory backend (the one that runs
in your browser with no server) could fail with "this.tokenizer is not a function" in any browser
that had never loaded the memory model before — a new machine, a new profile, or a cleared cache.
Browsers that had loaded it once kept working from their cache, which is why it could go unnoticed.
Fixed, and verified in a clean browser.

**Dependencies refreshed.** The embedding library that powers in-browser memory is updated, and the
known vulnerabilities in Noodlr's dependencies go from 15 to 1 (that one is in a development tool
that never runs in Foundry). Memory stored before this update is unaffected.

## 0.8.4

A review-and-repair release: a full code review of Noodlr and noodlr-memory, checked against
**Foundry 14.371** and **D&D 5e 6.1.2**. Noodlr now requires Foundry 14.

**Players can no longer act as someone else.** Messages players' browsers send to the GM are now
identified by Foundry's own record of who sent them, not by what the message claims. A player can
no longer post an "Ask the Table" question as another player, delete other people's chat messages
through a media card's Reject button, plant fake answers in other players' panels, or slip text into
the GM's memory through a crafted chat card. The players' adjudicator can no longer write to GM-only
memory, and only a real d20 roll answers a pending check.

**Fixed:**
- Speech works out of the box: with no voice set, Noodlr uses the model's own first voice instead of
  sending an empty one (which the provider rejected). The voice list no longer offers OpenAI's voice
  names for models that don't accept them, a failed read-aloud says so, and Stop no longer jams the
  speech queue.
- Pressing Stop (or Clear, or closing the panel) mid-reply no longer treats the partial reply as
  finished: it isn't mirrored to players, read aloud, rolled, or remembered. A provider error in the
  middle of a reply now shows as an error instead of a silently cut-off answer.
- Retry on a hidden (GM-only) image, track or video keeps it hidden.
- Creature Voices saves your assignments (it was saving an empty table).
- Editing a memory record keeps its metadata (including a retraction); a failed edit or retraction
  restores the original instead of losing it. Bot FORGET/UPDATE only touch a record that actually
  matches, never "whatever ranked first".
- Compendium ingest now reads the description of group, encounter and faction actors, renown items,
  and class journal pages, and keeps words and table cells apart ("Actions Bite", not
  "ActionsBite"). **To benefit, purge the silo and re-ingest** — the cleaned text is new text.
- The players' scene briefing describes the scene the asking player is viewing (not the one the GM
  is prepping), and never names a creature whose nameplate is hidden from players.
- The GM's combat block uses effective max HP (temporary max included), lists each condition once,
  and marks hidden combatants so they are not named in narration.
- Whisper capture into memory skips whispers only GMs could see, and blind rolls.
- Video generation survives a brief network or rate-limit hiccup while the clip renders.

**New default prompts.** Every prompt field now ships with real text: each image generator has its
own style, negative and expansion prompt, and the author's note and post-history slots have neutral
starting points. Fields still holding the old `TBD_IGNORE_ME_FOR_NOW` placeholder are filled in
automatically; anything you wrote is left alone. To pick up the new portrait, token and map
expansion prompts in an existing world, press **Reset** on those fields.

**Removed:** the developer-only compendium export (and its "Developer tools" setting); it fed an
offline tool that no longer exists.

**If you run noodlr-memory, update it to 1.3.5** — it stops sending its own embedding key to a
request-supplied address, ranks relevance above recency/importance, keeps short memories it used to
drop, and can no longer be hung by bad chunking options.

## 0.8.3

**Checked against D&D 5e 6.0.6.** Nothing Noodlr reads changed between dnd5e 6.0.5 and 6.0.6, so no
behaviour changes in this release. If you use Midi QoL / DAE 14.6.x: their latest releases
(14.6.2 / 14.6.1) require dnd5e **6.0.6**, so update the game system to 6.0.6 *first*, then update
Midi and DAE — updating them first gets them disabled by Foundry again.

## 0.8.2

No behaviour changes. A note for D&D 5e 6.x tables that use Midi QoL: if Midi refuses to stay
enabled, that is Foundry turning off a module that does not declare your dnd5e version, not
Noodlr. Midi QoL and DAE ship their dnd5e 6 line as **14.6.x**, installed from the `dnd6` manifests
(`https://gitlab.com/tposney/dae/raw/dnd6/package/module.json`, then
`https://gitlab.com/tposney/midi-qol/raw/dnd6/package/module.json`); the default manifests stay on
14.0.x, which is for dnd5e 5.x. Noodlr requires neither and works with or without them.

## 0.8.1

**Checked against D&D 5e 6.0.5.** Nothing Noodlr reads changed between dnd5e 6.0.3 and 6.0.5, so no
behaviour changes in this release. Going forward Noodlr supports only the latest official dnd5e
release; update your game system alongside Noodlr.

The README now describes where Noodlr is heading: a fixed set of reviewed, undoable actions ("verbs")
the GM bot can take on the world — move a token, open a door, hand over an item — arriving in the
next releases.

## 0.8.0

**Noodlr no longer integrates with a rules module.** The companion project (Noodlr Hooks 5.5e) has been
discontinued, so everything in Noodlr that existed only to talk to it has been removed: the detected
rules-module entries in the game rules system picker, Behavioral automation, NPC banter, the world rules
compiler (and its model and concurrency settings), the Ready-trigger reader, and the three prompt fields
that drove them. The `hooksModules()` and `capabilityModel()` console calls are gone too.

What this means at the table: Noodlr is an AI game master and media generator. It narrates, remembers,
answers rules questions from the books you ingested, generates art, voice, music and video, and reads the
live Foundry state (combat tracker, scene, time) into every prompt. It does not roll attacks, apply
damage, enforce conditions or play monsters — use your game system's own automation modules for that,
whichever of them support your system version. Noodlr requires none of them and conflicts with none.

Nothing else changed. If your game rules system setting was pointed at a detected rules module, it now
reads as the default (Dungeons & Dragons Fifth Edition (2024)); pick a different system from the list if
that is not what you play. Settings the removed features stored in your world are ignored and harmless.

## 0.7.9

**A Ready trigger written in a player's own words now maps their verbs onto the closed list of
things the table can actually watch.** "Flees", "approaches", "I hear shouting" and "hostile"
are translated into the names the rules module already understands, instead of being dropped
silently and leaving the player with the ordinary picker. Whether the sentence needs a later
judgement (meaning — fleeing, threatening, anything heard) or can be watched for free
(measurement — a side, a distance, a condition) is decided in the half of the instructions that
is built at request time, so it applies even if this world saved an older Ready-reader prompt.

**When something happens and the reader is asked "is this the moment?", it judges the player's
sentence, not its own earlier reading of it.** A creature that walked five feet has not fled. If
the event is too thin to tell, it prefers offering the trigger (the player can decline) over a
confident no that silently spends the Action.

**Worlds that already saved the Ready-trigger prompt keep that saved text until you press Reset
on it.** The translations, the meaning-versus-measurement test, and the "this is a filter, not
the thing to judge" wording still apply on the next Ready without Reset. Reset applies the rest
of the new wording (prefer the mistake the player can still decline; the summary names what they
are waiting for, never what they will do).

This does not change memory ingest or the ability compiler.

## 0.7.8

**The ability compiler is told how the books name creatures, and what the game already rolls.** When
it reads a creature's written abilities, "the caster", "the wielder", "you" and the creature's own
name now compile as that creature — they are no longer a reason to hand the rule to you. A printed
attack, save or damage line that already fires when the ability is used is left alone, so the same
damage does not land twice. A sentence about when a creature dies is treated as a limit on the
ordinary death rule, not as an instruction to apply it.

**Worlds that already saved the compile prompt keep that saved text until you press Reset on it.**
The new translations and the "already rolled" rule still apply on the next compile without Reset:
those live in the half of the instructions that is built at request time. Reset applies the rest of
the new wording (prefer an understood-but-not-yet-run kind over rewriting it; a limiting clause is
not an instruction).

## 0.7.7

**Reading a creature's written abilities no longer uses the chatbot's model.** There is a field at
the bottom of Text Generation — "Model used to compile world rules" — with its own default
(`google/gemini-3.7-flash`). Leave the chatbot at the top set to whatever you want telling the
story; a cheap, fast model is the right choice for compiling, and the two are no longer the same
setting. Clearing the compile field puts the default back rather than falling through to the
chatbot.

## 0.7.6

**Roughly one ability in eleven was costing two AI requests instead of one, and the second one was
buying back a field Noodlr's own instructions had told the model to leave out.** Watching a full-world
compile in the browser console for the first time turned up 96 abilities out of 1,069 needing a second
attempt — and 99 of the 114 problems between them were the same missing field on rules that hand a
decision to you. The instructions called that field optional; the checker rejected every rule without
it. Both halves are corrected, so those abilities now compile on the first request.

Two smaller mismatches went with it: the instructions described the shape of a single rule without ever
describing the object the rules sit in, and they gave one example of the engine/narration/GM choice
rather than listing all three. Three further rules that had never been stated at all — a use limit has
to be a positive number, a spoken line is always narration, and a GM rule's note has to say what the
human is deciding — are now spelled out where the model reads them.

**The reason none of this had been noticed is that a retry that works looks like a success.** The log
line said "compiled 120/120" and was telling the truth; the surcharge showed up only as a scroll of
debug lines nobody was adding up. Every compile batch now reports how many abilities needed a second
request and why, on the same line as the result.

## 0.7.5

**Generated art, music, video and RAG Lite memory are now kept inside the world that made them.** The
output folder used to sit beside Foundry's `worlds` directory rather than inside any one of them, so every
world on one server shared it. For pictures that only meant filename collisions; for **RAG Lite it meant
two campaigns shared one memory index**, and each retrieved the other's GM-only lore with no sign that
anything was wrong. New default: `worlds/<your world>/assets/noodlr-out`.

**Existing files are not moved, and every path already written into a chat card or onto a token still
works.** A world that had never changed the folder setting is simply pointed at its own from now on; a
folder you chose yourself is left exactly as it is. **Nothing is inherited from the old shared location,
deliberately** — a RAG Lite silo that lived there is not read, so if you had ingested lore into RAG Lite
and want it in this world, copy `Data/assets/noodlr-out/memory` into
`Data/worlds/<your world>/assets/noodlr-out/memory`, or ingest it again.

## 0.7.4

**Noodlr now tells you when your AI account has hit a spending limit, instead of quietly reading
nothing.** Retrying the 62 abilities from 0.7.3 revealed a third kind of refusal that release had not
allowed for: an API key can carry its own monthly spend guardrail, separate from your credit balance,
and when it trips the provider turns away every request in milliseconds. Noodlr was patiently waiting
and asking again — four times per ability — for a limit that cannot pass without you raising it.

A refusal is now read as one of three things, because each wants a different response: your prompt was
flagged (permanent for that wording — write the ability by hand on the Capabilities sheet), your
account is over a limit (nothing will work until you raise it), or the gateway was simply busy (wait
and ask again). The first two now raise a notice that stays on screen and names the remedy — one per
run, not one per ability — because reading a world's abilities happens quietly during a scene load, and
a line in the console is not something anyone is watching.

## 0.7.3

**A refused ability now says why it was refused, and is asked again.** Reading a whole world's abilities
ended with 62 of them failing, and the console said only "Error" — the provider's own explanation was
being thrown away before it was printed. It is printed now, in full, including the HTTP status.

**And that particular refusal is no longer treated as final.** A "403" from OpenRouter means two
opposite things: your prompt was flagged, which will not change however many times you ask; or the
gateway turned the request away at the door, which passes on its own like any other busy signal. Noodlr
now reads the reply to tell them apart, waits, and asks again for the second kind — the same patience it
has always shown a rate limit, including standing every other request down while it waits so a batch
does not stampede. A flagged wording is still left alone after one try.

## 0.7.2

**The ability compiler is told what Foundry already does.** When it reads a creature's abilities off its
sheet, it now knows that the game itself rolls the attack, the damage printed on the ability, and the
saving throw — so it describes only what nothing else handles. Before this it would faithfully write down
a spell's own damage line as though it were an extra effect, and a rules module acting on that would deal
the damage twice.

**Three smaller corrections in the same prompt**, all found by reading a real compiled cache rather than
by guessing: the closing instructions now show a worked example of the shape being asked for, which is
the difference between a nine-in-ten and a ten-in-ten hit rate on one particular field; the list of
creatures a rule can refer to ("itself", "its target", "whoever attacked it") is spelled out and checked
rather than left to invention; and a condition a rule wants to apply is checked against the conditions
your world actually has, so "sheathed in booming energy" is repaired rather than stored.

Nothing here changes how Noodlr plays. It changes what the compiler produces the next time a scene is
read, and the companion rules module refuses the doubled damage whether or not this update is installed.

## 0.7.1

**Memory no longer learns the notes a game system's authors wrote about Foundry.** D&D 5e's own
compendia carry 793 short asides addressed to whoever runs the table, describing what the software
cannot do and what you therefore have to do by hand — "the Exhaustion levels must be applied
manually", "you can enable the effect in the Effects tab", "you can select the damage type in the
dialog box". They are correctly marked as hidden from players, and until now they were ingested along
with everything else.

That matters because a retrieved chunk does not arrive with a label saying where it came from. Sitting
under the "retrieved campaign memory" heading, an instruction about our software reads with exactly the
authority of the rulebook paragraph next to it, so the failure looks like this: you ask a rules question
and get told your GM applies something by hand. It is advice about Foundry, delivered as advice about
the game. These are now dropped on the way in.

**What is emphatically NOT dropped is your own hidden material.** A secret section is also how you mark
your own campaign secrets — the villain's real name, what is really behind the door, the faction's
actual plan — and those are the single most valuable thing you ingest. So being hidden is not the test.
Talking about Foundry is the test. Your secrets are indexed exactly as before, and so are the 55 places
where the system itself hides a genuine rule that happens to be a surprise: a curse, a disease's
progression, Sneak Attack's "once per turn".

**If you have already ingested a game system's compendia, a re-ingest is worth doing** — and if you did
it before 0.6.1 it is worth doing regardless, because that release fixed two much larger omissions
(roll tables arriving as nothing but their titles, and a creature's traits and actions being cut off).
Purge the silo first rather than ingesting over the top: re-ingesting alone leaves the old chunks in
place beside the new ones.

## 0.7.0

**Noodlr can now read a held action's trigger, written by a player in their own words.** This is the
other half of a feature in the rules module: the Ready action lets somebody hold their turn for something
specific to happen, and it is the one rule in the book whose trigger is authored at the table in free
text. "If a goblin I can see approaches an ally, I shoot it." "If I hear the sound of weapons being drawn
behind that door, I hide." Every module that has attempted this offered a dropdown of six conditions,
which is why nobody used it — the interesting readied actions are exactly the ones the dropdown does not
contain.

So the sentence is read once, at the moment it is written, and turned into something the rules module can
watch the round for. After that most of the work is free: the rules module notices movement, damage, a
cast, an attack, a condition and the rest by itself, and only the questions that genuinely turn on meaning
rather than measurement — is *that* what fleeing looks like, was *that* the shouting I meant — come back
here, one narrow question at a time. Which is also the point of the escape hatch: "if I hear shouting
ahead" has no mechanical signal at all, and the only thing at the table that knows it happened is whoever
described it, so a GM's own narration is something a readied action can wait for.

Same boundary as reading a creature's abilities, stated the other way round: **this reads intention, never
consequence.** It never decides what the readied action does, whether it hits, or what it costs. And it is
routed to your client rather than answered on the player's, so a player pressing Ready never spends the
world's credit from their own browser.

New switch in Text Generation, **Read a held action's trigger, written in words**, on by default and inert
until a rules module asks. Its own editable prompt sits beside it. Switch it off and the rules module
offers a list of common triggers instead, which still works — it just cannot read anything you invent. The
model is shared with ability reading, deliberately: both jobs are reading a sentence and answering to a
strict format, which is a different choice from the model you want telling the story.

## 0.6.7

**The embedding model that ships by default has changed, and it turned out to be the whole cause of the
rate-limit trouble in 0.6.2 through 0.6.6.** Four releases went into surviving an embedding provider
that kept refusing requests: waiting properly, showing you a countdown, resuming where a pack left off,
and not embedding the same text twice. All of that is worth having and all of it stays. None of it was
the fix. The fix was one line of configuration.

- **New default: `qwen/qwen3-embedding-8b`, replacing `perplexity/pplx-embed-v1-4b`.** OpenRouter serves
  the new one from three providers and the old one from exactly one. With one provider there is nothing
  to route around when that provider is busy — and it gets busy because of everyone's traffic, not
  yours — so refusals arrived no matter how gently we asked. With three, the same moment passes
  unnoticed. Switching models ended the errors immediately, with nothing else changed.
- **Existing worlds keep the model they already have.** This is a default, and any world that has
  configured memory already has a value saved, so nothing changes underneath you. It applies to new
  worlds and to anyone who never opened the setting.
- **If you change the model yourself, reset your silos and ingest again.** Different models produce
  vectors of different sizes, and a silo's size is fixed when it is first written, so old memories
  become unreadable rather than merely stale. The advice shown when a provider refuses now says this,
  because escaping rate limits by changing the model and then finding every search empty is a worse
  problem than the one you started with.
- **When a provider does refuse, the advice now leads with the model** instead of listing it last. If
  you run noodlr-memory, `node scripts/probe-rate.mjs routing <slug>` tells you how many providers
  serve a model before you commit to it, and needs no API key.

## 0.6.6

**Built-in Memory (RAG Lite) now diagnoses its own failures, and can no longer be handed advice meant
for the separate memory service.** Everything in 0.6.5 was about a provider refusing to embed, which
is a thing that can only happen on the noodlr-memory backend — Lite embeds inside your browser using
files shipped in the module, with no account, no key and nothing to be rate-limited by. That left two
loose ends worth tying off before somebody hit them.

- **Lite will never again tell you to raise a batch size or change an embedding model.** Those are
  settings of a service you are not running, and a failure that mentioned a rate limit for any
  unrelated reason could previously produce that advice. Wrong instructions cost more than no
  instructions.
- **"Test in-browser embedder" now tells you what to do about a failure.** The one cause it exists to
  catch is an incomplete install: Lite deliberately never downloads anything, so a missing file is
  simply not found, and the raw error is a page of loader internals. It now says plainly that this is
  an install problem rather than a setting, and that reinstalling from the manifest URL fixes it. If
  you have ever unpacked Noodlr into your modules folder by hand, this is the message you would have
  wanted.
- **A silo that cannot be saved says why.** Lite writes one file per silo into your Foundry data
  folder, so an account without file-upload permission can build memories and then fail to store them.
  That now names the permission instead of the function that threw.

No changes to how either backend works, and nothing to reconfigure.

## 0.6.5

**A provider refusing to embed no longer looks like your memory service being broken, and the waits
that were making it worse are gone.** Reported from a live server: the Diagnostics self-test — a
single sentence, one request — failed on a rate limit, and the service then paced itself slower and
slower for a problem that was never about its speed.

- **The self-test and the ingest queue now name what happened.** "Your memory service is fine — the
  embedding provider refused the request" is a different instruction from "memory is broken": one says
  wait a moment and press it again, the other says go and debug. It also lists the levers, all of
  which are on the service (a bigger batch size, a different embedding model, or embedding in-process
  with no provider at all).
- **The 20-second wait after a refusal is now one second, doubling from there.** It was sized for a
  per-minute quota. What was actually happening was momentary — an OpenRouter log shows a request
  succeeding and another refused a second later — so parking for twenty seconds spent the whole
  patience budget arriving at a failure the provider had already stopped issuing.

Pair this with **noodlr-memory 1.3.3**, where the same correction lands on the service and is now
backed by measurement rather than by a reading of the logs. Its new `scripts/probe-rate.mjs` asks your
own provider directly what it will tolerate. Run twice on the reference server it gave two different
answers — a refusal clearing after 250 milliseconds one time and 500 the next — which is the useful
finding: how long a refusal lasts is that provider's momentary busyness, not a number to be matched.
Both runs agreed on the part that matters, though. The refusal arrived within the first one or two
requests of a freshly started service, and nothing your own speed could trip behaves like that. So the
service has stopped slowing itself down after a refusal, waits half a second and doubles from there,
and — the part you will actually notice — **no longer logs a warning about a refusal it recovered
from.** Those lines are routine for an embedding model served by a single provider; the ingest was
working the whole time. It still tells you plainly, once, when a refusal is genuinely persistent,
including how many providers can serve your model, because where the answer is one OpenRouter has
nothing to fail over to and no amount of slowing down will help.

## 0.6.4

**Ingesting the same compendium twice is now nearly free, and a queued ingest survives a page
reload.** Two halves of the same complaint: the honest answer to "my provider is rate-limiting me" is
usually that we were asking it to do work it had already done.

- **Nothing is embedded twice.** Before a chunk is sent anywhere, it is checked against what the silo
  already holds and against the rest of the same request. Adding one book to a shelf you have already
  ingested now costs one book. The queue says so - "42 already stored (not re-embedded)" - because a
  pack that reports nothing inserted is finished, not broken.
- **A queued ingest resumes by itself after a reload.** Tick a dozen packs, hit ingest, close the
  window and go play; if you reload mid-run, the remaining packs pick up from the last batch that was
  actually stored. Nothing is re-embedded and nothing is skipped. Only the primary GM resumes, so a
  second GM logging in does not start a duplicate run.

With **noodlr-memory 1.3.0** the skip happens on the service, so it also covers a silo populated from
somewhere else; on an older service the module still does its own within-run deduplication. Built-in
memory (RAG Lite) does the same check in your browser, where an embedding costs you seconds rather
than credits.

Also: the service's default batch size is now 64 (a quarter of the requests for identical work), and
it no longer sends duplicate "hedge" requests for bulk batches - that trick shortens the wait on a
single interactive query and was doubling the request count on a corpus load.

## 0.6.3

**A slow ingest now says it is slow.** Follow-up to 0.6.2, from a real run: a pack that was working
perfectly well looked hung, because the progress bar only moved once a batch finished and a batch
being held up by a rate limit could take minutes. The running job now ticks the seconds it has been
waiting on the current batch, so "embedding and storing… 94s" is visibly different from a job that has
stopped.

The reason it went quiet is worth knowing if you are diagnosing your own provider: noodlr-memory 1.2.0
absorbed rate-limit waits *inside* the request, up to ten minutes, so the countdown built into this
window never got a chance to fire. Service 1.2.1 hands the refusal back after 45 seconds instead and
lets this side do the waiting, where you can see it and cancel it. Pair the two.

**If your ingests are being refused, read the service log line — it now names which limiter said no.**
An OpenRouter account limit and the model provider's own limit look identical from here and have
opposite fixes: the first is solved by credits, the second cannot be solved by credits at all. For a
one-off bulk load of a whole corpus, deliberately slowing down (Memory & Knowledge → Embeddings:
batch size 64, minimum gap 6000 ms) finishes overnight and is *faster* in practice than being refused,
because a refusal costs you the wait and the request.

## 0.6.2

**Ingesting compendiums no longer falls over when your embedding provider says "slow down". Ingests
now queue, show a progress bar, and can be resumed where they stopped.**

Needs noodlr-memory 1.2.0 or later for the whole of it. On an older service the queue, the progress
bar and the resume button all work; only the service-side pacing is missing.

### A rate limit is a pause, not a failure

Ingesting a large compendium means thousands of embedding requests, and most providers cap how many
they will accept per minute. Noodlr used to treat that cap as an error: the run stopped, the whole
pack was lost, and the only thing you saw was `429`. It now waits the limit out — a visible countdown
in the window, retried for up to twenty minutes per batch — and carries on. If it does eventually
give up, the documents already stored stay stored.

### One ingest at a time, with a queue

Click as many compendiums as you like. They now line up and run one after another instead of all at
once, which matters because two ingests do not go twice as fast — they halve each other's share of
the same rate limit, and a modest key can reach a state where nothing ever finishes. The same queue
covers file uploads, since those spend the same budget.

The queue sits at the top of the Manage Memory window and shows, per job: how many documents are
done out of how many, how many chunks were stored, and what it is doing right now — including how
long it is waiting on a rate limit and which retry it is on. Jobs can be cancelled individually or
all at once, and a run keeps going if you close the window.

### Resume where it stopped

A pack that stopped 3,000 documents in — cancelled, or finally beaten by a rate limit — offers a
resume button that picks up from the last batch actually stored. You do not pay your provider twice
for the same documents.

While a job is running, the buttons that would compete with it are disabled: resetting a silo,
uploading a file, and the developer export.

### Two new settings for a stubborn provider

In Memory & Knowledge, under Embeddings:

- **Embedding batch size** — how many texts go in each request. A rate limit counts *requests*, not
  texts, so this is the first thing to raise if a provider keeps refusing: 16 to 64 is the same work
  in a quarter of the calls. Leave it at 0 to let the service decide.
- **Minimum gap between embedding requests** — a deliberate slowdown, in milliseconds. Only needed
  for a provider with a strict per-minute cap; the service already paces itself once it has seen a
  refusal, so leave this at 0 unless ingestion still stalls.

## 0.6.1

**Roll tables and monster statblocks were being remembered by title only. Now they are remembered in
full, and memory tells you when it cannot read something.**

### Roll tables

Ticking a `*.tables` compendium in Memory & Knowledge used to report success and store nothing but
each table's name. Ask about Wild Magic Surge and memory could find the title and not one of its
hundred effects. Roll tables now ingest with every row, including the die range that selects it, so
"25-28" arrives attached to the effect it rolls.

### Monster statblocks

A creature's traits, attacks, reactions and legendary actions are stored as separate pieces attached
to its sheet rather than as part of its description, and memory was not reading them. Most
statblocks have no descriptive text at all, so a monster was being remembered as its name and a
handful of numbers, with everything it can actually do missing. Traits and actions are now included,
and a creature's armour class and hit points are still kept alongside them.

### Memory now says when it cannot read something

Both of the above were silent: the ingest finished, the count looked right, and the store was
nearly empty. After ingesting a compendium, Noodlr now reports in the console how many documents
came through with nothing but their own title, grouped by what kind of document they were. If a
future game system stores its text somewhere Noodlr does not look, you find out the first time you
ingest it rather than the first time a question goes unanswered.

### For GMs who exported compendiums for the offline rules miner

A pack the exporter could not read produced no file and no error, which looked exactly like a pack
nobody ticked. It now reports the failure and lists what it found instead. Roll tables export
correctly, with their rows.

## 0.6.0

**Noodlr can now read a creature's abilities for a rules module, and it trusts a sheet over a
rulebook.**

### Reading creature abilities

When a rules companion like Noodlr Hooks 5.5e is installed, it can now hand Noodlr the ability text
off the creatures on a scene and get back something it can execute. Noodlr holds the API key, so
Noodlr makes the calls; the rules module knows the game, so it decides what is worth asking about.
This happens once when a scene loads, not during the fight, and the answers are cached — twenty
goblins sharing one trait cost one reading.

Nothing about this is required, and Noodlr knows nothing about D&D: every term in the question comes
from the module asking it, so a companion for a different game system would work here unchanged.
Anything that comes back malformed is dropped and the rest is kept.

### A creature's own sheet outranks the rulebook

If you gave a goblin forty hit points, that is a fact about your goblin, and a retrieved rulebook
paragraph about the published goblin is a weaker claim about the same creature. Retrieved memory now
labels every line with where it came from — character sheet, rulebook, or campaign memory — and
sheets are kept when a tight context budget forces something to be dropped. The same instruction now
travels with the ruleset block, so it reaches the GM assistant, the players' bot, the adjudicator and
combat narration alike.

## 0.5.4

**The compendium export was flattening whole rulebooks into single entries.** Developer tools only.

A journal in Foundry is a book and its pages are the chapters, and the export was gluing every page
of a book into one giant blob of text. The 2024 Rules Glossary is one journal holding a separate page
for each condition, so Concentration, Incapacitated, Paralyzed, Prone and every other rule came out
as one unnamed lump called "Rules Glossary" — present in the file, but impossible to look up, cite,
or work with individually. The chapter of actions had the same problem, taking Opportunity Attack and
the Hide action with it.

Each page is now its own entry, carrying the name of the book it was printed in. This is the same fix
0.5.1 made for creatures, whose abilities were being swallowed by the statblock, and it matters more:
these pages are the rules text itself rather than one monster's use of it.

If you already exported, re-export any compendium of journals — the ones ending in `content`, `book`
or `adventures`. Statblocks, spells and equipment are unaffected.

## 0.5.3

**Fixes the compendium export again: 0.5.2 saved only the first compendium you ticked, under a
scrambled name.** Developer tools only; nothing else is affected.

Selecting five compendiums produced one file called something like `2jfYE0kS`, with no extension,
holding only the first of the five. Both halves of that are the browser refusing to be driven:
saving a file without you clicking anything is something browsers permit grudgingly and only once,
so the second and later files were dropped with no error reported anywhere, and the name Noodlr
asked for was ignored along with them.

No amount of waiting between files fixes that, so the export no longer tries to save anything on
your behalf. Each compendium now appears as a download link as soon as it is built, and you click
each one to save it — a real click carries the permission a script does not, so every file arrives
and every file keeps its proper `<compendium>.jsonl` name. Links dim once used, so you can see what
is left, and they stay valid until you close the Memory window.

## 0.5.2

**Fixed the compendium export, which could not write a single file in 0.5.1.** Developer tools only;
nothing else is affected.

The export wrote its files into Foundry's media folder, and Foundry only accepts uploads whose file
extension is on a fixed list — images, audio, video, and a handful of text formats. `.jsonl` is not on
that list, so every pack was refused with "has a disallowed extension".

Renaming the files would have papered over it and left a worse problem behind: uploads are stored on
the machine running Foundry, which for a hosted server is not the machine you run the analysis on, so
you would have had to fetch every file back down again. The export now downloads directly to the
browser you are sitting at instead. Nothing is written to the game server, which also keeps a few
hundred megabytes of derived data off it.

Exporting several compendiums at once downloads one file each and may ask your browser for permission
to save multiple files.

## 0.5.1

**Developer tools: the compendium export now includes creature abilities.** This only affects GMs who
have turned Developer mode on and are exporting compendiums for offline rules analysis; everything
else in Noodlr is unchanged.

A monster's traits, actions, bonus actions, reactions, legendary actions and known spells are stored
as separate documents attached to the creature, not as part of the creature's own record. The first
version of the export only wrote the creature's own record, so every one of those abilities was
silently dropped — a monster came out as a name, a challenge rating, some numbers and a paragraph of
description. Measured against the 436 creatures in the base game system, the export went from 200
records to 4,861.

Each ability is now exported in its own right, carrying the creature it belongs to (size, challenge
rating, speed, senses, immunities) so the ability still makes sense on its own. Alongside that:

- Each record notes which book it came from, so a later analysis can tell a revised rule from a
  reprinted one, and so rules from a book you do not own can be left out entirely.
- Whether something is an Action, Bonus Action, Reaction or Legendary Action is now recorded from the
  game system's own data instead of being guessed from the wording.
- Identical wording is fingerprinted, so a trait shared by hundreds of creatures is analysed once.
- Two description fields that the game system moved in a recent version are now read correctly; the
  export had been looking for them in the old place and finding nothing.

## 0.5.0

**The D&D rules automation has moved into its own module.** Everything Noodlr had learned to enforce
about D&D 5e (2024) now lives in
[Noodlr Hooks 5.5e](https://github.com/gobsmacked1/noodlr-hooks-55e), installed the same way as this
one. Install it and you lose nothing; skip it and Noodlr is a chatbot and media generator again.

Why: Noodlr began as a game-system-agnostic AI game master and had quietly become half a D&D rules
engine. That made it heavy to maintain and impossible to extend to a second game system. Two modules,
neither depending on the other, fixes both — and a `noodlr-hooks-pf2e` now only has to speak the same
protocol rather than be squeezed in here.

**What left this module.** Action-economy enforcement, Speed and Dash, conditions, dying and death
saves, concentration, stealth and hiding, surprise, hostile creatures starting fights on their own,
pushes and pulls, opportunity attacks, the monster tactics planner and Act as NPC, and the sheet
surveys. Sixteen settings went with them, along with the **Take the Hide action** toolbar button —
declare a Hide from the token HUD's *hiding* toggle or your character sheet's Hide action instead, both
of which the new module already watches.

**What is new here.**

- **Rules-module detection.** Noodlr looks for any active `noodlr-hooks-*` module and lists what it
  finds at the top of the **game rules system** picker, above the manual list. With none installed the
  game-system integration controls grey out and say why. `api.hooksModules()` reports what was found.
- **Behavioral automation** replaces *Combat automation* in Text Generation. This is the social half of
  a fight: a creature that flees, surrenders or spares the party asks Noodlr to give that moment words,
  spoken in its own voice if TTS is on. Bribery, parley, intimidation, deception, ambush and
  distraction are wired and waiting on triggers. On by default, greyed with no rules module installed.
- **The chatbots now hear the table.** Every ruling the rules module makes is announced to Noodlr, so
  asking Polly Histor what just happened gets an answer from the last twenty rulings rather than from
  whatever was in chat.
- **Monster banter stayed here**, since it is voice rather than rules, and now works from a profile the
  rules module reads off the sheet.

**Your settings and your Active Effects survive.** The new module copies your tuned combat settings
across on first load, and reads both flag namespaces — an Active Effect you built against
`flags.noodlr.extraAction` or any other documented escape hatch keeps working, permanently.

## 0.4.48

- **Dashing no longer costs twice.** If your world has the 2024 Player's Handbook action items — and with
  Argon's action bar you almost certainly press them — then Dash is a real button as well as something
  Noodlr works out from how far you moved, and both were charging you. A rogue who correctly spent a bonus
  action on Cunning Action's Dash and then ran was charged their whole Action for the same Dash, quietly
  ending their turn. Pressing a Dash now records the Dash itself, so the extra Speed it bought is already
  paid for by the time you move. Anything Noodlr does not recognise as a Dash can be marked with
  `flags.noodlr.dashActivity` on the item.
- **The Hide button now costs an action, or a bonus action** for anything with Cunning Action, Nimble Escape
  or Shadow Stealth. It was free, which was unfair in both directions: the Handbook's own Hide feature
  charges an Action, so whichever button you happened to press decided what hiding cost you. A creature with
  nothing left to spend is told so instead of hiding; a GM can still overrule with
  `game.modules.get("noodlr").api.hide({force: true})`, which skips the cover prerequisites and the cost
  together.
- The action-economy override card is now signed by the creature that used the ability, portrait and all,
  rather than by a bare name.

## 0.4.47

- **The sheet survey now covers player characters.** `api.surveyActions()` existed to learn monster sheets
  and skipped characters on purpose, which meant it could not see any of the things that go wrong on a
  character: what claims an action slot, how many attacks one Action buys, and what lets a rogue Dash for a
  bonus action. Characters are reported as their own section, so the monster counts stay comparable with
  earlier runs.
- **It also lists every feature in the world that would be charged an action slot and is not exempted as
  extra damage.** Most entries are legitimate — a handful of D&D 5e's own features really do cost an action
  to deal damage — but this is where a mis-authored ability hides, and it is what turned a rogue's Sneak
  Attack into a spent action. If you hit that class of problem again, this list is the first place to look.
- **Attacks-per-action now reports where it got the number from** in both surveys: a class feature's
  identifier, a monster's Multiattack prose, an unparseable Multiattack that fell back to two, or your own
  override. Of everything the action economy uses, that value is the one that is detected rather than
  counted, so a refused-but-legal swing is usually explained here.

## 0.4.46

- **Sneak Attack is no longer charged as an action.** A rogue who hit, was offered its Sneak Attack and was
  then told it had already used its action for the turn. Sneak Attack is extra damage on a hit that has
  already happened — never a second action — and the same is now true of every feature of that shape:
  Cunning Strike, Colossus Slayer, Divine Strike, Potent Spellcasting, Primal Strike, Brutal Strike,
  Frenzy, Lifedrinker, Eldritch Smite, Empowered Evocation, Overchannel, Elemental Affinity, Foe Slayer and
  Hurl Through Hell. Stock D&D 5e marks these correctly and was never the problem; imported and premade
  sheets sometimes do not, and now it no longer matters which. For anything not on that list, set
  `flags.noodlr.damageRider` on the item. Automated monsters also stop treating riders as things they could
  choose to do on their turn.
- **Chat cards name the right character.** If you own several characters, Noodlr's cards were sometimes
  signed with the wrong one — typically the character assigned to you in User Configuration, even when it
  was not on the scene and you were plainly playing somebody else. Foundry stamps any card that names no
  speaker with your assigned character, and a dozen of Noodlr's cards were leaving it blank. Every card now
  says who it is from: the creature it is about, or Noodlr itself for announcements about the fight.
- **Noodlr works out which characters you are actually playing, and accepts that it may be more than one.**
  The token you have selected comes first, then your assigned character, then anything else you own on the
  scene. Ownership granted through "All Players: Owner" is now recognised, where before only an explicit
  per-player Owner row was.
- "Put it back" on the undo buttons now reads "Undo".
- `api.surveyPlayed()` shows who each connected user is playing versus the character Foundry falls back to,
  and `api.surveyEconomy()` now lists every activity that would be charged a slot, so a feature carrying an
  activation it should not have is visible at a glance.

## 0.4.45

- **Automated Conditions 5e can stay switched on.** If you run AC5e, Noodlr now hands it the whole
  condition-rules job rather than doing the same work twice. That is not Noodlr giving up something you
  had: AC5e covers every rule Noodlr's condition automation covers and several it does not, including
  disadvantage for attacking while Prone or Restrained, Invisible, Grappled, and Blinded rules that
  account for what a creature can actually see. Both modules running was not simply harmless duplication
  — they reach the same rulings by different routes, so which one you got depended on load order.
- **One piece stays with Noodlr: a creature that is Incapacitated, Stunned, Paralyzed or Unconscious
  still cannot take an action.** AC5e has that rule too, but its setting for it ships switched off, so
  leaving it to them would mean nobody enforced it. If you turn AC5e's "casting spells checks" setting to
  Warn or Enforce, Noodlr steps aside from that as well.
- **Fixed: an automatically failed save could be cancelled with the feature turned off.** Switching off
  condition automation in Text Generation stopped the explanation appearing but did not stop the save
  being cancelled, so a Paralyzed character's Strength save vanished with nothing said about it. The
  switch now does what it says.
- `game.modules.get("noodlr").api.surveyConditions()` reports whether AC5e has taken over.

## 0.4.44

- **Concentration saves are rolled, and failing one actually ends the spell.** D&D 5e already works out
  the right DC when a concentrating creature takes damage and whispers a button to whoever owns it — and
  then nothing reads the answer. Nowhere in the system does a failed concentration save end anything: the
  card shows the failure in red and the Wall of Fire stays up. Both halves are now closed. The save is
  rolled the moment the damage lands, and losing it drops the spell with a line in chat saying what was
  lost and why.
- **The save is rolled on the right person's screen.** A character's Constitution save is still their own
  roll, with the usual dialog for Bless or Inspiration; a monster's is rolled quietly by the GM. Noodlr
  works out who owns the creature and asks only that one client, so nobody rolls twice and nothing waits
  on a button the table never noticed. The old prompt is suppressed so there is no stale one left behind —
  and if you close the dialog without rolling, the prompt comes back rather than the save vanishing.
- **Being Incapacitated, dying, or dropping to 0 hit points ends concentration outright**, with no save.
  That sentence is in the rules in both editions and was enforced by nothing at all, so a Held or
  Unconscious caster kept their spell running. There is also no longer a pointless save prompt in front of
  a character who has just been knocked out — at 0 hit points the spell is already over.
- Turn it off in **Text Generation** if you would rather keep the old prompt. It also stands aside on its
  own when midi-qol's concentration handling is set to anything other than None, so the two never both
  act. There is deliberately no undo on this one: ending concentration also removes whatever the spell had
  placed on the battlefield, and that cannot be faithfully put back.
- New diagnostic: `game.modules.get("noodlr").api.surveyConcentration()` reports what the selected
  creature is concentrating on, who would roll its save, and at what DC.

## 0.4.43

- **Fixed: rolling Stealth no longer made you permanently invisible.** Any Stealth check at all — for a
  skill contest, for initiative, for anything — used to make a creature hidden, with no Hide action, no
  cover and no expiry. Hostiles then never noticed that character, never started a fight, and could be
  killed one at a time without ever reacting. Taking the **Hide action** is now what makes you hidden; a
  Stealth roll only supplies the number others must beat. If you are not hiding, you are seen.
- **Fixed: attacking from hiding did not reveal you when midi-qol was installed.** Noodlr was watching for
  an attack message that midi never posts. It now reads the attack roll itself, so it works with midi,
  without it, and from any sheet.
- **Fixed: a creature attacked out of combat did nothing.** Damage only ever pulled a creature into a fight
  that was already running, so an ambush on a camp with no encounter open went entirely unnoticed. Being
  hurt now starts the fight.
- **A Hide button, because D&D 5e ships none.** Rogues have one inside Cunning Action and a few monsters
  have their own; everyone else had no way to declare they were sneaking. The dragon toolbar now has one
  for every player. It enforces the 2024 rules — you must be heavily obscured or behind three-quarters or
  total cover and out of every enemy's line of sight, and beat DC 15 — and tells you plainly when you
  cannot. Under 2014 rules the prerequisites are left to the GM, as that edition intends.
- **Skulker works.** A missed attack normally gives your position away; Skulker's Sniper benefit means it
  does not, and its Fog of War gives advantage on Hide during combat. Both are now honoured, so the feat
  does what the book says instead of nothing.
- **Hiding ends when it should**: on an attack roll, on casting a spell out loud, when an enemy finds you,
  and when the fight is over. Removing the Hiding condition by hand ends it too.
- **Creatures caught unawares are marked Surprised**, which under 2024 rules the system already turns into
  disadvantage on initiative — it just never decided who deserved it. Players are never marked
  automatically; ambushing the party stays your call.
- **The Invisibility spell ends when its target attacks, deals damage, or casts.** Greater Invisibility is
  deliberately left alone, which is the whole reason it costs a fourth-level slot. (midi ends both under
  one setting.) Potions and innate invisibility are untouched.
- All three new behaviours are switchable under Text Generation. `api.surveyHide()` explains why the
  selected token can or cannot hide, and what each watcher can see.

## 0.4.42

- **Dropping to 0 hit points now means something.** Stock D&D 5e floors hit points at zero and never
  applies Unconscious, Dead, or death-save failures from damage — instant death when leftover damage
  meets your hit point maximum is journal prose only. Characters (and Important NPCs) now fall
  Unconscious and start dying; ordinary NPCs are marked Dead and defeated on the tracker.
- **Damage while dying ticks death saves.** Each hit at 0 adds a failure (two on a critical). Three
  failures, or a single hit whose leftover damage meets max HP, kills outright. Three successful death
  saves mark Stable. Healing above 0 clears the marks (stock already resets the counters).
- Switchable under Text Generation, with a separate toggle for whether Important NPCs get death saves.
  Stands aside when midi-qol's Add Dead is enabled. Every card carries an undo.
  `api.surveyDying()` reports what would happen for the selected token.

## 0.4.41

- **Condition combat math is applied, not just painted on the token.** Stock D&D 5e applies statuses and
  never reads most of them when a roll is built. Poisoned is listed under attack disadvantage and ignored;
  advantage against Blinded, Paralyzed, Petrified, Restrained, Stunned or Unconscious targets; melee
  advantage (and ranged disadvantage) against a Prone target; disadvantage when the attacker is Blinded,
  Poisoned or Frightened; auto-fail Strength and Dexterity saves while Paralyzed, Stunned, Petrified or
  Unconscious; and a hit within 5 feet of a Paralyzed or Unconscious creature becoming a critical — all of
  that lived only as journal prose. Those rules now land on the roll itself.
- **Incapacitated means you cannot start the action.** Nested statuses already apply Incapacitated for
  Paralyzed, Stunned, Unconscious and Petrified; nothing consulted it. An Incapacitated creature can no
  longer begin an action, bonus action or reaction.
- Switchable under Text Generation. `api.surveyConditions()` reports what would apply for the controlled
  token against its current target — the first thing to check if a roll looks wrong.
- Also fixed: action-economy enforcement now registers on every client, not only the GM's. Player browsers
  were previously never held to the budget on their own machine.

## 0.4.40

- **Pushes and pulls now actually move people.** Nothing in the stack has ever done this. The D&D 5e system
  automates no forced movement whatsoever — no activity type even has a field that could hold a distance,
  the Push weapon mastery is a tooltip, and every distance in the published content sits in description
  prose. Repelling Blast ships as an enchantment whose entire mechanical content is adding ", Repelling" to
  the cantrip's name as a reminder for you. A shove, a Push-mastery hit, Thunderwave, Thorn Whip, Lightning
  Lure, Gust of Wind, Pulse Wave, Telekinesis, Crusher, Charger, Shield Master, Tavern Brawler, Repelling
  Blast, Grasp of Hadar, Open Hand Technique, Pushing Attack, Thunderbolt Strike, Bigby's Forceful Hand and
  Reverse Gravity now move the creature they land on.
- **Being pushed into things works properly.** Walls stop a shoved creature where it hits them, so do
  occupied spaces and the edge of the map, and the chat line says how far it actually went rather than how
  far it was meant to go. If it lands in something harmful the card names it — nobody else's implementation
  checks that, and a creature shoved into Spike Growth ought to notice.
- **Shoves cost the victim nothing and provoke nothing**, which is what the 2024 rules say and what makes
  this safe to run alongside the Speed limit added last release. A pushed creature keeps its whole move, and
  nobody gets a free swing at it on the way past.
- **Every push carries an undo.** These rules mostly say you *can* push, not that you must, so rather than
  interrupt with a confirmation on every hit the movement simply happens and the card offers "Put it back".
  `api.undoForcedMovement()` reverses everything from the current fight at once.
- **Grapplers drag their captives.** Walk away holding somebody and they come with you.
- **You can push by hand too.** Select the creature doing it, target the ones being moved, and call
  `api.push(15)` or `api.pull(10)` — the same engine, with you choosing the distance. Useful for the rules
  the table adjudicates itself. `api.surveyForced()` says which of your character's features were
  recognised, which is the first thing to check when a feat did not fire.
- Switchable under Text Generation, and it stands down automatically on any item Gambit's Premades or
  Chris's Premades already automates, so nobody gets pushed twice.

## 0.4.39

- **Speed is now a limit.** Nothing in Foundry has ever enforced it: the system colours the drag ruler red
  once you pass your Speed and then lets you keep going, so a character could cross the whole map and still
  attack. Tokens now stop at the edge of their Speed. If you have something left to spend, you may keep
  dragging — that is charged as a Dash and said out loud in chat, so the table can see it. The GM's own
  dragging is never restricted. `api.surveyMovement()` explains any token's budget.
- **Rogues and monks Dash the way they're supposed to.** Cunning Action and Step of the Wind make Dash a
  bonus action rather than an action, as does Expeditious Retreat while it lasts, so those characters keep
  their action for the fight. Anything else that grants it can be marked with an Active Effect on
  `flags.noodlr.bonusDash`.
- **The fight ends when it's over.** No more handing out turns to an initiative order in which nobody has an
  enemy left. Once the last hostile falls, the summary card posts and the tracker clears itself.
- **No more six-second pauses for corpses.** Dead creatures are skipped instantly instead of holding the
  table open for a turn nobody is watching — which is what made the end of a fight such a slog.
- **Archers draw their swords.** A creature that ran out of arrows was sitting out the rest of the fight,
  because the empty quiver was never noticed. It now falls back to whatever else it is carrying.
- **Creatures walk out of fire.** A hostile stood inside an Incendiary Cloud until it died, because nothing
  in the decision tree knew one square could be worse than another. Anything with an animal's instincts now
  notices it is standing in something harmful and steps clear. Mindless things still burn where they stand.
- Both new behaviours can be switched off under Text Generation.

## 0.4.38

- **One action per turn, at last.** Neither Foundry nor the D&D 5e system counts actions — the only
  per-turn limits either enforces are legendary actions and movement, so nothing has ever stopped anyone
  attacking five times and casting twice. Noodlr now counts an action, a bonus action and a reaction for
  every combatant, refreshing at the start of that creature's own turn.
- **Fighters still get every swing.** Extra Attack is read from the character sheet, and Multiattack from
  the monster's own stat block, so one action buys as many attacks as the creature is entitled to.
- **Monsters Noodlr runs are held to the rules exactly**, with no way to overrule them. Automation that
  cheats is worse than no automation, because nobody is watching the monster's turn that closely.
- **Players get a choice, set by the GM** under Text Generation: don't count at all, ask before allowing
  it, or refuse outright. Asking is the default. Say yes and the table sees it — every override is posted
  to the chat log — which is what keeps Haste and its like playable without anyone having to police it.
  The GM is only ever asked, never refused.
- If an effect grants an extra action, express it as an Active Effect on `flags.noodlr.extraAction`.
  `api.surveyEconomy()` shows what everyone has left.

## 0.4.37

- **Latecomers can join a fight in progress.** Creatures too far away to hear the shout that started the
  encounter no longer sit it out forever. They keep watching, and if the party comes into view they roll
  in late, bringing whoever they can shout to with them.
- **Being attacked puts you in the fight, seen or not.** A hostile shot at from across the room now joins
  the encounter even if it never spotted the archer, which is what should have happened the first time.

## 0.4.36

- **Darkness you carry with you.** A warlock with Devil's Sight who casts Darkness on themselves and
  walks through the fight is now handled: darkness emitted by a token is recognised alongside darkness
  placed on the map, and a creature standing inside its own cloud is found the same way as one standing
  behind somebody else's. The guard still has to pierce it, which is the whole point of the build.
- Fog and darkness are now also recognised when a module applies them as an effect on the creature
  rather than as a placed template — v0.4.35 only looked for them on the map.
- Wild shape and polymorph give a hiding creature +5, on the reasoning that most shapes a druid picks
  are unremarkable. Truesight sees through it.

## 0.4.35

- **Fog, darkness and illusions now work where you actually put them: in the way.** The previous release
  only noticed them as effects on the creature hiding, which is not how anyone plays — you drop the fog
  bank, the sphere of Darkness or the illusory hedge between yourself and the guard. Noodlr now checks
  what physically stands on the line between a watcher and its target, covering placed spell templates,
  scene regions, and lights configured as darkness. A watcher has to get past the screen before it has
  any chance at whoever is behind it.
- **Nondetection now blocks precisely what the spell says.** It strips only what a watcher was getting
  out of a Divination spell — True Seeing, See Invisibility, Detect Magic, Locate Creature, scrying — and
  leaves a creature's own senses alone, so a demon's innate truesight still works and Faerie Fire still
  outlines you. It conceals nothing on its own, which is the point: it is the layer you add underneath
  your Stealth roll to close the gap that stealth cannot.

## 0.4.34

- **Concealment beyond the Stealth skill.** Hiding is no longer only about a die roll. Invisibility (the
  spell, the potion, the ring, Dust of Disappearance, Mislead), Etherealness, magical Darkness, Fog
  Cloud, Umbral Shroud, Nature's Veil, One with Shadows, Mask of the Wild, the illusion spells, Silence,
  Pass Without Trace (+10, as it should be) and Nondetection are all recognised and all behave
  differently. An invisible bard who never rolled Stealth is now genuinely unnoticed.
- **And the countermeasures.** Truesight, See Invisibility, Glitterdust, Faerie Fire, Detect Magic,
  Locate Creature, Feral Senses, Witch Sight, Devil's Sight, blindsight and tremorsense each see through
  the right things and not the wrong ones — magical Darkness still defeats darkvision, Nondetection
  still blinds a diviner, and a monster with Keen Hearing and Smell gets its +5. Sense ranges are
  respected: blindsight 30 is not blindsight everywhere.
- These lists live in one file (`systems/dnd5e-concealment.ts`) as data, so a future game system is a new
  table rather than a rewrite. `api.surveyPerception()` now also reports what each watcher can see with.

## 0.4.33

- **Rogues work again.** A creature about to raise the alarm now checks its passive Perception against
  the Stealth of whoever it is looking at, instead of spotting anything a wall is not in front of. A
  player who rolled Stealth, or who has the Hiding condition ticked on their token, gets that contest;
  everyone else is spotted exactly as before. Invisibility and the Ethereal Plane are respected on the
  fallback path that most monsters take. Hiding ends when you attack, cast something with a verbal
  component, or the fight ends. If Stealthy or Perceptive is installed, their numbers are used instead
  of ours — neither is required, and nothing is patched either way.
- **New: `game.modules.get("noodlr").api.surveyPerception()`** prints who can see whom on the current
  scene, with distances, each creature's detection modes, passive Perception, and what each target is
  doing to stay unseen. Every suppressed engagement is also logged once, so a fight that does not start
  says why instead of looking broken.
- Turn the whole contest off with "Let a Stealth roll keep you unnoticed" in Text Generation if you would
  rather adjudicate hiding yourself.

## 0.4.32

- **A creature that spots you can only call for help so far.** Automatic engagement used to bring every
  hostile on the scene into the fight; now only those within earshot of the creature that actually
  noticed you join, so a scene built as four encounters stays four encounters. The distance is set by
  the new "How far a creature can call for help" field in Text Generation (default 30 ft, in the scene's
  own units, counted through walls because it is a shout — 0 means the spotter fights alone). Your party
  is not distance-limited: every player-owned token on the scene still rolls, so a scout who is spotted
  ahead of the marching order is not left fighting alone.

## 0.4.31

- **Fixed: monsters took a whole round before the players had rolled initiative.** Automatic engagement
  began the fight the instant the monsters had their numbers, which put a monster at the top of a
  provisional turn order and let automation play the round — in testing, a player was unconscious before
  ever rolling. The encounter and everyone's roll button now appear as before, but combat does not begin
  until every combatant has an initiative, and if nobody rolls within a minute the rest are rolled for
  and the fight starts with an announcement, so an absent player cannot freeze the table. Independently
  of how a fight starts, automation now refuses to play anyone's turn while a combatant is still
  unrolled — including a combat you began by hand.

## 0.4.30

- **Creatures take reactions on other people's turns.** Opportunity attacks when an enemy leaves their
  reach, and striking back when hurt off-turn. Built on Foundry's own hooks and the creature's own sheet,
  so it works with no other module installed — where Midi QoL is present the roll still routes through
  it, but nothing here needs it. The whole route of a move is examined rather than just where it ended,
  so circling out of reach and back again still provokes, while a teleport correctly provokes nothing.
  A creature clever enough to save its reaction for something better (tier 7 and up) sometimes will; a
  wolf snapping at fleeing prey does not deliberate. An enemy that took the Disengage action is not
  punished for it, the paralysed and the stunned do not swing, and each creature gets one reaction per
  round, tracked by Noodlr rather than read from anyone else's flags. If a table already runs Gambit's
  Premades with its own opportunity attacks, Noodlr stands aside rather than hitting the party twice.
- **Hostile creatures start the fight themselves.** Every six seconds Noodlr checks whether any hostile
  creature can actually see a player's token — running that creature's own detection modes, so darkness,
  darkvision, blindsight, tremorsense, invisibility and the walls between them all count, and none of it
  is judged from the GM's point of view. When one can, everyone on the scene joins the encounter, the
  monsters roll initiative and combat begins; your players still roll their own, because that is the one
  die roll they expect to make at the start of a fight. Creatures whose tokens have vision switched off,
  which is most NPCs in dnd5e, fall back to the senses their stat block claims rather than being
  permanently blind, and one with no way to perceive anything at all says so in the console instead of
  failing quietly. There is a one-minute lull after every fight so survivors who still have the party in
  sight cannot immediately start the next one, and the whole thing is a switch under Text Generation for
  GMs who prefer to time their own ambushes. Only ever active while Combat Automation is Full or Partial.

- **Creatures move the way their stat block says they do.** Only walk speed was being read, so a wyvern
  was handed its 20 ft walk instead of its 80 ft fly and then complained it was out of range, while
  anything with no land speed at all — most aquatic monsters — read as speed 0 and never took a step.
  Flying, swimming, burrowing and climbing speeds are now read, the fastest sensible one sets the
  movement budget, and Foundry is told which mode is in use so its own terrain and wall rules for that
  mode apply. Swimming and burrowing stay reserved for creatures that have no other way to travel,
  since Foundry models no terrain types and picking one speculatively would be inventing a rule.
- **Height is part of the distance now.** Reach is measured through the air rather than across the
  floor, a creature that can fly or climb will rise to meet something above it, and one that can do
  neither no longer walks hopefully toward a hovering wizard and wastes its turn.
- **Difficult terrain is honoured.** Movement was being spent as raw distance with terrain cost ignored,
  which quietly let creatures cross a bog at full speed. Foundry now enforces the budget in cost, which
  is the accounting the rules describe — and which correctly charges a flyer nothing for the bog.
- **Banter is half as frequent.** Same formula, twice the scale: each point is now worth 5% rather than
  10%, so a creature that used to jeer on 60% of its turns does so on 30%.

## 0.4.29

- **A slow walk is no longer mistaken for a hang.** Abandoning a move used to be on a flat eight-second
  timer, which was fine until movement speed became configurable: a creature crossing twelve squares at
  one square per second takes twelve seconds legitimately, and the timer would have cut the walk off
  mid-stride. Time spent visibly moving no longer counts against it, so only a genuinely stuck move —
  one paused by a region behaviour, say — gets abandoned.

## 0.4.28

- **Creatures walk instead of blinking.** A turn now waits for the token to finish sliding before the
  attack card and the spoken line land, so the movement is something the table watches rather than
  something that already happened. New setting under Text Generation: **Automated movement speed**, in
  squares per second, where 0 keeps Foundry's own pace and lower numbers make the walk easier to follow.
  Bear in mind a slower walk lengthens turns, so a long move may want a longer turn pace too.
- **`api.testMove()` output is copyable now.** It printed into a collapsible console group, which meant
  the findings could not be copied out — it now prints one JSON block and returns the same object.

## 0.4.27

Movement, third attempt — this time aimed at the part that was never saying anything.

- **The silence is gone.** v0.4.26 explained refusals in detail but explained nothing at all when the
  move was never attempted, and that turned out to be the actual case: candidate destinations were being
  discarded before Foundry was ever asked. Every rejection now says which square, and why.
- **A creature was blocking itself.** The occupied-square check compared the wrong kind of object, so a
  creature counted its own token as something standing in the way and quietly refused to take short steps.
- **Walls beneath a raised floor no longer stop a creature standing on it.** Noodlr's own line-of-sight
  test is flat, so a party fighting on top of a structure read as walled in by the rooms below them. That
  test is now advisory — Foundry decides whether a move is legal, as it should.
- **Elevation is carried explicitly.** A creature at a height stays at that height when it moves.
- **"Unconstrained Movement" now applies to automated creatures too.** Foundry only ever consults that GM
  toggle when you drag a token by hand, so Noodlr's moves were wall-constrained even with it switched on.
  It now behaves the way your own dragging does. Off by default, so tables that enforce walls still do.
- **New: `game.modules.get("noodlr").api.testMove()`.** Select a token, run it, and it moves one square in
  front of you and reports exactly what Foundry said — escalating through walls-enforced, walls-ignored,
  displace, and hooks-disabled — then puts the token back. Whichever attempt first succeeds names the
  cause. It also lists which of your other modules are known to interfere with movement.
- **New: `api.flattenElevation()` and `api.restoreElevation()`.** Set every token in the current scene to
  elevation 0 and put them back afterwards, for taking height out of the picture while testing.

## 0.4.26

- **Automated turn pace.** New setting under Text Generation (default 6 seconds): the minimum time an
  automated creature's turn occupies the table before initiative advances. A machine resolves a turn in
  under a second, which reads as a blur rather than a fight. Time the creature already spent acting counts
  toward it, so only the too-fast turns are held. Set it to 0 for the old behaviour.
- **Spoken lines no longer talk over each other.** Speech was already queued one at a time, but the queue
  measured each clip's length to know how long to wait — and silently treated an unreadable clip as
  instantaneous, releasing the next line immediately. It now falls back to estimating from the text.
- **Creatures should actually move now.** Movement was being requested and refused, and Noodlr believed
  the refusal was success — so a creature announced closing 23 feet and stood still. Movement is now
  verified against the token's stored position, retried at shorter distances when a destination is
  rejected, and abandoned safely if a region behaviour pauses it mid-move (which previously could hang the
  rest of the automated turns). When a move genuinely cannot happen you get a whisper saying so, and the
  console explains which cause it was: walls, a veto by another module, or a grappled or mounted creature
  whose position another module is holding in place.

## 0.4.25

Corrections from a census of a real world — 193 creatures, 1689 items, 2067 activities — which found
three things no amount of reading documentation would have.

- **Spellcasters can cast again.** A monster's spells usually live behind a feature holding the uses
  ("1/day each: fireball") that points at the spell in a compendium. Noodlr could not follow that pointer
  in time, so every caster read as having no spells at all and fell back to swinging or shouting. Spells
  are now loaded before the turn is planned.
- **A spell that appears twice is offered once.** Where a creature carries a spell both in its list and
  behind a limited-use feature, Noodlr now uses the feature — so a once-a-day spell stays once a day
  instead of being cast from the list every round.
- **No more spending a turn on the leftovers of an attack.** Roughly one activity in twenty on a sheet
  is the companion half of something else: the saving throw attached to a bite, the extra damage on a
  sneak attack. Those were being offered as full actions, so a creature could spend its turn on the save
  half of an attack it never made. Same for grapple-escape checks and other special-activation entries.

## 0.4.24

Automated creatures now actually do things, and they read their sheets the way the game system means
them to be read.

- **They move, and they act.** Until now Noodlr only announced what a creature intended and left the GM
  to perform it. Creatures now close the distance, back out of melee, slip into cover, run for the scene
  edge — and their attacks and spells are rolled through the game system's own use path, so Midi QoL,
  DAE and the rest of your automation resolve them exactly as if you had clicked the button. Noodlr
  still rolls nothing itself.
- **A creature that cannot reach you walks toward you.** A melee-only creature further away than one
  move had no option at all before, which is why a Dire Wolf spent every round bellowing for help.
- **Reaches and ranges are right.** A monster's bite reads as a 5 ft bite instead of a 0 ft one — the
  cause of most creatures standing around. Spell ranges, thrown weapons, metric scenes and
  see-the-description ranges are all handled properly now.
- **A reaction is no longer something a creature can spend its turn on.** Reactions, legendary actions
  and lair actions are recognized as off-turn and set aside (they get their own layer later); ten-minute
  rituals are excluded entirely.
- **Limited monster spellcasting works.** The common sheet shape — a feature with a few uses per day
  that casts a spell — is now understood, including which casting methods spend a spell slot and which
  are innate or at-will.
- **"Midi Attack" mystery solved.** That was Midi QoL's own label for the creature's real attack, not a
  phantom item. Actions are now named "Mace (Midi Attack)" so it is never confusing again. Activities
  that Midi marks as automation-only are correctly left alone.
- **Automation ends its own turns.** An automated creature now acts and then passes initiative, so a
  horde of skeletons resolves itself and stops dead on a player's turn. Creatures you kept for yourself
  are never advanced past. If two dozen turns pass without reaching a player — nobody left to fight, or
  an all-NPC brawl — Noodlr stops advancing and says so rather than cycling rounds unattended.
- **New GM tool.** `game.modules.get("noodlr").api.surveyActions({ saveToFile: true })` censuses every
  NPC sheet in your world and writes a summary file. If a creature behaves oddly after a system update,
  that plus `api.explainTurn()` is everything needed to report it.

## 0.4.23

A hotfix for the first play test of automated combat, in which every creature bellowed for help and
did nothing else.

- **Creatures can see their own attacks again.** On the 2024 rules (dnd5e v4 and later), everything a
  monster can do lives in a new place on its sheet, and Noodlr was still looking in the old one. Every
  creature therefore read as having no attacks at all, and shouting for the others was the only thing
  left it could do. Noodlr now reads both layouts, including spell slots, limited-use activities,
  recharge powers, and ammunition.
- **Spells that force a save are understood properly.** A fireball counts as an attack; a hold person
  counts as crowd control. They are now told apart by whether the spell does damage.
- **New GM diagnostic.** With a token selected during combat, run
  `game.modules.get("noodlr").api.explainTurn()` in the console to see exactly what Noodlr can read off
  that creature and how it scored every option it considered. This is the fastest way to report a
  creature behaving oddly.
- **One less console warning.** Noodlr no longer touches a deprecated Foundry name while checking
  line of sight.
- **Voice playback now reports failure.** If a broadcast line does not start, the console says so
  instead of leaving you to guess whether the audio failed or never arrived.

## 0.4.22

Monsters now think for themselves — locally, instantly, and without spending a cent on AI.

- **Combat no longer calls the AI at all.** Yesterday's AI-run turn made a model request for every
  beat of every creature's turn, which is slow at a table and ruinous in a fight with eight skeletons.
  It has been replaced by a planner that runs on your own machine in about a millisecond.
- **Creatures act according to how bright they are.** Each one is placed on a nine-rung ladder from
  its (INT + WIS) / 2, from insect to god-like. A low rung cannot conceive of most options *and*
  frequently fumbles the ones it has; a high rung sees the whole board and rarely errs. An owlbear
  mauls whatever is nearest; a veteran picks off the wounded; something clever goes for the caster.
- **It picks the appropriate move, not the best one.** Options are scored and then chosen with
  weighted randomness, so the same monster in the same spot will not do the same thing every session
  — while still behaving like itself. The roll is seeded, so a turn never changes if you re-run it.
- **Creatures with a ranged weapon try to use it as one.** From the fourth rung up, a creature shoots
  from outside your reach rather than strolling into it, and backs out of melee when someone closes.
- **They take cover and they hide, for real.** Noodlr checks your map's walls and works out an actual
  square the creature can reach where it cannot be seen — reporting how far and in which direction,
  so you can place the token. Cover is measured against the furthest player on the field, hiding
  against the nearest, which keeps it fast enough to run every turn without a pause. If there is
  genuinely nowhere to hide, it says nothing rather than promising cover that isn't there.
- **It reads the actual sheet, every turn.** An archer out of arrows will not fire; a creature with an
  empty potion slot will not drink one; a badly hurt creature that is bright enough to value its own
  life will try to leave.
- **Fights can now end without a body count.** A beaten creature may run, or throw down its weapon and
  surrender — and a creature that is lawful or simply not evil may spare a party that has been beaten
  and has held its fire for a full round. Surrender and mercy flip the token from hostile to neutral
  on the spot, and Noodlr tells you what each outcome is worth: a creature that flees leaves no loot
  and no experience, one that surrenders yields everything, and a party that accepts mercy earns
  nothing from the fight.
- **Experience is awarded for you, on D&D 5e.** When the last hostile stops fighting, Noodlr counts
  what is left on the field — the fallen and those who surrendered, valued by each creature's own XP
  figure or the standard table for its challenge rating — and splits it evenly among the characters in
  the fight. Anything that escaped is worth nothing: a party that drives enemies off, out of pity or
  to keep a faction's regard, chose not to have that fight. On other systems the tally is reported and
  the award left to you.
- **Mercy has teeth, and an undo.** A party that accepts mercy loses its carried coin, held weapons,
  and worn armour. Every item and coin is written down before it is taken, and the card that announces
  it carries a "Give back the forfeited gear" button that restores all of it exactly.
- **New setting — Combat automation** (Text Generation), Full by default: Noodlr plays every monster's
  turn as it comes up. Partial gives you an Act-as-NPC tool instead: select a token, press it, and
  Noodlr plays that creature for this fight only — press again to take it back mid-fight. Off hides
  the tool entirely. Player characters are never played, in any mode.
- **Monsters talk trash.** Automated creatures throw taunts at the character they are about to deal
  with, drawn from a library of several hundred fantasy jeers and Shakespearean insults that ships
  with the module. Lines are matched to their target: an elf gets elf jabs, a wizard gets wizard
  jabs, and a line written for a man is never thrown at a woman. Nothing is generated by an AI, so
  it costs nothing and arrives instantly.
- **How often a creature mouths off comes off its own stat block:** intelligence and charisma make it
  chattier, wisdom makes it hold its tongue, and a creature with no language never speaks at all. An
  adult red dragon jeers on nine turns in ten, a shrewd old hag on one, and a goblin only now and
  then — but every creature that can talk gets at least the occasional jab.
- **The taunt library is a plain text file you can edit.** `banter/banter.txt` inside the module,
  one line per taunt under `# Section` headings — add your table's favourites, delete anything that
  does not suit your game, or translate the lot. No build step, no restart beyond a reload.
- **New setting — NPC banter** (on by default) turns all of the above off.
- **This release announces, it does not act.** Each automated turn posts what the creature is doing
  and to whom; you still roll it and apply it. Letting Noodlr move tokens and use items is the next
  step, and it will ask before it does.

## 0.4.21

NPC turns stop being one blind swing. First of several passes — expect rough edges.

- **Creatures now know their own sheet.** An AI-run turn is given a dossier built live from the
  combatant: movement and alternate speeds, senses, defenses, mental scores, and every weapon, spell,
  feature, and consumable it carries, with remaining charges and ammunition counts. Previously the
  model was handed initiative and hit points and had to guess a statblock from the creature's name,
  which is why enemies invented abilities and forgot the ones they had.
- **A turn is now a turn, not a single action.** The creature narrates one beat, Foundry rolls the
  dice for real, the actual totals go back to it, and it decides what to do with the rest of its turn
  — up to four beats. Multiattack, a bonus action, or firing and then moving to cover all work now,
  and nothing describes an outcome before the die is rolled.
- Creatures remember what they did earlier in the same fight, and forget it when they die or the
  fight ends.
- **If you have used Noodlr before, press Reset on the "Combat NPC-turn system prompt"** in Text
  Generation. Your saved copy still tells creatures to take one action and yield.

Known limits this round: a turn can cost up to four requests per creature, so a large horde gets
expensive; there is no stop button once a turn starts; and nothing is spent or applied automatically
yet — arrows fired are narrated, not deducted. Execution comes next.

## 0.4.20

Your rules system is now stated, not guessed.

- **Pick your game system in Text Generation**, right under the main system prompt: choose from the
  systems Foundry supports, let Noodlr read it from your world, or type your own. It arrives set to
  D&D 5e (2024), so check it first if you play something else. Every chatbot —
  the GM co-pilot, the players' bot, the adjudicator behind skill checks, and AI-run NPC turns — is
  told which system is in play on every single request, and told not to deduce one from adventure
  titles or place names. Adventures get converted between systems all the time, so a model left to
  infer will sooner or later confidently apply the wrong game's rules. Foundry can name the active
  system but not the revision (its id is identical for D&D 5e 2014 and 2024), which is why the list
  spells the editions out.
- **Retract a bad memory** instead of deleting it. New button in the Memory browser: the record
  stays where you can read it, marked as a known error, and is never handed to a chatbot again.
  Useful when a mistaken ruling gets stored and starts reinforcing itself on every retrieval.
- **Deliberate material now outranks table chatter.** Everything Noodlr stores carries a weight:
  what you ingested or typed by hand ranks above what a bot chose to remember, which ranks above
  transcripts and swept-up chat log. Previously all of it competed on equal terms, so an offhand
  wrong line could beat the rulebook that contradicted it.

## 0.4.19

- **Memory service: pick how the browser reaches it.** A browser cannot open a Unix socket, so a
  service reached over one is only usable through the web server that already serves Foundry. Memory
  Configuration now offers "Behind the Foundry server" (give it the proxied path, e.g. `/memory`)
  alongside the old direct URL, shows the exact address it will call, and warns when the URL points
  at `127.0.0.1` — which means your own desktop, not the Foundry host.
- Test connection now reports into the window instead of a toast that vanishes, and explains
  unreachable results (socket vs TCP, wrong bind address, missing proxy location, mixed content).
- Text in Noodlr windows can be selected and copied again; a Foundry style change had started
  winning over ours.
- The "Test voice output" box arrives with a sample phrase in it, and refills itself if you empty
  it, instead of failing the test with nothing to say.

## 0.4.18

Settings reorganized, and prompts are no longer hidden from you.

- **Configuration is now five topic windows** instead of one endless page: Memory Configuration,
  Text Generation, Audio Generation, Image Generation, and Security. Nothing was removed — TTS,
  music, and transcription live under Audio; the four picture generators and video under Image; API
  keys under Security.
- **Every prompt field arrives filled in with Noodlr's own wording**, and what you see is exactly
  what gets sent. Previously an empty box quietly meant "use the built-in prompt", so the ~1,000-token
  Gamemaster prompt was neither visible nor editable. Each field now has its own **Reset** button, and
  clearing a field really does send nothing.
- **Two prompts became editable for the first time:** the players' chatbot prompt (the one that keeps
  it from handing out your secrets) and the roll adjudicator prompt. Image prompt-expansion
  instructions are editable too.
- **The assistant can be renamed.** Text Generation → "The GM assistant's name" (default
  Polly Histor). The new name appears in both chat panels and on the chat cards it posts.
- Author's note depth, context token budget, memory writes, and scene awareness moved out of
  Foundry's own settings list into Text Generation, next to the prompts they affect.
- Toolbar: the dead dragon button is gone, and each role now sees only its own chat button — GMs the
  co-pilot, players the table bot. Both still post their public answers to Foundry's chat log.
- A few fields whose shipped wording is still being written read `TBD_IGNORE_ME_FOR_NOW`. That is a
  placeholder, not a bug: it is stripped before anything is sent, so write over it or leave it alone.

Upgrading an existing world: any prompt field you had left empty is filled with its shipped default
once, on the first load. Fields you had actually written are untouched.

## 0.4.17

- Fixed duplicated work when more than one person is logged in with Gamemaster rights. Transcripts
  were posted, journaled, and written to memory once per GM client; generated speech could also
  collide over the same filename. One designated GM now does the work for the table.

## 0.4.16

- "Hide from players" is now one-shot: it clears itself after the prompt is accepted, so the next
  reply isn't hidden by accident.
- Retrying a hidden reply keeps it hidden. Previously Retry could re-run the prompt in full view of
  the players.

## 0.4.15

- Fixed broadcast speech being saved with a non-audio file extension, which made players' browsers
  refuse to play it ("Invalid URI").
- Hidden replies are badged **GM ONLY** in the panel.

## 0.4.14

- **Fixed the players' chatbot never answering.** The module was not requesting a socket namespace,
  so Foundry silently discarded every question players sent to the GM's client. Requires a world
  restart to take effect, not just a page reload.

## 0.4.13

- Hidden narration is never spoken to the table. Text was hidden correctly, but its audio was still
  broadcast — which spoiled surprises.
- Generated speech is queued instead of overlapping when several replies finish together.

## 0.4.12

- Scene awareness now includes the token roster, filtered by privilege: the GM sees hidden tokens and
  hit points, players see neither.
- Generated speech plays on every connected client, not only the machine that produced it.

## 0.4.11

- The GM's client acknowledges a relayed player question, and a standby GM takes over if the
  designated one doesn't pick it up — so a player learns the relay failed instead of waiting.
- Answers from the players' chatbot are spoken aloud.

## 0.4.10

- Every step of the player question round trip is now time-bound, so it can fail loudly instead of
  hanging forever.

## 0.4.9

- Added opt-in debug logging for both chatbots, and stopped silently swallowing rerank and relay
  failures (an OpenRouter rerank 404 now explains itself).

## 0.4.8

- **Scene awareness (Tipster):** each request quietly carries the live state of the active scene —
  name and size, in-world date and time, lighting, ambient sound, named regions. Read fresh from
  Foundry every time and never stored, so it cannot go stale.

## 0.4.6 – 0.4.7

- **A separate chatbot for players:** answers what the party already knows, and asks for a real
  Foundry roll before revealing anything hidden. Questions are relayed to the GM's client, so no
  API key or GM-only memory is ever exposed to a player's browser.
- Memory reorganized into purpose-scoped collections, with a searchable Memory browser on the
  toolbar and GM tools for editing what Noodlr remembers.
- Renamed Dungeon Master to Gamemaster throughout the interface.

## 0.4.0 – 0.4.5

- **RAG Lite:** a built-in memory backend that runs entirely in the browser, so long-term memory
  works with nothing to install. The standalone `noodlr-memory` service remains the other option.
- Retry / Reject controls on every AI output, with a 60-second window before it is committed to
  memory; outputs are shared with players by default, with a "Hide output" toggle for prep.
- Structured file import (JSON / YAML / CSV) into memory.
- Opt-in, confidence-gated web-search fallback for when memory comes up short.
- A raw memory-query inspector plus context-size statistics in Diagnostics.
- Context budget raised to 64,000 tokens, with a warning when it exceeds the model's own window.

## 0.3.0

- Four independent picture generators (scene art, portrait, token, battlemap), each with its own
  model, style prompt, and size.
- One shared OpenRouter key for every OpenRouter-backed feature.

## 0.2.x

- Configuration grouped by feature, with write-only API keys and live OpenRouter model lists filtered
  by what each feature can actually use.
- Music, video, and rerank support; per-creature-type voices; an inline TTS self-test that diagnoses
  CORS and mixed-content failures; a Diagnostics window.
- Generated scene art is broadcast to the table, saved to disk, and tracked so a subject keeps a
  consistent look.
- Memory access is GM-gated, and the memory service secret is stored per-browser so it is never
  replicated to players.

## 0.1.0

- First working module: streaming chat against OpenRouter or any OpenAI-compatible endpoint, the
  Noodlr Gamemaster prompt, real Foundry dice via `{{roll:...}}`, long-term memory, the prompt
  architecture (lorebook, author's note, post-history), TTS, image generation, push-to-log
  transcription, and the combat co-pilot.
