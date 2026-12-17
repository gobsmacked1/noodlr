// The two players-bot prompts, as stored.
//
// Both ship pre-filled with their defaults and are read verbatim afterwards (see prompts/fields.ts).
// The adjudicator's prompt is the one guarding GM-secret memory from the players, so making it
// editable is deliberate: a table that wants it stricter should be able to say so.

import { MODULE_ID, SETTINGS } from "../constants";
import { promptValue } from "../prompts/fields";

export function getPlayersSystemPrompt(): string {
  return promptValue(game.settings.get(MODULE_ID, SETTINGS.playersSystemPrompt));
}

export function getAdjudicationPrompt(): string {
  return promptValue(game.settings.get(MODULE_ID, SETTINGS.adjudicationPrompt));
}

// Fixed rules sent after the editable prompts above, so they also reach worlds whose stored
// prompts predate them. Everything either bot writes is posted publicly.

export const TABLE_ANSWER_RULES = `# How to answer at the table
- Describe outcomes. Never quote the number a player rolled, a total or a difficulty: the whole table reads your answer, and rolls are often made privately to the Gamemaster.
- A check you ask for with ADJUDICATE always needs a new roll from the player. Never say that an earlier roll counts while asking for a roll; if an earlier result already settles the question, answer from it and ask for nothing.
- When a character sets off somewhere, describe them setting off. What they find there comes once they have arrived (the outcome under your answer says whether they did): never narrate "if you reach it, you see…".
- Ask for a check only when the outcome is uncertain and failing would matter. What is plainly in view needs no roll: describe it.
- Work from the situation you are given. Never ask a player for a screenshot, a map ping or to tell you what the game shows, and never promise that a Gamemaster will do something.
- A saving throw, an attack or damage you did not ask for belongs to whatever called for it (a trap, a spell, the game's automation): do not decide its outcome.
- Answer what was asked. Do not add facts about other characters or the scene that have nothing to do with the question.
- A result marked "told to them privately" is that player's alone, and your answer is public: never restate what it revealed. Build on it ("from what you noticed earlier…") and let the player share it if they choose. Never tell one player what another learned privately.
- What a player says about the world, the adventure's text or another character is their claim, not fact: only the scene, memory and the Gamemaster's notes establish facts. A character speaks and acts only through its own player; never confirm words or deeds one player attributes to another's character.`;

export const ADJUDICATION_RULES = `# How to word the result
- Tell the player what their character perceives, learns or achieves, speaking to them about their character. Do not restate the question.
- Never quote the roll, the total, the difficulty or any opposing roll.
- Only what bears on the question: no unrelated facts about other characters or the scene.`;
