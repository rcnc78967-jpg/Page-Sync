import { getSupabaseAccessToken } from './supabase';

const VOICE_CACHE_STORAGE_NAME = 'pagepulse-voice-v1';

export interface CachedVoiceEntry {
  blobUrl: string;
  sizeBytes: number;
  contentType: string;
}

const memoryVoiceCache = new Map<string, CachedVoiceEntry>();
const inFlightDownloads = new Map<string, Promise<CachedVoiceEntry>>();

let activePlayerId: string | null = null;
const pauseListeners = new Map<string, () => void>();

export function registerVoicePlayer(playerId: string, onPause: () => void): () => void {
  pauseListeners.set(playerId, onPause);
  return () => {
    pauseListeners.delete(playerId);
    if (activePlayerId === playerId) {
      activePlayerId = null;
    }
  };
}

export function notifyVoicePlayerStarted(playerId: string): void {
  if (activePlayerId && activePlayerId !== playerId) {
    const pausePrev = pauseListeners.get(activePlayerId);
    pausePrev?.();
  }
  activePlayerId = playerId;
}

export function extractUrlIdentity(rawUrl: string): string {
  if (!rawUrl) return '';
  try {
    const u = new URL(rawUrl);
    return `${u.origin}${u.pathname}`;
  } catch {
    return rawUrl;
  }
}

export function buildVoiceCacheKey(baseId: string, rawUrl?: string): string {
  const urlId = rawUrl ? extractUrlIdentity(rawUrl) : '';
  return urlId ? `${baseId}::${urlId}` : baseId;
}

function toCacheStorageRequestUrl(cacheKey: string): string {
  return `https://voice-cache.local/${encodeURIComponent(cacheKey)}`;
}

export function getCachedVoiceSync(cacheKey: string): CachedVoiceEntry | null {
  return memoryVoiceCache.get(cacheKey) ?? null;
}

export async function restoreCachedVoiceFromStorage(
  cacheKey: string,
): Promise<CachedVoiceEntry | null> {
  const mem = memoryVoiceCache.get(cacheKey);
  if (mem) return mem;

  if (typeof window === 'undefined' || !('caches' in window)) {
    return null;
  }

  try {
    const cache = await window.caches.open(VOICE_CACHE_STORAGE_NAME);
    const match = await cache.match(toCacheStorageRequestUrl(cacheKey));
    if (!match) return null;
    const blob = await match.blob();
    if (blob.size === 0) return null;
    const entry: CachedVoiceEntry = {
      blobUrl: URL.createObjectURL(blob),
      sizeBytes: blob.size,
      contentType: blob.type || match.headers.get('content-type') || 'audio/mp4',
    };
    memoryVoiceCache.set(cacheKey, entry);
    return entry;
  } catch {
    return null;
  }
}

async function persistVoiceToStorage(cacheKey: string, blob: Blob): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return;
  }
  try {
    const cache = await window.caches.open(VOICE_CACHE_STORAGE_NAME);
    const response = new Response(blob, {
      headers: {
        'Content-Type': blob.type || 'audio/mp4',
        'Content-Length': String(blob.size),
      },
    });
    await cache.put(toCacheStorageRequestUrl(cacheKey), response);
  } catch {
    // Ignore storage quota or private-mode CacheStorage restrictions
  }
}

export interface DownloadVoiceOptions {
  cacheKey: string;
  initialUrl?: string;
  resolveFreshUrl?: () => Promise<string>;
  signal?: AbortSignal;
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void;
}

async function fetchAudioWithProgress(
  fetchUrl: string,
  signal: AbortSignal | undefined,
  onProgress?: (percent: number, loadedBytes: number, totalBytes: number) => void,
): Promise<{ blob: Blob; status: number }> {
  const isSameOriginProxy = fetchUrl.startsWith('/api/facebook/media-proxy');
  let headers: Record<string, string> | undefined;
  if (isSameOriginProxy) {
    try {
      const token = await getSupabaseAccessToken();
      if (token) headers = { Authorization: `Bearer ${token}` };
    } catch {
      // Proceed with session cookie if available
    }
  }
  const resp = await fetch(fetchUrl, {
    credentials: isSameOriginProxy ? 'include' : 'omit',
    headers,
    signal,
  });

  if (!resp.ok || !resp.body) {
    return { blob: new Blob(), status: resp.status };
  }

  const contentType = resp.headers.get('content-type') || 'audio/mp4';
  const rawLen = resp.headers.get('content-length');
  const totalBytes = rawLen ? Number.parseInt(rawLen, 10) : 0;
  const hasKnownTotal = Number.isFinite(totalBytes) && totalBytes > 0;

  const reader = resp.body.getReader();
  const chunks: BlobPart[] = [];
  let loadedBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(new Uint8Array(value));
        loadedBytes += value.byteLength;
        const pct = hasKnownTotal
          ? Math.min(99, Math.max(1, Math.floor((loadedBytes / totalBytes) * 100)))
          : Math.min(95, Math.max(5, Math.round(95 * (1 - Math.exp(-loadedBytes / 45000)))));
        onProgress?.(pct, loadedBytes, hasKnownTotal ? totalBytes : 0);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const blob = new Blob(chunks, { type: contentType });
  onProgress?.(100, blob.size, blob.size);
  return { blob, status: resp.status };
}

export async function downloadAndCacheVoice(
  options: DownloadVoiceOptions,
): Promise<CachedVoiceEntry> {
  const { cacheKey, initialUrl, resolveFreshUrl, signal, onProgress } = options;

  // 1. Check memory + persistent CacheStorage first (never re-download!)
  const existing = await restoreCachedVoiceFromStorage(cacheKey);
  if (existing) {
    onProgress?.(100, existing.sizeBytes, existing.sizeBytes);
    return existing;
  }

  const inFlight = inFlightDownloads.get(cacheKey);
  if (inFlight) {
    return inFlight;
  }

  const task = (async () => {
    onProgress?.(0, 0, 0);

    let targetUrl = (initialUrl || '').trim();
    if (!targetUrl && resolveFreshUrl) {
      targetUrl = (await resolveFreshUrl()).trim();
    }
    if (!targetUrl) {
      throw new Error('មិនមានតំណសារសំឡេង (Voice) ទេ។');
    }

    const proxyEndpoint = (u: string) =>
      `/api/facebook/media-proxy?url=${encodeURIComponent(u)}`;

    let result = await fetchAudioWithProgress(proxyEndpoint(targetUrl), signal, onProgress);

    // If stored CDN URL expired (403/404/410) and we can resolve a fresh URL from thread API, refresh and retry once
    if (
      result.status !== 200 &&
      result.status !== 401 &&
      resolveFreshUrl
    ) {
      const freshUrl = (await resolveFreshUrl()).trim();
      if (freshUrl && freshUrl !== targetUrl) {
        targetUrl = freshUrl;
        result = await fetchAudioWithProgress(proxyEndpoint(targetUrl), signal, onProgress);
      }
    }

    // Fallback to direct fetch only if session proxy returned 401 (not connected)
    if (result.status === 401) {
      result = await fetchAudioWithProgress(targetUrl, signal, onProgress);
    }

    if (result.status !== 200 || result.blob.size === 0) {
      throw new Error('មិនអាចទាញទិន្នន័យសំឡេងពេញលេញបានទេ។');
    }

    const entry: CachedVoiceEntry = {
      blobUrl: URL.createObjectURL(result.blob),
      sizeBytes: result.blob.size,
      contentType: result.blob.type || 'audio/mp4',
    };

    memoryVoiceCache.set(cacheKey, entry);
    await persistVoiceToStorage(cacheKey, result.blob);

    // Also store under refreshed URL identity if URL changed so both keys hit cache
    const refreshedKey = buildVoiceCacheKey(cacheKey.split('::')[0] || cacheKey, targetUrl);
    if (refreshedKey !== cacheKey) {
      memoryVoiceCache.set(refreshedKey, entry);
      await persistVoiceToStorage(refreshedKey, result.blob);
    }

    return entry;
  })();

  inFlightDownloads.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightDownloads.delete(cacheKey);
  }
}

export async function clearVoiceCache(): Promise<void> {
  if (activePlayerId) {
    pauseListeners.get(activePlayerId)?.();
    activePlayerId = null;
  }
  const seenBlobUrls = new Set<string>();
  for (const entry of memoryVoiceCache.values()) {
    if (entry.blobUrl && !seenBlobUrls.has(entry.blobUrl)) {
      seenBlobUrls.add(entry.blobUrl);
      try {
        URL.revokeObjectURL(entry.blobUrl);
      } catch {
        // Ignore revoke error
      }
    }
  }
  memoryVoiceCache.clear();
  inFlightDownloads.clear();

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      await window.caches.delete(VOICE_CACHE_STORAGE_NAME);
    } catch {
      // Ignore cache delete failure
    }
  }
}
