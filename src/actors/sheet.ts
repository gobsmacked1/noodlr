// What a character sheet says a character looks like, carries and wears — as plain text for the
// image prompt writer. System-agnostic: it walks the actor's own data schema and uses each field's
// own label ("Appearance", "Personality Traits", "Biography"…), so no game system's paths are
// written here. Two guarded, omit-when-absent reads on items: `system.equipped === true` marks an
// item as equipped, and a numeric `system.quantity` marks it as a physical object (so spells and
// class features don't crowd out the gear). Systems without either still get the item list.

const MAX_TEXT_CHARS = 3000;
const MAX_FIELD_CHARS = 900;
const MAX_ITEMS = 40;
const ID_LIKE = /^[A-Za-z0-9]{16}$/;
const FORMULA_LIKE = /^[\d\s+\-*/().d@]+$/i;
/** A lowercase single word is a system's internal key ("dex", "ft", "armored", "med"), not prose. */
const KEY_LIKE = /^[a-z][a-z0-9_-]{0,23}$/;

function fields(): any {
  return (foundry as any)?.data?.fields ?? {};
}

/** Text of an HTML field with every secret section removed (a GM's or player's private notes). */
export function visibleText(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    doc.querySelectorAll("section.secret, .secret").forEach((el) => el.remove());
    return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
  } catch {
    return html
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
}

/** A string field that holds prose a person wrote, not an id, path, colour, formula or choice. */
function isProseField(field: any): boolean {
  const f = fields();
  if (!(f.StringField && field instanceof f.StringField)) return false;
  for (const name of [
    "FilePathField",
    "DocumentIdField",
    "DocumentUUIDField",
    "ColorField",
    "JavaScriptField",
  ]) {
    if (f[name] && field instanceof f[name]) return false;
  }
  return !field.choices;
}

function isProseValue(v: string): boolean {
  return (
    /[a-z]/i.test(v) &&
    !ID_LIKE.test(v) &&
    !FORMULA_LIKE.test(v) &&
    !KEY_LIKE.test(v) &&
    !v.includes("@")
  );
}

function localize(key: unknown): string {
  const k = String(key ?? "").trim();
  if (!k) return "";
  return String(game.i18n?.localize?.(k) ?? k);
}

/** "Label: text" lines for every labelled prose field on the actor's system data. */
export function sheetTextLines(actor: any): string[] {
  const f = fields();
  const system = actor?.system;
  const schema = system?.schema ?? system?.constructor?.schema;
  if (!schema?.fields) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  const walk = (field: any, value: any, parentLabel: string): void => {
    if (value == null) return;
    const label = localize(field?.label) || parentLabel;
    if (f.HTMLField && field instanceof f.HTMLField) {
      const text = typeof value === "string" ? visibleText(value) : "";
      if (text && label && !seen.has(text)) {
        seen.add(text);
        out.push(`${label}: ${text.slice(0, MAX_FIELD_CHARS)}`);
      }
      return;
    }
    if (isProseField(field)) {
      const text = typeof value === "string" ? value.trim() : "";
      if (text && label && isProseValue(text) && !seen.has(text)) {
        seen.add(text);
        out.push(`${label}: ${text.slice(0, MAX_FIELD_CHARS)}`);
      }
      return;
    }
    if (field?.fields && typeof value === "object") {
      for (const [key, child] of Object.entries(field.fields)) walk(child, value[key], label);
    }
  };
  walk(schema, system, "");
  return out;
}

/** "Name (Type, equipped)" for the actor's items: equipped first, physical items preferred. */
export function inventoryLine(actor: any): string {
  const items = [...(actor?.items ?? [])];
  const physical = items.filter((i: any) => typeof i?.system?.quantity === "number");
  const pool = physical.length ? physical : items;
  const typeLabel = (t: string) =>
    localize((globalThis as any).CONFIG?.Item?.typeLabels?.[t] ?? "") || t;
  const equipped = (i: any) => i?.system?.equipped === true;
  const listed = pool
    .filter((i: any) => i?.name)
    .sort((a: any, b: any) => Number(equipped(b)) - Number(equipped(a)))
    .slice(0, MAX_ITEMS)
    .map((i: any) => `${i.name} (${typeLabel(i.type)}${equipped(i) ? ", equipped" : ""})`);
  return listed.length ? `Inventory: ${listed.join("; ")}` : "";
}

/** The sheet as prompt-writer input, or null when it says nothing usable. */
export function sheetNotes(actor: any): string | null {
  const lines: string[] = [];
  let used = 0;
  for (const line of sheetTextLines(actor)) {
    if (used + line.length > MAX_TEXT_CHARS) break;
    lines.push(line);
    used += line.length;
  }
  const inv = inventoryLine(actor);
  if (inv) lines.push(inv);
  return lines.length ? [`Name: ${actor?.name ?? ""}`, ...lines].join("\n") : null;
}
