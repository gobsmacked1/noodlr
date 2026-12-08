// Ambient director. When a scene becomes active, the primary GM's client asks the chat model to
// pick the best-fitting track from the GM's own playlists; only when nothing fits, and music
// generation is switched on, does it generate a looping track instead. Stands aside for a scene
// with its own playlist (core already plays that on activation). Every switch is written to the
// action ledger, so Undo restores whatever was playing before.

import { log, warn } from "../constants";
import { getFeatureConfig } from "../providers/config";
import { chatCompletion } from "../providers/chat-client";
import { isConfigured } from "../providers/types";
import { AMBIENT_DIRECTOR_PROMPT } from "../prompts";
import { isPrimaryGM } from "../util/gm";
import { writeLedger } from "../verbs/ledger";
import type { UndoOp } from "../verbs/types";
import { getAmbientDirector, getMusicConfig } from "./config";
import { createAndPlayMusic } from "./av-gen";

const MAX_TRACKS = 200;
const TIMEOUT_MS = 45_000;
let lastSceneId = "";
let lastAt = 0;

function sceneBrief(scene: any): string {
  const names = (xs: any[], key: string) =>
    xs
      .map((x) => String(x?.[key] ?? "").trim())
      .filter(Boolean)
      .slice(0, 12)
      .join(", ");
  const darkness = Number(scene.environment?.darknessLevel ?? scene.darkness);
  const lines = [
    `Scene: ${scene.name}${scene.navName && scene.navName !== scene.name ? ` (${scene.navName})` : ""}`,
    Number.isFinite(darkness) ? `Darkness: ${darkness.toFixed(2)} (0 bright, 1 dark)` : "",
    scene.weather ? `Weather: ${scene.weather}` : "",
    scene.journal?.name ? `Linked journal: ${scene.journal.name}` : "",
    names([...(scene.regions ?? [])], "name")
      ? `Regions: ${names([...(scene.regions ?? [])], "name")}`
      : "",
    names([...(scene.notes ?? [])], "text")
      ? `Notes: ${names([...(scene.notes ?? [])], "text")}`
      : "",
  ];
  return lines.filter(Boolean).join("\n");
}

function catalog(): { text: string; count: number } {
  const lines: string[] = [];
  for (const pl of game.playlists ?? []) {
    for (const s of pl.sounds ?? []) {
      if (lines.length >= MAX_TRACKS) break;
      if (s.path) lines.push(`- ${pl.name} :: ${s.name}`);
    }
  }
  return { text: lines.join("\n"), count: lines.length };
}

function parseChoice(raw: string): {
  playlist?: string;
  sound?: string;
  none?: boolean;
  describe?: string;
} {
  const m = /\{[\s\S]*\}/.exec(raw);
  if (!m) return {};
  try {
    return JSON.parse(m[0]) ?? {};
  } catch {
    return {};
  }
}

const same = (a: unknown, b: unknown) =>
  String(a ?? "")
    .trim()
    .toLowerCase() ===
  String(b ?? "")
    .trim()
    .toLowerCase();

/** Every sound playing right now, so a switch can be undone. */
function playingNow(): any[] {
  return [...(game.playlists ?? [])].flatMap((pl: any) =>
    [...(pl.sounds ?? [])].filter((s: any) => s.playing),
  );
}

async function stopEverything(): Promise<void> {
  for (const pl of game.playlists ?? []) if (pl.playing) await pl.stopAll();
}

async function direct(scene: any): Promise<void> {
  const cfg = getFeatureConfig("chat");
  if (!isConfigured(cfg)) {
    warn("ambient director: no chat model configured; nothing chosen");
    return;
  }
  const lib = catalog();
  const music = getMusicConfig();
  if (!lib.count && !music.enabled) return;

  const raw = await chatCompletion(cfg, {
    messages: [
      { role: "system", content: AMBIENT_DIRECTOR_PROMPT },
      {
        role: "user",
        content: `${sceneBrief(scene)}\n\nTracks the GM owns:\n${lib.text || "(none)"}`,
      },
    ],
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const choice = parseChoice(raw);
  const before = playingNow();
  const restore: UndoOp[] = before.map((s: any) => ({
    op: "update",
    uuid: s.uuid,
    data: { playing: true },
  }));

  const pl = choice.playlist
    ? [...(game.playlists ?? [])].find((p: any) => same(p.name, choice.playlist))
    : null;
  const sound =
    pl && choice.sound ? [...(pl.sounds ?? [])].find((s: any) => same(s.name, choice.sound)) : null;

  if (pl && (sound || !choice.sound)) {
    if (sound?.playing) return;
    await stopEverything();
    if (sound) await pl.playSound(sound);
    else await pl.playAll();
    const what = sound ? `${sound.name} (${pl.name})` : pl.name;
    const stop: UndoOp = sound
      ? { op: "update", uuid: sound.uuid, data: { playing: false } }
      : {
          op: "update",
          uuid: pl.uuid,
          data: {
            playing: false,
            sounds: [...(pl.sounds ?? [])].map((s: any) => ({ _id: s.id, playing: false })),
          },
        };
    await writeLedger(
      {
        verb: "ambient_director",
        args: { scene: scene.name, playlist: pl.name, sound: sound?.name ?? "" },
        by: { id: String(game.user?.id ?? ""), name: String(game.user?.name ?? "GM") },
        audience: "gm",
        source: "ambient-director",
        summary: `Scene "${scene.name}": playing ${what}`,
      },
      [...restore, stop],
    );
    return;
  }

  if (music.enabled) {
    const describe = String(choice.describe ?? "").trim() || `background music for ${scene.name}`;
    await stopEverything();
    await createAndPlayMusic({ description: describe.slice(0, 300), repeat: true });
    await writeLedger(
      {
        verb: "ambient_director",
        args: { scene: scene.name, generated: describe },
        by: { id: String(game.user?.id ?? ""), name: String(game.user?.name ?? "GM") },
        audience: "gm",
        source: "ambient-director",
        summary: `Scene "${scene.name}": nothing fitted, generated "${describe.slice(0, 60)}"`,
      },
      restore,
    );
  } else {
    log(
      `ambient director: nothing in the library fits "${scene.name}" and music generation is off`,
    );
  }
}

/** Hook the director to scene activation. Safe to call once on ready. */
export function initAmbientDirector(): void {
  Hooks.on("updateScene", (scene: any, changed: any) => {
    if (changed?.active !== true || !getAmbientDirector() || !isPrimaryGM()) return;
    if (scene.playlist) return;
    const now = Date.now();
    if (scene.id === lastSceneId && now - lastAt < 10_000) return;
    lastSceneId = scene.id;
    lastAt = now;
    void direct(scene).catch((err: unknown) => {
      warn(`ambient director failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  });
}
