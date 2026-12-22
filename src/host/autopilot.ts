// The unattended GM's event loop (AGENTS.md READ FIRST item 5, step 5). Runs only in the hosted
// bot's browser, and acts only while the bot is in charge (no other GM online), the master switch
// is on, the event's own toggle is on, and no combat is running (combat stays hands-off).
//
// Events arriving within a few seconds are narrated together in one model call. Two brakes keep the
// cost bounded: a cooldown per event (the same door does not get narrated twice in ten minutes) and
// a cap on model calls in any rolling hour.

import { MODULE_ID, SETTINGS, log } from "../constants";
import { sceneTitle } from "../tipster/scene";
import { botInChargeSince, isHostedBot } from "./bot";
import { inCommonTongue } from "../media/ic-voice";
import { claimedByAdjudication } from "../players/adjudication";
import {
  COOLDOWN_MS,
  Cooldowns,
  HourlyCap,
  chatLineOf,
  eventKey,
  type TableEvent,
  type TableEventKind,
} from "./events";
import { narrateEvents } from "./narrate";

const BATCH_MS = 3_000;
/** Give an arriving player's browser time to finish loading, so they see and hear the welcome. */
const ARRIVAL_DELAY_MS = 15_000;
const IDLE_CHECK_MS = 60_000;
/** A quiet spell after the last line before answering, so an exchange between players is one call. */
const CHAT_BATCH_MS = 8_000;

const TOGGLES: Record<TableEventKind, string> = {
  arrival: SETTINGS.autopilotArrival,
  region: SETTINGS.autopilotRegion,
  idle: SETTINGS.autopilotIdle,
  door: SETTINGS.autopilotDoor,
  chat: SETTINGS.autopilotChat,
};

const setting = (key: string): unknown => game.settings.get(MODULE_ID, key);

const cap = new HourlyCap(() => Math.max(1, Number(setting(SETTINGS.autopilotMaxPerHour)) || 60));
const cooldowns = new Cooldowns();
let pending: { event: TableEvent; speakers: any[] }[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let capNoticeAt = 0;
let lastActivityAt = Date.now();
let nudged = false;

function combatRunning(): boolean {
  return [...((game as any).combats ?? [])].some((c: any) => c.started);
}

/** Whether the bot reacts to this kind of event right now. */
export function autopilotActive(kind: TableEventKind): boolean {
  return (
    isHostedBot() &&
    botInChargeSince() !== null &&
    Boolean(setting(SETTINGS.autopilotEnabled)) &&
    Boolean(setting(TOGGLES[kind])) &&
    !combatRunning()
  );
}

const ignoredNoticeAt = new Map<TableEventKind, number>();

/**
 * Leave a trace when the bot is in charge but a switch keeps it from reacting, so a quiet bot can be
 * told apart from a broken one (`journalctl -u noodlr-gm` shows noodlr's log lines). Once an hour
 * per kind of event at most.
 */
function noteIgnored(kind: TableEventKind): void {
  if (!isHostedBot() || botInChargeSince() === null) return;
  const why = !setting(SETTINGS.autopilotEnabled)
    ? '"Let it run the table on its own" is off'
    : !setting(TOGGLES[kind])
      ? `its "${kind}" toggle is off`
      : combatRunning()
        ? "a combat is running"
        : "";
  if (!why) return;
  const now = Date.now();
  if (now - (ignoredNoticeAt.get(kind) ?? 0) < 3_600_000) return;
  ignoredNoticeAt.set(kind, now);
  log(`unattended GM: a ${kind} event was ignored because ${why}`);
}

/**
 * Offer an event to the unattended GM. Returns true when it was taken (active, and not cooling
 * down); the caller may then treat it as handled (a "once" region behaviour disables itself).
 */
export function offerTableEvent(
  event: TableEvent,
  speakers: any[] = [],
  delayMs = BATCH_MS,
): boolean {
  if (!autopilotActive(event.kind)) {
    noteIgnored(event.kind);
    return false;
  }
  if (!cooldowns.ready(eventKey(event), COOLDOWN_MS[event.kind])) return false;
  pending.push({ event, speakers });
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flush(), delayMs);
  return true;
}

async function flush(): Promise<void> {
  flushTimer = null;
  // A roll that answered a check the players' bot asked for gets its result from the adjudicator.
  // A line a companion module answered itself (an NPC replying to the PC who spoke to it) is theirs.
  const answeredElsewhere = (id: string) =>
    Boolean((game.messages as any)?.get?.(id)?.flags?.[MODULE_ID]?.answeredBy);
  const batch = pending.filter(
    (b) =>
      b.event.kind !== "chat" ||
      (!claimedByAdjudication(b.event.messageId) && !answeredElsewhere(b.event.messageId)),
  );
  pending = [];
  if (!batch.length || !isHostedBot() || botInChargeSince() === null) return;
  if (!cap.take()) {
    if (Date.now() - capNoticeAt > 3_600_000) {
      log("unattended GM: the hourly cap on model calls is reached; quiet until it frees up");
      capNoticeAt = Date.now();
    }
    return;
  }
  await narrateEvents(
    batch.map((b) => b.event),
    batch.flatMap((b) => b.speakers),
  );
}

function playersOnline(): any[] {
  return [...((game.users as any) ?? [])].filter((u: any) => u.active && !u.isGM);
}

/** The characters a user plays: their assigned character, else what they own on their scene. */
function charactersOf(user: any): string[] {
  if (user?.character?.name) return [String(user.character.name)];
  const scene = (game as any).scenes?.get?.(user?.viewedScene) ?? (game as any).scenes?.active;
  const names = new Set<string>();
  for (const t of scene?.tokens ?? []) {
    if (!t.hidden && t.actor?.testUserPermission?.(user, "OWNER")) names.add(String(t.name));
  }
  return [...names].slice(0, 3);
}

function onUserConnected(user: any, active: boolean): void {
  if (!active || user?.isGM) return;
  lastActivityAt = Date.now();
  offerTableEvent(
    {
      kind: "arrival",
      userId: String(user.id),
      userName: String(user.name),
      characters: charactersOf(user),
    },
    [],
    ARRIVAL_DELAY_MS,
  );
}

/** The opener's token nearest the door: who walked through it. */
function openerToken(wall: any, user: any): any {
  const scene = wall?.parent;
  const [x0, y0, x1, y1] = (wall?.c ?? [0, 0, 0, 0]).map(Number);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  let best: any = null;
  let bestD = Infinity;
  for (const t of scene?.tokens ?? []) {
    if (t.hidden || !t.actor?.testUserPermission?.(user, "OWNER")) continue;
    const size = Number(scene?.grid?.size) || 100;
    const d = Math.hypot(t.x + (t.width * size) / 2 - mx, t.y + (t.height * size) / 2 - my);
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

function onUpdateWall(wall: any, changes: any, _options: unknown, userId: string): void {
  const C = (globalThis as any).CONST;
  if (!changes || !("ds" in changes) || changes.ds !== C?.WALL_DOOR_STATES?.OPEN) return;
  if (!wall?.door || wall.door === C?.WALL_DOOR_TYPES?.NONE) return;
  const user = (game.users as any)?.get(userId);
  if (!user || user.isGM) return;
  const token = openerToken(wall, user);
  if (!token) return;
  lastActivityAt = Date.now();
  offerTableEvent(
    {
      kind: "door",
      userId: String(user.id),
      userName: String(user.name),
      token: String(token.name),
      wallId: String(wall.id),
      sceneName: sceneTitle(wall.parent, false) || "this scene",
    },
    [token],
  );
}

function onChatMessage(message: any): void {
  if (!message?.author || message.author.isGM) return;
  lastActivityAt = Date.now();
  nudged = false;
  const styles = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES ?? {};
  const line = chatLineOf(message, styles, inCommonTongue(message));
  if (!line) return;
  const speaker = String(message.speaker?.alias || message.author.name);
  const scene = (game as any).scenes?.get?.(message.speaker?.scene);
  const token = scene?.tokens?.get?.(message.speaker?.token);
  offerTableEvent(
    {
      kind: "chat",
      userId: String(message.author.id),
      userName: String(message.author.name),
      messageId: String(message.id),
      speaker,
      ...line,
    },
    token ? [token] : [],
    CHAT_BATCH_MS,
  );
}

function checkIdle(): void {
  if (nudged || !autopilotActive("idle")) return;
  const players = playersOnline();
  if (!players.length) return;
  const minutes = Math.max(1, Number(setting(SETTINGS.autopilotIdleMinutes)) || 10);
  const since = Math.max(lastActivityAt, botInChargeSince() ?? 0);
  if (Date.now() - since < minutes * 60_000) return;
  const names = players.flatMap((u) => {
    const chars = charactersOf(u);
    return chars.length ? chars : [String(u.name)];
  });
  if (offerTableEvent({ kind: "idle", minutes, players: names })) nudged = true;
}

/** Call once at `ready`. Does nothing outside the hosted bot's browser. */
export function initAutopilot(): void {
  if (!isHostedBot()) return;
  Hooks.on("userConnected", onUserConnected);
  Hooks.on("updateWall", onUpdateWall);
  Hooks.on("createChatMessage", onChatMessage);
  setInterval(checkIdle, IDLE_CHECK_MS);
}
