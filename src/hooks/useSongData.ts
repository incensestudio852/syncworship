'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, type Song, type SongSheet } from '@/lib/supabase';
import { readPageBytes, hasPageBytes, savePageBytes } from '@/lib/offlineCache';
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
 * Loads a song's page sheets and makes them displayable.
 * Online: signed URLs. Offline / signing failure: cached bytes -> object URL.
 */
export function useSongSheets(songId: string | undefined, online: boolean): SheetsResult {
  const [sheets, setSheets] = useState<SongSheet[]>([]);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const [fromCache, setFromCache] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const objectUrls = useRef<string[]>([]);
  const reqIdRef = useRef(0);

  const revokeAll = () => {
    objectUrls.current.forEach((u) => URL.revokeObjectURL(u));
    objectUrls.current = [];
  };

  const load = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    if (!songId) {
      setSheets([]);
      setUrls(new Map());
      setFromCache(false);
      setError(null);
      setLoading(false);
      revokeAll();
      return;
    }
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase()
      .from('song_sheets')
      .select('*')
      .eq('song_id', songId)
      .order('page_number', { ascending: true });

    if (reqId !== reqIdRef.current) return;

    const rows = (data as SongSheet[]) ?? [];
    setSheets(rows);

    if (rows.length === 0) {
      const prevUrls = objectUrls.current;
      objectUrls.current = [];
      setUrls(new Map());
      setFromCache(false);
      setLoading(false);
      prevUrls.forEach((u) => URL.revokeObjectURL(u));
      return;
    }

    const next = new Map<string, string>();
    const createdUrls: string[] = [];
    let cached = false;

    if (!err && navigator.onLine) {
      const signed = await signPaths(rows.map((r) => r.file_url));
      if (reqId !== reqIdRef.current) return;
      signed.forEach((url, path) => next.set(path, url));
    }

    // Fill gaps from the Cache API (offline, or signing failed).
    for (const row of rows) {
      if (next.has(row.file_url)) continue;
      const blob = await readPageBytes(row.file_url);
      if (reqId !== reqIdRef.current) {
        createdUrls.forEach((u) => URL.revokeObjectURL(u));
        return;
      }
      if (blob) {
        const u = URL.createObjectURL(blob);
        createdUrls.push(u);
        next.set(row.file_url, u);
        cached = true;
      }
    }

    const prevUrls = objectUrls.current;
    objectUrls.current = createdUrls;
    setUrls(next); // never revoke before replacing: same-URL reloads would blank out
    setFromCache(cached);
    setError(err ? '無法載入樂譜，顯示已快取內容' : null);
    setLoading(false);
    prevUrls.forEach((u) => URL.revokeObjectURL(u));
  }, [songId]);

  useEffect(() => {
    void load();
  }, [load, online]);

  useEffect(() => {
    return () => {
      reqIdRef.current++;
      revokeAll();
    };
  }, []);

  return { sheets, urls, fromCache, loading, error, reload: load };
}

/** Warm the Cache API for multiple songs' pages in one batched query + sign call. */
export async function prefetchSongsPages(
  songIds: string[],
): Promise<{ cachedSongs: number; totalSongs: number }> {
  const uniqueIds = Array.from(new Set(songIds.filter(Boolean)));
  if (!uniqueIds.length) return { cachedSongs: 0, totalSongs: 0 };
  if (!navigator.onLine) return { cachedSongs: 0, totalSongs: uniqueIds.length };

  const { data } = await supabase()
    .from('song_sheets')
    .select('song_id, file_url')
    .in('song_id', uniqueIds)
    .order('page_number');
  const rows = data as { song_id: string; file_url: string }[] | null;
  if (!rows?.length) return { cachedSongs: uniqueIds.length, totalSongs: uniqueIds.length };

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
  const pathsBySong = new Map<string, string[]>();
  for (const r of rows) {
    const list = pathsBySong.get(r.song_id) ?? [];
    if (r.file_url) list.push(r.file_url);
    pathsBySong.set(r.song_id, list);
  }
  let cachedSongs = 0;
  for (const id of uniqueIds) {
    const paths = pathsBySong.get(id) ?? [];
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
