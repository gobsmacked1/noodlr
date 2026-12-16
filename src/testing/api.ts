// Programmatic entry points for automated playtests (the private noodlr-playtest runner). They drive
// the same paths a person does, on this client only: the GM co-pilot's conversation (GM-only, as
// in the chat panel) and Ask the Table (through the normal relay, so the answering GM re-checks
// everything as usual). No new trust path: a player's client gains nothing it could not already do
// from its own panel.

import { Conversation } from "../chat/conversation";
import { MODULE_ID } from "../constants";
import { sendPlayerAsk } from "../players/relay";
import { speakerNames, speakingTokens } from "../util/speaker";
import { undoLedgerEntry, type ActResult } from "../verbs";

export interface CopilotResult {
  /** Polly's reply as the GM would read it (roll results resolved). */
  text: string;
  /** Every action the reply carried out, in order. */
  acts: ActResult[];
}

export interface AskResult {
  /** The players' bot's answer, with any player-action outcomes appended. */
  answer: string;
  /** The public chat message that carried it. */
  messageId: string;
}

/** Separate from the chat panel's, so a test run never mixes with a GM's open conversation. */
const conversation = new Conversation();

/** Give the GM co-pilot an order, as typed into its panel by this GM, speaking as the selection. */
export async function copilotSend(text: string): Promise<CopilotResult> {
  if (!game.user?.isGM) throw new Error("The co-pilot answers Gamemasters only.");
  const speakers = speakingTokens(game.user);
  let reply = "";
  const acts: ActResult[] = [];
  await conversation.send(text, {
    speakerName: speakerNames(speakers) || game.user.name,
    speakers,
    onAssistantDone: (t) => {
      reply = reply ? `${reply}\n\n${t}` : t;
    },
    onActions: (results) => acts.push(...results),
  });
  return { text: reply, acts };
}

/** Forget the test conversation's history. */
export function copilotReset(): void {
  conversation.reset();
}

/** Ask the Table from this client, and wait for the answer to appear in chat. */
export function playersAsk(text: string, timeoutMs = 120_000): Promise<AskResult> {
  const payload = sendPlayerAsk(text);
  return new Promise((resolve, reject) => {
    let hookId = 0;
    const timer = setTimeout(() => {
      Hooks.off("createChatMessage", hookId);
      reject(new Error(`no answer within ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    hookId = Hooks.on("createChatMessage", (message: any) => {
      const flag = message?.flags?.[MODULE_ID]?.playerBot;
      if (flag?.requestId !== payload.requestId || !message.author?.isGM) return;
      clearTimeout(timer);
      Hooks.off("createChatMessage", hookId);
      resolve({ answer: String(flag.answer ?? ""), messageId: String(message.id) });
    });
  });
}

/** Undo one action from its ledger entry, as the ledger window's button does (GM). */
export async function undoAction(ledgerUuid: string): Promise<void> {
  if (!game.user?.isGM) throw new Error("Undo is for Gamemasters.");
  await undoLedgerEntry(ledgerUuid);
}
