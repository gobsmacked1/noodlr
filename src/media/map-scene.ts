// Generated map -> Foundry Scene. A GM-only "Create scene" button on Map generator cards asks how
// many squares the map spans across, then creates a scene whose background is the map, scaled so
// one square is 100 px. Distance and units stay the game system's own grid defaults.
//
// Core (14.371) `Scene#_preCreate` turns a top-level `background: {src}` into the scene's default
// level when no levels are given, and makes the thumbnail itself.

import { MODULE_ID } from "../constants";

const GRID_PX = 100;
const DEFAULT_SQUARES = 20;

function loadSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
}

/** A same-origin, non-data image path: a forged card cannot point a scene at another host. */
function localSrc(src: string | null | undefined): string | null {
  const s = String(src ?? "").trim();
  if (!s || /^data:/i.test(s)) return null;
  try {
    return new URL(s, window.location.origin).origin === window.location.origin ? s : null;
  } catch {
    return null;
  }
}

async function askSquares(): Promise<number | null> {
  try {
    const value = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize("NOODLR.MapScene.Title") },
      content:
        `<p>${game.i18n.localize("NOODLR.MapScene.Prompt")}</p>` +
        `<input type="number" name="squares" value="${DEFAULT_SQUARES}" min="2" max="200" step="1" />`,
      ok: {
        label: game.i18n.localize("NOODLR.MapScene.Create"),
        callback: (_ev: Event, button: any) => Number(button.form?.elements?.squares?.value),
      },
    });
    const n = Math.round(Number(value));
    return Number.isFinite(n) && n >= 2 && n <= 200 ? n : null;
  } catch {
    return null;
  }
}

export async function createSceneFromMap(src: string, name: string): Promise<void> {
  const squares = await askSquares();
  if (!squares) return;
  try {
    const { w, h } = await loadSize(src);
    if (!w || !h) throw new Error("the map has no size");
    const width = squares * GRID_PX;
    const height = Math.max(GRID_PX, Math.round((h / w) * width));
    const Scene = (globalThis as any).Scene;
    const scene = await Scene.create({
      name,
      width,
      height,
      background: { src },
      grid: { size: GRID_PX },
      flags: { [MODULE_ID]: { fromMap: src } },
    });
    ui.notifications?.info(
      game.i18n.format("NOODLR.MapScene.Created", {
        name: scene?.name ?? name,
        across: squares,
        down: Math.round(height / GRID_PX),
      }),
    );
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    ui.notifications?.error(game.i18n.format("NOODLR.MapScene.Failed", { error }));
  }
}

/** Add the button to a Map generator card (GM only). */
export function attachMapSceneButton(container: HTMLElement, message: any): void {
  if (!game.user?.isGM) return;
  const kind = message?.flags?.[MODULE_ID]?.artifact?.gen?.kind;
  if (kind !== "map" || container.querySelector(".noodlr-map-scene")) return;
  const img = container.querySelector<HTMLImageElement>(".noodlr-scene-art img");
  const src = localSrc(img?.getAttribute("src"));
  if (!src) return;
  const title =
    container.querySelector(".noodlr-scene-art strong")?.textContent?.trim() || "Generated map";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "noodlr-map-scene";
  btn.innerHTML = `<i class="fa-solid fa-map"></i> ${game.i18n.localize("NOODLR.MapScene.Button")}`;
  btn.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    void createSceneFromMap(src, title);
  });
  container.querySelector(".noodlr-scene-art")?.append(btn);
}
