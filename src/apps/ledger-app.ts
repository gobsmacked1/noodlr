// The action ledger window: every verb either bot carried out, newest first, with Undo. Reads the
// GM-only "Noodlr Ledger" journal (src/verbs/ledger.ts) and refreshes when any GM writes to it.

import { MODULE_ID } from "../constants";
import { LEDGER_HOOK, listLedger, undoLedgerEntry } from "../verbs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class NoodlrLedgerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "noodlr-ledger",
    tag: "div",
    classes: ["noodlr", "noodlr-ledger"],
    window: {
      title: "NOODLR.Ledger.Title",
      icon: "fa-solid fa-clock-rotate-left",
      resizable: true,
    },
    position: { width: 560, height: 600 },
    actions: {
      undo: NoodlrLedgerApp.#onUndo,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/ledger.hbs` },
  };

  #hooks: [string, number][] = [];

  static open(): void {
    const existing = foundry.applications.instances?.get("noodlr-ledger");
    if (existing) void existing.render({ force: true });
    else void new NoodlrLedgerApp().render({ force: true });
  }

  async _prepareContext(): Promise<Record<string, unknown>> {
    const entries = listLedger(150).map(({ uuid, record, reversible }) => ({
      uuid,
      summary: record.summary,
      verb: record.verb,
      by: record.by?.name ?? "?",
      player: record.audience === "player",
      when: new Date(record.ts).toLocaleString(),
      undone: record.undone
        ? `${record.undone.by} · ${new Date(record.undone.ts).toLocaleTimeString()}`
        : null,
      canUndo: reversible && !record.undone,
      reversible,
    }));
    return { entries, isGM: Boolean(game.user?.isGM) };
  }

  _onRender(_context: unknown, _options: unknown): void {
    if (this.#hooks.length) return;
    const refresh = () => void this.render();
    const isLedgerPage = (page: any) => page?.parent?.getFlag?.(MODULE_ID, "ledger") === true;
    this.#hooks = [
      [LEDGER_HOOK, Hooks.on(LEDGER_HOOK, refresh)],
      [
        "createJournalEntryPage",
        Hooks.on("createJournalEntryPage", (p: any) => isLedgerPage(p) && refresh()),
      ],
      [
        "updateJournalEntryPage",
        Hooks.on("updateJournalEntryPage", (p: any) => isLedgerPage(p) && refresh()),
      ],
    ];
  }

  _onClose(options: unknown): void {
    for (const [name, id] of this.#hooks) Hooks.off(name, id);
    this.#hooks = [];
    (super._onClose as ((o: unknown) => void) | undefined)?.call(this, options);
  }

  static async #onUndo(this: NoodlrLedgerApp, _event: Event, target: HTMLElement): Promise<void> {
    const uuid = target.dataset.uuid;
    if (!uuid) return;
    target.setAttribute("disabled", "");
    try {
      await undoLedgerEntry(uuid);
      ui.notifications?.info(game.i18n.localize("NOODLR.Ledger.Undone"));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      ui.notifications?.error(game.i18n.format("NOODLR.Ledger.UndoFailed", { error }));
      target.removeAttribute("disabled");
    }
  }
}
