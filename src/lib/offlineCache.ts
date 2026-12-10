/**
 * Offline cache for the active list.
 *
 * - JSON (list + items + songs) is cached as plain responses.
 * - Sheet BYTES are cached by storage path. Signed URLs are NEVER cached (they expire).
 */
import type { ListItem, Song, SongSheet, WorshipList } from './supabase';

const CACHE = 'worship-offline-v1';

const listKey = (listId: string) => `/__offline/list/${listId}.json`;
const pageKey = (path: string) => `/__offline/page/${encodeURIComponent(path)}`;
const sheetsMetaKey = (songId: string) => `/__offline/sheets/${songId}.json`;

const sheetMetaMem = new Map<string, SongSheet[]>();

export function getCachedSheetMeta(songId: string): SongSheet[] | undefined {
  return sheetMetaMem.get(songId);
}

export function setCachedSheetMeta(songId: string, rows: SongSheet[]): void {
  if (!songId) return;
  sheetMetaMem.set(songId, rows);
}

export function invalidateSheetMeta(songId?: string): void {
  if (songId) sheetMetaMem.delete(songId);
  else sheetMetaMem.clear();
}

export type CachedList = {
  list: WorshipList;
  items: ListItem[];
  songs: Song[];
  savedAt: number;
};

const hasCaches = () => typeof caches !== 'undefined';

export async function saveListCache(data: CachedList): Promise<void> {
  if (!hasCaches()) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(
      listKey(data.list.id),
      new Response(JSON.stringify(data), {
        headers: { 'content-type': 'application/json' },
      }),
    );
  } catch (e) {
    console.warn('saveListCache', e);
  }
}

export async function readListCache(listId: string): Promise<CachedList | null> {
  if (!hasCaches()) return null;
  try {
    const cache = await caches.open(CACHE);
    const res = await cache.match(listKey(listId));
    if (!res) return null;
    return (await res.json()) as CachedList;
  } catch {
    return null;
  }
}

/** Store page bytes under the storage path (sign-free, permanent key). */
export async function savePageBytes(path: string, blob: Blob): Promise<void> {
  if (!hasCaches()) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(
      pageKey(path),
      new Response(blob, { headers: { 'content-type': blob.type || 'image/webp' } }),
    );
  } catch (e) {
    console.warn('savePageBytes', e);
  }
}

export async function readPageBytes(path: string): Promise<Blob | null> {
  if (!hasCaches()) return null;
  try {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(pageKey(path));
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

export async function hasPageBytes(path: string): Promise<boolean> {
  if (!hasCaches()) return false;
  try {
    const cache = await caches.open(CACHE);
    return Boolean(await cache.match(pageKey(path)));
  } catch {
    return false;
  }
}

export async function deletePageBytes(path: string): Promise<void> {
  if (!hasCaches()) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.delete(pageKey(path));
  } catch {
    /* ignore */
  }
}

export async function saveSongSheetsMeta(songId: string, rows: SongSheet[]): Promise<void> {
  if (!songId) return;
  setCachedSheetMeta(songId, rows);
  if (!hasCaches()) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.put(
      sheetsMetaKey(songId),
      new Response(JSON.stringify(rows), { headers: { 'content-type': 'application/json' } }),
    );
  } catch {
    /* ignore */
  }
}

export async function readSongSheetsMeta(songId: string): Promise<SongSheet[] | null> {
  if (!songId) return null;
  const mem = getCachedSheetMeta(songId);
  if (mem !== undefined) return mem;
  if (!hasCaches()) return null;
  try {
    const cache = await caches.open(CACHE);
    const res = await cache.match(sheetsMetaKey(songId));
    if (!res) return null;
    const rows = (await res.json()) as SongSheet[];
    setCachedSheetMeta(songId, rows);
    return rows;
  } catch {
    return null;
  }
}

export async function dropListCache(listId: string): Promise<void> {
  if (!hasCaches()) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.delete(listKey(listId));
  } catch {
    /* ignore */
  }
}

export async function clearOfflineCache(): Promise<void> {
  invalidateSheetMeta();
  if (!hasCaches()) return;
  await caches.delete(CACHE);
}
