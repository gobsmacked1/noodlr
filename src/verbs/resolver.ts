// Name -> document resolution for verbs. Fails closed (AGENTS.md READ FIRST item 4): an id or
// uuid always wins; otherwise an exact name, then a unique partial name. Two candidates is a
// question for the GM, never a guess. The spatial vocabulary is named Regions, Notes and Drawings,
// plus tokens.
//
// Player-audience lookups only ever consider what that player's character could know about: no
// hidden tokens, no GM-only regions, no drawings marked hidden, no notes on journals they cannot
// see, no secret doors. Failure text for players is generic so a refusal leaks nothing.

import { VerbError } from "./types";

const ARTICLE = /^(the|a|an)\s+/;

/** Lowercase, collapse spaces, drop a leading article ("the Ogre" == "ogre"). */
export function normName(s: unknown): string {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(ARTICLE, "");
}

interface Candidate<T> {
  value: T;
  names: string[];
  label: string;
}

/**
 * Pick one candidate for `ref`: exact normalized name, else a unique substring match. Throws a
 * VerbError naming every match when more than one fits, so the model can ask which.
 */
function pick<T>(kind: string, ref: string, all: Candidate<T>[], playerMiss?: string): T {
  const n = normName(ref);
  const exact = all.filter((c) => c.names.some((name) => normName(name) === n));
  const found = exact.length
    ? exact
    : all.filter((c) => c.names.some((x) => normName(x).includes(n)));
  if (found.length === 1) return found[0].value;
  if (!found.length) throw new VerbError(`No ${kind} called "${ref}".`, playerMiss);
  const list = found
    .slice(0, 6)
    .map((c) => c.label)
    .join("; ");
  throw new VerbError(
    `"${ref}" matches ${found.length} ${kind}s (${list}). Ask the GM which one is meant, then use its id.`,
    playerMiss,
  );
}

function syncUuid(ref: string): any {
  if (!/^[A-Za-z]+\.[A-Za-z0-9]{16}/.test(ref)) return null;
  try {
    return (globalThis as any).fromUuidSync?.(ref) ?? null;
  } catch {
    return null;
  }
}

export function requireScene(scene: any, player = false): any {
  if (scene) return scene;
  throw new VerbError(
    "No scene is being viewed, so there is nothing on a map to act on.",
    player ? "You aren't on a map right now." : undefined,
  );
}

// ---- Tokens ---------------------------------------------------------------------------------

export interface TokenFilter {
  /** Player lookups: only tokens this user can see on the map (not hidden). */
  visibleTo?: any;
  /** Only tokens whose actor this user owns. */
  ownedBy?: any;
}

/**
 * Whether a player knows this token by name: they own it, or its nameplate shows to everyone
 * (TOKEN_DISPLAY_MODES HOVER / ALWAYS). A hidden nameplate ("Doppelganger") is not theirs to use.
 */
export function tokenNameKnownTo(t: any, user: any): boolean {
  if (t.actor?.testUserPermission?.(user, "OWNER")) return true;
  const modes = (globalThis as any).CONST?.TOKEN_DISPLAY_MODES ?? {};
  const mode = Number(t.displayName ?? 0);
  return mode === Number(modes.HOVER ?? 30) || mode === Number(modes.ALWAYS ?? 50);
}

function tokenCandidates(scene: any, f: TokenFilter = {}): Candidate<any>[] {
  const out: Candidate<any>[] = [];
  for (const t of scene?.tokens ?? []) {
    if (f.visibleTo && (t.hidden || !tokenNameKnownTo(t, f.visibleTo))) continue;
    if (f.ownedBy && !t.actor?.testUserPermission?.(f.ownedBy, "OWNER")) continue;
    out.push({
      value: t,
      names: [t.name, t.actor?.name].filter(Boolean),
      label: `${t.name} (id ${t.id})`,
    });
  }
  return out;
}

export function resolveToken(ref: string, scene: any, f: TokenFilter = {}): any {
  const s = requireScene(scene, Boolean(f.visibleTo));
  const byId = s.tokens?.get?.(ref) ?? syncUuid(ref);
  if (byId?.documentName === "Token") {
    const ok =
      (!f.visibleTo || !byId.hidden) &&
      (!f.ownedBy || byId.actor?.testUserPermission?.(f.ownedBy, "OWNER"));
    if (ok) return byId;
  }
  return pick("token", ref, tokenCandidates(s, f), "You don't see that here.");
}

/** A token on the scene, else a world actor: the target of give/take/status verbs. */
export function resolveActorTarget(ref: string, scene: any): { actor: any; token: any | null } {
  if (scene) {
    try {
      const token = resolveToken(ref, scene);
      if (token?.actor) return { actor: token.actor, token };
    } catch (err) {
      // Ambiguity among tokens is a real answer; only "no such token" falls through to actors.
      if (!(err instanceof VerbError) || !err.message.startsWith("No token")) throw err;
    }
  }
  return { actor: resolveActor(ref), token: null };
}

// ---- World documents ------------------------------------------------------------------------

export function resolveActor(ref: string): any {
  const byId = game.actors?.get?.(ref) ?? syncUuid(ref);
  if (byId?.documentName === "Actor") return byId;
  const all = [...(game.actors ?? [])].map((a: any) => ({
    value: a,
    names: [a.name],
    label: `${a.name} (id ${a.id})`,
  }));
  return pick("actor", ref, all);
}

export function resolveScene(ref: string): any {
  const byId = game.scenes?.get?.(ref) ?? syncUuid(ref);
  if (byId?.documentName === "Scene") return byId;
  const all = [...(game.scenes ?? [])].map((s: any) => ({
    value: s,
    names: [s.name, s.navName].filter(Boolean),
    label: `${s.name} (id ${s.id})`,
  }));
  return pick("scene", ref, all);
}

/** A journal entry, or one page of it. `user` limits candidates to what that player may observe. */
export function resolveJournal(ref: string, pageRef?: string, user?: any): any {
  const canSee = (d: any) => !user || d?.testUserPermission?.(user, "OBSERVER");
  const miss = user ? "There's no journal like that you can read." : undefined;
  let entry: any = game.journal?.get?.(ref) ?? syncUuid(ref);
  if (entry?.documentName === "JournalEntryPage") {
    if (!canSee(entry)) throw new VerbError(`No readable page "${ref}".`, miss);
    return entry;
  }
  if (entry?.documentName !== "JournalEntry" || !canSee(entry)) {
    const all = [...(game.journal ?? [])].filter(canSee).map((j: any) => ({
      value: j,
      names: [j.name],
      label: `${j.name} (id ${j.id})`,
    }));
    entry = pick("journal entry", ref, all, miss);
  }
  if (!pageRef) return entry;
  const pages = [...(entry.pages ?? [])].filter(canSee).map((p: any) => ({
    value: p,
    names: [p.name],
    label: `${p.name} (id ${p.id})`,
  }));
  const byId = entry.pages?.get?.(pageRef);
  if (byId && canSee(byId)) return byId;
  return pick(`page of "${entry.name}"`, pageRef, pages, miss);
}

/**
 * An Item to give: a world Item, else a compendium Item by exact name. Returns its uuid. Packs are
 * searched through their index, so nothing is loaded until the item is actually created.
 */
export async function resolveItemSource(ref: string): Promise<string> {
  const direct = game.items?.get?.(ref) ?? syncUuid(ref);
  if (direct?.documentName === "Item") return direct.uuid;
  if (/^Compendium\./.test(ref)) {
    const doc = await (globalThis as any).fromUuid?.(ref);
    if (doc?.documentName === "Item") return doc.uuid;
  }
  const world = [...(game.items ?? [])].map((i: any) => ({
    value: i.uuid as string,
    names: [i.name],
    label: `${i.name} (world item, ${i.uuid})`,
  }));
  try {
    return pick("item", ref, world);
  } catch (err) {
    if (!(err instanceof VerbError) || !err.message.startsWith("No item")) throw err;
  }
  const n = normName(ref);
  const hits: Candidate<string>[] = [];
  for (const pack of game.packs ?? []) {
    if (pack.documentName !== "Item") continue;
    for (const e of pack.index ?? []) {
      if (normName(e.name) === n) {
        hits.push({
          value: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`,
          names: [e.name],
          label: `${e.name} (${pack.metadata?.label ?? pack.collection}, ${e.uuid ?? e._id})`,
        });
      }
    }
  }
  return pick("item", ref, hits);
}

/** An Item embedded in an actor. Identically named copies are interchangeable; the first is used. */
export function resolveEmbeddedItem(ref: string, actor: any, playerMiss?: string): any {
  const byId = actor?.items?.get?.(ref);
  if (byId) return byId;
  const n = normName(ref);
  const items = [...(actor?.items ?? [])];
  const exact = items.filter((i: any) => normName(i.name) === n);
  if (exact.length) return exact[0];
  const partial = items.filter((i: any) => normName(i.name).includes(n));
  const names = new Set(partial.map((i: any) => i.name));
  if (names.size === 1) return partial[0];
  if (!partial.length) {
    throw new VerbError(`${actor?.name ?? "That actor"} has no item called "${ref}".`, playerMiss);
  }
  throw new VerbError(
    `"${ref}" matches several items on ${actor.name} (${[...names].slice(0, 6).join("; ")}). Ask which.`,
    playerMiss,
  );
}

// ---- Users ----------------------------------------------------------------------------------

/**
 * Recipients by user name or played character name. "all", "everyone", "players", "party" or an
 * empty value mean every connected player (returned as []); "gm" means the GMs.
 */
export function resolveUsers(ref: string | undefined): string[] {
  const text = String(ref ?? "").trim();
  if (!text || /^(all|everyone|players|party|the party|the table)$/i.test(text)) return [];
  const ids = new Set<string>();
  for (const part of text.split(/\s*(?:,|\band\b|&)\s*/i).filter(Boolean)) {
    if (/^(gm|gms|the gm|game ?master)$/i.test(part)) {
      for (const u of game.users ?? []) if (u.isGM) ids.add(u.id);
      continue;
    }
    const users = [...(game.users ?? [])].map((u: any) => ({
      value: u.id as string,
      names: [u.name, u.character?.name].filter(Boolean),
      label: `${u.name}${u.character ? ` (plays ${u.character.name})` : ""}`,
    }));
    ids.add(pick("user", part, users));
  }
  return [...ids];
}

// ---- Places ---------------------------------------------------------------------------------

export interface Place {
  x: number;
  y: number;
  label: string;
  /** The token this place is, when the destination is "next to someone". */
  token?: any;
}

/** A point inside a region: its bounds' center when inside, else the nearest inside grid center. */
function regionPoint(region: any): { x: number; y: number } | null {
  const b = region?.bounds;
  if (!b) return null;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const inside = (p: { x: number; y: number }) => {
    try {
      return Boolean(region.polygonTree?.testPoint?.(p));
    } catch {
      return false;
    }
  };
  if (inside(c)) return c;
  const grid = region.parent?.grid;
  const step = Math.max(10, Number(grid?.size) || 100);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let x = b.x + step / 2; x < b.x + b.width; x += step) {
    for (let y = b.y + step / 2; y < b.y + b.height; y += step) {
      const p = { x, y };
      const d = Math.hypot(x - c.x, y - c.y);
      if (d < bestD && inside(p)) {
        best = p;
        bestD = d;
      }
    }
  }
  return best;
}

/**
 * Core's rule for whether a player can see a map Note (14.371 `Note#isVisible`): Limited on its page,
 * else on its journal entry; a Note with neither is visible only if a non-GM placed it. Fog is not
 * checked here — the GM's client cannot see the player's explored area.
 */
function noteVisibleTo(note: any, entry: any, user: any): boolean {
  const access = note.page ?? entry;
  if (access) return Boolean(access.testUserPermission?.(user, "LIMITED"));
  const author = note.author;
  return note._source?.author === null || !(author?.isGM ?? true);
}

function placeCandidates(scene: any, user?: any): Candidate<Place>[] {
  const out: Candidate<Place>[] = [];
  const ALWAYS = (globalThis as any).CONST?.REGION_VISIBILITY?.ALWAYS;
  for (const r of scene?.regions ?? []) {
    if (user && r.visibility !== ALWAYS) continue;
    const p = regionPoint(r);
    if (p && r.name)
      out.push({ value: { ...p, label: r.name }, names: [r.name], label: `region ${r.name}` });
  }
  for (const n of scene?.notes ?? []) {
    const entry = n.entry ?? game.journal?.get?.(n.entryId);
    if (user && !noteVisibleTo(n, entry, user)) continue;
    const names = [n.text, n.page?.name, entry?.name].filter(Boolean) as string[];
    if (names.length) {
      out.push({ value: { x: n.x, y: n.y, label: names[0] }, names, label: `note ${names[0]}` });
    }
  }
  for (const d of scene?.drawings ?? []) {
    if (!d.text || (user && d.hidden)) continue;
    const x = d.x + (Number(d.shape?.width) || 0) / 2;
    const y = d.y + (Number(d.shape?.height) || 0) / 2;
    out.push({ value: { x, y, label: d.text }, names: [d.text], label: `drawing ${d.text}` });
  }
  for (const t of scene?.tokens ?? []) {
    if (user && (t.hidden || !tokenNameKnownTo(t, user))) continue;
    const c = t.getCenterPoint?.() ?? { x: t.x, y: t.y };
    out.push({
      value: { x: c.x, y: c.y, label: t.name, token: t },
      names: [t.name, t.actor?.name].filter(Boolean),
      label: `token ${t.name} (id ${t.id})`,
    });
  }
  return out;
}

/** A named Region, Note, Drawing or token on the scene, as a point to go to. */
export function resolvePlace(ref: string, scene: any, user?: any): Place {
  const s = requireScene(scene, Boolean(user));
  const token = s.tokens?.get?.(ref);
  if (token && (!user || (!token.hidden && tokenNameKnownTo(token, user)))) {
    const c = token.getCenterPoint();
    return { x: c.x, y: c.y, label: token.name, token };
  }
  return pick(
    "place",
    ref,
    placeCandidates(s, user),
    "You can be walked to a named place, a door or someone you can see; for anywhere else, move your token yourself.",
  );
}

/** The names a manifest can offer for this scene, capped. Player lists follow the same filters. */
export function sceneNames(
  scene: any,
  user?: any,
): Record<"regions" | "notes" | "drawings" | "tokens", string[]> {
  const uniq = (xs: string[], cap: number) => {
    const counts = new Map<string, number>();
    for (const x of xs) counts.set(x, (counts.get(x) ?? 0) + 1);
    return [...counts].slice(0, cap).map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  };
  const c = scene ? placeCandidates(scene, user) : [];
  const of = (prefix: string) => c.filter((x) => x.label.startsWith(prefix)).map((x) => x.names[0]);
  return {
    regions: uniq(of("region "), 25),
    notes: uniq(of("note "), 25),
    drawings: uniq(of("drawing "), 15),
    tokens: uniq(of("token "), 30),
  };
}

// ---- Geometry, doors, lights ----------------------------------------------------------------

export function gridSize(scene: any): number {
  return Number(scene?.grid?.size) || 100;
}

function segmentDistance(p: { x: number; y: number }, c: number[]): number {
  const [x0, y0, x1, y1] = c;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - x0) * dx + (p.y - y0) * dy) / len2)) : 0;
  return Math.hypot(p.x - (x0 + t * dx), p.y - (y0 + t * dy));
}

/** The nearest of `items` to `p` within `max` px; ambiguous when the runner-up is nearly as close. */
function nearest<T>(
  kind: string,
  items: T[],
  dist: (t: T) => number,
  max: number,
  slack: number,
  label: (t: T) => string,
  playerMiss?: string,
): T {
  const ranked = items
    .map((t) => ({ t, d: dist(t) }))
    .filter((x) => x.d <= max)
    .sort((a, b) => a.d - b.d);
  if (!ranked.length) throw new VerbError(`No ${kind} there.`, playerMiss);
  if (ranked.length > 1 && ranked[1].d - ranked[0].d < slack) {
    const list = ranked
      .slice(0, 4)
      .map((x) => label(x.t))
      .join("; ");
    throw new VerbError(
      `More than one ${kind} fits (${list}). Ask which one, then use its id.`,
      playerMiss,
    );
  }
  return ranked[0].t;
}

const doorLabel = (w: any) => `door ${w.id} at (${Math.round(w.c[0])}, ${Math.round(w.c[1])})`;

/**
 * "The door nearest the Goblin Boss" when none is close by: the scene's nearest one, but only when
 * it is clearly the nearest (the runner-up at least half as far again). Otherwise ask.
 */
function nearestOnScene<T>(
  kind: string,
  items: T[],
  dist: (t: T) => number,
  label: (t: T) => string,
): T {
  const ranked = items.map((t) => ({ t, d: dist(t) })).sort((a, b) => a.d - b.d);
  if (!ranked.length) throw new VerbError(`There is no ${kind} on this scene.`);
  if (ranked.length > 1 && ranked[1].d < ranked[0].d * 1.5) {
    const list = ranked
      .slice(0, 4)
      .map((x) => label(x.t))
      .join("; ");
    throw new VerbError(
      `No ${kind} is close by, and more than one is about as near (${list}). Ask which one.`,
    );
  }
  return ranked[0].t;
}

/** Try within a few squares first; if nothing is that close, the clearly nearest on the scene. */
function closeOrClearlyNearest<T>(
  kind: string,
  items: T[],
  dist: (t: T) => number,
  g: number,
  label: (t: T) => string,
): T {
  if (!items.some((t) => dist(t) <= g * 3)) return nearestOnScene(kind, items, dist, label);
  return nearest(kind, items, dist, g * 3, g * 0.25, label);
}

/**
 * A door: by wall id, or the door nearest a named place (within three squares, else the clearly
 * nearest on the scene). For a player, the door must also be within `reachFrom` of their token,
 * and secret doors do not exist.
 */
export function resolveDoor(
  ref: string | undefined,
  scene: any,
  opts: { reachFrom?: { x: number; y: number }; reach?: number; user?: any } = {},
): any {
  const s = requireScene(scene, Boolean(opts.user));
  const SECRET = (globalThis as any).CONST?.WALL_DOOR_TYPES?.SECRET ?? 2;
  const miss = "There's no door within reach.";
  const doors = [...(s.walls ?? [])].filter(
    (w: any) => w.door > 0 && !(opts.user && w.door === SECRET),
  );
  if (ref) {
    const byId = s.walls?.get?.(ref);
    if (byId && doors.includes(byId)) {
      if (opts.reachFrom && segmentDistance(opts.reachFrom, byId.c) > (opts.reach ?? 0)) {
        throw new VerbError("That door is out of reach.", miss);
      }
      return byId;
    }
  }
  const g = gridSize(s);
  if (opts.reachFrom) {
    const from = opts.reachFrom;
    const reachable = doors.filter((w: any) => segmentDistance(from, w.c) <= (opts.reach ?? g));
    let anchor: Place | null = null;
    if (ref) {
      try {
        anchor = resolvePlace(ref, s, opts.user);
      } catch (err) {
        if (!(err instanceof VerbError)) throw err;
        // Not a named place: "the door to the south", "this door", "the closed door" describe the
        // door itself, among those within reach.
        if (!reachable.length) throw new VerbError("No door there.", miss);
        return doorInReachByWords(ref, reachable, from, g);
      }
    }
    const near = anchor ?? from;
    return nearest(
      "door",
      reachable,
      (w: any) => segmentDistance(near, w.c),
      Infinity,
      g * 0.25,
      doorLabel,
      miss,
    );
  }
  if (!ref)
    throw new VerbError("Which door? Name a place, note or token next to it, or give its id.");
  const anchor = resolvePlace(ref, s);
  return closeOrClearlyNearest(
    "door",
    doors,
    (w: any) => segmentDistance(anchor, w.c),
    g,
    doorLabel,
  );
}

const COMPASS = [
  "east",
  "south-east",
  "south",
  "south-west",
  "west",
  "north-west",
  "north",
  "north-east",
];

/** The compass word for the direction from `from` to `to` (screen y grows south). */
export function compassFrom(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const a = ((Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(a / 45) % 8];
}

/**
 * The door a player's words describe, among those within reach. With only one there, a compass word
 * may be one point off (a door beside the character's corner is "south" to one and "south-west" to
 * another), but never point elsewhere.
 */
function doorInReachByWords(
  text: string,
  doors: any[],
  from: { x: number; y: number },
  g: number,
): any {
  const spots: DoorSpot[] = doors.map((w: any) => ({
    id: String(w.id),
    mid: { x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 },
    open: Number(w.ds) === 1,
  }));
  if (spots.length === 1) {
    const said = compassWord(text);
    const off = said
      ? Math.abs(COMPASS.indexOf(said) - COMPASS.indexOf(compassFrom(from, spots[0].mid)))
      : 0;
    if (Math.min(off, 8 - off) <= 1) return doors[0];
  }
  const id = pickDoorByWords(text, spots, from, g).id;
  return doors.find((w: any) => String(w.id) === id);
}

/** The compass word in a phrase ("the door to the south west" → "south-west"), if there is one. */
function compassWord(text: string): string | undefined {
  const t = text.toLowerCase().replace(/(north|south)\s*(east|west)/g, "$1-$2");
  return [...COMPASS]
    .sort((a, b) => b.length - a.length)
    .find((c) => new RegExp(`(?<!-)\\b${c}\\b(?!-)`).test(t));
}

export interface DoorSpot {
  id: string;
  mid: { x: number; y: number };
  open: boolean;
}

/**
 * Which door "the far door", "the open door to the west" or just "the door" means, from where the
 * character stands: a compass word and open/closed narrow the choice; "far" / "other" take the
 * farthest, anything else the nearest. Two doors about equally near with nothing to tell them
 * apart is a question, never a guess. Throws a VerbError with a player-safe message.
 */
export function pickDoorByWords(
  text: string,
  doors: DoorSpot[],
  from: { x: number; y: number },
  g: number,
): DoorSpot {
  const t = text.toLowerCase();
  const dir = compassWord(text);
  let pool = doors.map((d) => ({ d, dist: Math.hypot(d.mid.x - from.x, d.mid.y - from.y) }));
  if (dir) pool = pool.filter((p) => compassFrom(from, p.d.mid) === dir);
  if (/\bopen\b/.test(t)) pool = pool.filter((p) => p.d.open);
  else if (/\b(closed|shut)\b/.test(t)) pool = pool.filter((p) => !p.d.open);
  if (!pool.length) {
    throw new VerbError(`No door matches "${text}".`, "You don't see a door like that from here.");
  }
  const far = /\b(far|farthest|furthest|other|opposite)\b/.test(t);
  pool.sort((a, b) => (far ? b.dist - a.dist : a.dist - b.dist));
  if (pool.length > 1 && Math.abs(pool[1].dist - pool[0].dist) < g) {
    const ways = [...new Set(pool.slice(0, 4).map((p) => compassFrom(from, p.d.mid)))];
    throw new VerbError(
      `"${text}" fits more than one door.`,
      ways.length > 1
        ? `Which door? There's one to the ${ways.join(" and one to the ")}.`
        : "Which door? There's more than one that way.",
    );
  }
  return pool[0].d;
}

/**
 * A door as somewhere to walk to, for a player: a non-secret door within twelve squares, picked
 * from the words used, and the spot just in front of it on the character's side.
 */
export function resolveDoorDestination(
  text: string,
  scene: any,
  from: { x: number; y: number },
): Place {
  const s = requireScene(scene, true);
  const g = gridSize(s);
  const C = (globalThis as any).CONST;
  const SECRET = C?.WALL_DOOR_TYPES?.SECRET ?? 2;
  const OPEN = C?.WALL_DOOR_STATES?.OPEN ?? 1;
  const spots: DoorSpot[] = [...(s.walls ?? [])]
    .filter((w: any) => w.door > 0 && w.door !== SECRET)
    .map((w: any) => ({
      id: String(w.id),
      mid: { x: (w.c[0] + w.c[2]) / 2, y: (w.c[1] + w.c[3]) / 2 },
      open: Number(w.ds) === OPEN,
    }))
    .filter((d) => Math.hypot(d.mid.x - from.x, d.mid.y - from.y) <= g * 12);
  const door = pickDoorByWords(text, spots, from, g);
  const d = Math.hypot(door.mid.x - from.x, door.mid.y - from.y) || 1;
  const back = Math.min(d, g * 0.75);
  return {
    x: door.mid.x - ((door.mid.x - from.x) / d) * back,
    y: door.mid.y - ((door.mid.y - from.y) / d) * back,
    label: `the door to the ${compassFrom(from, door.mid)}`,
  };
}

/**
 * A light: by id, or the light nearest a named place (within three squares, else the clearly
 * nearest on the scene).
 */
export function resolveLight(ref: string, scene: any): any {
  const s = requireScene(scene);
  const byId = s.lights?.get?.(ref);
  if (byId) return byId;
  const anchor = resolvePlace(ref, s);
  const g = gridSize(s);
  return closeOrClearlyNearest(
    "light",
    [...(s.lights ?? [])],
    (l: any) => Math.hypot(l.x - anchor.x, l.y - anchor.y),
    g,
    (l: any) => `light ${l.id} at (${Math.round(l.x)}, ${Math.round(l.y)})`,
  );
}

/** A status effect id from CONFIG.statusEffects, matched by id or by its localized name. */
export function resolveStatus(ref: string): { id: string; name: string } {
  const all = ((globalThis as any).CONFIG?.statusEffects ?? []) as any[];
  const cands = all
    .filter((e) => e?.id)
    .map((e) => {
      const name = game.i18n.localize(String(e.name ?? e.label ?? e.id));
      return { value: { id: String(e.id), name }, names: [e.id, name], label: `${name} (${e.id})` };
    });
  const byId = cands.find((c) => c.value.id === ref);
  return byId ? byId.value : pick("status effect", ref, cands);
}

/** The point a token should stand at to be next to `target`, on the side facing `from`. */
export function besideToken(
  target: any,
  from: { x: number; y: number },
  scene: any,
): { x: number; y: number } {
  const c = target.getCenterPoint();
  const g = gridSize(scene);
  const dx = from.x - c.x;
  const dy = from.y - c.y;
  const len = Math.hypot(dx, dy) || 1;
  const r = (Math.max(Number(target.width) || 1, Number(target.height) || 1) / 2) * g + g / 2;
  return { x: c.x + (dx / len) * r, y: c.y + (dy / len) * r };
}
