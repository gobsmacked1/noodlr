// Verb layer types. A verb is a fixed, reviewed function the model may only select and
// parameterise (AGENTS.md READ FIRST items 3-4): it executes an instruction somebody gave and never
// reads a die, a rule or a chat card. Every verb that changes the world returns the undo steps the
// ledger needs to put it back.

export type VerbAudience = "gm" | "player";

export interface VerbParam {
  name: string;
  type: "string" | "number" | "boolean";
  required?: boolean;
  /** One short phrase for the manifest. */
  description: string;
  /** Strings are trimmed and capped to this length (default 300). */
  maxLength?: number;
}

/** Who is acting, for whom, and where. Built by the dispatcher, never from model output. */
export interface VerbContext {
  audience: VerbAudience;
  /** The GM who gave the order, or the player whose character acts (from the socket sender). */
  user: any;
  /** The scene the actor is looking at: the GM's canvas, or the asking player's viewed scene. */
  scene: any | null;
  /** Where the order came from, for the ledger ("gm-chat", "ask-the-table"). */
  source: string;
  /** The tokens the asker had selected (`speakingTokens`), already checked as theirs. */
  speakers?: any[];
  /**
   * When set, only these verbs exist for this request: the manifest lists no others and the
   * executor refuses any other, whatever the model writes.
   */
  allow?: readonly string[];
  /** No human gave this order: the bot minding the table chose it (manifest rules differ). */
  autonomous?: boolean;
  /** Code called the verb (`api.verbs.run`), not a model's directive: hidden verbs may run. */
  internal?: boolean;
}

/**
 * One reversible step, stored as plain data in the ledger journal and replayed in reverse order on
 * undo. `create` restores with `keepId` so links to the document survive.
 */
export type UndoOp =
  | { op: "update"; uuid: string; data: Record<string, unknown>; options?: Record<string, unknown> }
  | { op: "delete"; uuid: string }
  | {
      op: "create";
      documentName: string;
      /** The parent document (scene, actor, journal); absent for a world-level document. */
      parentUuid?: string;
      data: Record<string, unknown>;
    }
  | { op: "status"; actorUuid: string; statusId: string; active: boolean };

export interface VerbOutcome {
  /** What happened, for the GM and the model ("Moved Ogre to Chamber J"). */
  summary: string;
  /** What the asking player is told; defaults to the summary. */
  playerSummary?: string;
  /** Steps that undo this outcome; empty when the effect cannot be taken back (a shown handout). */
  undo: UndoOp[];
  /** For the GM bot's history only, never shown: e.g. the id of a token it just created. */
  modelNote?: string;
}

export interface VerbDefinition {
  /** Lowercase snake_case, unique across noodlr and every verb pack. */
  name: string;
  audience: VerbAudience;
  /** One line for the manifest: what it does and what it deliberately does not. */
  summary: string;
  params: VerbParam[];
  /**
   * Never offered to a model: absent from every manifest and refused from a directive. A pack's own
   * code runs it through `api.verbs.run`, so it is still checked and ledgered.
   */
  hidden?: boolean;
  /** Manifest tiering: omit the verb when its state isn't live (no scene, no playlists). */
  available?(ctx: VerbContext): boolean;
  /** Checked in code before execute; return a reason to refuse, or null. */
  precondition?(args: Record<string, unknown>, ctx: VerbContext): string | null;
  execute(args: Record<string, unknown>, ctx: VerbContext): Promise<VerbOutcome>;
}

/**
 * A refusal or failure. `message` is for the GM and the model (it may name hidden things);
 * `playerMessage` is what a player is told and must never reveal anything their character could
 * not know.
 */
export class VerbError extends Error {
  readonly playerMessage: string | undefined;
  constructor(message: string, playerMessage?: string) {
    super(message);
    this.name = "VerbError";
    this.playerMessage = playerMessage;
  }
}

export interface ActResult {
  verb: string;
  ok: boolean;
  /** GM/model-facing description of the outcome or the failure. */
  summary: string;
  /** Safe text for the asking player (player audience only). */
  playerMessage?: string;
  /** The ledger page recording this action, when one was written. */
  ledgerUuid?: string;
  reversible: boolean;
  /** See `VerbOutcome.modelNote`. */
  modelNote?: string;
}
