// The player verb subset (AGENTS.md READ FIRST item 5, step 3). A player asks through "Ask the
// Table"; the players' bot, running on the primary GM, may emit one of these for the asking
// player's own character. Every precondition is code: the token is theirs, the door is within reach
// and unlocked, the item is within reach and not another player's. The acting user comes from the
// socket sender, never from the model. Failure text for players reveals nothing their character
// could not know (a secret door is simply "no door within reach").

import { heldByFight } from "../combat/zone";
import { moveTokenTo, moveUndo, whatBlocks } from "./movement";
import { registerVerb } from "./registry";
import {
  besideToken,
  gridSize,
  normName,
  requireScene,
  resolveDoor,
  resolveDoorDestination,
  resolveEmbeddedItem,
  resolveJournal,
  resolvePlace,
  resolveToken,
  tokenNameKnownTo,
  type Place,
} from "./resolver";
import { VerbError, type UndoOp, type VerbContext, type VerbDefinition } from "./types";

const onScene = (ctx: VerbContext) => Boolean(ctx.scene);
const str = (v: unknown) => String(v ?? "");

/**
 * The asking player's own visible token on their scene: a named one, else the one they had selected,
 * else their only one. Several owned and none selected is a question, not a guess.
 */
function myToken(ctx: VerbContext, ref?: string): any {
  const scene = requireScene(ctx.scene, true);
  if (ref) return resolveToken(ref, scene, { ownedBy: ctx.user, visibleTo: ctx.user });
  const owned = [...(scene.tokens ?? [])].filter(
    (t: any) => !t.hidden && t.actor?.testUserPermission?.(ctx.user, "OWNER"),
  );
  const selected = owned.filter((t: any) => (ctx.speakers ?? []).some((s: any) => s?.id === t.id));
  if (selected.length === 1) return selected[0];
  if (selected.length > 1) {
    throw new VerbError(
      `${ctx.user?.name} had several tokens selected; which one acts is unclear.`,
      "You have more than one character selected — select the one who acts.",
    );
  }
  if (owned.length === 1) return owned[0];
  if (!owned.length) {
    throw new VerbError(
      `${ctx.user?.name} has no token on ${scene.name}.`,
      "You don't have a character on this map.",
    );
  }
  throw new VerbError(
    `${ctx.user?.name} owns several tokens here; which one acts is unclear.`,
    "You have more than one character here — select the one who acts, or say which.",
  );
}

/** Refused to a character who is in a fight; one outside it may come running (combat/zone.ts). */
function noCombat(args: Record<string, unknown>, ctx: VerbContext): string | null {
  let tok: any;
  try {
    tok = myToken(ctx, args.character ? str(args.character) : undefined);
  } catch {
    return null; // execute() says what is wrong
  }
  return heldByFight(tok) ? "Not during combat — do that on your turn, with the GM." : null;
}

/** Half the token's footprint plus a square: "within reach" for doors and things on the floor. */
function reachPx(token: any, scene: any): number {
  const g = gridSize(scene);
  return (Math.max(Number(token.width) || 1, Number(token.height) || 1) / 2) * g + g * 1.05;
}

function radiusPx(token: any, scene: any): number {
  return (Math.max(Number(token.width) || 1, Number(token.height) || 1) / 2) * gridSize(scene);
}

function doorVerb(name: "open_door" | "close_door"): VerbDefinition {
  const open = name === "open_door";
  return {
    name,
    audience: "player",
    summary: open
      ? "Open an unlocked door next to your character."
      : "Close an open door next to your character.",
    params: [
      {
        name: "door",
        type: "string",
        description: "a place or token next to the door, if there are several",
      },
      {
        name: "character",
        type: "string",
        description: "which of your characters, if you play several",
      },
    ],
    available: onScene,
    async execute(args, ctx) {
      const tok = myToken(ctx, args.character ? str(args.character) : undefined);
      const scene = tok.parent;
      const wall = resolveDoor(args.door ? str(args.door) : undefined, scene, {
        reachFrom: tok.getCenterPoint(),
        reach: reachPx(tok, scene),
        user: ctx.user,
      });
      const LOCKED = (globalThis as any).CONST?.WALL_DOOR_STATES?.LOCKED ?? 2;
      const prior = Number(wall.ds) || 0;
      if (prior === LOCKED) throw new VerbError(`The door is locked.`, "It's locked.");
      const ds = open ? 1 : 0;
      const word = open ? "open" : "closed";
      if (prior === ds) {
        return {
          summary: `${tok.name}'s door was already ${word}`,
          playerSummary: `The door is already ${word}.`,
          undo: [],
        };
      }
      await wall.update({ ds });
      return {
        summary: `${tok.name} ${open ? "opened" : "closed"} a door (wall ${wall.id})`,
        playerSummary: `${tok.name} ${open ? "opens" : "closes"} the door.`,
        undo: [{ op: "update", uuid: wall.uuid, data: { ds: prior } }],
      };
    },
  };
}

const PLAYER_VERBS: VerbDefinition[] = [
  {
    name: "move_my_token",
    audience: "player",
    summary:
      "Walk your character to a named place or next to someone (walls still block; not while they are in a fight).",
    params: [
      {
        name: "to",
        type: "string",
        required: true,
        description:
          'a named place, a token to walk up to, or a door ("the door", "the door to the west", "the far door")',
      },
      {
        name: "character",
        type: "string",
        description: "which of your characters, if you play several",
      },
    ],
    available: onScene,
    precondition: noCombat,
    async execute(args, ctx) {
      const tok = myToken(ctx, args.character ? str(args.character) : undefined);
      const scene = tok.parent;
      const to = str(args.to);
      let place: Place;
      try {
        place = resolvePlace(to, scene, ctx.user);
      } catch (err) {
        if (!/\b(door|doorway|gate)\b/i.test(to)) throw err;
        place = resolveDoorDestination(to, scene, tok.getCenterPoint());
      }
      if (place.token?.id === tok.id)
        throw new VerbError("Already there.", "You're already there.");
      const point = place.token ? besideToken(place.token, tok.getCenterPoint(), scene) : place;
      const r = await moveTokenTo(tok, point, {});
      if (!r.moved) {
        const blocker =
          whatBlocks([...(scene.walls ?? [])], tok.getCenterPoint(), point) ??
          "someone or something";
        throw new VerbError(
          `${tok.name} could not move toward ${place.label}: ${blocker} in the way.`,
          `${tok.name} can't set off toward ${place.label}: ${blocker} is in the way.`,
        );
      }
      const where = place.token ? `up to ${place.label}` : `to ${place.label}`;
      const blocker = r.arrived
        ? ""
        : (whatBlocks([...(scene.walls ?? [])], tok.getCenterPoint(), point) ??
          "someone or something");
      return {
        summary: `${tok.name} walked ${where}${r.arrived ? "" : ` (stopped partway: ${blocker} in the way)`}`,
        playerSummary: r.arrived
          ? `${tok.name} walks ${where}.`
          : `${tok.name} heads ${where} but stops partway: ${blocker} is in the way.`,
        undo: [moveUndo(tok, r.before)],
      };
    },
  },
  doorVerb("open_door"),
  doorVerb("close_door"),
  {
    name: "pick_up_item",
    audience: "player",
    summary:
      "Pick up an item from a chest, body or pile next to your character (not from another player; not while they are in a fight).",
    params: [
      { name: "item", type: "string", required: true, description: "the item's name" },
      {
        name: "from",
        type: "string",
        description: "the chest, creature or pile it is in, if there are several",
      },
      {
        name: "character",
        type: "string",
        description: "which of your characters, if you play several",
      },
    ],
    available: onScene,
    precondition: noCombat,
    async execute(args, ctx) {
      const tok = myToken(ctx, args.character ? str(args.character) : undefined);
      const scene = tok.parent;
      const mine = tok.getCenterPoint();
      const otherPlayers = [...(game.users ?? [])].filter(
        (u: any) => !u.isGM && u.id !== ctx.user?.id,
      );
      // A container the player names but cannot identify (its nameplate is hidden from them) is
      // no container to them at all: look at everything within reach instead, as they would.
      const named = args.from ? normName(args.from) : "";
      const known = (t: any) => tokenNameKnownTo(t, ctx.user) && normName(t.name).includes(named);
      const from =
        named && [...(scene.tokens ?? [])].some((t: any) => !t.hidden && known(t)) ? named : "";
      const containers = [...(scene.tokens ?? [])].filter((t: any) => {
        if (t.id === tok.id || t.hidden || !t.actor) return false;
        if (otherPlayers.some((u: any) => t.actor.testUserPermission?.(u, "OWNER"))) return false;
        if (from && !known(t)) return false;
        const c = t.getCenterPoint();
        return Math.hypot(c.x - mine.x, c.y - mine.y) <= reachPx(tok, scene) + radiusPx(t, scene);
      });
      const miss = "You don't see that within reach.";
      const hits: { container: any; item: any }[] = [];
      for (const c of containers) {
        try {
          hits.push({ container: c, item: resolveEmbeddedItem(str(args.item), c.actor, miss) });
        } catch {
          // Not in this one.
        }
      }
      if (!hits.length) throw new VerbError(`No reachable "${args.item}" for ${tok.name}.`, miss);
      if (hits.length > 1) {
        const names = hits.map((h) => h.container.name).join(", ");
        const known = hits
          .map((h) => (tokenNameKnownTo(h.container, ctx.user) ? h.container.name : "someone"))
          .join(", ");
        throw new VerbError(
          `"${args.item}" is in several places (${names}).`,
          `There's one in more than one place (${known}) — say which.`,
        );
      }
      const { container, item } = hits[0];
      const original = item.toObject();
      const copy = item.toObject();
      delete copy._id;
      const [created] = await tok.actor.createEmbeddedDocuments("Item", [copy]);
      if (!created) throw new VerbError("Foundry did not add the item.", "That didn't work.");
      await item.delete();
      const undo: UndoOp[] = [
        { op: "delete", uuid: created.uuid },
        { op: "create", documentName: "Item", parentUuid: container.actor.uuid, data: original },
      ];
      return {
        summary: `${tok.name} took ${item.name} from ${container.name}`,
        playerSummary: `${tok.name} picks up ${item.name}.`,
        undo,
      };
    },
  },
  {
    name: "read_journal",
    audience: "player",
    summary: "Open a journal entry the player is allowed to read on their own screen.",
    params: [
      { name: "journal", type: "string", required: true, description: "the journal entry's name" },
      { name: "page", type: "string", description: "a page name" },
    ],
    async execute(args, ctx) {
      const doc = resolveJournal(
        str(args.journal),
        args.page ? str(args.page) : undefined,
        ctx.user,
      );
      const Journal =
        (foundry as any).documents?.collections?.Journal ?? (globalThis as any).Journal;
      await Journal.show(doc, { force: false, users: [ctx.user.id] });
      return {
        summary: `Opened "${doc.name}" for ${ctx.user?.name}`,
        playerSummary: `Opened "${doc.name}".`,
        undo: [],
      };
    },
  },
];

export function registerCorePlayerVerbs(): void {
  for (const v of PLAYER_VERBS) registerVerb(v);
}
