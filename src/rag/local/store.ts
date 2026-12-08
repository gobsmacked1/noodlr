// Persistence for RAG Lite. Each silo is one JSON file under <mediaFolder>/memory/<silo>.json,
// written through Foundry's FilePicker (same data-filesystem path we use for images) and read
// back with a plain fetch. Vectors are stored as base64-encoded Float32 to keep files compact
// and parsing fast. An in-memory index (Map<silo, records[]>) is loaded lazily on the GM's
// client; retrieval is GM-gated, so only the GM ever holds it.

import { SOCKET } from "../../constants";
import { getMediaFolder, ensureMediaFolder } from "../../media/storage";
import type { SiloId } from "../silos";

const MEMORY_SUBFOLDER = "memory";

export interface LocalRecord {
  id: string;
  text: string;
  /** base64-encoded Float32Array of the (unit-normalized) embedding. */
  vec: string;
  /** Cheap content hash for dedupe. */
  hash: string;
  importance: number;
  ts: number;
  entities: string[];
  metadata: Record<string, unknown>;
}

function filePicker(): any {
  const ns = (foundry as any).applications?.apps?.FilePicker;
  return ns ?? (globalThis as any).FilePicker;
}

function memoryFolder(): string {
  return `${getMediaFolder()}/${MEMORY_SUBFOLDER}`;
}

function siloPath(silo: SiloId): string {
  return `${memoryFolder()}/${silo}.json`;
}

// ---- Float32 <-> base64 --------------------------------------------------------------------

export function encodeVec(v: number[] | Float32Array): string {
  const f = v instanceof Float32Array ? v : Float32Array.from(v);
  const bytes = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

export function decodeVec(s: string): Float32Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4));
}

/**
 * The pre-0.9.1 32-bit hash (djb2, hex, unpadded). Still computed so text stored under it is
 * recognised as already stored and never duplicated; nothing new is written with it.
 */
export function legacyHashText(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

/**
 * 64-bit content hash for chunk dedupe: FNV-1a and djb2, each 32-bit, as 16 hex digits. A 32-bit
 * hash starts colliding in earnest past ~20k chunks in one silo, and a collision here silently drops
 * a new chunk as "already stored". Always 16 characters, so it never equals a legacy hash.
 */
export function hashText(text: string): string {
  let f = 0x811c9dc5;
  let d = 5381;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    f = Math.imul(f ^ c, 0x01000193);
    d = ((d << 5) + d + c) | 0;
  }
  return (f >>> 0).toString(16).padStart(8, "0") + (d >>> 0).toString(16).padStart(8, "0");
}

/** Whether `text` is already in a set of stored hashes, under either hash generation. */
export function isStored(stored: Set<string>, text: string, hash = hashText(text)): boolean {
  return stored.has(hash) || stored.has(legacyHashText(text));
}

// ---- In-memory index + persistence ---------------------------------------------------------

const cache = new Map<SiloId, LocalRecord[]>();
const loaded = new Set<SiloId>();

/** Resolve a data-relative path to a fetchable URL (respects Foundry's route prefix). */
function routeUrl(path: string): string {
  const getRoute = (foundry as any).utils?.getRoute;
  return typeof getRoute === "function" ? getRoute(path) : `/${path}`;
}

/** A silo that has never been ingested is the normal case, not an error worth a console line. */
async function readSilo(path: string): Promise<LocalRecord[]> {
  try {
    const resp = await fetch(routeUrl(path), { cache: "no-store" });
    if (!resp.ok) return [];
    const data = JSON.parse(await resp.text());
    return Array.isArray(data?.records) ? (data.records as LocalRecord[]) : [];
  } catch {
    return [];
  }
}

/**
 * THIS WORLD'S SILOS AND NOTHING ELSE. Silos moved to `worlds/<id>/assets/noodlr-out/memory` with
 * the media folder in v0.7.5, and a read-through to the pre-v0.7.5 shared folder was built and then
 * removed before release on the user's instruction (2026-08-17): a brand-new campaign silently
 * inheriting the previous one's lore, secrets and `gm_*` entries is a fault that surfaces weeks
 * later as retrieval saying something impossible, with nothing traceable back to an adoption — and
 * a silo holds the GM's own writing. A world whose corpus is in the old tree re-ingests it.
 */
async function loadSilo(silo: SiloId): Promise<LocalRecord[]> {
  if (loaded.has(silo)) return cache.get(silo) ?? [];
  cache.set(silo, await readSilo(siloPath(silo)));
  loaded.add(silo);
  return cache.get(silo) ?? [];
}

async function saveSilo(silo: SiloId, records: LocalRecord[]): Promise<void> {
  const fp = filePicker();
  if (!fp?.upload) throw new Error("FilePicker.upload unavailable (need GM upload permission).");
  await ensureMediaFolder(memoryFolder());
  const body = JSON.stringify({ version: 1, silo, records });
  const file = new File([body], `${silo}.json`, { type: "application/json" });
  await fp.upload("data", memoryFolder(), file, {}, { notify: false });
}

/** Socket message telling other GMs a silo file changed, so their cached copy is dropped. */
export const LITE_SILO_CHANGED = "lite-silo-changed" as const;

/** Drop this client's cached copy; the next read loads the file again. */
export function invalidateSilo(silo: SiloId): void {
  cache.delete(silo);
  loaded.delete(silo);
}

const writeChains = new Map<SiloId, Promise<unknown>>();

/**
 * Change a silo against the file as it is on disk now, not this client's cached copy. With two GMs
 * on RAG Lite, each used to upload its whole cache, so a GM whose cache was stale overwrote the
 * other's newer rows. Writes here re-read the file first (serialized per silo on this client), then
 * tell the other GMs to drop their cache. Two GMs writing the same silo within the same instant can
 * still race; the remedy for real multi-GM use is the noodlr-memory service.
 */
function mutate<T>(
  silo: SiloId,
  change: (records: LocalRecord[]) => { records: LocalRecord[] | null; result: T },
): Promise<T> {
  const run = (writeChains.get(silo) ?? Promise.resolve()).then(async () => {
    const fresh = await readSilo(siloPath(silo));
    const { records, result } = change(fresh);
    if (records) {
      await saveSilo(silo, records);
      (game as any).socket?.emit(SOCKET, { type: LITE_SILO_CHANGED, silo });
    }
    cache.set(silo, records ?? fresh);
    loaded.add(silo);
    return result;
  });
  writeChains.set(
    silo,
    run.catch(() => undefined),
  );
  return run;
}

export async function getRecords(silo: SiloId): Promise<LocalRecord[]> {
  return loadSilo(silo);
}

/** Add records (deduped by hash) to a silo and persist. Returns how many were newly added. */
export function addRecords(silo: SiloId, incoming: LocalRecord[]): Promise<number> {
  return mutate(silo, (records) => {
    const seen = new Set(records.map((r) => String(r.hash)));
    const next = [...records];
    let added = 0;
    for (const rec of incoming) {
      if (isStored(seen, rec.text, rec.hash)) continue;
      seen.add(rec.hash);
      next.push(rec);
      added++;
    }
    return { records: added > 0 ? next : null, result: added };
  });
}

/** Remove records by id and/or content hash; persists. Returns how many were removed. */
export function removeRecords(
  silo: SiloId,
  sel: { ids?: string[]; hashes?: Array<string | number> },
): Promise<number> {
  const idSet = new Set((sel.ids ?? []).map(String));
  const hashSet = new Set((sel.hashes ?? []).map(String));
  if (idSet.size === 0 && hashSet.size === 0) return Promise.resolve(0);
  return mutate(silo, (records) => {
    const kept = records.filter((r) => !idSet.has(r.id) && !hashSet.has(String(r.hash)));
    const removed = records.length - kept.length;
    return { records: removed > 0 ? kept : null, result: removed };
  });
}

export function clearSilo(silo: SiloId): Promise<void> {
  return mutate(silo, () => ({ records: [], result: undefined }));
}

export async function countSilo(silo: SiloId): Promise<number> {
  return (await loadSilo(silo)).length;
}
