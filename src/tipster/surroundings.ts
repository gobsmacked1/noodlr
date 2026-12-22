// Where things stand around the speaking character (AGENTS.md READ FIRST item 5, step 4): who it
// perceives, how far and in which direction, which named place each stands in, and the doors near
// it. A player's view lists only what that character perceives (Foundry's detection, as combat
// entry uses it), names only nameplates the players can see, never mentions a hidden or secret
// token or a secret door, and never says a door is locked (that is learned by trying it). The GM's
// view lists everything, with what is concealed marked as such.

import { detects } from "../combat/entry";
import { firstBlock, whatBlocks } from "../verbs/movement";
import { ago, lastMove, watchedFor } from "./moves";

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

/** Distance and direction from one point to another, in grid squares and the scene's units. */
export function relative(
  from: { x: number; y: number },
  to: { x: number; y: number },
  gridPx: number,
  gridDistance: number,
  units: string,
): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const squares = Math.round((Math.hypot(dx, dy) / gridPx) * 10) / 10;
  if (squares < 0.5) return "right here";
  const dir = COMPASS[Math.round((((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360) / 45) % 8];
  const dist = Math.round(squares * gridDistance);
  return `${squares} square${squares === 1 ? "" : "s"} (${dist} ${units}) ${dir}`;
}

export interface DoorFact {
  /** 1 door, 2 secret door. */
  door: number;
  /** 0 closed, 1 open, 2 locked. */
  ds: number;
  mid: { x: number; y: number };
}

/** How a door reads to this audience, or null when it does not exist for them (a secret door). */
export function doorWords(d: DoorFact, forGm: boolean): string | null {
  if (d.door === 2 && !forGm) return null;
  const open = d.ds === 1;
  if (!forGm) return open ? "an open door" : "a closed door";
  const kind = d.door === 2 ? "secret door" : "door";
  return `${open ? "an open" : d.ds === 2 ? "a locked" : "a closed"} ${kind}`;
}

/** No sight-blocking wall between two points (core's sight backend; true when it is unavailable). */
function inSight(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  const backend = (globalThis as any).CONFIG?.Canvas?.polygonBackends?.sight;
  if (!backend?.testCollision) return true;
  try {
    return !backend.testCollision(a, b, { type: "sight", mode: "any" });
  } catch {
    return true;
  }
}

const MAX_CREATURES = 12;
const MAX_DOORS = 6;
const DOOR_RANGE_SQUARES = 10;

/**
 * Lines describing the speaking token's surroundings, or [] when it is not on this scene's canvas
 * (perception needs the canvas). `nameKnown` says whether players may know a token's name.
 */
export function describeSurroundings(
  scene: any,
  speaker: any,
  forGm: boolean,
  nameKnown: (t: any) => boolean,
  opts: { refs?: boolean } = {},
): string[] {
  const c = (globalThis as any).canvas;
  if (!speaker?.object || c?.scene?.id !== scene?.id) return [];
  const g = Number(scene.grid?.size) || 100;
  const gridDistance = Number(scene.grid?.distance) || 5;
  const units = String(scene.grid?.units || "ft");
  const from = speaker.object.center;
  const ALWAYS = (globalThis as any).CONST?.REGION_VISIBILITY?.ALWAYS;
  const regionNames = (t: any) =>
    [...(t.regions ?? [])]
      .filter((r: any) => forGm || r.visibility === ALWAYS)
      .map((r: any) => String(r.name ?? "").trim())
      .filter(Boolean);
  const sources = new Map<string, any>();
  // Whether a straight walk is open: the model otherwise guesses at routes ("the way is clear").
  const walls = [...(scene.walls ?? [])];
  const way = (to: { x: number; y: number }) => {
    const blocker = whatBlocks(walls, from, to, forGm);
    return blocker ? `, a straight walk is blocked by ${blocker}` : "";
  };

  const creatures: { d: number; line: string }[] = [];
  for (const t of c.tokens?.placeables ?? []) {
    const doc = t.document;
    if (doc === speaker || !t.actor) continue;
    const party = Boolean(t.actor.hasPlayerOwner);
    const secret = Number(doc.disposition) === -2;
    if (!forGm) {
      if (doc.hidden || secret) continue;
      if (!party && !detects(speaker.object, t, sources)) continue;
      // Detected through a wall (Vision 5e's hearing passes walls) is not in view: a party learned
      // of a kobold inside a closed room before opening its door (user, 2026-12-22).
      if (!party && !inSight(from, t.center)) continue;
    }
    const name = forGm || party || nameKnown(doc) ? doc.name : "an unidentified creature";
    const who = party
      ? "party"
      : ((
          { [-2]: "secret", [-1]: "hostile", 0: "neutral", 1: "friendly" } as Record<number, string>
        )[Number(doc.disposition)] ?? "neutral");
    const marks = forGm && doc.hidden ? ", hidden from players" : "";
    const regions = regionNames(doc);
    const where = relative(from, t.center, g, gridDistance, units);
    const ref = opts.refs && !party ? ` [ref ${doc.id}]` : "";
    creatures.push({
      d: Math.hypot(t.center.x - from.x, t.center.y - from.y),
      line: `${name}${ref} — ${who}${marks}, ${where}${regions.length ? `, in ${regions.join(", ")}` : ""}${way(t.center)}`,
    });
  }
  creatures.sort((a, b) => a.d - b.d);

  const doors: { d: number; line: string }[] = [];
  for (const w of scene.walls ?? []) {
    if (!(w.door > 0)) continue;
    const [x0, y0, x1, y1] = w.c;
    const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
    const d = Math.hypot(mid.x - from.x, mid.y - from.y);
    if (d > DOOR_RANGE_SQUARES * g) continue;
    const words = doorWords({ door: w.door, ds: w.ds, mid }, forGm);
    // Test the way to a point just short of the door, or the door itself counts as the blocker.
    const k = d > g ? (d - g * 0.6) / d : 0;
    const before = { x: from.x + (mid.x - from.x) * k, y: from.y + (mid.y - from.y) * k };
    // A player knows only the doors their character can see, not every door behind the walls.
    if (!forGm && !inSight(from, before)) continue;
    if (words) {
      doors.push({
        d,
        line: `${words}, ${relative(from, mid, g, gridDistance, units)}${way(before)}`,
      });
    }
  }
  doors.sort((a, b) => a.d - b.d);

  const own = regionNames(speaker);
  const moved = lastMove(speaker.id);
  // What stopped a walk short (a party once stood at a wall asking "what stops me?" and was told
  // "nothing obvious"): the first wall between where it stopped and where it was going.
  const half = {
    x: ((Number(speaker.width) || 1) * g) / 2,
    y: ((Number(speaker.height) || 1) * g) / 2,
  };
  const centre = (p: { x: number; y: number }) => ({ x: p.x + half.x, y: p.y + half.y });
  const stopper =
    moved?.stopped && moved.goal
      ? whatBlocks(walls, centre(moved.to), centre(moved.goal), forGm)
      : null;
  const stoppedWords = moved?.stopped
    ? stopper
      ? `, stopped by ${stopper} short of where it was going`
      : ", stopping short of where it was going"
    : "";
  const movedWords = moved
    ? moved.from.x === moved.to.x && moved.from.y === moved.to.y
      ? `; it tried to move ${ago(moved.at)} but stayed put`
      : `; it last moved ${relative(moved.from, moved.to, g, gridDistance, units)}, ${ago(moved.at)}${stoppedWords}`
    : watchedFor()
      ? "; it has not moved in the last 10 minutes"
      : "";
  // Walls and doors within three squares in each direction: what a player sees on the map at a
  // glance, and the answer to "what's in front of me?" (a secret door reads as a wall).
  const close: string[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const reach = 3 * g * (i % 2 ? Math.SQRT2 : 1);
    const b = firstBlock(
      walls,
      from,
      { x: from.x + Math.cos(a) * reach, y: from.y + Math.sin(a) * reach },
      forGm,
    );
    if (!b) continue;
    const sq = Math.round(b.t * 3 * 10) / 10;
    close.push(`${b.what} ${sq < 0.75 ? "right beside it" : `${sq} squares`} to the ${COMPASS[i]}`);
  }
  const lines = [
    `Around ${speaker.name}${own.length ? ` (in ${own.join(", ")})` : ""}${movedWords}${forGm ? "" : ", as this character perceives it"}:`,
  ];
  for (const x of creatures.slice(0, MAX_CREATURES)) lines.push(`  ${x.line}`);
  if (creatures.length > MAX_CREATURES)
    lines.push(`  +${creatures.length - MAX_CREATURES} more further off`);
  if (!creatures.length) lines.push("  no one else in sight");
  for (const x of doors.slice(0, MAX_DOORS)) lines.push(`  ${x.line}`);
  if (close.length) lines.push(`  close by: ${close.join("; ")}`);
  return lines;
}
