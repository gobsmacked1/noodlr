// A searchable picker for model slugs and voices. Replaces the browser's datalist suggestions, which
// only ever showed entries matching what was already typed — so with a slug in the field (nearly
// always) you had to clear it and fetch again to see anything. This lists everything, filters on
// its own search box, shows OpenRouter's list price beside each model, and fills the field on click.

export interface PickItem {
  value: string;
  /** Shown beside the value: a price, a display name. */
  detail?: string;
}

const esc = (s: string): string => foundry.utils.escapeHTML(String(s ?? ""));

/** Open the picker; resolves to the chosen value, or null when dismissed. */
export async function pickFromList(opts: {
  title: string;
  load: () => Promise<PickItem[]>;
  current?: string;
}): Promise<string | null> {
  let chosen: string | null = null;
  const L = (k: string) => game.i18n.localize(`NOODLR.Picker.${k}`);
  const result = await foundry.applications.api.DialogV2.wait({
    window: { title: opts.title, resizable: true },
    position: { width: 560, height: 600 },
    classes: ["noodlr", "noodlr-picker"],
    content:
      `<input type="search" class="noodlr-pick__search" placeholder="${esc(L("Search"))}" autocomplete="off" />` +
      `<p class="noodlr-pick__count notes">${esc(L("Loading"))}</p>` +
      `<div class="noodlr-pick__list" role="listbox"></div>`,
    buttons: [{ action: "cancel", label: L("Cancel"), default: true }],
    render: (_event: Event, dialog: any) => {
      const root = dialog.element as HTMLElement;
      if (root.dataset.noodlrWired) return;
      root.dataset.noodlrWired = "1";
      const search = root.querySelector<HTMLInputElement>(".noodlr-pick__search");
      const list = root.querySelector<HTMLElement>(".noodlr-pick__list");
      const count = root.querySelector<HTMLElement>(".noodlr-pick__count");
      if (!search || !list || !count) return;
      let items: PickItem[] = [];
      const draw = () => {
        const q = search.value.trim().toLowerCase();
        const shown = q
          ? items.filter((i) => `${i.value} ${i.detail ?? ""}`.toLowerCase().includes(q))
          : items;
        list.innerHTML = shown
          .map(
            (i) =>
              `<button type="button" class="noodlr-pick__row${i.value === opts.current ? " is-current" : ""}" data-value="${esc(i.value)}">` +
              `<span class="noodlr-pick__value">${esc(i.value)}</span>` +
              `<span class="noodlr-pick__detail">${esc(i.detail ?? "")}</span></button>`,
          )
          .join("");
        count.textContent = items.length
          ? game.i18n.format("NOODLR.Picker.Count", { shown: shown.length, total: items.length })
          : L("None");
        list.querySelector<HTMLElement>(".is-current")?.scrollIntoView({ block: "center" });
      };
      list.addEventListener("click", (ev) => {
        const row = (ev.target as HTMLElement).closest<HTMLElement>(".noodlr-pick__row");
        if (!row?.dataset.value) return;
        chosen = row.dataset.value;
        void dialog.close();
      });
      search.addEventListener("input", draw);
      search.focus();
      void opts
        .load()
        .then((loaded) => {
          items = loaded;
          draw();
        })
        .catch(() => {
          count.textContent = L("None");
        });
    },
    close: () => chosen,
  } as any);
  return typeof result === "string" && result !== "cancel" ? result : chosen;
}
