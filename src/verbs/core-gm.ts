// Core GM verbs: everything a Foundry GM can press with core API only (no game-system paths —
// those belong in a verb pack). Each resolves its targets through the fail-closed resolver, calls
// Foundry's own method, and returns the undo steps the ledger stores.

import { MODULE_ID } from "../constants";
import { getAssistantName } from "../chat/assistant";
import { renderMarkdown } from "../util/markdown";
import { speakerFor } from "../util/speaker";
import { getTtsEnabled } from "../media/config";
import { speakForActor } from "../media/creature-voice";
import { generateSceneImage } from "../media/image";
import { saveMedia, transcodeImage } from "../media/storage";
import { vitalsUndo } from "./ledger";
import { registerVerb } from "./registry";
import { moveTokenTo, moveUndo } from "./movement";
import {
  besideToken,
  requireScene,
  resolveActor,
  resolveActorTarget,
  resolveDoor,
  resolveEmbeddedItem,
  resolveItemSource,
  resolveJournal,
  resolveLight,
  resolvePlace,
  resolveScene,
  resolveStatus,
  resolveToken,
  resolveUsers,
} from "./resolver";
import { VerbError, type VerbContext, type VerbDefinition, type VerbOutcome } from "./types";

const onScene = (ctx: VerbContext) => Boolean(ctx.scene);
const str = (v: unknown) => String(v ?? "");
const clip = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function journalClass(): any {
  return (foundry as any).documents?.collections?.Journal ?? (globalThis as any).Journal;
}

async function moveVerb(
  args: Record<string, unknown>,
  ctx: VerbContext,
  teleport: boolean,
): Promise<VerbOutcome> {
  const scene = requireScene(ctx.scene);
  const doc = resolveToken(str(args.token), scene);
  const place = resolvePlace(str(args.to), scene);
  if (place.token?.id === doc.id) throw new VerbError(`${doc.name} is already there.`);
  const point = place.token ? besideToken(place.token, doc.getCenterPoint(), scene) : place;
  let r = await moveTokenTo(doc, point, { teleport, ignoreWalls: true });
  // A walk the system refused outright (e.g. a creature in the way under the system's movement
  // rules) is the GM's order all the same: put the token there. A paused walk is left alone.
  const blocked = !teleport && !r.moved && !r.arrived && r.settled;
  if (blocked) r = await moveTokenTo(doc, point, { teleport: true });
  if (!r.moved && !r.arrived) {
    throw new VerbError(`${doc.name} did not move (the movement was prevented or paused).`);
  }
  const where = place.token ? `next to ${place.label}` : `to ${place.label}`;
  if (!r.moved) {
    return {
      summary: `${doc.name} was already ${where.replace(/^to /, "at ")}; nothing moved`,
      undo: [],
    };
  }
  const verb = teleport ? "Teleported" : blocked ? "Placed" : "Moved";
  const partial = r.arrived ? "" : " (stopped short; a region or a creature in the way halted it)";
  const why = blocked ? " (it could not walk there: the way was blocked)" : "";
  return {
    summary: `${verb} ${doc.name} ${blocked ? where.replace(/^to /, "at ") : where}${partial}${why}`,
    undo: [moveUndo(doc, r.before)],
  };
}

const DOOR_STATES: Record<string, number> = { open: 1, closed: 0, unlocked: 0, locked: 2 };

async function handoutFolder(): Promise<any> {
  const existing = [...(game.folders ?? [])].find(
    (f: any) => f.type === "JournalEntry" && f.getFlag?.(MODULE_ID, "handouts") === true,
  );
  if (existing) return existing;
  const Folder = (globalThis as any).Folder;
  return Folder.create({
    name: "Noodlr Handouts",
    type: "JournalEntry",
    flags: { [MODULE_ID]: { handouts: true } },
  });
}

async function handoutImage(description: string, title: string): Promise<string> {
  const result = await generateSceneImage(description, { kind: "image" });
  const { blob, ext } = await transcodeImage(result.src, { format: "webp" });
  const path = await saveMedia(blob, title, { subfolder: "handouts", ext });
  if (!path) throw new Error("the image could not be saved");
  return path;
}

/** A shareable image path: a relative data path or same-origin URL, never a third-party host. */
function safeImageSrc(src: string): string | null {
  const s = src.trim();
  if (!s || /^data:/i.test(s)) return null;
  try {
    const url = new URL(s, window.location.origin);
    return url.origin === window.location.origin ? s : null;
  } catch {
    return null;
  }
}

/** The picture for "show them X": a token's or actor's portrait, a journal image, an item's icon. */
function imageOf(ref: string, scene: any): { src: string; title: string } {
  try {
    const { actor, token } = resolveActorTarget(ref, scene);
    const src = actor?.img || token?.texture?.src;
    if (src) return { src, title: actor?.name ?? token?.name ?? ref };
  } catch (err) {
    if (!(err instanceof VerbError) || !err.message.startsWith("No ")) throw err;
  }
  try {
    const doc = resolveJournal(ref);
    const page =
      doc.documentName === "JournalEntryPage"
        ? doc
        : [...(doc.pages ?? [])].find((p: any) => p.type === "image" && p.src);
    if (page?.src) return { src: page.src, title: page.name ?? doc.name };
  } catch (err) {
    if (!(err instanceof VerbError) || !err.message.startsWith("No ")) throw err;
  }
  const item = [...(game.items ?? [])].find(
    (i: any) => i.name?.toLowerCase() === ref.toLowerCase(),
  );
  if (item?.img) return { src: item.img, title: item.name };
  throw new VerbError(`Nothing called "${ref}" has an image to show.`);
}

const GM_VERBS: VerbDefinition[] = [
  {
    name: "move_token",
    audience: "gm",
    summary:
      "Walk a token to a named place, or next to another token. Ignores walls, like a GM drag.",
    params: [
      { name: "token", type: "string", required: true, description: "token name or id" },
      {
        name: "to",
        type: "string",
        required: true,
        description: "named place, or a token to stand beside",
      },
    ],
    available: onScene,
    execute: (a, c) => moveVerb(a, c, false),
  },
  {
    name: "teleport_token",
    audience: "gm",
    summary: "Move a token instantly, without animation or path.",
    params: [
      { name: "token", type: "string", required: true, description: "token name or id" },
      {
        name: "to",
        type: "string",
        required: true,
        description: "named place, or a token to appear beside",
      },
    ],
    available: onScene,
    execute: (a, c) => moveVerb(a, c, true),
  },
  {
    name: "place_token",
    audience: "gm",
    summary: "Put a new token for a world actor on the scene.",
    params: [
      {
        name: "actor",
        type: "string",
        required: true,
        description: "actor name or id from the Actors directory",
      },
      {
        name: "at",
        type: "string",
        required: true,
        description: "named place, or a token to appear beside",
      },
      { name: "hidden", type: "boolean", description: "true to place it hidden from players" },
    ],
    available: onScene,
    async execute(args, ctx) {
      const scene = requireScene(ctx.scene);
      const actor = resolveActor(str(args.actor));
      const place = resolvePlace(str(args.at), scene);
      const td = await actor.getTokenDocument({}, { parent: scene });
      const grid = scene.grid;
      // Beside a token with no mover to face: stand one square to its east.
      const point = place.token
        ? besideToken(place.token, { x: place.x + 1, y: place.y }, scene)
        : place;
      const w = (Number(td.width) || 1) * (Number(grid?.sizeX ?? grid?.size) || 100);
      const h = (Number(td.height) || 1) * (Number(grid?.sizeY ?? grid?.size) || 100);
      const snapped = td.getSnappedPosition({ x: point.x - w / 2, y: point.y - h / 2 });
      const data = td.toObject();
      data.x = snapped.x;
      data.y = snapped.y;
      if (args.hidden) data.hidden = true;
      const [created] = await scene.createEmbeddedDocuments("Token", [data]);
      if (!created) throw new VerbError(`Foundry did not create a token for ${actor.name}.`);
      const hidden = args.hidden ? " (hidden)" : "";
      return {
        summary: `Placed ${created.name} ${place.token ? "next to" : "at"} ${place.label}${hidden}`,
        modelNote: `this is the only token it created; its id is ${created.id} if you need to tell it apart`,
        undo: [{ op: "delete", uuid: created.uuid }],
      };
    },
  },
  {
    name: "remove_token",
    audience: "gm",
    summary: "Take a token off the scene (the actor stays in the directory).",
    params: [{ name: "token", type: "string", required: true, description: "token name or id" }],
    available: onScene,
    async execute(args, ctx) {
      const scene = requireScene(ctx.scene);
      const doc = resolveToken(str(args.token), scene);
      const data = doc.toObject();
      const vitals = vitalsUndo(doc);
      await doc.delete();
      return {
        summary: `Removed ${doc.name} from ${scene.name}`,
        undo: [
          ...(vitals ? [vitals] : []),
          { op: "create", documentName: "Token", parentUuid: scene.uuid, data },
        ],
      };
    },
  },
  {
    name: "toggle_door",
    audience: "gm",
    summary: "Open, close, lock or unlock a door.",
    params: [
      {
        name: "door",
        type: "string",
        required: true,
        description: "a named place or token next to the door, or its wall id",
      },
      {
        name: "state",
        type: "string",
        required: true,
        description: "open | closed | locked | unlocked",
      },
    ],
    available: onScene,
    async execute(args, ctx) {
      const state = str(args.state).toLowerCase();
      if (!(state in DOOR_STATES))
        throw new VerbError(`Door state must be open, closed, locked or unlocked.`);
      const wall = resolveDoor(str(args.door), ctx.scene);
      const prior = Number(wall.ds) || 0;
      const ds = DOOR_STATES[state];
      if (prior === ds)
        return { summary: `The door near ${args.door} was already ${state}`, undo: [] };
      await wall.update({ ds });
      return {
        summary: `Door near ${args.door}: ${state}`,
        undo: [{ op: "update", uuid: wall.uuid, data: { ds: prior } }],
      };
    },
  },
  {
    name: "toggle_light",
    audience: "gm",
    summary: "Switch a placed light on or off.",
    params: [
      {
        name: "light",
        type: "string",
        required: true,
        description: "a named place or token next to the light, or its id",
      },
      { name: "on", type: "boolean", required: true, description: "true for on, false for off" },
    ],
    available: onScene,
    async execute(args, ctx) {
      const light = resolveLight(str(args.light), ctx.scene);
      const hidden = !args.on;
      const prior = Boolean(light.hidden);
      const word = args.on ? "on" : "off";
      if (prior === hidden)
        return { summary: `The light near ${args.light} was already ${word}`, undo: [] };
      await light.update({ hidden });
      return {
        summary: `Light near ${args.light}: ${word}`,
        undo: [{ op: "update", uuid: light.uuid, data: { hidden: prior } }],
      };
    },
  },
  {
    name: "give_item",
    audience: "gm",
    summary: "Give a character a copy of an item from the Items directory or a compendium.",
    params: [
      { name: "item", type: "string", required: true, description: "item name, or its uuid" },
      { name: "to", type: "string", required: true, description: "token or actor name" },
    ],
    async execute(args, ctx) {
      const uuid = await resolveItemSource(str(args.item));
      const source = await (globalThis as any).fromUuid(uuid);
      if (!source) throw new VerbError(`Could not load ${args.item}.`);
      const { actor } = resolveActorTarget(str(args.to), ctx.scene);
      const data = source.toObject();
      delete data._id;
      delete data.folder;
      const [created] = await actor.createEmbeddedDocuments("Item", [data]);
      if (!created) throw new VerbError(`Foundry did not add ${source.name} to ${actor.name}.`);
      return {
        summary: `Gave ${created.name} to ${actor.name}`,
        undo: [{ op: "delete", uuid: created.uuid }],
      };
    },
  },
  {
    name: "take_item",
    audience: "gm",
    summary: "Remove an item from a character's inventory.",
    params: [
      { name: "item", type: "string", required: true, description: "item name or id" },
      { name: "from", type: "string", required: true, description: "token or actor name" },
    ],
    async execute(args, ctx) {
      const { actor } = resolveActorTarget(str(args.from), ctx.scene);
      const item = resolveEmbeddedItem(str(args.item), actor);
      const data = item.toObject();
      await item.delete();
      return {
        summary: `Took ${item.name} from ${actor.name}`,
        undo: [{ op: "create", documentName: "Item", parentUuid: actor.uuid, data }],
      };
    },
  },
  ...(["apply_status", "remove_status"] as const).map((name): VerbDefinition => ({
    name,
    audience: "gm",
    summary:
      name === "apply_status"
        ? "Mark a creature with a status (only on the GM's order; never decide one yourself)."
        : "Clear a status from a creature.",
    params: [
      { name: "target", type: "string", required: true, description: "token or actor name" },
      {
        name: "status",
        type: "string",
        required: true,
        description: "status name or id as Foundry lists it",
      },
    ],
    async execute(args, ctx) {
      const active = name === "apply_status";
      const { actor } = resolveActorTarget(str(args.target), ctx.scene);
      const status = resolveStatus(str(args.status));
      if (Boolean(actor.statuses?.has?.(status.id)) === active) {
        return {
          summary: `${actor.name} ${active ? "already has" : "does not have"} ${status.name}`,
          undo: [],
        };
      }
      await actor.toggleStatusEffect(status.id, { active });
      return {
        summary: `${active ? "Applied" : "Removed"} ${status.name} ${active ? "to" : "from"} ${actor.name}`,
        undo: [{ op: "status", actorUuid: actor.uuid, statusId: status.id, active: !active }],
      };
    },
  })),
  {
    name: "show_journal",
    audience: "gm",
    summary: "Open a journal entry or page on players' screens.",
    params: [
      { name: "journal", type: "string", required: true, description: "journal entry name or id" },
      { name: "page", type: "string", description: "page name, to show one page" },
      { name: "to", type: "string", description: "player or character names; default everyone" },
    ],
    async execute(args) {
      const doc = resolveJournal(str(args.journal), args.page ? str(args.page) : undefined);
      const users = resolveUsers(args.to as string | undefined);
      await journalClass().show(doc, { force: true, users });
      return {
        summary: `Showed "${doc.name}" to ${users.length ? args.to : "everyone"}`,
        undo: [],
      };
    },
  },
  {
    name: "show_image",
    audience: "gm",
    summary: "Show players a picture: a character's portrait, a journal image or an item's art.",
    params: [
      {
        name: "of",
        type: "string",
        description: "token, actor, journal or item whose picture to show",
      },
      {
        name: "src",
        type: "string",
        description: "an image path on this server, if the GM gave one",
      },
      { name: "title", type: "string", description: "caption" },
      { name: "to", type: "string", description: "player or character names; default everyone" },
    ],
    async execute(args, ctx) {
      let src: string | null;
      let title = str(args.title);
      if (args.src) {
        src = safeImageSrc(str(args.src));
        if (!src) throw new VerbError("Only images stored on this Foundry server can be shown.");
      } else if (args.of) {
        const found = imageOf(str(args.of), ctx.scene);
        src = found.src;
        title ||= found.title;
      } else {
        throw new VerbError("show_image needs `of` or `src`.");
      }
      const users = resolveUsers(args.to as string | undefined);
      journalClass().showImage(src, { users, title, showTitle: Boolean(title) });
      return {
        summary: `Showed ${title || "an image"} to ${users.length ? args.to : "everyone"}`,
        undo: [],
      };
    },
  },
  {
    name: "pull_to_scene",
    audience: "gm",
    summary: "Bring players' views to a scene (does not activate it).",
    params: [
      { name: "scene", type: "string", description: "scene name; default the GM's current scene" },
      {
        name: "to",
        type: "string",
        description: "player or character names; default every player",
      },
    ],
    async execute(args, ctx) {
      const scene = args.scene ? resolveScene(str(args.scene)) : requireScene(ctx.scene);
      const named = resolveUsers(args.to as string | undefined);
      const ids = named.length
        ? named
        : [...(game.users ?? [])].filter((u: any) => !u.isGM && u.active).map((u: any) => u.id);
      if (!ids.length) throw new VerbError("No players are connected to pull.");
      scene.pullUsers(ids);
      return {
        summary: `Pulled ${named.length ? args.to : "every player"} to ${scene.name}`,
        undo: [],
      };
    },
  },
  {
    name: "whisper",
    audience: "gm",
    summary: "Send a private chat message to particular players.",
    params: [
      {
        name: "to",
        type: "string",
        required: true,
        description: "player or character names, or gm",
      },
      { name: "text", type: "string", required: true, description: "the message", maxLength: 2000 },
    ],
    async execute(args) {
      let ids = resolveUsers(str(args.to));
      if (!ids.length)
        ids = [...(game.users ?? [])].filter((u: any) => !u.isGM).map((u: any) => u.id);
      const ChatMessage = (globalThis as any).ChatMessage;
      const msg = await ChatMessage.create({
        content: renderMarkdown(str(args.text)),
        whisper: ids,
        speaker: { alias: getAssistantName() },
        flags: { [MODULE_ID]: { verb: "whisper" } },
      });
      return {
        summary: `Whispered to ${args.to}: "${clip(str(args.text))}"`,
        undo: [{ op: "delete", uuid: msg.uuid }],
      };
    },
  },
  {
    name: "say",
    audience: "gm",
    summary:
      "Speak a line as a character: posted in chat as them and read aloud in their creature voice. Use it for an NPC's own words instead of quoting them in narration.",
    params: [
      { name: "speaker", type: "string", required: true, description: "token or actor name" },
      {
        name: "text",
        type: "string",
        required: true,
        description: "exactly what they say",
        maxLength: 2000,
      },
    ],
    async execute(args, ctx) {
      const { actor, token } = resolveActorTarget(str(args.speaker), ctx.scene);
      const text = str(args.text);
      const ChatMessage = (globalThis as any).ChatMessage;
      const IC = (globalThis as any).CONST?.CHAT_MESSAGE_STYLES?.IC;
      const msg = await ChatMessage.create({
        content: renderMarkdown(text),
        speaker: speakerFor(token ?? actor),
        ...(IC !== undefined ? { style: IC } : {}),
        flags: { [MODULE_ID]: { verb: "say" } },
      });
      if (getTtsEnabled()) void speakForActor(text, actor, { shared: true });
      const name = token?.name ?? actor.name;
      return { summary: `${name} said "${clip(text)}"`, undo: [{ op: "delete", uuid: msg.uuid }] };
    },
  },
  {
    name: "create_handout",
    audience: "gm",
    summary:
      "Write a handout (letter, notice, map legend) as a journal entry, with an optional generated picture, and show it.",
    params: [
      {
        name: "title",
        type: "string",
        required: true,
        description: "handout title",
        maxLength: 120,
      },
      {
        name: "text",
        type: "string",
        required: true,
        description: "the handout's text (markdown)",
        maxLength: 8000,
      },
      {
        name: "image",
        type: "string",
        description: "a description to generate a picture from",
        maxLength: 1000,
      },
      {
        name: "show",
        type: "string",
        description: "player or character names, everyone (default), or none",
      },
    ],
    async execute(args) {
      const title = str(args.title);
      const CONSTS = (globalThis as any).CONST;
      const NONE = CONSTS?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
      const OBSERVER = CONSTS?.DOCUMENT_OWNERSHIP_LEVELS?.OBSERVER ?? 2;
      const hidden = /^none$/i.test(str(args.show));
      const users = hidden ? [] : resolveUsers(args.show as string | undefined);

      let imagePath: string | null = null;
      let imageNote = "";
      if (args.image) {
        try {
          imagePath = await handoutImage(str(args.image), title);
        } catch (err) {
          imageNote = ` (no picture: ${err instanceof Error ? err.message : String(err)})`;
        }
      }

      const ownership: Record<string, number> = {
        default: hidden || users.length ? NONE : OBSERVER,
      };
      for (const id of users) ownership[id] = OBSERVER;
      const pages: Record<string, unknown>[] = [];
      if (imagePath) pages.push({ name: title, type: "image", src: imagePath });
      pages.push({ name: title, type: "text", text: { content: renderMarkdown(str(args.text)) } });
      const folder = await handoutFolder().catch(() => null);
      const JournalEntry = (globalThis as any).JournalEntry;
      const entry = await JournalEntry.create({
        name: title,
        folder: folder?.id ?? null,
        ownership,
        pages,
        flags: { [MODULE_ID]: { handout: true } },
      });
      if (!entry) throw new VerbError("Foundry did not create the handout.");
      if (!hidden) await journalClass().show(entry, { force: true, users });
      const shown = hidden
        ? "kept for the GM"
        : `shown to ${users.length ? args.show : "everyone"}`;
      return {
        summary: `Created handout "${title}", ${shown}${imageNote}`,
        undo: [{ op: "delete", uuid: entry.uuid }],
      };
    },
  },
];

export function registerCoreGmVerbs(): void {
  for (const v of GM_VERBS) registerVerb(v);
}
