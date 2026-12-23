// Where a fight is, and who is in it (user, 2026-12-23). A fight noodlr starts keeps the spot it broke
// out on; everyone within 60 feet of it rolls initiative at once. Whoever is further off is not in the
// fight: they move freely, so they can come running, until they enter that area, take a hand in the
// fight from afar, or meet an enemy (entry.ts, attack-relay.ts). A combat a Gamemaster set up by
// hand has no such area, and keeps the old rule: everyone waits for it.

import { MODULE_ID, log } from "../constants";

/** Grid squares around the spot (60 feet on a 5-foot grid). */
export const ZONE_SQUARES = 12;

export interface Point {
  x: number;
  y: number;
  elevation: number;
}

export interface Zone {
  /** Where the two sides met: the centres of those who set it off. */
  points: Point[];
  /** In the scene's units. */
  reach: number;
}

export const zoneOf = (combat: any): Zone | null => {
  const z = combat?.flags?.[MODULE_ID]?.zone;
  return Array.isArray(z?.points) && z.points.length && Number(z.reach) > 0 ? z : null;
};

/** The middle of a token where it stands or is headed: its own x/y lag behind while it slides. */
export function middle(t: any): Point {
  const s = t?._source ?? t;
  const g = Number(t?.parent?.grid?.size) || 100;
  return {
    x: Number(s.x) + ((Number(t.width) || 1) * g) / 2,
    y: Number(s.y) + ((Number(t.height) || 1) * g) / 2,
    elevation: Number(s.elevation) || 0,
  };
}

/** Whether `p` is within the area, by `measure` (the scene's own distance rule). */
export function inZone(zone: Zone, p: Point, measure: (a: Point, b: Point) => number): boolean {
  return zone.points.some((c) => measure(c, p) <= zone.reach);
}

const fights = (scene: any, tokenId: string): any[] =>
  [...((game as any).combats ?? [])].filter(
    (c: any) =>
      c.started &&
      c.scene?.id === scene?.id &&
      (!zoneOf(c) || [...(c.combatants ?? [])].some((x: any) => x.tokenId === tokenId)),
  );

/** Whether a fight holds this token to its turns: false for one outside a noodlr fight's area. */
export function heldByFight(token: any): boolean {
  return fights(token?.parent, String(token?.id)).length > 0;
}

/**
 * "Not Your Turn!" locks every token but the current one while any fight is on, those outside it
 * included. On each client, its test is skipped for a token outside a noodlr fight; for everyone in
 * the fight it works as before. Nothing happens without that module.
 */
export function letOutsidersMove(): void {
  if (!game.modules.get("NotYourTurn")?.active) return;
  const H = Hooks as any;
  const theirs = [...(H.events?.preMoveToken ?? [])].filter((e: any) =>
    String(e?.fn).includes("NotYourTurn"),
  );
  for (const { id, fn } of theirs) {
    H.off("preMoveToken", id);
    H.on("preMoveToken", (token: any, ...rest: any[]) => {
      const fight = (game as any).combat;
      const outside =
        fight?.started &&
        zoneOf(fight) &&
        ![...(fight.combatants ?? [])].some((c: any) => c.tokenId === token?.id);
      return outside ? undefined : fn(token, ...rest);
    });
  }
  if (theirs.length) log("Not Your Turn! leaves tokens outside a fight's area alone");
}
