// Token movement for verbs. `TokenDocument#move` resolves false silently on several paths and never
// resolves while a Region has paused the movement, so a move is raced against a timeout and judged
// by where the token's source data ended up, never by the promise's value.

import type { UndoOp } from "./types";

const SETTLE_MS = 15_000;

export interface MoveReport {
  before: { x: number; y: number; elevation: number };
  arrived: boolean;
  moved: boolean;
  /** Foundry answered within the wait (a paused movement never does). */
  settled: boolean;
}

/** Move (or teleport) a token so its centre lands on `point`, snapped to the grid. */
export async function moveTokenTo(
  doc: any,
  point: { x: number; y: number },
  opts: { teleport?: boolean; ignoreWalls?: boolean } = {},
): Promise<MoveReport> {
  const grid = doc.parent?.grid;
  const sx = Number(grid?.sizeX ?? grid?.size) || 100;
  const sy = Number(grid?.sizeY ?? grid?.size) || 100;
  const w = (Number(doc.width) || 1) * sx;
  const h = (Number(doc.height) || 1) * sy;
  const target = doc.getSnappedPosition({ x: point.x - w / 2, y: point.y - h / 2 });
  const src = doc._source;
  const before = { x: src.x, y: src.y, elevation: src.elevation };
  if (before.x === target.x && before.y === target.y)
    return { before, arrived: true, moved: false, settled: true };

  const waypoint: Record<string, unknown> = { x: target.x, y: target.y };
  if (opts.teleport) waypoint.action = "displace";
  const options: Record<string, unknown> = {};
  if (opts.ignoreWalls) options.constrainOptions = { ignoreWalls: true, ignoreCost: true };

  let timer = 0;
  let settled = false;
  await Promise.race([
    Promise.resolve(doc.move(waypoint, options)).finally(() => {
      settled = true;
    }),
    new Promise((resolve) => {
      timer = window.setTimeout(resolve, SETTLE_MS);
    }),
  ]).finally(() => window.clearTimeout(timer));

  const after = doc._source;
  return {
    before,
    arrived: after.x === target.x && after.y === target.y,
    moved: after.x !== before.x || after.y !== before.y,
    settled,
  };
}

/** Put a token back where it was, without animation (core's own revert uses the same shape). */
export function moveUndo(doc: any, before: MoveReport["before"]): UndoOp {
  return {
    op: "update",
    uuid: doc.uuid,
    data: { ...before, action: "displace" },
    options: { animate: false },
  };
}
