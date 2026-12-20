// The hosted bot (noodlr-host; AGENTS.md READ FIRST item 5, step 6).
//
// noodlr-host keeps one GM client connected on the server and marks its browser before Foundry
// loads (localStorage `noodlr.hostedBot`). A GM client carrying that mark is the bot; the same user
// logged in from an ordinary browser is just an Assistant GM.
//
// The bot is in charge only while no other GM-role user is online. Foundry's election cannot say
// that: it picks the highest role and breaks ties by lowest id, so an Assistant bot can outrank a
// human Assistant. In charge, it keeps the world open while a player is connected and paused while
// nobody is, and says so in chat when it takes over and when a human GM returns. A human GM who
// arrives decides the pause from there. Pausing is a Foundry control, not a verb: it changes no
// document, so it has no ledger entry.

import { MODULE_ID, SETTINGS, log, warn } from "../constants";
import { getAssistantName } from "../chat/assistant";

/** The localStorage key noodlr-host sets ("1") in its own browser before Foundry loads. */
export const HOSTED_BOT_MARK = "noodlr.hostedBot";

/** A human GM's flapping connection (a browser reload) settles within this long. */
const SETTLE_MS = 5_000;

export type HostState = "in-charge" | "handed-back";

export interface HostInputs {
  otherGmOnline: boolean;
  playersOnline: number;
  paused: boolean;
  unpause: boolean;
  repause: boolean;
}

export interface HostDecision {
  inCharge: boolean;
  /** true = pause, false = unpause, null = leave it. */
  pause: boolean | null;
}

/** What the bot should do with the table as it is now. Pure, so it can be tested. */
export function hostDecision(i: HostInputs): HostDecision {
  if (i.otherGmOnline) return { inCharge: false, pause: null };
  if (i.playersOnline > 0) return { inCharge: true, pause: i.paused && i.unpause ? false : null };
  return { inCharge: true, pause: !i.paused && i.repause ? true : null };
}

/**
 * Whether to post an announcement for `state`: not when the last one in the chat log already says
 * the same, so a bot that reconnects (a daily browser recycle, a Foundry restart) does not repeat
 * itself. `last` is the newest host announcement's state, or null when there is none.
 */
export function shouldAnnounce(state: HostState, last: HostState | null): boolean {
  if (state === "handed-back") return last === "in-charge";
  return last !== "in-charge";
}

export function isHostedBot(): boolean {
  if (!game.user?.isGM) return false;
  try {
    return globalThis.localStorage?.getItem(HOSTED_BOT_MARK) === "1";
  } catch {
    return false;
  }
}

/** The spectator names from the setting ("Spectator, Watcher"), lower-cased. */
export function spectatorNames(text: string): Set<string> {
  return new Set(
    String(text ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * A GM-role user who only watches: named in the setting and ranked below the bot in Foundry's
 * election (lower role, or the same role and a higher id). One who outranks the bot becomes the
 * active GM, so the table's GM-side work would run in their browser; they still take the table.
 */
export function watchesOnly(
  user: { name?: string; role?: number; id?: string },
  bot: { role?: number; id?: string },
  names: Set<string>,
): boolean {
  if (!names.has(String(user.name ?? "").toLowerCase())) return false;
  const ur = Number(user.role) || 0;
  const br = Number(bot.role) || 0;
  return ur < br || (ur === br && String(user.id) > String(bot.id));
}

function otherGms(): any[] {
  const names = spectatorNames(String(game.settings.get(MODULE_ID, SETTINGS.hostSpectators) ?? ""));
  return [...((game.users as any) ?? [])].filter(
    (u: any) => u.active && u.isGM && !u.isSelf && !watchesOnly(u, game.user, names),
  );
}

function playersOnline(): number {
  return [...((game.users as any) ?? [])].filter((u: any) => u.active && !u.isGM).length;
}

function lastAnnouncement(): HostState | null {
  const messages = [...((game.messages as any)?.contents ?? [])];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    const state = m?.flags?.[MODULE_ID]?.host;
    if ((state === "in-charge" || state === "handed-back") && m.author?.isGM) return state;
  }
  return null;
}

async function announce(state: HostState, gmName?: string): Promise<void> {
  if (!game.settings.get(MODULE_ID, SETTINGS.hostAnnounce)) return;
  if (!shouldAnnounce(state, lastAnnouncement())) return;
  const assistant = getAssistantName();
  const text =
    state === "in-charge"
      ? game.i18n.format("NOODLR.Host.InCharge", { assistant })
      : game.i18n.format("NOODLR.Host.HandBack", { assistant, gm: gmName ?? "A Gamemaster" });
  await (globalThis as any).ChatMessage.create({
    content: `<p>${foundry.utils.escapeHTML(text)}</p>`,
    speaker: { alias: assistant },
    flags: { [MODULE_ID]: { host: state } },
  });
}

let timer: ReturnType<typeof setTimeout> | null = null;
let inChargeSince: number | null = null;

/** Fired on the hosted bot's client when it takes charge of the table. */
export const HOST_TOOK_CHARGE = "noodlr.hostTookCharge";

/** When the bot last took charge, or null while a human GM is online (or not the bot at all). */
export function botInChargeSince(): number | null {
  return inChargeSince;
}

async function evaluate(): Promise<void> {
  const others = otherGms();
  const decision = hostDecision({
    otherGmOnline: others.length > 0,
    playersOnline: playersOnline(),
    paused: Boolean(game.paused),
    unpause: Boolean(game.settings.get(MODULE_ID, SETTINGS.hostUnpause)),
    repause: Boolean(game.settings.get(MODULE_ID, SETTINGS.hostRepause)),
  });
  const tookCharge = decision.inCharge && inChargeSince === null;
  if (!decision.inCharge) inChargeSince = null;
  else inChargeSince ??= Date.now();
  if (tookCharge) Hooks.callAll(HOST_TOOK_CHARGE);
  try {
    await announce(decision.inCharge ? "in-charge" : "handed-back", others[0]?.name);
    if (decision.pause !== null) {
      log(
        `hosted bot: ${decision.pause ? "pausing (nobody is connected)" : "unpausing (a player is here)"}`,
      );
      game.togglePause(decision.pause, { broadcast: true });
    }
  } catch (err) {
    warn("hosted bot: could not update the table:", err);
  }
}

function schedule(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void evaluate();
  }, SETTLE_MS);
}

/** Call once at `ready`. Does nothing outside the hosted bot's own browser. */
export function initHostedBot(): void {
  if (!isHostedBot()) return;
  log("this client is the hosted bot: in charge whenever no other GM is online");
  Hooks.on("userConnected", schedule);
  Hooks.on("updateSetting", (s: any) => {
    if (s?.key === `${MODULE_ID}.${SETTINGS.hostSpectators}`) schedule();
  });
  schedule();
}
