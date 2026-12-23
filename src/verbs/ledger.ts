// The action ledger: every verb outcome, with the steps that undo it, as pages of one GM-only
// JournalEntry (AGENTS.md READ FIRST item 4). A journal rather than a world setting because every
// client receives every world setting and these entries hold prior HP, positions and hidden-token
// facts; a journal with default ownership NONE reaches GMs only. One page per action, so two GMs
// writing at once create pages instead of racing on one document.

import { MODULE_ID, warn } from "../constants";
import type { UndoOp, VerbAudience } from "./types";

const LEDGER_NAME = "Noodlr Ledger";
/** Oldest pages beyond this are pruned, so the journal stays light. */
const MAX_PAGES = 250;
export const LEDGER_HOOK = "noodlr.ledgerChanged";

export interface LedgerRecord {
  verb: string;
  args: Record<string, unknown>;
  by: { id: string; name: string };
  audience: VerbAudience;
  source: string;
  summary: string;
  ts: number;
  /** JSON of UndoOp[] — a string so Foundry's flag handling cannot reshape stored document data. */
  undoJson: string;
  undone?: { by: string; ts: number };
}

export interface LedgerView {
  uuid: string;
  record: LedgerRecord;
  reversible: boolean;
}

const esc = (s: string): string => foundry.utils.escapeHTML(String(s ?? ""));

function findLedger(): any {
  return (
    [...(game.journal ?? [])].find((j: any) => j.getFlag?.(MODULE_ID, "ledger") === true) ?? null
  );
}

let creating: Promise<any> | null = null;

async function ensureLedger(): Promise<any> {
  const existing = findLedger();
  if (existing) return existing;
  creating ??= (async () => {
    const JournalEntry = (globalThis as any).JournalEntry;
    const NONE = (globalThis as any).CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
    return JournalEntry.create({
      name: LEDGER_NAME,
      ownership: { default: NONE },
      flags: { [MODULE_ID]: { ledger: true } },
    });
  })().finally(() => {
    creating = null;
  });
  return creating;
}

function pageContent(rec: LedgerRecord, reversible: boolean): string {
  const when = new Date(rec.ts).toLocaleString();
  const lines = [
    `<p><strong>${esc(rec.summary)}</strong></p>`,
    `<p>${esc(rec.verb)} · ${esc(rec.by.name)} · ${esc(rec.source)} · ${esc(when)}</p>`,
  ];
  if (!reversible) lines.push(`<p><em>Not reversible.</em></p>`);
  if (rec.undone) {
    lines.push(
      `<p><em>Undone by ${esc(rec.undone.by)} · ${esc(new Date(rec.undone.ts).toLocaleString())}</em></p>`,
    );
  }
  return lines.join("");
}

/** Record one outcome. Returns the page uuid, or null when the write failed (already warned). */
export async function writeLedger(
  rec: Omit<LedgerRecord, "undoJson" | "ts">,
  undo: UndoOp[],
): Promise<string | null> {
  const record: LedgerRecord = { ...rec, ts: Date.now(), undoJson: JSON.stringify(undo) };
  try {
    const journal = await ensureLedger();
    const [page] = await journal.createEmbeddedDocuments("JournalEntryPage", [
      {
        name: record.summary.slice(0, 80) || record.verb,
        type: "text",
        text: { content: pageContent(record, undo.length > 0) },
        flags: { [MODULE_ID]: { ledger: record } },
      },
    ]);
    void prune(journal);
    Hooks.callAll(LEDGER_HOOK);
    return page?.uuid ?? null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    warn(`verbs: the action happened but could not be written to the ledger: ${msg}`);
    ui.notifications?.warn(game.i18n.format("NOODLR.Verbs.LedgerFailed", { error: msg }));
    return null;
  }
}

async function prune(journal: any): Promise<void> {
  const pages = [...(journal.pages ?? [])];
  if (pages.length <= MAX_PAGES) return;
  const ts = (p: any) => Number(p.getFlag?.(MODULE_ID, "ledger")?.ts) || 0;
  const old = pages.sort((a, b) => ts(a) - ts(b)).slice(0, pages.length - MAX_PAGES);
  try {
    await journal.deleteEmbeddedDocuments(
      "JournalEntryPage",
      old.map((p: any) => p.id),
    );
  } catch {
    // Another GM pruned the same pages first.
  }
}

function parseUndo(rec: LedgerRecord): UndoOp[] {
  try {
    const ops = JSON.parse(rec.undoJson || "[]");
    return Array.isArray(ops) ? ops : [];
  } catch {
    return [];
  }
}

/** Newest first. */
export function listLedger(limit = 100): LedgerView[] {
  const journal = findLedger();
  if (!journal) return [];
  return [...(journal.pages ?? [])]
    .map((p: any) => ({ page: p, record: p.getFlag?.(MODULE_ID, "ledger") as LedgerRecord }))
    .filter((x) => x.record && typeof x.record.ts === "number")
    .sort((a, b) => b.record.ts - a.record.ts)
    .slice(0, limit)
    .map((x) => ({
      uuid: x.page.uuid,
      record: x.record,
      reversible: parseUndo(x.record).length > 0,
    }));
}

async function fromUuidAsync(uuid: string): Promise<any> {
  return (globalThis as any).fromUuid?.(uuid) ?? null;
}

/**
 * The step that gives a recreated token's own actor its hit points back (the system's primary token
 * attribute, whole): a system may roll new ones for every token it creates. Null for a linked actor,
 * whose values never left. List it before the token's "create" step: steps run last-first.
 */
export function vitalsUndo(token: any): UndoOp | null {
  const path = String((game as any).system?.primaryTokenAttribute ?? "");
  const actor = token?.actor;
  if (!path || !actor?.uuid || token.actorLink) return null;
  const value = path
    .split(".")
    .reduce((o: any, k: string) => o?.[k], actor._source?.system ?? actor.system);
  if (value === undefined || value === null) return null;
  const data = JSON.parse(JSON.stringify(value));
  return { op: "update", uuid: String(actor.uuid), data: { [`system.${path}`]: data } };
}

export async function applyUndo(op: UndoOp): Promise<void> {
  switch (op.op) {
    case "update": {
      const doc = await fromUuidAsync(op.uuid);
      if (!doc) throw new Error(`${op.uuid} no longer exists`);
      // isUndo is what makes Foundry 14 replay a token position as a displacement (no walls, no
      // cost, not recorded as movement); an `action` key in the data alone is still a walk.
      await doc.update(op.data, { ...(op.options ?? {}), isUndo: true });
      return;
    }
    case "delete": {
      const doc = await fromUuidAsync(op.uuid);
      if (doc) await doc.delete();
      return;
    }
    case "create": {
      const parent = op.parentUuid ? await fromUuidAsync(op.parentUuid) : null;
      // A place in a fight that has ended since: nothing to go back to, and no reason to leave the
      // rest of the action standing.
      if (op.documentName === "Combatant" && !parent) return;
      if (op.parentUuid && !parent) throw new Error(`${op.parentUuid} no longer exists`);
      const id = String(op.data._id ?? "");
      const collection = parent
        ? parent.getEmbeddedCollection?.(op.documentName)
        : (game as any).collections?.get?.(op.documentName);
      if (id && collection?.get?.(id)) return;
      const cls = (globalThis as any).CONFIG?.[op.documentName]?.documentClass;
      if (!cls) throw new Error(`unknown document type ${op.documentName}`);
      await cls.create(op.data, { parent, keepId: true });
      return;
    }
    case "status": {
      const actor = await fromUuidAsync(op.actorUuid);
      if (!actor) throw new Error(`${op.actorUuid} no longer exists`);
      await actor.toggleStatusEffect(op.statusId, { active: op.active });
      return;
    }
  }
}

/** Undo one ledger entry (GM only). Steps run newest-first; the entry is marked undone after. */
export async function undoLedgerEntry(uuid: string): Promise<void> {
  if (!game.user?.isGM) throw new Error("Only a GM can undo.");
  const page = await fromUuidAsync(uuid);
  const record = page?.getFlag?.(MODULE_ID, "ledger") as LedgerRecord | undefined;
  if (!record) throw new Error("That ledger entry no longer exists.");
  if (record.undone) throw new Error("Already undone.");
  const ops = parseUndo(record);
  if (!ops.length) throw new Error("That action cannot be undone.");
  for (const op of [...ops].reverse()) await applyUndo(op);
  const undone = { by: game.user?.name ?? "GM", ts: Date.now() };
  await page.update({
    [`flags.${MODULE_ID}.ledger.undone`]: undone,
    "text.content": pageContent({ ...record, undone }, true),
  });
  Hooks.callAll(LEDGER_HOOK);
}
