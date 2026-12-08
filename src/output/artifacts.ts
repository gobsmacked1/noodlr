// Retry / Reject controls + deferred RAG commit for AI-generated media outputs (image, music,
// video). Each output is posted as a chat card carrying a `noodlr.artifact` flag, and because
// Foundry syncs chat messages to every client we get the cross-client coordination for free:
//
//  - Every client draws Retry/Reject on the card, but only for the DM or the user who generated
//    it (the author). Each client independently disables the controls at
//    `message.timestamp + RETRY_WINDOW_MS`, so the 60 s window starts the moment the finished
//    output is displayed and needs no broadcast.
//  - Only the GM writes to RAG, so only the GM schedules the deferred commit (from the
//    createChatMessage hook) and cancels it if the card is deleted (Reject / Retry-replace).
//    "The GM" means the PRIMARY one: these hooks fire on every connected GM, so an assistant GM
//    being online would otherwise double-ingest the artifact and double-delete the card.
//  - Players can't delete chat messages or edit the GM's playlists, so a player's Retry/Reject
//    asks the GM to "retire" the card over the module socket; the GM performs the delete + any
//    cleanup (e.g. removing a generated music track).
//
// Retry = retire the current output + regenerate from the stored spec (a fresh card, fresh
// window). Reject = retire only, committing nothing. After the window closes the GM commits and
// the controls vanish; a DM can still prune RAG by hand afterwards.

import { MODULE_ID, SOCKET, RETRY_WINDOW_MS, log } from "../constants";
import { getRagClient, isRagEnabled, getEmbedOverride } from "../rag/config";
import { IMPORTANCE } from "../rag/importance";
import { canWrite, isSiloId, type SiloId } from "../rag/silos";
import { setLedgerEntry, type LedgerEntry } from "../media/storage";
import type { ImageKind } from "../media/config";
import { bumpStats } from "../util/stats";
import { isPrimaryGM } from "../util/gm";
import { attachMapSceneButton } from "../media/map-scene";

/** Everything needed to reproduce an output when the user hits Retry. */
export interface RegenSpec {
  fn: "image" | "music" | "video";
  kind?: ImageKind;
  description: string;
  entityKey?: string;
  seconds?: number;
  /** GM-prep output: a Retry must stay hidden too, never broadcast. */
  hidden?: boolean;
}

/** What the GM commits to memory when the window closes (all optional/best-effort). */
export interface ArtifactCommit {
  /** A document to ingest into a RAG silo (the prompt/seed metadata for continuity). */
  rag?: { silo: SiloId; text: string; metadata: Record<string, unknown> };
  /** A continuity-ledger entry to write (keyed images: portraits/tokens). */
  ledger?: { kind: ImageKind; entityKey: string; entry: LedgerEntry };
}

/** Resources to tear down when an output is rejected/retried (GM-side). */
export interface ArtifactCleanup {
  /** A generated PlaylistSound to remove (music). */
  playlist?: { playlistId: string; soundId: string };
}

/** The chat-card flag payload identifying a Noodlr output artifact. */
export interface ArtifactFlag {
  id: string;
  /** game.user.id of whoever generated it (governs who may Retry/Reject besides the GM). */
  authorId: string;
  gen: RegenSpec;
  commit?: ArtifactCommit;
  cleanup?: ArtifactCleanup;
}

/** Caller-supplied portion of the flag (author is filled in from the current user). */
export type ArtifactInput = Pick<ArtifactFlag, "gen" | "commit" | "cleanup">;

interface RetireSocket {
  type: "artifact-retire";
  messageId: string;
  by: string;
}

export function makeArtifactId(): string {
  return `art-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Build the flags object for a media chat card, stamping the current user as the author. */
export function artifactFlags(input: ArtifactInput): Record<string, unknown> {
  const flag: ArtifactFlag = {
    id: makeArtifactId(),
    authorId: game.user?.id ?? "",
    gen: input.gen,
    commit: input.commit,
    cleanup: input.cleanup,
  };
  return { [MODULE_ID]: { sceneArt: true, artifact: flag } };
}

/**
 * The artifact flag, but only when it is the real author's own: any user may create a chat message
 * carrying arbitrary `flags.noodlr.*`, so a flag whose `authorId` is not the message's actual author
 * is a forgery and is ignored everywhere.
 */
function getArtifact(message: any): ArtifactFlag | undefined {
  const art = message?.getFlag?.(MODULE_ID, "artifact") as ArtifactFlag | undefined;
  if (!art || typeof art !== "object") return undefined;
  const authorId = message?.author?.id ?? message?.user?.id;
  if (!authorId || art.authorId !== authorId) return undefined;
  return art;
}

/**
 * What the GM may commit for this card. A GM-authored card is the module's own output. A
 * player-authored card may only write a silo the players' audience can write, and never the
 * world-scoped continuity ledger.
 */
function trustedCommit(message: any, commit: ArtifactCommit): ArtifactCommit | undefined {
  if (message?.author?.isGM) return commit;
  const rag = commit.rag;
  if (!rag || !isSiloId(rag.silo) || !canWrite("player", rag.silo, "insert")) return undefined;
  return { rag };
}

function canControl(art: ArtifactFlag): boolean {
  return Boolean(game.user?.isGM) || game.user?.id === art.authorId;
}

// ---- GM-side deferred commit ----------------------------------------------------------------

const commitTimers = new Map<string, number>();

function scheduleCommit(messageId: string, commit: ArtifactCommit, startedAt: number): void {
  if (commitTimers.has(messageId)) return;
  const delay = Math.max(0, startedAt + RETRY_WINDOW_MS - Date.now());
  const t = window.setTimeout(() => {
    commitTimers.delete(messageId);
    void doCommit(commit);
  }, delay);
  commitTimers.set(messageId, t);
}

function cancelCommit(messageId: string): void {
  const t = commitTimers.get(messageId);
  if (t !== undefined) {
    clearTimeout(t);
    commitTimers.delete(messageId);
  }
}

async function doCommit(commit: ArtifactCommit): Promise<void> {
  try {
    if (commit.ledger) {
      await setLedgerEntry(commit.ledger.kind, commit.ledger.entityKey, commit.ledger.entry);
    }
    if (commit.rag && isRagEnabled()) {
      // Importance and retraction are ours to set, not the flag's.
      const { importance: _i, retracted: _r, ...meta } = commit.rag.metadata ?? {};
      const res = await getRagClient().ingest(
        commit.rag.silo,
        [
          {
            text: String(commit.rag.text ?? ""),
            metadata: { ...meta, importance: IMPORTANCE.artifact },
          },
        ],
        getEmbedOverride(),
      );
      bumpStats({ ingestDocs: res?.inserted ?? 1, ingestChunks: res?.chunks ?? 0 });
    }
  } catch (err) {
    log("artifact commit failed:", err);
  }
}

// ---- Retire (delete card + cleanup) ---------------------------------------------------------

async function runCleanup(cleanup: ArtifactCleanup): Promise<void> {
  if (cleanup.playlist && game.user?.isGM) {
    try {
      const pl = game.playlists?.get(cleanup.playlist.playlistId);
      await pl?.deleteEmbeddedDocuments("PlaylistSound", [cleanup.playlist.soundId]);
    } catch (err) {
      log("artifact music cleanup failed:", err);
    }
  }
}

/** GM-authoritative retire: cancel the pending commit, tear down resources, delete the card. */
async function retireLocal(message: any): Promise<void> {
  cancelCommit(message.id);
  const art = getArtifact(message);
  // Only the module's own (GM-authored) cards name a playlist sound to delete.
  if (art?.cleanup && message?.author?.isGM) await runCleanup(art.cleanup);
  try {
    await message.delete();
  } catch (err) {
    log("artifact retire delete failed:", err);
  }
}

/** Retire from the clicking client: GM does it directly; a player asks the GM over the socket. */
async function requestRetire(message: any): Promise<void> {
  if (game.user?.isGM) {
    await retireLocal(message);
    return;
  }
  const payload: RetireSocket = {
    type: "artifact-retire",
    messageId: message.id,
    by: game.user?.id ?? "",
  };
  game.socket?.emit(SOCKET, payload);
  // Optimistically drop the controls locally so the player gets immediate feedback.
  removeActions(message.id);
}

/**
 * GM handler for a player's socket retire request. `senderId` is the authenticated sender Foundry's
 * server appends to every module socket message; the payload's own `by` is client-written and is
 * not trusted. Only the author of a genuine artifact card may retire it.
 */
export function handleArtifactSocket(data: unknown, senderId: string): void {
  // Primary GM only: the request reaches every connected GM, and a second client racing to delete
  // the same message (and clean up the same playlist) just logs a failure for the loser.
  if (!isPrimaryGM()) return;
  const d = data as Partial<RetireSocket> | undefined;
  if (d?.type !== "artifact-retire" || typeof d.messageId !== "string") return;
  const message = (game.messages as any)?.get(d.messageId);
  if (!message) return;
  const art = getArtifact(message);
  if (!art || art.authorId !== senderId) return;
  void retireLocal(message);
}

// ---- Regeneration (Retry) -------------------------------------------------------------------

async function regenerate(gen: RegenSpec): Promise<void> {
  try {
    if (gen.fn === "image") {
      const { createAndShareImage } = await import("../media/scene-art");
      await createAndShareImage(
        {
          description: gen.description,
          entityKey: gen.entityKey,
          title: gen.entityKey,
          hidden: gen.hidden,
        },
        gen.kind ?? "image",
      );
    } else if (gen.fn === "music") {
      const { createAndPlayMusic } = await import("../media/av-gen");
      await createAndPlayMusic({
        description: gen.description,
        seconds: gen.seconds,
        hidden: gen.hidden,
      });
    } else if (gen.fn === "video") {
      const { createAndShareVideo } = await import("../media/av-gen");
      await createAndShareVideo({
        description: gen.description,
        seconds: gen.seconds,
        hidden: gen.hidden,
      });
    }
  } catch (err) {
    log("artifact regenerate failed:", err);
  }
}

async function onRetry(message: any): Promise<void> {
  const art = getArtifact(message);
  if (!art || !canControl(art)) return;
  await requestRetire(message);
  void regenerate(art.gen);
}

async function onReject(message: any): Promise<void> {
  const art = getArtifact(message);
  if (!art || !canControl(art)) return;
  await requestRetire(message);
}

// ---- Rendering the controls -----------------------------------------------------------------

/** Remove any Retry/Reject controls currently drawn for a given message id. */
function removeActions(messageId: string): void {
  document
    .querySelectorAll(`[data-message-id="${messageId}"] .noodlr-artifact-actions`)
    .forEach((el) => el.remove());
}

function buildActions(message: any, afterRetire?: () => void): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "noodlr-artifact-actions";

  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "noodlr-artifact-btn noodlr-artifact-btn--retry";
  retry.innerHTML = `<i class="fa-solid fa-rotate-right"></i> ${game.i18n.localize("NOODLR.Artifact.Retry")}`;
  retry.title = game.i18n.localize("NOODLR.Artifact.RetryHint");
  retry.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    void onRetry(message);
    afterRetire?.();
  });

  const reject = document.createElement("button");
  reject.type = "button";
  reject.className = "noodlr-artifact-btn noodlr-artifact-btn--reject";
  reject.innerHTML = `<i class="fa-solid fa-trash-can"></i> ${game.i18n.localize("NOODLR.Artifact.Reject")}`;
  reject.title = game.i18n.localize("NOODLR.Artifact.RejectHint");
  reject.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    void onReject(message);
    afterRetire?.();
  });

  wrap.append(retry, reject);
  return wrap;
}

/**
 * Draw Retry/Reject into an arbitrary container for the artifact carried by `message`, but only
 * for the DM/author and only while the 60 s window is open (the controls self-remove when it
 * elapses). Used by both the chat card (render hook) and the output pop-out (ImagePopout).
 *
 * @param opts.overlay  Absolutely position the controls in the container's lower-right (pop-out).
 * @param opts.afterRetire  Extra cleanup after Retry/Reject (e.g. close the pop-out window).
 */
export function attachArtifactControls(
  container: HTMLElement,
  message: any,
  opts: { overlay?: boolean; afterRetire?: () => void } = {},
): void {
  const art = getArtifact(message);
  if (!art || !canControl(art)) return;
  if (container.querySelector(".noodlr-artifact-actions")) return;

  const startedAt = Number(message?.timestamp ?? Date.now());
  const remaining = startedAt + RETRY_WINDOW_MS - Date.now();
  if (remaining <= 0) return; // window already closed — output is committed, no controls

  const actions = buildActions(message, opts.afterRetire);
  if (opts.overlay) actions.classList.add("noodlr-artifact-actions--overlay");
  container.appendChild(actions);
  // Independently disable on every client when the shared window elapses.
  window.setTimeout(() => actions.remove(), remaining);
}

/** renderChatMessage(HTML) hook: inject the controls for the DM/author while the window is open. */
function onRenderChatMessage(message: any, html: unknown): void {
  // The hook passes an HTMLElement (v13 `renderChatMessageHTML`) or a jQuery object (legacy
  // `renderChatMessage`); normalize to the message root element.
  const root: HTMLElement | undefined =
    html instanceof HTMLElement ? html : ((html as any)?.[0] as HTMLElement | undefined);
  if (!root) return;
  const container = (root.querySelector(".message-content") as HTMLElement | null) ?? root;
  attachArtifactControls(container, message);
  attachMapSceneButton(container, message);
}

/** Register all artifact hooks. Call once on ready. */
export function registerArtifactHooks(): void {
  // Chat-message render hook. `renderChatMessageHTML` is the v13+ name; the older
  // `renderChatMessage` is deprecated in v13 and slated for removal in v15 — and merely REGISTERING
  // it makes Foundry emit a deprecation warning, which is noise we were causing ourselves. So bind
  // the modern name on v13+ and only fall back to the legacy name on older cores.
  const generation = Number((game as any)?.release?.generation ?? 13);
  if (generation >= 13) {
    Hooks.on("renderChatMessageHTML", onRenderChatMessage);
  } else {
    Hooks.on("renderChatMessage", onRenderChatMessage);
  }

  Hooks.on("createChatMessage", (message: any) => {
    // Primary GM only, or each connected GM ingests the same artifact into RAG when the window closes.
    if (!isPrimaryGM()) return;
    const art = getArtifact(message);
    if (!art?.commit) return;
    const commit = trustedCommit(message, art.commit);
    if (!commit) return;
    scheduleCommit(message.id, commit, Number(message.timestamp ?? Date.now()));
  });

  // Cancelling stays open to any GM: if the designation changes while a commit is pending, the
  // client holding the live timer may no longer be the primary, and it is the only one who can stop it.
  Hooks.on("deleteChatMessage", (message: any) => {
    if (!game.user?.isGM) return;
    cancelCommit(message.id);
  });
}
