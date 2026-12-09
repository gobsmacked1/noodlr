// Character portrait, token art and voice for tokens on the active scene (the actor editors).
//
// The unit of editing is a placed TOKEN, not an actor, so a GM can give each of five identical
// goblins its own look and voice. Scope rules (decided 2026-12-08):
//   - A GM changes only that token by default: for an unlinked token its portrait and voice go into
//     the token's own actor delta, its art onto the token.
//   - A player changes the token AND the sidebar actor by default, so future placements match.
//   - Either can flip that with "also update the actor in the sidebar".
//   - A linked token (normally a PC) has no per-token portrait or flags in Foundry: its portrait
//     and voice ARE the sidebar actor's, whatever the box says.
//
// Undo: each save records the prior value of every field it wrote, as a snapshot on the TOKEN's
// own flags (`flags.noodlr.editHistory.<kind>`, newest last, at most five). Undo replays the newest
// snapshot. On the token, because that is the one document every scope touches and every
// participant can read.

import { MODULE_ID } from "../constants";
import {
  getActorVoiceAllowPlayers,
  getImageAllowPlayers,
  getImageParams,
  IMAGE_KIND_META,
} from "../media/config";
import { expandPrompt, generateSceneImage } from "../media/image";
import { PORTRAIT_EXPAND_PROMPT, SHEET_NOTES_INSTRUCTION, TOKEN_EXPAND_PROMPT } from "../prompts";
import { sheetNotes } from "./sheet";
import { getMediaFolder, saveMedia, transcodeImage } from "../media/storage";

export type EditKind = "portrait" | "token" | "voice";
export const EDIT_KINDS: readonly EditKind[] = ["portrait", "token", "voice"];
export const HISTORY_DEPTH = 5;

export interface ActorVoice {
  /** TTS model slug; "" means the world's TTS model. */
  model: string;
  /** Voice name; "" means the model's default voice. */
  voice: string;
}

interface FieldChange {
  uuid: string;
  key: string;
  /** null = the field was unset (a flag), restored by removing it. */
  prior: unknown;
}

interface Snapshot {
  ts: number;
  by: string;
  changes: FieldChange[];
}

export function isEditKind(v: unknown): v is EditKind {
  return typeof v === "string" && (EDIT_KINDS as readonly string[]).includes(v);
}

/** Whether players may use this editor at all (the per-feature "Allow players" toggles). */
export function playersAllowed(kind: EditKind): boolean {
  return kind === "voice" ? getActorVoiceAllowPlayers() : getImageAllowPlayers(kind);
}

/**
 * Tokens on the ACTIVE scene this user may edit, alphabetical (ties by position, top-left first, so
 * "Goblin #1" is the same goblin every time the window opens). GMs get every token with an actor;
 * players only tokens whose actor they own.
 */
export function editableTokens(user: any): any[] {
  const scene = (game as any).scenes?.active;
  if (!scene || !user) return [];
  return [...(scene.tokens ?? [])]
    .filter((t: any) => t.actor && (user.isGM || t.actor.testUserPermission?.(user, "OWNER")))
    .sort(
      (a: any, b: any) => String(a.name).localeCompare(String(b.name)) || a.y - b.y || a.x - b.x,
    );
}

export function baseActor(token: any): any {
  return (game as any).actors?.get?.(token?.actorId) ?? null;
}

/** The actor's own voice, or null when it has none (it then speaks in its creature-type voice). */
export function actorVoiceOf(actor: any): ActorVoice | null {
  const raw = actor?.getFlag?.(MODULE_ID, "voice");
  if (!raw || typeof raw !== "object") return null;
  const v = sanitizeVoice(raw);
  return isEmptyVoice(v) ? null : v;
}

/** Nothing chosen: saving this removes the actor's own voice instead of storing a blank one. */
export function isEmptyVoice(v: ActorVoice): boolean {
  return !v.model && !v.voice;
}

export function sanitizeVoice(raw: any): ActorVoice {
  const s = (v: unknown) =>
    String(v ?? "")
      .trim()
      .slice(0, 120);
  // A pitch stored before 0.9.8 is dropped here: no speech API we use accepts one.
  return { model: s(raw?.model), voice: s(raw?.voice) };
}

/** The value a token currently shows for this editor (an image path, or a voice). */
export function currentValue(token: any, kind: EditKind): string | ActorVoice | null {
  if (kind === "portrait") return token.actor?.img ?? null;
  if (kind === "token") return token.texture?.src ?? null;
  return actorVoiceOf(token.actor);
}

/** The documents and fields a save writes, under the scope rules above. */
function targets(token: any, kind: EditKind, alsoSidebar: boolean): { doc: any; key: string }[] {
  const actor = token.actor;
  const base = baseActor(token);
  const separate = Boolean(base) && !token.actorLink;
  switch (kind) {
    case "portrait": {
      const out = [{ doc: actor, key: "img" }];
      if (alsoSidebar && separate) out.push({ doc: base, key: "img" });
      return out;
    }
    case "token": {
      const out = [{ doc: token, key: "texture.src" }];
      if (alsoSidebar && base) out.push({ doc: base, key: "prototypeToken.texture.src" });
      return out;
    }
    case "voice": {
      const out = [{ doc: actor, key: `flags.${MODULE_ID}.voice` }];
      if (alsoSidebar && separate) out.push({ doc: base, key: `flags.${MODULE_ID}.voice` });
      return out;
    }
  }
}

/** Documents a save would touch, for the access check. */
export function touchedDocuments(token: any, kind: EditKind, alsoSidebar: boolean): any[] {
  return targets(token, kind, alsoSidebar).map((t) => t.doc);
}

function getProp(doc: any, key: string): unknown {
  return (foundry as any).utils.getProperty(doc, key);
}

function historyOf(token: any, kind: EditKind): Snapshot[] {
  const h = token?.getFlag?.(MODULE_ID, "editHistory")?.[kind];
  return Array.isArray(h) ? h : [];
}

export function undoCount(token: any, kind: EditKind): number {
  return historyOf(token, kind).length;
}

async function writeField(doc: any, key: string, value: unknown): Promise<void> {
  const flagPrefix = `flags.${MODULE_ID}.`;
  if (value === null && key.startsWith(flagPrefix)) {
    await doc.unsetFlag(MODULE_ID, key.slice(flagPrefix.length));
    return;
  }
  // A whole replacement for the voice object; a merge would keep a stale field from before.
  if (key.startsWith(flagPrefix)) {
    await doc.unsetFlag(MODULE_ID, key.slice(flagPrefix.length)).catch(() => undefined);
  }
  await doc.update({ [key]: value });
}

/** Apply an edit and record what it replaced. Returns the new undo depth. */
export async function saveEdit(
  token: any,
  kind: EditKind,
  value: string | ActorVoice | null,
  alsoSidebar: boolean,
  by: string,
): Promise<number> {
  const plan = targets(token, kind, alsoSidebar);
  const changes: FieldChange[] = plan.map(({ doc, key }) => ({
    uuid: doc.uuid,
    key,
    prior: getProp(doc, key) ?? null,
  }));
  for (const { doc, key } of plan) await writeField(doc, key, value);
  const history = [...historyOf(token, kind), { ts: Date.now(), by, changes }].slice(
    -HISTORY_DEPTH,
  );
  await token.update({ [`flags.${MODULE_ID}.editHistory.${kind}`]: history });
  return history.length;
}

/** Restore the newest snapshot. Returns the remaining undo depth. */
export async function undoEdit(token: any, kind: EditKind): Promise<number> {
  const history = historyOf(token, kind);
  const last = history.at(-1);
  if (!last) throw new Error("Nothing to undo.");
  for (const c of [...last.changes].reverse()) {
    const doc = await (globalThis as any).fromUuid(c.uuid);
    if (!doc) throw new Error(`${c.uuid} no longer exists.`);
    await writeField(doc, c.key, c.prior);
  }
  const rest = history.slice(0, -1);
  await token.update({ [`flags.${MODULE_ID}.editHistory.${kind}`]: rest });
  return rest.length;
}

export interface ArtOptions {
  /** Fold the character sheet (traits, biography, inventory) into the prompt. */
  useSheet?: boolean;
  /** Send a current picture as a starting image. */
  useStarter?: boolean;
  /** Which picture starts it: the character's portrait or the token art. Defaults to the editor's own. */
  starterSource?: "portrait" | "token";
}

export interface ArtResult {
  path: string;
  /** What actually went into it — each can be refused by the setup (no chat model, a model
   *  that takes no starting image, a default icon). */
  usedSheet: boolean;
  usedStarter: boolean;
  /** A token was asked for (and the model can return) a real transparent background. */
  transparent: boolean;
}

const STARTER_MAX_SIDE = 1024;

/**
 * The current picture as a starting image: a same-origin file scaled to at most 1024 px and
 * inlined (OpenRouter cannot reach a server on a home network), or an https URL as-is when the
 * browser may not read its pixels. Null for a default icon or anything unreadable.
 */
export async function starterImage(src: string | null | undefined): Promise<string | null> {
  const s = String(src ?? "").trim();
  if (!s || /\.svg(\?|$)/i.test(s) || /^icons\//.test(s)) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("unreadable"));
      img.src = s;
    });
    const scale = Math.min(1, STARTER_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  } catch {
    return /^https:\/\//i.test(s) ? s : null;
  }
}

/** Generate a portrait or token image for `token` and save it (GM client: it needs upload rights). */
export async function generateArt(
  kind: "portrait" | "token",
  description: string,
  token: any,
  opts: ArtOptions = {},
): Promise<ArtResult> {
  const meta = IMAGE_KIND_META[kind];
  let subject = description;
  let usedSheet = false;
  if (opts.useSheet) {
    const notes = sheetNotes(token?.actor);
    if (notes) {
      const params = getImageParams(kind);
      const base =
        params.systemPrompt.trim() ||
        (kind === "portrait" ? PORTRAIT_EXPAND_PROMPT : TOKEN_EXPAND_PROMPT);
      const input = `Description: ${description}\n\nCharacter sheet:\n${notes}`;
      const written = await expandPrompt(input, `${base}\n\n${SHEET_NOTES_INSTRUCTION}`);
      // expandPrompt hands its input back when there is no chat model or the call failed; raw
      // sheet text is a poor image prompt, so fall back to the description alone.
      if (written !== input) {
        subject = written;
        usedSheet = true;
      }
    }
  }
  const source = opts.starterSource ?? kind;
  const starter = opts.useStarter
    ? await starterImage(currentValue(token, source) as string)
    : null;
  const result = await generateSceneImage(subject, {
    kind,
    expanded: usedSheet,
    references: starter ? [starter] : undefined,
  });
  const { blob, ext } = await transcodeImage(result.src, { format: "webp" });
  const path = await saveMedia(blob, description.slice(0, 40) || kind, {
    subfolder: meta.subfolder,
    ext,
  });
  if (!path) throw new Error("The image was generated but could not be saved.");
  return {
    path,
    usedSheet,
    usedStarter: Boolean(result.usedReference),
    transparent: Boolean(result.transparent),
  };
}

/** An image path this module wrote into this world's media folder; nothing else may be saved. */
export function isOwnMediaPath(path: unknown): path is string {
  if (typeof path !== "string" || !path || /^data:/i.test(path)) return false;
  const folder = getMediaFolder();
  try {
    const url = new URL(path, window.location.origin);
    if (url.origin !== window.location.origin) return false;
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    return rel.startsWith(`${folder}/`) && !rel.includes("..");
  } catch {
    return false;
  }
}

/**
 * Whether `user` may make this edit. GMs always; a player only when the feature allows players,
 * the token is on the active scene, and they own every document the save would write.
 */
export function mayEdit(
  user: any,
  token: any,
  kind: EditKind,
  alsoSidebar: boolean,
): string | null {
  if (!token?.parent?.active) return "That token is not on the active scene.";
  if (user?.isGM) return null;
  if (!playersAllowed(kind)) return "The GM has not allowed players to change this.";
  const docs = touchedDocuments(token, kind, alsoSidebar);
  if (!docs.every((d) => d?.testUserPermission?.(user, "OWNER"))) {
    return "You can only change characters you own.";
  }
  return null;
}
