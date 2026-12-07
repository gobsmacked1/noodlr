// Ground-truth ⚔️ combat state block, rebuilt from Foundry's combat tracker each turn.
// This is Noodlr's key advantage: instead of trusting the model to copy its own last
// block, the module injects the real state as authoritative context. System-agnostic and
// best-effort — HP/condition locations vary by game system, so extraction degrades
// gracefully (enemies fall back to tiers; unknown HP is labeled).

export interface Hp {
  value: number;
  max: number;
  temp: number;
}

/** Best-effort HP extraction across common system data shapes. */
export function readHp(actor: any): Hp | null {
  const sys = actor?.system;
  const candidates = [sys?.attributes?.hp, sys?.hp, sys?.health, sys?.attributes?.health];
  for (const hp of candidates) {
    if (
      hp &&
      typeof hp === "object" &&
      (typeof hp.value === "number" || typeof hp.max === "number")
    ) {
      // A system that derives an effective maximum (dnd5e: max + temporary max HP) reports it as
      // `effectiveMax`; tiers and the "HP x/y" line are wrong against the base max while it is set.
      const max = typeof hp.effectiveMax === "number" ? hp.effectiveMax : hp.max;
      return {
        value: Number(hp.value ?? 0),
        max: Number(max ?? hp.value ?? 0),
        temp: Number(hp.temp ?? 0),
      };
    }
  }
  return null;
}

/** Descriptive HP tier for enemies (fewer exact numbers to corrupt; good DMing). */
export function hpTier(hp: Hp | null): string {
  if (!hp || hp.max <= 0) return "unknown condition";
  const ratio = hp.value / hp.max;
  if (hp.value <= 0) return "down";
  if (ratio > 0.99) return "fresh";
  if (ratio > 0.5) return "wounded";
  if (ratio > 0.25) return "bloodied";
  return "near death";
}

/**
 * Active statuses and effects, each named once. A status appears both as its id in
 * `actor.statuses` ("prone") and as its effect's name ("Prone"), so labels are taken from
 * `CONFIG.statusEffects` and de-duplicated case-insensitively. `appliedEffects` (when the core
 * provides it) includes effects transferred from items, which `actor.effects` does not.
 */
function readConditions(actor: any): string[] {
  const out = new Map<string, string>();
  const add = (label: string): void => {
    const l = label.trim();
    if (l && !out.has(l.toLowerCase())) out.set(l.toLowerCase(), l);
  };
  const statusLabel = (id: string): string => {
    const def = ((CONFIG as any)?.statusEffects ?? []).find?.((s: any) => s?.id === id);
    const name = def?.name ?? def?.label;
    return name ? String(game.i18n?.localize?.(name) ?? name) : id;
  };
  const statuses = actor?.statuses;
  if (statuses && typeof statuses.forEach === "function") {
    statuses.forEach((s: string) => add(statusLabel(String(s))));
  }
  const effects = actor?.appliedEffects ?? actor?.effects;
  if (effects && typeof effects.forEach === "function") {
    effects.forEach((e: any) => {
      if (!e?.disabled && e?.name) add(String(e.name));
    });
  }
  return [...out.values()];
}

export function isCombatActive(): boolean {
  return Boolean(game.combat?.started);
}

/** Build the ⚔️ ground-truth block, or null when there is no active combat. */
export function buildCombatStateBlock(): string | null {
  const combat = game.combat;
  if (!combat || !combat.started) return null;

  const turns: any[] = combat.turns ?? [];
  if (turns.length === 0) return null;

  const round = combat.round ?? 0;
  const currentName = combat.combatant?.name ?? "?";
  const turnIdx = typeof combat.turn === "number" ? combat.turn : 0;
  const nextName = turns[(turnIdx + 1) % turns.length]?.name ?? "?";

  // A hidden combatant is the GM's secret: the block is GM-side, but the DM prompt asks for the
  // tracker in replies that are mirrored to the players, so it carries an explicit marker.
  const label = (c: any): string =>
    c.hidden ? `${c.name} [hidden — never name to players]` : c.name;
  const initLine = turns.map((c) => `${label(c)}(${c.initiative ?? "—"})`).join(", ");

  const lines: string[] = [
    `⚔️ ROUND ${round} — Turn: ${currentName} → next: ${nextName}`,
    `Init: ${initLine}`,
  ];

  for (const c of turns) {
    const actor = c.actor;
    const isPC = Boolean(c.hasPlayerOwner ?? actor?.hasPlayerOwner);
    const hp = readHp(actor);
    const cond = readConditions(actor);
    const condStr = cond.length > 0 ? cond.join(", ") : "none";
    const defeated = c.isDefeated ? " [defeated]" : "";

    if (isPC && hp) {
      const temp = hp.temp > 0 ? ` (+${hp.temp})` : "";
      lines.push(`${label(c)}: HP ${hp.value}/${hp.max}${temp} | Cond: ${condStr}${defeated}`);
    } else {
      lines.push(`${label(c)}: ${hpTier(hp)} | Cond: ${condStr}${defeated}`);
    }
  }

  lines.push("Field: (positions are narrative zones; see the fiction)");

  return `# Authoritative combat state (rebuilt from Foundry — trust this over any earlier block)\n${lines.join("\n")}`;
}
