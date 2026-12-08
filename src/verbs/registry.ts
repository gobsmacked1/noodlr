// The verb registry: noodlr's core verbs plus whatever a verb pack registers through
// `game.modules.get("noodlr").api.verbs.register(...)` or the `noodlr.registerVerbs` hook.

import { warn } from "../constants";
import { VerbError, type VerbDefinition, type VerbParam } from "./types";

const VERB_NAME = /^[a-z][a-z0-9_]{1,47}$/;
const verbs = new Map<string, VerbDefinition>();

/** Register one verb. Refuses a malformed definition or a name already taken. */
export function registerVerb(def: VerbDefinition): boolean {
  if (!def || typeof def !== "object" || !VERB_NAME.test(String(def.name))) {
    warn(`verbs: refused a verb with an invalid name (${String(def?.name)})`);
    return false;
  }
  if (def.audience !== "gm" && def.audience !== "player") {
    warn(`verbs: refused "${def.name}" — audience must be "gm" or "player"`);
    return false;
  }
  if (typeof def.execute !== "function" || !Array.isArray(def.params)) {
    warn(`verbs: refused "${def.name}" — it needs params[] and execute()`);
    return false;
  }
  if (verbs.has(def.name)) {
    warn(`verbs: refused "${def.name}" — a verb with that name is already registered`);
    return false;
  }
  verbs.set(def.name, def);
  return true;
}

export function getVerb(name: string): VerbDefinition | undefined {
  return verbs.get(name);
}

export function listVerbs(): VerbDefinition[] {
  return [...verbs.values()];
}

/**
 * Check and coerce the model's arguments against the verb's params. Unknown keys are dropped, so a
 * verb only ever sees what it declared.
 */
export function validateArgs(
  def: VerbDefinition,
  raw: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of def.params) {
    const v = coerce(p, raw[p.name]);
    if (v === undefined) {
      if (p.required) throw new VerbError(`${def.name} needs "${p.name}" (${p.description}).`);
      continue;
    }
    out[p.name] = v;
  }
  return out;
}

function coerce(p: VerbParam, v: unknown): unknown {
  if (v === undefined || v === null || v === "") return undefined;
  switch (p.type) {
    case "string": {
      if (typeof v !== "string" && typeof v !== "number") return undefined;
      const s = String(v)
        .trim()
        .slice(0, p.maxLength ?? 300);
      return s || undefined;
    }
    case "number": {
      const n = typeof v === "number" ? v : Number(v);
      return Number.isFinite(n) ? n : undefined;
    }
    case "boolean":
      if (typeof v === "boolean") return v;
      if (v === "true" || v === "yes") return true;
      if (v === "false" || v === "no") return false;
      return undefined;
  }
}
