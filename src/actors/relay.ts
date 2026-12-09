// Actor editors: the request path. A GM acts on their own client. A player's Generate / Save / Undo
// goes to the primary GM over the module socket, because players cannot upload files (generated
// art has to be saved somewhere) and because the GM side re-checks every request itself: the
// sender is the socket's authenticated user, never a name in the payload, and `mayEdit` decides.

import { SOCKET, warn } from "../constants";
import { isPrimaryGM } from "../util/gm";
import { sanitizeUserText } from "../util/sanitize";
import {
  generateArt,
  isEditKind,
  isEmptyVoice,
  isOwnMediaPath,
  mayEdit,
  sanitizeVoice,
  saveEdit,
  undoEdit,
  undoCount,
  type ActorVoice,
  type EditKind,
} from "./art";

export const ART_OP = "art-op" as const;
export const ART_RESULT = "art-result" as const;

export interface ArtOp {
  type: typeof ART_OP;
  requestId: string;
  op: "generate" | "save" | "undo";
  kind: EditKind;
  tokenUuid: string;
  description?: string;
  path?: string;
  voice?: ActorVoice;
  alsoSidebar?: boolean;
  useSheet?: boolean;
  useStarter?: boolean;
  starterSource?: "portrait" | "token";
}

export interface ArtResult {
  type: typeof ART_RESULT;
  requestId: string;
  ok: boolean;
  path?: string;
  /** For a generate: whether the sheet and the starting image actually went in. */
  usedSheet?: boolean;
  usedStarter?: boolean;
  transparent?: boolean;
  error?: string;
  /** Undo depth after a save or undo. */
  undo?: number;
}

/** Image generation is slow; a relayed one waits this long before giving up. */
const TIMEOUT_MS = 180_000;
/** One generation per player per this many ms: each one is a paid call on the GM's key. */
const GENERATE_COOLDOWN_MS = 15_000;
const REQUEST_ID = /^[\w-]{1,64}$/;

const pending = new Map<string, (r: ArtResult) => void>();
const lastGenerate = new Map<string, number>();

function randomId(): string {
  return (foundry as any)?.utils?.randomID?.() ?? Math.random().toString(36).slice(2);
}

/** Run an edit: locally for a GM, through the primary GM for a player. Never throws. */
export async function runArtOp(op: Omit<ArtOp, "type" | "requestId">): Promise<ArtResult> {
  const full: ArtOp = { ...op, type: ART_OP, requestId: randomId() };
  if (game.user?.isGM) return handleArtOp(full, game.user);
  if (!(game.users as any)?.activeGM) {
    return {
      type: ART_RESULT,
      requestId: full.requestId,
      ok: false,
      error: game.i18n.localize("NOODLR.Players.NoGM"),
    };
  }
  return new Promise<ArtResult>((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(full.requestId);
      resolve({
        type: ART_RESULT,
        requestId: full.requestId,
        ok: false,
        error: game.i18n.localize("NOODLR.ActorEditor.NoAnswer"),
      });
    }, TIMEOUT_MS);
    pending.set(full.requestId, (r) => {
      window.clearTimeout(timer);
      resolve(r);
    });
    game.socket?.emit(SOCKET, full);
  });
}

/** Every client: a GM's answer to some player's request; only the asker has it pending. */
export function handleArtResultSocket(data: unknown, sender: { isGM?: boolean } | undefined): void {
  if (!sender?.isGM) return;
  const r = data as ArtResult;
  const done = typeof r?.requestId === "string" ? pending.get(r.requestId) : undefined;
  if (!done) return;
  pending.delete(r.requestId);
  done(r);
}

/** Primary GM: a player's request. */
export async function handleArtOpSocket(data: unknown, sender: any): Promise<void> {
  if (!isPrimaryGM() || !sender || sender.isGM) return;
  const d = data as Partial<ArtOp>;
  if (typeof d?.requestId !== "string" || !REQUEST_ID.test(d.requestId)) return;
  const result = await handleArtOp(d as ArtOp, sender);
  game.socket?.emit(SOCKET, result);
}

/** Validate and perform one edit as `user`. */
export async function handleArtOp(op: ArtOp, user: any): Promise<ArtResult> {
  const reply = (r: Partial<ArtResult>): ArtResult => ({
    type: ART_RESULT,
    requestId: op.requestId,
    ok: false,
    ...r,
  });
  try {
    if (!isEditKind(op.kind) || !["generate", "save", "undo"].includes(String(op.op))) {
      return reply({ error: "Malformed request." });
    }
    const token =
      typeof op.tokenUuid === "string" ? (globalThis as any).fromUuidSync?.(op.tokenUuid) : null;
    if (token?.documentName !== "Token") return reply({ error: "That token no longer exists." });
    const alsoSidebar = Boolean(op.alsoSidebar);
    const refusal = mayEdit(user, token, op.kind, op.op === "save" ? alsoSidebar : false);
    if (refusal) return reply({ error: refusal });

    if (op.op === "generate") {
      if (op.kind === "voice") return reply({ error: "Voices are not generated." });
      const description = sanitizeUserText(op.description, { maxLength: 1000 });
      if (!description) return reply({ error: "Describe the picture first." });
      if (!user.isGM) {
        const since = Date.now() - (lastGenerate.get(user.id) ?? 0);
        if (since < GENERATE_COOLDOWN_MS) {
          const wait = Math.ceil((GENERATE_COOLDOWN_MS - since) / 1000);
          return reply({
            error: game.i18n.format("NOODLR.ActorEditor.Cooldown", { seconds: wait }),
          });
        }
        lastGenerate.set(user.id, Date.now());
      }
      const art = await generateArt(op.kind, description, token, {
        useSheet: Boolean(op.useSheet),
        useStarter: Boolean(op.useStarter),
        // Portrait art starts only from the portrait; a token may start from either picture.
        starterSource:
          op.kind === "token" && op.starterSource === "portrait" ? "portrait" : op.kind,
      });
      return reply({
        ok: true,
        path: art.path,
        usedSheet: art.usedSheet,
        usedStarter: art.usedStarter,
        transparent: art.transparent,
      });
    }

    if (op.op === "save") {
      let value: string | ActorVoice | null;
      if (op.kind === "voice") {
        const v = sanitizeVoice(op.voice);
        value = isEmptyVoice(v) ? null : v;
      } else if (isOwnMediaPath(op.path)) value = op.path;
      else return reply({ error: "Only an image generated here can be saved." });
      const undo = await saveEdit(token, op.kind, value, alsoSidebar, String(user.name ?? "?"));
      return reply({ ok: true, undo });
    }

    if (undoCount(token, op.kind) === 0) return reply({ error: "Nothing to undo." });
    const undo = await undoEdit(token, op.kind);
    return reply({ ok: true, undo });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warn(`actor editor: ${op.op} ${op.kind} for ${user?.name ?? "?"} failed: ${msg}`);
    return reply({ error: msg });
  }
}
