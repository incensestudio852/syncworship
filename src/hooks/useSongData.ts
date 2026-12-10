'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, type Song, type SongSheet } from '@/lib/supabase';
import {
  getCachedSheetMeta,
  hasPageBytes,
  readPageBytes,
  readSongSheetsMeta,
  savePageBytes,
  saveSongSheetsMeta,
  setCachedSheetMeta,
} from '@/lib/offlineCache';
import { signPaths } from '@/lib/storage';

export type SheetsResult = {
  sheets: SongSheet[];
  /** storage path -> displayable URL (signed now, or an object URL from cache) */
  urls: Map<string, string>;
  fromCache: boolean;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
};

/**
 * Loads a song's page sheets Cache-First:
 * - Reads memory / Cache API metadata first so repeated song switches avoid DB roundtrips.
 * - Reads cached WebP bytes -> instant blob URLs first; only signs & downloads missing pages.
 */
export function useSongSheets(songId: string | undefined, online: boolean): SheetsResult {
  const [sheets, setSheets] = useState<SongSheet[]>([]);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadedSongId, setLoadedSongId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const objectUrls = useRef<string[]>([]);
  const reqIdRef = useRef(0);

  const revokeAll = () => {
    objectUrls.current.forEach((u) => URL.revokeObjectURL(u));
    objectUrls.current = [];
  };

  const load = useCallback(
    async (forceNetwork = false) => {
      const reqId = ++reqIdRef.current;
      if (!songId) {
        setSheets([]);
        setUrls(new Map());
        setFromCache(false);
        setError(null);
        setLoading(false);
        setLoadedSongId(undefined);
        revokeAll();
        return;
      }
      setLoading(true);
      setError(null);

      let rows: SongSheet[] | undefined = !forceNetwork ? getCachedSheetMeta(songId) : undefined;
      let err: { message: string } | null = null;

      if (rows === undefined) {
        if (!forceNetwork && !navigator.onLine) {
          const offlineMeta = await readSongSheetsMeta(songId);
          if (reqId !== reqIdRef.current) return;
          if (offlineMeta) rows = offlineMeta;
        }
        if (rows === undefined) {
          const res = await supabase()
            .from('song_sheets')
            .select('*')
            .eq('song_id', songId)
            .order('page_number', { ascending: true });
          if (reqId !== reqIdRef.current) return;
          err = res.error;
          if (!err) {
            rows = (res.data as SongSheet[]) ?? [];
            void saveSongSheetsMeta(songId, rows);
          } else {
            const fallbackMeta = await readSongSheetsMeta(songId);
            if (reqId !== reqIdRef.current) return;
            rows = fallbackMeta ?? [];
          }
        }
      }

      setSheets(rows);

      if (rows.length === 0) {
        const prevUrls = objectUrls.current;
        objectUrls.current = [];
        setUrls(new Map());
        setFromCache(false);
        setLoadedSongId(songId);
        setLoading(false);
        prevUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }

      const next = new Map<string, string>();
      const createdUrls: string[] = [];
      let cached = false;

      // 1. Cache-First: inspect Cache API in parallel so prefetched sheets render instantaneously.
      const blobs = await Promise.all(rows.map((r) => readPageBytes(r.file_url)));
      if (reqId !== reqIdRef.current) return;

      const missingRows: SongSheet[] = [];
      rows.forEach((row, i) => {
        const blob = blobs[i];
        if (blob) {
          const u = URL.createObjectURL(blob);
          createdUrls.push(u);
          next.set(row.file_url, u);
          cached = true;
        } else {
          missingRows.push(row);
        }
      });

      // 2. Network fallback only for pages not yet cached locally.
      if (missingRows.length && navigator.onLine) {
        const signed = await signPaths(missingRows.map((r) => r.file_url));
        if (reqId !== reqIdRef.current) {
          createdUrls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        signed.forEach((url, path) => {
          next.set(path, url);
          void fetch(url, { cache: 'no-store' })
            .then((res) => (res.ok ? res.blob() : null))
            .then((b) => (b ? savePageBytes(path, b) : undefined))
            .catch(() => undefined);
        });
      }

      const prevUrls = objectUrls.current;
      objectUrls.current = createdUrls;
      setUrls(next); // never revoke before replacing: same-URL reloads would blank out
      setFromCache(cached);
      setError(err && missingRows.length ? '無法載入樂譜，顯示已快取內容' : null);
      setLoadedSongId(songId);
      setLoading(false);
      prevUrls.forEach((u) => URL.revokeObjectURL(u));
    },
    [songId],
  );

  useEffect(() => {
    void load(false);
  }, [load, online]);

  useEffect(() => {
    return () => {
      reqIdRef.current++;
      revokeAll();
    };
  }, []);

  const stale = Boolean(songId && loadedSongId !== songId);
  return {
    sheets,
    urls,
    fromCache,
    loading: loading || stale,
    error,
    reload: () => load(true),
  };
}

/** Warm memory/Cache API sheet metadata and WebP bytes for multiple songs in one batch. */
export async function prefetchSongsPages(
  songIds: string[],
): Promise<{ cachedSongs: number; totalSongs: number }> {
  const uniqueIds = Array.from(new Set(songIds.filter(Boolean)));
  if (!uniqueIds.length) return { cachedSongs: 0, totalSongs: 0 };
  if (!navigator.onLine) return { cachedSongs: 0, totalSongs: uniqueIds.length };

  const { data } = await supabase()
    .from('song_sheets')
    .select('*')
    .in('song_id', uniqueIds)
    .order('page_number');
  const rows = (data as SongSheet[] | null) ?? [];

  const metaBySong = new Map<string, SongSheet[]>();
  for (const id of uniqueIds) metaBySong.set(id, []);
  for (const r of rows) {
    const list = metaBySong.get(r.song_id) ?? [];
    list.push(r);
    metaBySong.set(r.song_id, list);
  }
  metaBySong.forEach((list, id) => {
    setCachedSheetMeta(id, list);
    void saveSongSheetsMeta(id, list);
  });

  if (!rows.length) return { cachedSongs: uniqueIds.length, totalSongs: uniqueIds.length };

  const uniquePaths = Array.from(new Set(rows.map((r) => r.file_url).filter(Boolean)));
  const cachedFlags = await Promise.all(uniquePaths.map((p) => hasPageBytes(p)));
  const missing = uniquePaths.filter((_, i) => !cachedFlags[i]);

  if (missing.length) {
    const signed = await signPaths(missing);
    const queue = [...missing];
    const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length) {
        const path = queue.shift();
        if (!path) break;
        const url = signed.get(path);
        if (!url) continue;
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (res.ok) await savePageBytes(path, await res.blob());
        } catch {
          /* non-fatal */
        }
      }
    });
    await Promise.all(workers);
  }

  const finalFlags = await Promise.all(uniquePaths.map((p) => hasPageBytes(p)));
  const cachedSet = new Set(uniquePaths.filter((_, i) => finalFlags[i]));
  let cachedSongs = 0;
  for (const id of uniqueIds) {
    const paths = (metaBySong.get(id) ?? []).map((r) => r.file_url);
    if (paths.every((p) => cachedSet.has(p))) cachedSongs++;
  }
  return { cachedSongs, totalSongs: uniqueIds.length };
}

/** Warm the Cache API for a song's pages (called when a list is opened). */
export async function prefetchSongPages(songId: string): Promise<void> {
  await prefetchSongsPages([songId]);
}

export type SongResult = {
  song: Song | null;
  loading: boolean;
  error: string | null;
};

export function useSong(songId: string | undefined): SongResult {
  const [song, setSong] = useState<Song | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!songId) {
      setSong(null);
      setError(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    supabase()
      .from('songs')
      .select('*')
      .eq('id', songId)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (!alive) return;
        if (err) setError(err.message);
        setSong((data as Song) ?? null);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [songId]);

  return { song, loading, error };
}
