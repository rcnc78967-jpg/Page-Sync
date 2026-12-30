const PROFILE_PIC_STORAGE_KEY = 'pagepulse_customer_avatars_v1';
const FOUND_TTL_MS = 12 * 60 * 60 * 1000; // 12h cache for valid profile_pic URLs
const MISSING_TTL_MS = 24 * 60 * 60 * 1000; // 24h negative cache for restricted/unavailable profiles
const RETRY_COOLDOWN_MS = 30 * 60 * 1000; // Avoid retry loops on broken CDN URLs
const MAX_CACHED_AVATARS = 500;

interface CachedAvatarEntry {
  url: string | null;
  expiresAt: number;
  updatedAt: number;
}

const memoryCache = new Map<string, CachedAvatarEntry>();
const retryCooldownMap = new Map<string, number>();
let hydrated = false;

function makeKey(fbPageId: string, psid: string): string {
  return `${fbPageId}:${psid}`;
}

function hydrateFromStorage(): void {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  try {
    const raw = window.localStorage.getItem(PROFILE_PIC_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedAvatarEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [k, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === 'object' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        const validUrl =
          typeof entry.url === 'string' && entry.url.startsWith('https://') ? entry.url : null;
        memoryCache.set(k, {
          url: validUrl,
          expiresAt: entry.expiresAt,
          updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : now,
        });
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

let persistTimer: number | null = null;

function schedulePersist(): void {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    try {
      const now = Date.now();
      const entries = Array.from(memoryCache.entries())
        .filter(([, v]) => v.expiresAt > now)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, MAX_CACHED_AVATARS);
      const obj: Record<string, CachedAvatarEntry> = {};
      for (const [k, v] of entries) {
        obj[k] = v;
      }
      window.localStorage.setItem(PROFILE_PIC_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      // Ignore quota / private-mode storage errors
    }
  }, 400);
}

export function getCachedProfilePic(
  fbPageId: string,
  psid: string,
): { hit: boolean; url: string | null } {
  if (!fbPageId || !psid) return { hit: true, url: null };
  hydrateFromStorage();
  const key = makeKey(fbPageId, psid);
  const entry = memoryCache.get(key);
  if (!entry) return { hit: false, url: null };
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return { hit: false, url: null };
  }
  return { hit: true, url: entry.url };
}

export function setCachedProfilePics(
  fbPageId: string,
  profiles: Record<string, string | null>,
): void {
  if (!fbPageId) return;
  hydrateFromStorage();
  const now = Date.now();
  for (const [psid, rawUrl] of Object.entries(profiles)) {
    if (!psid) continue;
    const validUrl =
      typeof rawUrl === 'string' && rawUrl.startsWith('https://') ? rawUrl : null;
    const key = makeKey(fbPageId, psid);
    if (memoryCache.size >= MAX_CACHED_AVATARS && !memoryCache.has(key)) {
      const oldestKey = memoryCache.keys().next().value;
      if (oldestKey) memoryCache.delete(oldestKey);
    }
    memoryCache.set(key, {
      url: validUrl,
      expiresAt: now + (validUrl ? FOUND_TTL_MS : MISSING_TTL_MS),
      updatedAt: now,
    });
  }
  schedulePersist();
}

export function markProfilePicExpired(fbPageId: string, psid: string): boolean {
  if (!fbPageId || !psid) return false;
  hydrateFromStorage();
  const key = makeKey(fbPageId, psid);
  const now = Date.now();
  const lastRetry = retryCooldownMap.get(key) ?? 0;
  memoryCache.delete(key);
  schedulePersist();
  if (now - lastRetry < RETRY_COOLDOWN_MS) {
    return false;
  }
  retryCooldownMap.set(key, now);
  return true;
}

export function getAllCachedProfilePicsSnapshot(): Record<string, string | null> {
  hydrateFromStorage();
  const now = Date.now();
  const snapshot: Record<string, string | null> = {};
  for (const [k, entry] of memoryCache.entries()) {
    if (entry.expiresAt > now) {
      snapshot[k] = entry.url;
    }
  }
  return snapshot;
}
