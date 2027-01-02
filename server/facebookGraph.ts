import type { ManagedFacebookPageSecret } from './oauthHelpers.ts';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const NUMERIC_ID_REGEX = /^[0-9]+$/;

interface GraphErrorPayload {
  error?: {
    message?: string;
    code?: number;
  };
}

interface GraphAccountsResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    name?: string;
    category?: string;
    link?: string;
    access_token?: string;
    picture?: {
      data?: {
        url?: string;
        is_silhouette?: boolean;
      };
    };
  }>;
}

const TRUSTED_META_IMAGE_DOMAINS = [
  'fbcdn.net',
  'fbsbx.com',
  'facebook.com',
  'cdninstagram.com',
] as const;

function sanitizeMetaPictureUrl(
  picture?: { data?: { url?: string; is_silhouette?: boolean } },
): string {
  const data = picture?.data;
  if (!data || data.is_silhouette === true) return '';
  const raw = typeof data.url === 'string' ? data.url.trim() : '';
  if (!raw || raw.length > 500) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    const isTrusted = TRUSTED_META_IMAGE_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
    return isTrusted ? raw : '';
  } catch {
    return '';
  }
}

interface GraphConversationsResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    updated_time?: string;
    snippet?: string;
    participants?: {
      data?: Array<{
        id?: string;
        name?: string;
      }>;
    };
    senders?: {
      data?: Array<{
        id?: string;
        name?: string;
      }>;
    };
    messages?: {
      data?: Array<{
        id?: string;
        created_time?: string;
        from?: {
          id?: string;
          name?: string;
        };
        message?: string;
        sticker?: string;
        attachments?: {
          data?: GraphMessageAttachment[];
        };
      }>;
    };
  }>;
  paging?: {
    next?: string;
  };
}

interface GraphCommentNode {
  id?: string;
  created_time?: string;
  message?: string;
  permalink_url?: string;
  attachment?: GraphCommentAttachment;
  from?: {
    id?: string;
    name?: string;
  };
  comments?: {
    data?: GraphCommentNode[];
    paging?: {
      next?: string;
    };
  };
}

interface GraphFeedResponse extends GraphErrorPayload {
  data?: Array<{
    id?: string;
    created_time?: string;
    permalink_url?: string;
    comments?: {
      data?: GraphCommentNode[];
      paging?: {
        next?: string;
      };
    };
  }>;
  paging?: {
    next?: string;
  };
}

function toLocalDateKey(isoTimestamp: string, tzOffsetMinutes: number): string | null {
  const ms = Date.parse(isoTimestamp);
  if (Number.isNaN(ms)) return null;
  // getTimezoneOffset() returns UTC - Local in minutes (e.g., -420 for UTC+7)
  const localMs = ms - tzOffsetMinutes * 60 * 1000;
  const d = new Date(localMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalDateString(tzOffsetMinutes: number, daysAgo = 0): string {
  const localMs = Date.now() - tzOffsetMinutes * 60 * 1000 - daysAgo * 86400000;
  const d = new Date(localMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function exchangeForLongLivedToken(
  shortToken: string,
  appId: string,
  appSecret: string,
): Promise<string> {
  const params = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortToken,
  });
  const resp = await fetch(`${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
  if (!resp.ok) return shortToken;
  const data = (await resp.json()) as { access_token?: string };
  return data.access_token || shortToken;
}

export interface FacebookAccountSummary {
  id: string;
  name: string;
}

export interface FacebookBusinessSummary {
  id: string;
  name: string;
}

export interface ManagedFacebookAssetsResult {
  account: FacebookAccountSummary | null;
  businesses: FacebookBusinessSummary[];
  pages: ManagedFacebookPageSecret[];
}

async function collectPaginatedPages(
  initialUrl: string,
  userAccessToken: string,
  pageById: Map<string, ManagedFacebookPageSecret>,
  meta: {
    assetSource: 'account' | 'business';
    businessId?: string;
    businessName?: string;
  },
  throwOnError: boolean,
  maxLoops = 10,
): Promise<void> {
  let nextUrl: string | null = initialUrl;
  let pageLoops = 0;

  while (nextUrl && pageLoops < maxLoops) {
    const accountsRes: { ok: boolean; body: GraphAccountsResponse & { paging?: { next?: string } } } =
      await fetchGraphJson<GraphAccountsResponse & { paging?: { next?: string } }>(nextUrl, 8000);
    const data = accountsRes.body;
    if (!accountsRes.ok || data.error) {
      if (throwOnError) {
        throw new Error(data.error?.message || 'មិនអាចទាញបញ្ជី Page Facebook បានទេ');
      }
      return;
    }

    for (const item of data.data ?? []) {
      if (!item.id || !NUMERIC_ID_REGEX.test(item.id)) {
        continue;
      }

      const pictureUrl = sanitizeMetaPictureUrl(item.picture);
      const existing = pageById.get(item.id);
      if (existing) {
        if (!existing.pictureUrl && pictureUrl) {
          existing.pictureUrl = pictureUrl;
        }
        if (meta.assetSource === 'account') {
          existing.inAccount = true;
        } else if (meta.assetSource === 'business') {
          existing.assetSource = 'business';
          if (meta.businessId && (!existing.businessId || existing.businessId === 'assigned')) {
            existing.businessId = meta.businessId;
            existing.businessName = meta.businessName || existing.businessName;
          }
        }
        continue;
      }

      let pageToken = item.access_token;
      if (!pageToken) {
        try {
          const tokenUrl = `${GRAPH_BASE}/${encodeURIComponent(item.id)}?${new URLSearchParams({
            fields: 'access_token',
            access_token: userAccessToken,
          }).toString()}`;
          const singleRes = await fetchGraphJson<{ access_token?: string }>(tokenUrl, 4000);
          if (singleRes.ok && singleRes.body.access_token) {
            pageToken = singleRes.body.access_token;
          }
        } catch {
          // Ignore single-page token lookup failure
        }
      }
      if (pageToken) {
        pageById.set(item.id, {
          id: item.id,
          name: item.name || 'Facebook Page',
          category: item.category || 'អាជីវកម្មទូទៅ',
          link: item.link || `https://facebook.com/${item.id}`,
          pageAccessToken: pageToken,
          assetSource: meta.assetSource,
          businessId: meta.businessId,
          businessName: meta.businessName,
          inAccount: meta.assetSource === 'account',
          pictureUrl: pictureUrl || undefined,
        });
      }
    }

    nextUrl =
      data.paging?.next && isTrustedGraphNextUrl(data.paging.next) ? data.paging.next : null;
    pageLoops += 1;
  }
}

export async function fetchManagedAssets(
  userAccessToken: string,
): Promise<ManagedFacebookAssetsResult> {
  const pageById = new Map<string, ManagedFacebookPageSecret>();
  const fields = 'id,name,category,link,access_token,picture.type(normal){url,is_silhouette}';
  let account: FacebookAccountSummary | null = null;
  const businesses: FacebookBusinessSummary[] = [];

  const meUrl = `${GRAPH_BASE}/me?${new URLSearchParams({
    fields: 'id,name',
    access_token: userAccessToken,
  }).toString()}`;

  const accountsUrl = `${GRAPH_BASE}/me/accounts?${new URLSearchParams({
    fields,
    limit: '100',
    access_token: userAccessToken,
  }).toString()}`;

  // Fetch /me/accounts first so a Meta rate-limit (#4/#17/#32) fails fast without firing extra Graph calls
  await collectPaginatedPages(
    accountsUrl,
    userAccessToken,
    pageById,
    { assetSource: 'account' },
    true,
    10,
  );

  const meResult = await fetchGraphJson<{ id?: string; name?: string }>(meUrl, 4000).catch(
    () => null,
  );

  if (meResult?.ok && meResult.body.id) {
    account = {
      id: meResult.body.id,
      name: (meResult.body.name || '').trim() || 'Your account',
    };
  }

  // Best-effort supplemental endpoints for Meta Business Suite / Business Portfolio pages
  const assignedUrl = `${GRAPH_BASE}/me/assigned_pages?${new URLSearchParams({
    fields,
    limit: '100',
    access_token: userAccessToken,
  }).toString()}`;

  const businessesUrl = `${GRAPH_BASE}/me/businesses?${new URLSearchParams({
    fields: 'id,name',
    limit: '25',
    access_token: userAccessToken,
  }).toString()}`;

  let hitRateLimit = false;
  try {
    await collectPaginatedPages(
      assignedUrl,
      userAccessToken,
      pageById,
      {
        assetSource: 'business',
        businessId: 'assigned',
        businessName: 'Business Portfolio (Assigned)',
      },
      true,
      5,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (isMetaRateLimitErrorMessage(msg)) {
      hitRateLimit = true;
    }
  }

  if (!hitRateLimit) {
    try {
      const bizRes = await fetchGraphJson<{
        data?: Array<{ id?: string; name?: string }>;
        error?: { code?: number; message?: string };
      }>(businessesUrl, 5000);
      if (isMetaRateLimitCode(bizRes.body.error?.code)) {
        hitRateLimit = true;
      } else if (bizRes.ok && Array.isArray(bizRes.body.data)) {
        const validBusinesses = bizRes.body.data
          .filter((b): b is { id: string; name?: string } =>
            Boolean(b.id && NUMERIC_ID_REGEX.test(b.id)),
          )
          .slice(0, 15);

        for (const b of validBusinesses) {
          businesses.push({
            id: b.id,
            name: (b.name || '').trim() || `Business Portfolio (${b.id})`,
          });
        }

        // Sequentially fetch each Business Portfolio's pages to prevent sudden rate-limit spikes
        for (const biz of validBusinesses) {
          if (hitRateLimit) break;
          const bizName = (biz.name || '').trim() || `Business Portfolio (${biz.id})`;
          for (const edge of ['owned_pages', 'client_pages'] as const) {
            if (hitRateLimit) break;
            try {
              await collectPaginatedPages(
                `${GRAPH_BASE}/${encodeURIComponent(biz.id)}/${edge}?${new URLSearchParams({
                  fields,
                  limit: '100',
                  access_token: userAccessToken,
                }).toString()}`,
                userAccessToken,
                pageById,
                { assetSource: 'business', businessId: biz.id, businessName: bizName },
                true,
                3,
              );
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (isMetaRateLimitErrorMessage(msg)) {
                hitRateLimit = true;
              }
            }
          }
        }
      }
    } catch {
      // Best-effort Business Portfolio lookup failure
    }
  }

  return {
    account,
    businesses,
    pages: Array.from(pageById.values()),
  };
}

export async function fetchManagedPages(
  userAccessToken: string,
): Promise<ManagedFacebookPageSecret[]> {
  const { pages } = await fetchManagedAssets(userAccessToken);
  return pages;
}

function isTrustedGraphNextUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return parsed.protocol === 'https:' && parsed.hostname === 'graph.facebook.com';
  } catch {
    return false;
  }
}

export interface GraphUsageInfo {
  usagePct: number;
  estimatedRegainMinutes: number;
}

export interface MetaRateLimitBucket {
  callCount: number;
  totalCpuTime: number;
  totalTime: number;
  estimatedRegainMinutes: number;
  maxPct: number;
}

export interface MetaPageRateLimitEntry extends MetaRateLimitBucket {
  pageId: string;
  updatedAt: string;
}

export interface MetaBusinessUseCaseEntry extends MetaRateLimitBucket {
  objectId: string;
  type: string;
  updatedAt: string;
}

export interface MetaRateLimitHistoryPoint {
  timestamp: string;
  appCallCount: number;
  appCpuTime: number;
  appTotalTime: number;
  appMaxPct: number;
  pageMaxPct: number;
  bucMaxPct: number;
  overallMaxPct: number;
}

export interface MetaRateLimitSnapshot {
  appUsage: MetaRateLimitBucket;
  pageUsages: MetaPageRateLimitEntry[];
  businessUseCases: MetaBusinessUseCaseEntry[];
  history: MetaRateLimitHistoryPoint[];
  maxUsagePct: number;
  estimatedRegainMinutes: number;
  totalTrackedCalls: number;
  rateLimitedEvents: number;
  lastUpdatedAt: string | null;
  hasHeaderData: boolean;
}

interface RawMetaUsageHeader {
  type?: string;
  call_count?: number;
  total_cputime?: number;
  total_time?: number;
  estimated_time_to_regain_access?: number;
}

const MAX_RATE_LIMIT_HISTORY = 60;
const MAX_TRACKED_PAGES = 200;
const MAX_TRACKED_BUC = 300;
const GRAPH_PAGE_ID_PATH_REGEX = /\/v\d+\.\d+\/(\d{5,})(?:\/|$)/;

const telemetryState: {
  appUsage: MetaRateLimitBucket;
  pageUsages: Map<string, MetaPageRateLimitEntry>;
  businessUseCases: Map<string, MetaBusinessUseCaseEntry>;
  history: MetaRateLimitHistoryPoint[];
  totalTrackedCalls: number;
  rateLimitedEvents: number;
  lastUpdatedAt: string | null;
  hasHeaderData: boolean;
} = {
  appUsage: {
    callCount: 0,
    totalCpuTime: 0,
    totalTime: 0,
    estimatedRegainMinutes: 0,
    maxPct: 0,
  },
  pageUsages: new Map(),
  businessUseCases: new Map(),
  history: [],
  totalTrackedCalls: 0,
  rateLimitedEvents: 0,
  lastUpdatedAt: null,
  hasHeaderData: false,
};

function clampUsagePct(val: unknown): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(200, Math.round(num * 10) / 10);
}

function toUsageBucket(raw: RawMetaUsageHeader): MetaRateLimitBucket {
  const callCount = clampUsagePct(raw.call_count);
  const totalCpuTime = clampUsagePct(raw.total_cputime);
  const totalTime = clampUsagePct(raw.total_time);
  const regainRaw = Number(raw.estimated_time_to_regain_access);
  const estimatedRegainMinutes =
    Number.isFinite(regainRaw) && regainRaw > 0 ? Math.round(regainRaw) : 0;
  return {
    callCount,
    totalCpuTime,
    totalTime,
    estimatedRegainMinutes,
    maxPct: Math.max(callCount, totalCpuTime, totalTime),
  };
}

function extractPageIdFromGraphUrl(urlHint?: string): string | null {
  if (!urlHint) return null;
  try {
    const parsed = new URL(urlHint);
    const match = GRAPH_PAGE_ID_PATH_REGEX.exec(parsed.pathname);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function setBoundedMapEntry<T>(map: Map<string, T>, key: string, value: T, limit: number): void {
  if (!map.has(key) && map.size >= limit) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

function parseGraphUsageInfo(resp: Response, urlHint?: string): GraphUsageInfo {
  telemetryState.totalTrackedCalls += 1;

  const nowIso = new Date().toISOString();
  const pageId = extractPageIdFromGraphUrl(urlHint);
  let maxPct = 0;
  let estimatedRegainMinutes = 0;
  let sawAnyHeader = false;
  let callPageMaxPct = 0;
  let callBucMaxPct = 0;

  const appRaw = resp.headers.get('x-app-usage');
  if (appRaw) {
    try {
      const parsed = JSON.parse(appRaw) as RawMetaUsageHeader;
      const bucket = toUsageBucket(parsed);
      telemetryState.appUsage = bucket;
      sawAnyHeader = true;
      maxPct = Math.max(maxPct, bucket.maxPct);
      estimatedRegainMinutes = Math.max(estimatedRegainMinutes, bucket.estimatedRegainMinutes);
    } catch {
      // Ignore malformed x-app-usage header
    }
  }

  const pageRaw = resp.headers.get('x-page-usage');
  if (pageRaw) {
    try {
      const parsed = JSON.parse(pageRaw) as RawMetaUsageHeader;
      const bucket = toUsageBucket(parsed);
      sawAnyHeader = true;
      callPageMaxPct = Math.max(callPageMaxPct, bucket.maxPct);
      maxPct = Math.max(maxPct, bucket.maxPct);
      estimatedRegainMinutes = Math.max(estimatedRegainMinutes, bucket.estimatedRegainMinutes);
      if (pageId) {
        setBoundedMapEntry(
          telemetryState.pageUsages,
          pageId,
          { pageId, ...bucket, updatedAt: nowIso },
          MAX_TRACKED_PAGES,
        );
      }
    } catch {
      // Ignore malformed x-page-usage header
    }
  }

  // Parse Meta Business Portfolio / Page Business Use Case usage header
  const bucRaw = resp.headers.get('x-business-use-case-usage');
  if (bucRaw) {
    try {
      const bucParsed = JSON.parse(bucRaw) as Record<string, RawMetaUsageHeader[]>;
      for (const [objectId, entries] of Object.entries(bucParsed)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const bucket = toUsageBucket(entry);
          const type =
            typeof entry.type === 'string' && entry.type.trim()
              ? entry.type.trim().slice(0, 64)
              : 'pages';
          sawAnyHeader = true;
          callBucMaxPct = Math.max(callBucMaxPct, bucket.maxPct);
          maxPct = Math.max(maxPct, bucket.maxPct);
          estimatedRegainMinutes = Math.max(
            estimatedRegainMinutes,
            bucket.estimatedRegainMinutes,
          );
          if (/^[0-9a-zA-Z_-]{1,64}$/.test(objectId)) {
            setBoundedMapEntry(
              telemetryState.businessUseCases,
              `${objectId}:${type}`,
              { objectId, type, ...bucket, updatedAt: nowIso },
              MAX_TRACKED_BUC,
            );
          }
        }
      }
    } catch {
      // Ignore malformed BUC usage header
    }
  }

  if (resp.status === 429 || maxPct >= 100) {
    telemetryState.rateLimitedEvents += 1;
  }

  if (sawAnyHeader) {
    telemetryState.hasHeaderData = true;
    telemetryState.lastUpdatedAt = nowIso;

    let highestPagePct = callPageMaxPct;
    for (const p of telemetryState.pageUsages.values()) {
      highestPagePct = Math.max(highestPagePct, p.maxPct);
    }
    let highestBucPct = callBucMaxPct;
    for (const b of telemetryState.businessUseCases.values()) {
      highestBucPct = Math.max(highestBucPct, b.maxPct);
    }

    const app = telemetryState.appUsage;
    const point: MetaRateLimitHistoryPoint = {
      timestamp: nowIso,
      appCallCount: app.callCount,
      appCpuTime: app.totalCpuTime,
      appTotalTime: app.totalTime,
      appMaxPct: app.maxPct,
      pageMaxPct: highestPagePct,
      bucMaxPct: highestBucPct,
      overallMaxPct: Math.max(app.maxPct, highestPagePct, highestBucPct),
    };

    const last = telemetryState.history[telemetryState.history.length - 1];
    const lastMs = last ? Date.parse(last.timestamp) : 0;
    const nowMs = Date.parse(nowIso);
    if (last && nowMs - lastMs < 1500) {
      telemetryState.history[telemetryState.history.length - 1] = {
        timestamp: nowIso,
        appCallCount: Math.max(last.appCallCount, point.appCallCount),
        appCpuTime: Math.max(last.appCpuTime, point.appCpuTime),
        appTotalTime: Math.max(last.appTotalTime, point.appTotalTime),
        appMaxPct: Math.max(last.appMaxPct, point.appMaxPct),
        pageMaxPct: Math.max(last.pageMaxPct, point.pageMaxPct),
        bucMaxPct: Math.max(last.bucMaxPct, point.bucMaxPct),
        overallMaxPct: Math.max(last.overallMaxPct, point.overallMaxPct),
      };
    } else {
      telemetryState.history.push(point);
      if (telemetryState.history.length > MAX_RATE_LIMIT_HISTORY) {
        telemetryState.history.splice(0, telemetryState.history.length - MAX_RATE_LIMIT_HISTORY);
      }
    }
  }

  return { usagePct: maxPct, estimatedRegainMinutes };
}

export function getMetaRateLimitSnapshot(filterPageIds?: Set<string>): MetaRateLimitSnapshot {
  const pageUsages = Array.from(telemetryState.pageUsages.values())
    .filter((entry) => !filterPageIds || filterPageIds.size === 0 || filterPageIds.has(entry.pageId))
    .sort((a, b) => b.maxPct - a.maxPct || b.updatedAt.localeCompare(a.updatedAt));

  const businessUseCases = Array.from(telemetryState.businessUseCases.values())
    .filter(
      (entry) => !filterPageIds || filterPageIds.size === 0 || filterPageIds.has(entry.objectId),
    )
    .sort((a, b) => b.maxPct - a.maxPct || b.updatedAt.localeCompare(a.updatedAt));

  let maxUsagePct = telemetryState.appUsage.maxPct;
  let estimatedRegainMinutes = telemetryState.appUsage.estimatedRegainMinutes;
  for (const p of pageUsages) {
    maxUsagePct = Math.max(maxUsagePct, p.maxPct);
    estimatedRegainMinutes = Math.max(estimatedRegainMinutes, p.estimatedRegainMinutes);
  }
  for (const b of businessUseCases) {
    maxUsagePct = Math.max(maxUsagePct, b.maxPct);
    estimatedRegainMinutes = Math.max(estimatedRegainMinutes, b.estimatedRegainMinutes);
  }

  return {
    appUsage: { ...telemetryState.appUsage },
    pageUsages: pageUsages.slice(0, 60),
    businessUseCases: businessUseCases.slice(0, 60),
    history: telemetryState.history.slice(-MAX_RATE_LIMIT_HISTORY),
    maxUsagePct,
    estimatedRegainMinutes,
    totalTrackedCalls: telemetryState.totalTrackedCalls,
    rateLimitedEvents: telemetryState.rateLimitedEvents,
    lastUpdatedAt: telemetryState.lastUpdatedAt,
    hasHeaderData: telemetryState.hasHeaderData,
  };
}

export async function probeMetaAppRateLimit(
  accessToken: string,
  filterPageIds?: Set<string>,
): Promise<MetaRateLimitSnapshot> {
  const url = `${GRAPH_BASE}/me?fields=id&access_token=${encodeURIComponent(accessToken)}`;
  await fetchGraphJson<{ id?: string; error?: { code?: number; message?: string } }>(url, 6000);
  return getMetaRateLimitSnapshot(filterPageIds);
}

const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80001, 80002, 80006]);

export function isMetaRateLimitCode(code?: number): boolean {
  return typeof code === 'number' && META_RATE_LIMIT_CODES.has(code);
}

export function isMetaRateLimitErrorMessage(message: string): boolean {
  return /\(#(?:4|17|32|613|80001|80002|80006)\)|request limit reached|rate limit|too many calls|calls to this api have exceeded/i.test(
    message,
  );
}

async function fetchGraphJson<T>(
  url: string,
  timeoutMs = 8000,
): Promise<{
  ok: boolean;
  status: number;
  body: T;
  usagePct: number;
  estimatedRegainMinutes: number;
}> {
  const resp = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  const { usagePct, estimatedRegainMinutes } = parseGraphUsageInfo(resp, url);
  const text = await resp.text();
  try {
    const parsed = JSON.parse(text) as T & { error?: { code?: number } };
    if (resp.status !== 429 && usagePct < 100 && isMetaRateLimitCode(parsed?.error?.code)) {
      telemetryState.rateLimitedEvents += 1;
    }
    return {
      ok: resp.ok,
      status: resp.status,
      body: parsed,
      usagePct,
      estimatedRegainMinutes,
    };
  } catch {
    throw new Error('Facebook Graph API មិនឆ្លើយតបជាទម្រង់ JSON ទេ');
  }
}

function sanitizeSafeExternalId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || `item_${Date.now()}`;
}

function sanitizeActorId(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function sanitizePermalink(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol === 'https:' && u.hostname.endsWith('facebook.com')) {
      return raw.slice(0, 300);
    }
  } catch {
    // Ignore invalid permalink
  }
  return '';
}

export interface DailyPageMetricResult {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  chatSynced: boolean;
  commentSynced: boolean;
  chatError?: string;
  commentError?: string;
  partialChat?: boolean;
  partialComment?: boolean;
}

export interface SyncedInteractionItem {
  fbPageId: string;
  interactionType: 'comment' | 'chat';
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  permalinkUrl: string;
  responderId: string;
  responderName: string;
  replyMessage: string;
  repliedAt: string;
  replyToName: string;
  mediaType?: '' | 'image' | 'video' | 'audio' | 'sticker' | 'file';
  mediaUrl?: string;
  mediaPreviewUrl?: string;
  mediaName?: string;
  latestSenderRole?: '' | 'customer' | 'responder';
  latestSenderName?: string;
}

export async function fetchDailyPageMetrics(
  fbPageId: string,
  pageAccessToken: string,
  targetDates: string[],
  tzOffsetMinutes: number,
  options?: { liveMode?: boolean; pageName?: string },
): Promise<{
  metrics: DailyPageMetricResult[];
  interactions: SyncedInteractionItem[];
  usagePct: number;
  rateLimited: boolean;
  retryAfterMs: number;
}> {
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    throw new Error('Invalid Facebook Page ID');
  }
  const liveMode = Boolean(options?.liveMode);
  const safePageName = (options?.pageName || '').trim().slice(0, 120) || 'Page Facebook';

  const sortedDates = [...targetDates].sort();
  const earliestDate = sortedDates[0];
  const dateSet = new Set(sortedDates);

  const chatCounts = new Map<string, number>();
  const commentCounts = new Map<string, number>();
  for (const d of sortedDates) {
    chatCounts.set(d, 0);
    commentCounts.set(d, 0);
  }

  const interactions: SyncedInteractionItem[] = [];
  const seenExternalIds = new Set<string>();

  let chatSynced = false;
  let chatErrorMsg: string | null = null;
  let partialChat = false;
  let maxUsagePct = 0;
  let maxRegainMinutes = 0;
  let rateLimited = false;
  const deadlineMs = Date.now() + (liveMode ? 8000 : 18000);

  // 1. Fetch active conversations (Chats) per day (lightweight fields in liveMode to minimize Meta CPU/Business Portfolio quota)
  try {
    const convLimit = liveMode ? '15' : '50';
    const buildConversationsUrl = (variant: { platform?: string; fields: string }) => {
      const qs = new URLSearchParams({
        fields: variant.fields,
        limit: convLimit,
        access_token: pageAccessToken,
      });
      if (variant.platform) {
        qs.set('platform', variant.platform);
      }
      return `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/conversations?${qs.toString()}`;
    };

    const convVariants: Array<{ platform?: string; fields: string }> = liveMode
      ? [
          {
            platform: 'messenger',
            fields:
              'id,updated_time,participants,messages.limit(4){id,from,message,created_time,sticker},snippet',
          },
          {
            platform: 'messenger',
            fields: 'id,updated_time,participants,messages.limit(3){from,message,created_time}',
          },
          {
            fields: 'id,updated_time,participants,messages.limit(3){from,message,created_time}',
          },
          {
            platform: 'messenger',
            fields: 'id,updated_time,participants',
          },
        ]
      : [
          {
            platform: 'messenger',
            fields:
              'id,updated_time,participants,messages.limit(20){id,from,message,created_time,sticker,attachments{id,mime_type,name,size,file_url,image_data,video_data}},snippet',
          },
          {
            platform: 'messenger',
            fields:
              'id,updated_time,participants,messages.limit(10){from,message,created_time,attachments{id,mime_type,name,file_url,image_data,video_data}}',
          },
          {
            platform: 'messenger',
            fields: 'id,updated_time,participants,messages.limit(10){from,message,created_time}',
          },
          {
            platform: 'messenger',
            fields: 'id,updated_time,participants,messages.limit(5){from,message,created_time}',
          },
          {
            fields: 'id,updated_time,participants,messages.limit(5){from,message,created_time}',
          },
          {
            platform: 'messenger',
            fields: 'id,updated_time,participants',
          },
          {
            fields: 'id,updated_time,participants',
          },
        ];

    let variantIndex = 0;
    let convUrl: string | null = buildConversationsUrl(convVariants[0]);

    let convPages = 0;
    const maxConvPages = liveMode ? 1 : 5;
    while (convUrl && convPages < maxConvPages && Date.now() < deadlineMs) {
      const convRes = await fetchGraphJson<GraphConversationsResponse>(
        convUrl,
        liveMode ? 5500 : 8000,
      );
      maxUsagePct = Math.max(maxUsagePct, convRes.usagePct);
      maxRegainMinutes = Math.max(maxRegainMinutes, convRes.estimatedRegainMinutes);
      if (convRes.status === 429 || convRes.estimatedRegainMinutes > 0) {
        rateLimited = true;
      }
      const body: GraphConversationsResponse = convRes.body;
      if (!convRes.ok || body.error) {
        const errCode = body.error?.code;
        const errMsg = body.error?.message || 'មិនអាចទាញទិន្នន័យ Chat ពី Facebook Page បានទេ';
        const isFieldOrParamError =
          convPages === 0 &&
          (errCode === 100 || /nonexisting field|unsupported|invalid parameter/i.test(errMsg));
        if (isFieldOrParamError && variantIndex + 1 < convVariants.length) {
          variantIndex += 1;
          convUrl = buildConversationsUrl(convVariants[variantIndex]);
          continue;
        }
        throw new Error(errCode ? `(#${errCode}) ${errMsg}` : errMsg);
      }

      let hitOlderThanRange = false;
      for (const conv of body.data ?? []) {
        if (!conv.updated_time) continue;
        const dateKey = toLocalDateKey(conv.updated_time, tzOffsetMinutes);
        if (!dateKey) continue;
        if (dateSet.has(dateKey)) {
          chatCounts.set(dateKey, (chatCounts.get(dateKey) ?? 0) + 1);
          const participants = conv.participants?.data ?? [];
          const senders = conv.senders?.data ?? [];
          const rawMessages = conv.messages?.data ?? [];
          const msgSenders = rawMessages
            .map((m) => m.from)
            .filter((f): f is { id?: string; name?: string } => Boolean(f));
          const visitor =
            participants.find((p) => p.id && p.id !== fbPageId && Boolean(p.name?.trim())) ??
            senders.find((s) => s.id && s.id !== fbPageId && Boolean(s.name?.trim())) ??
            msgSenders.find((m) => m.id && m.id !== fbPageId && Boolean(m.name?.trim())) ??
            participants.find((p) => p.id && p.id !== fbPageId) ??
            senders.find((s) => s.id && s.id !== fbPageId) ??
            msgSenders.find((m) => m.id && m.id !== fbPageId) ??
            participants[0] ??
            senders[0] ??
            msgSenders[0];

          const isSameAsVisitor = (id?: string, name?: string) => {
            if (id && id === fbPageId) return false;
            if (visitor?.id && id) return id === visitor.id;
            if (visitor?.name && name) return name.trim() === visitor.name.trim();
            return false;
          };

          const sortedMsgs = [...rawMessages].reverse().sort((a, b) => {
            const ta = a.created_time ? Date.parse(a.created_time) : 0;
            const tb = b.created_time ? Date.parse(b.created_time) : 0;
            return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
          });

          const isVisitorMsg = (m: (typeof sortedMsgs)[number]) =>
            Boolean(m.from && m.from.id !== fbPageId && isSameAsVisitor(m.from.id, m.from.name));

          const isResponderMsg = (m: (typeof sortedMsgs)[number]) =>
            Boolean(
              m.from &&
                (m.from.id === fbPageId ||
                  (!isSameAsVisitor(m.from.id, m.from.name) && Boolean(m.from.name?.trim()))),
            );

          let customerTurnTime = conv.updated_time;
          let chosenReplyMsg: (typeof sortedMsgs)[number] | undefined;
          let visitorLatestMsg: (typeof sortedMsgs)[number] | undefined;
          let hasUnrepliedTrailingCustomerMsg = false;

          if (sortedMsgs.length > 0) {
            const lastMsg = sortedMsgs[sortedMsgs.length - 1];
            if (isVisitorMsg(lastMsg)) {
              // Customer sent the latest message(s) and has NOT been replied to yet
              hasUnrepliedTrailingCustomerMsg = true;
              let startIdx = sortedMsgs.length - 1;
              while (startIdx > 0 && isVisitorMsg(sortedMsgs[startIdx - 1])) {
                startIdx -= 1;
              }
              customerTurnTime = sortedMsgs[startIdx].created_time || conv.updated_time;
              for (let i = sortedMsgs.length - 1; i >= startIdx; i -= 1) {
                if (sortedMsgs[i].message?.trim()) {
                  visitorLatestMsg = sortedMsgs[i];
                  break;
                }
              }
            } else {
              // Find the trailing responder block and the customer turn immediately before it
              let replyBlockStart = sortedMsgs.length - 1;
              while (replyBlockStart > 0 && isResponderMsg(sortedMsgs[replyBlockStart - 1])) {
                replyBlockStart -= 1;
              }
              const replyBlock = sortedMsgs.slice(replyBlockStart);
              const nonPageReplyInBlock = replyBlock.find(
                (m) =>
                  m.from &&
                  m.from.id !== fbPageId &&
                  !isSameAsVisitor(m.from.id, m.from.name) &&
                  Boolean(m.from.name?.trim()),
              );
              chosenReplyMsg =
                nonPageReplyInBlock ??
                replyBlock.find((m) => Boolean(m.from?.name?.trim())) ??
                replyBlock[0];

              if (replyBlockStart > 0) {
                let visitorEnd = replyBlockStart - 1;
                while (visitorEnd >= 0 && !isVisitorMsg(sortedMsgs[visitorEnd])) {
                  visitorEnd -= 1;
                }
                if (visitorEnd >= 0) {
                  let visitorStart = visitorEnd;
                  while (visitorStart > 0 && isVisitorMsg(sortedMsgs[visitorStart - 1])) {
                    visitorStart -= 1;
                  }
                  customerTurnTime =
                    sortedMsgs[visitorStart].created_time ||
                    chosenReplyMsg?.created_time ||
                    conv.updated_time;
                  for (let i = visitorEnd; i >= visitorStart; i -= 1) {
                    if (sortedMsgs[i].message?.trim()) {
                      visitorLatestMsg = sortedMsgs[i];
                      break;
                    }
                  }
                } else {
                  customerTurnTime = chosenReplyMsg?.created_time || conv.updated_time;
                }
              } else {
                customerTurnTime = chosenReplyMsg?.created_time || conv.updated_time;
              }
            }
          }

          const fallbackOtherParticipant = hasUnrepliedTrailingCustomerMsg
            ? undefined
            : participants.find(
                (p) =>
                  p.id !== fbPageId &&
                  !isSameAsVisitor(p.id, p.name) &&
                  Boolean(p.name?.trim()),
              ) ??
              senders.find(
                (s) =>
                  s.id !== fbPageId &&
                  !isSameAsVisitor(s.id, s.name) &&
                  Boolean(s.name?.trim()),
              );

          const responderActor = hasUnrepliedTrailingCustomerMsg
            ? undefined
            : chosenReplyMsg?.from ?? fallbackOtherParticipant;
          const rawResponderName = (responderActor?.name || '').trim().slice(0, 120);
          const responderName = !hasUnrepliedTrailingCustomerMsg
            ? rawResponderName || (chosenReplyMsg ? safePageName : '')
            : '';
          const responderId = sanitizeActorId(responderActor?.id);
          const chosenReplyAttachments = chosenReplyMsg
            ? parseMessengerAttachments(chosenReplyMsg)
            : [];
          const chosenReplyFallbackLabel =
            chosenReplyAttachments[0]?.type === 'audio'
              ? 'Voice'
              : chosenReplyAttachments[0]?.type === 'video'
                ? 'Video'
                : chosenReplyAttachments[0]?.type === 'image' ||
                    chosenReplyAttachments[0]?.type === 'sticker'
                  ? 'Picture'
                  : chosenReplyAttachments[0]?.type === 'file'
                    ? chosenReplyAttachments[0].name || 'File'
                    : '';
          const replyMessage = hasUnrepliedTrailingCustomerMsg
            ? ''
            : ((chosenReplyMsg?.message || '').trim() || chosenReplyFallbackLabel).slice(0, 300);
          const repliedAt = hasUnrepliedTrailingCustomerMsg
            ? ''
            : (chosenReplyMsg?.created_time || '').trim().slice(0, 40);

          const fallbackVisitorMsg = sortedMsgs
            .slice()
            .reverse()
            .find((m) => m.from?.id !== fbPageId && Boolean(m.message?.trim()));

          const latestThreadMsg =
            sortedMsgs.length > 0 ? sortedMsgs[sortedMsgs.length - 1] : undefined;
          const latestThreadAttachments = latestThreadMsg
            ? parseMessengerAttachments(latestThreadMsg)
            : [];
          const primaryAtt = latestThreadAttachments[0];
          const directLatestText = (latestThreadMsg?.message || '').trim();

          const latestSenderRole: 'customer' | 'responder' = latestThreadMsg
            ? latestThreadMsg.from?.id === fbPageId
              ? 'responder'
              : isVisitorMsg(latestThreadMsg)
                ? 'customer'
                : isResponderMsg(latestThreadMsg)
                  ? 'responder'
                  : 'customer'
            : hasUnrepliedTrailingCustomerMsg
              ? 'customer'
              : responderName
                ? 'responder'
                : 'customer';

          const latestSenderName = (
            (latestThreadMsg?.from?.name || '').trim() ||
            (latestSenderRole === 'responder'
              ? responderName || safePageName
              : (visitor?.name || '').trim() || 'អតិថិជន Messenger')
          ).slice(0, 120);

          const latestMsgText = latestThreadMsg
            ? directLatestText ||
              (primaryAtt
                ? ''
                : latestSenderRole === 'customer'
                  ? (visitorLatestMsg?.message || '').trim() ||
                    (fallbackVisitorMsg?.message || '').trim() ||
                    (conv.snippet || '').trim()
                  : (conv.snippet || '').trim())
            : (conv.snippet || '').trim() || (rawMessages[0]?.message || '').trim();

          const externalId = sanitizeSafeExternalId(`chat_${conv.id || `${dateKey}_${convPages}`}`);
          if (!seenExternalIds.has(externalId)) {
            seenExternalIds.add(externalId);
            interactions.push({
              fbPageId,
              interactionType: 'chat',
              externalId,
              actorId: sanitizeActorId(visitor?.id),
              actorName: (visitor?.name || '').trim().slice(0, 120) || 'អតិថិជន Messenger',
              message: latestMsgText.slice(0, 300),
              date: dateKey,
              occurredAt: (customerTurnTime || conv.updated_time).slice(0, 40),
              permalinkUrl: '',
              responderId,
              responderName,
              replyMessage,
              repliedAt,
              replyToName: '',
              mediaType: primaryAtt?.type || '',
              mediaUrl: (primaryAtt?.url || '').slice(0, 2000),
              mediaPreviewUrl: (primaryAtt?.previewUrl || '').slice(0, 2000),
              mediaName: (primaryAtt?.name || '').slice(0, 200),
              latestSenderRole,
              latestSenderName,
            });
          }
        } else if (earliestDate && dateKey < earliestDate) {
          hitOlderThanRange = true;
        }
      }

      if (hitOlderThanRange || !body.paging?.next || !isTrustedGraphNextUrl(body.paging.next)) {
        convUrl = null;
      } else {
        if (convPages + 1 >= maxConvPages || liveMode) {
          partialChat = true;
        }
        convUrl = body.paging.next;
      }
      convPages += 1;
    }
    chatSynced = true;
  } catch (err) {
    chatErrorMsg = err instanceof Error ? err.message : 'Conversations permission unavailable';
    if (isMetaRateLimitErrorMessage(chatErrorMsg)) {
      rateLimited = true;
    }
  }

  // Comments have been completely removed from PagePulse to maximize Chat sync reliability
  // and eliminate heavy /feed, /posts, /promotable_posts, and /comments Meta Graph API usage.
  if (rateLimited && !chatSynced) {
    throw new Error(chatErrorMsg || '(#80002) Meta API rate limit reached');
  }

  if (!chatSynced) {
    throw new Error(chatErrorMsg || 'មិនអាចទាញទិន្នន័យ Chat ពី Facebook Page បានទេ');
  }

  if (liveMode) {
    // In liveMode we only inspect the top window, so treat counts as lower-bound delta unless already higher
    partialChat =
      partialChat || !chatSynced || interactions.some((i) => i.interactionType === 'chat');
  }

  const chatItems = interactions
    .filter((i) => i.interactionType === 'chat')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    .slice(0, 300);

  const retryAfterMs =
    rateLimited || maxUsagePct >= 90
      ? Math.min(15 * 60 * 1000, Math.max(60 * 1000, maxRegainMinutes * 60 * 1000))
      : 0;

  return {
    metrics: sortedDates.map((date) => ({
      fbPageId,
      date,
      chatCount: chatCounts.get(date) ?? 0,
      commentCount: 0,
      chatSynced,
      commentSynced: true,
      ...(partialChat ? { partialChat: true } : {}),
      ...(chatSynced ? {} : chatErrorMsg ? { chatError: chatErrorMsg } : {}),
    })),
    interactions: chatItems,
    usagePct: maxUsagePct,
    rateLimited,
    retryAfterMs,
  };
}

export interface ThreadAttachment {
  type: 'image' | 'video' | 'audio' | 'sticker' | 'file';
  url: string;
  previewUrl?: string;
  mimeType?: string;
  name?: string;
}

export interface ThreadMessage {
  id: string;
  senderRole: 'customer' | 'responder';
  senderId: string;
  senderName: string;
  text: string;
  createdTime: string;
  attachments: ThreadAttachment[];
}

export interface ThreadDetailResult {
  interactionType: 'chat' | 'comment';
  fbPageId: string;
  pageName: string;
  threadId: string;
  recipientId: string;
  permalinkUrl: string;
  messages: ThreadMessage[];
  canReply: boolean;
}

interface GraphMessageAttachment {
  id?: string;
  mime_type?: string;
  name?: string;
  size?: number;
  file_url?: string;
  image_data?: {
    url?: string;
    preview_url?: string;
  };
  video_data?: {
    url?: string;
    preview_url?: string;
  };
}

interface GraphConversationMessageNode {
  id?: string;
  created_time?: string;
  from?: {
    id?: string;
    name?: string;
  };
  message?: string;
  sticker?: string;
  attachments?: {
    data?: GraphMessageAttachment[];
  };
}

interface GraphCommentAttachment {
  type?: string;
  title?: string;
  url?: string;
  media?: {
    image?: {
      src?: string;
    };
    source?: string;
  };
}

interface GraphDetailedCommentNode {
  id?: string;
  created_time?: string;
  from?: {
    id?: string;
    name?: string;
  };
  message?: string;
  permalink_url?: string;
  attachment?: GraphCommentAttachment;
  parent?: GraphDetailedCommentNode;
  comments?: {
    data?: GraphDetailedCommentNode[];
  };
  error?: {
    message?: string;
    code?: number;
  };
}

function sanitizeMediaUrl(raw: string | undefined): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:') {
      return raw;
    }
  } catch {
    // Ignore invalid URL
  }
  return '';
}

function parseMessengerAttachments(msg: GraphConversationMessageNode): ThreadAttachment[] {
  const out: ThreadAttachment[] = [];
  const stickerUrl = sanitizeMediaUrl(msg.sticker);
  if (stickerUrl) {
    out.push({
      type: 'sticker',
      url: stickerUrl,
      previewUrl: stickerUrl,
    });
  }

  for (const att of msg.attachments?.data ?? []) {
    const mime = (att.mime_type || '').toLowerCase();
    const nameLower = (att.name || '').toLowerCase();
    const imageUrl = sanitizeMediaUrl(att.image_data?.url);
    const previewImg = sanitizeMediaUrl(att.image_data?.preview_url);
    const videoUrl = sanitizeMediaUrl(att.video_data?.url);
    const previewVid = sanitizeMediaUrl(att.video_data?.preview_url);
    const fileUrl = sanitizeMediaUrl(att.file_url);

    const isAudioByExt =
      /\.(mp3|m4a|aac|ogg|wav|webm|opus)$/i.test(nameLower) ||
      /\.(mp3|m4a|aac|ogg|wav|opus)(\?|$)/i.test(fileUrl);

    if (mime.startsWith('audio/') || isAudioByExt) {
      const url = fileUrl || videoUrl || imageUrl;
      if (url) {
        out.push({
          type: 'audio',
          url,
          mimeType: att.mime_type,
          name: att.name || 'Voice message',
        });
      }
      continue;
    }

    if (videoUrl || mime.startsWith('video/')) {
      const url = videoUrl || fileUrl;
      if (url) {
        out.push({
          type: 'video',
          url,
          previewUrl: previewVid || previewImg || undefined,
          mimeType: att.mime_type,
          name: att.name,
        });
      }
      continue;
    }

    if (imageUrl || mime.startsWith('image/')) {
      const url = imageUrl || fileUrl;
      if (url) {
        out.push({
          type: 'image',
          url,
          previewUrl: previewImg || undefined,
          mimeType: att.mime_type,
          name: att.name,
        });
      }
      continue;
    }

    if (fileUrl) {
      out.push({
        type: 'file',
        url: fileUrl,
        mimeType: att.mime_type,
        name: att.name || 'File attachment',
      });
    }
  }

  return out;
}

function parseCommentAttachment(att?: GraphCommentAttachment): ThreadAttachment[] {
  if (!att) return [];
  const type = (att.type || '').toLowerCase();
  const imgSrc = sanitizeMediaUrl(att.media?.image?.src);
  const videoSrc = sanitizeMediaUrl(att.media?.source);
  const linkUrl = sanitizeMediaUrl(att.url);

  if (videoSrc || type.includes('video')) {
    const url = videoSrc || linkUrl;
    if (url) {
      return [
        {
          type: 'video',
          url,
          previewUrl: imgSrc || undefined,
          name: att.title,
        },
      ];
    }
  }

  if (type.includes('sticker')) {
    const url = imgSrc || linkUrl;
    if (url) {
      return [{ type: 'sticker', url, previewUrl: url }];
    }
  }

  if (imgSrc) {
    return [{ type: 'image', url: imgSrc, previewUrl: imgSrc, name: att.title }];
  }

  if (linkUrl) {
    return [{ type: 'file', url: linkUrl, name: att.title || 'Attachment' }];
  }

  return [];
}

export async function fetchInteractionThread(params: {
  fbPageId: string;
  pageName: string;
  pageAccessToken: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  actorId?: string;
}): Promise<ThreadDetailResult> {
  const { fbPageId, pageName, pageAccessToken, interactionType, externalId, actorId = '' } = params;
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    throw new Error('Invalid Facebook Page ID');
  }

  if (interactionType === 'chat') {
    let conversationId = externalId.startsWith('chat_') ? externalId.slice(5) : externalId;
    const isPsidPlaceholder = conversationId.startsWith('psid_');
    const lookupPsid =
      actorId && NUMERIC_ID_REGEX.test(actorId)
        ? actorId
        : isPsidPlaceholder && NUMERIC_ID_REGEX.test(conversationId.slice(5))
          ? conversationId.slice(5)
          : '';
    const psidCacheKey = lookupPsid ? `${fbPageId}:${lookupPsid}` : '';

    const loadConvMessages = async (convId: string) => {
      const variants = [
        'id,created_time,from{id,name},message,sticker,attachments{id,mime_type,name,size,file_url,image_data,video_data}',
        'id,created_time,from{id,name},message,attachments{id,mime_type,name,file_url,image_data,video_data}',
        'id,created_time,from{id,name},message',
      ];
      let lastErr = 'មិនអាចទាញសារ Chat បានទេ។';
      for (const fields of variants) {
        const url = `${GRAPH_BASE}/${encodeURIComponent(convId)}/messages?${new URLSearchParams({
          fields,
          limit: '35',
          access_token: pageAccessToken,
        }).toString()}`;
        const res = await fetchGraphJson<{
          data?: GraphConversationMessageNode[];
          error?: { message?: string; code?: number };
        }>(url, 8000);
        if (res.ok && !res.body.error) {
          return res.body.data ?? [];
        }
        lastErr = res.body.error?.message || lastErr;
        const code = res.body.error?.code;
        const isFieldErr =
          code === 100 || /nonexisting field|unsupported|invalid parameter/i.test(lastErr);
        if (!isFieldErr) {
          throw new Error(code ? `(#${code}) ${lastErr}` : lastErr);
        }
      }
      throw new Error(lastErr);
    };

    const resolveConvIdByPsid = async (psid: string): Promise<string | null> => {
      const cacheKey = `${fbPageId}:${psid}`;
      const cached = psidConversationIdCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.convId;
      }
      const lookupUrl = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/conversations?${new URLSearchParams({
        platform: 'messenger',
        user_id: psid,
        fields: 'id',
        limit: '1',
        access_token: pageAccessToken,
      }).toString()}`;
      const lookupRes = await fetchGraphJson<{
        data?: Array<{ id?: string }>;
      }>(lookupUrl, 6000);
      const foundId = lookupRes.body.data?.[0]?.id;
      if (foundId) {
        setBoundedMapEntry(
          psidConversationIdCache,
          cacheKey,
          { convId: foundId, expiresAt: Date.now() + PSID_CONV_CACHE_TTL_MS },
          MAX_PSID_CONV_CACHE,
        );
        return foundId;
      }
      return null;
    };

    let rawMessages: GraphConversationMessageNode[] | null = null;
    if (isPsidPlaceholder && lookupPsid) {
      // Never hit doomed GET /psid_.../messages (saves 1 wasted error call per webhook thread fetch)
      const resolvedId = await resolveConvIdByPsid(lookupPsid);
      if (!resolvedId) {
        return {
          interactionType: 'chat',
          fbPageId,
          pageName,
          threadId: conversationId,
          recipientId: lookupPsid,
          permalinkUrl: '',
          messages: [],
          canReply: true,
        };
      }
      conversationId = resolvedId;
      rawMessages = await loadConvMessages(conversationId);
    } else {
      try {
        rawMessages = await loadConvMessages(conversationId);
        if (psidCacheKey && conversationId) {
          setBoundedMapEntry(
            psidConversationIdCache,
            psidCacheKey,
            { convId: conversationId, expiresAt: Date.now() + PSID_CONV_CACHE_TTL_MS },
            MAX_PSID_CONV_CACHE,
          );
        }
      } catch (firstErr) {
        if (lookupPsid) {
          const foundId = await resolveConvIdByPsid(lookupPsid);
          if (foundId && foundId !== conversationId) {
            conversationId = foundId;
            rawMessages = await loadConvMessages(conversationId);
          } else {
            throw firstErr;
          }
        } else {
          throw firstErr;
        }
      }
    }

    let resolvedRecipientId = actorId;
    if (!resolvedRecipientId) {
      const nonPageSender = (rawMessages ?? []).find(
        (m) => m.from?.id && m.from.id !== fbPageId,
      );
      if (nonPageSender?.from?.id) {
        resolvedRecipientId = nonPageSender.from.id;
      }
    }

    const sorted = [...(rawMessages ?? [])].reverse().sort((a, b) => {
      const ta = a.created_time ? Date.parse(a.created_time) : 0;
      const tb = b.created_time ? Date.parse(b.created_time) : 0;
      return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
    });

    const messages: ThreadMessage[] = sorted.map((m, idx) => {
      const senderId = sanitizeActorId(m.from?.id);
      const isCustomer =
        resolvedRecipientId && senderId
          ? senderId === resolvedRecipientId
          : Boolean(senderId && senderId !== fbPageId);
      return {
        id: m.id || `msg_${idx}`,
        senderRole: isCustomer ? 'customer' : 'responder',
        senderId,
        senderName:
          (m.from?.name || '').trim() ||
          (isCustomer ? 'អតិថិជន Messenger' : pageName),
        text: (m.message || '').trim(),
        createdTime: m.created_time || '',
        attachments: parseMessengerAttachments(m),
      };
    });

    return {
      interactionType: 'chat',
      fbPageId,
      pageName,
      threadId: conversationId,
      recipientId: resolvedRecipientId,
      permalinkUrl: '',
      messages,
      canReply: Boolean(resolvedRecipientId),
    };
  }

  throw new Error('កម្មវិធីបានដកមុខងារ Comment ចេញហើយ — គាំទ្រតែ Messenger Chat ប៉ុណ្ណោះ។');
}

export interface ReplyAttachmentInput {
  type: 'image' | 'audio' | 'video';
  dataUrl?: string;
  url?: string;
  name?: string;
}

export interface ReplySentPart {
  type: 'text' | 'image' | 'audio' | 'video';
  id: string;
  url?: string;
  name?: string;
}

const IMAGE_DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/;
const AUDIO_DATA_URL_RE =
  /^data:(audio\/(?:mpeg|mp3|mp4|x-m4a|m4a|ogg|webm|wav|aac));base64,([A-Za-z0-9+/=]+)$/;

const MAX_INLINE_MEDIA_BYTES = 450 * 1024;

function isSafePublicMediaHttpsUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 2000) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host === '[::1]' ||
      host === '::1' ||
      /^0\./.test(host) ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return '';
    }
    return trimmed;
  } catch {
    return '';
  }
}

function mimeToExt(mime: string): string {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('aac')) return 'aac';
  return 'mp3';
}

function parseValidatedMediaDataUrl(
  raw: string | undefined,
  kind: 'image' | 'audio',
): { mime: string; buffer: Buffer; ext: string } | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const match = kind === 'image' ? IMAGE_DATA_URL_RE.exec(trimmed) : AUDIO_DATA_URL_RE.exec(trimmed);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const normalizedMime =
    rawMime === 'image/jpg'
      ? 'image/jpeg'
      : rawMime === 'audio/mp3'
        ? 'audio/mpeg'
        : rawMime === 'audio/x-m4a' || rawMime === 'audio/m4a'
          ? 'audio/mp4'
          : rawMime;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_INLINE_MEDIA_BYTES) return null;
  return { mime: normalizedMime, buffer, ext: mimeToExt(normalizedMime) };
}

const VIDEO_ATTACHMENT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const VIDEO_ATTACHMENT_CACHE_MAX = 500;
const videoAttachmentIdCache = new Map<string, { attachmentId: string; cachedAtMs: number }>();

function getCachedVideoAttachmentId(fbPageId: string, videoUrl: string): string | null {
  const key = `${fbPageId}|${videoUrl}`;
  const entry = videoAttachmentIdCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAtMs > VIDEO_ATTACHMENT_CACHE_TTL_MS) {
    videoAttachmentIdCache.delete(key);
    return null;
  }
  return entry.attachmentId;
}

function setCachedVideoAttachmentId(fbPageId: string, videoUrl: string, attachmentId: string): void {
  const key = `${fbPageId}|${videoUrl}`;
  if (videoAttachmentIdCache.size >= VIDEO_ATTACHMENT_CACHE_MAX && !videoAttachmentIdCache.has(key)) {
    const oldestKey = videoAttachmentIdCache.keys().next().value;
    if (oldestKey) videoAttachmentIdCache.delete(oldestKey);
  }
  videoAttachmentIdCache.set(key, { attachmentId, cachedAtMs: Date.now() });
}

function deleteCachedVideoAttachmentId(fbPageId: string, videoUrl: string): void {
  videoAttachmentIdCache.delete(`${fbPageId}|${videoUrl}`);
}

function isTimeoutOrTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string; code?: string };
  const name = (e.name || '').toLowerCase();
  const msg = (e.message || '').toLowerCase();
  return (
    name === 'timeouterror' ||
    name === 'aborterror' ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset')
  );
}

async function uploadReusableVideoAttachment(params: {
  fbPageId: string;
  pageAccessToken: string;
  videoUrl: string;
}): Promise<{ attachmentId: string; timedOut: boolean; error?: Error }> {
  const { fbPageId, pageAccessToken, videoUrl } = params;
  const attachUrl = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/message_attachments?${new URLSearchParams({
    access_token: pageAccessToken,
  }).toString()}`;
  const timeouts = [28000, 22000];
  let lastError: Error | undefined;
  let sawTimeout = false;

  for (let attempt = 0; attempt < timeouts.length; attempt += 1) {
    try {
      const resp = await fetch(attachUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            attachment: {
              type: 'video',
              payload: {
                url: videoUrl,
                is_reusable: true,
              },
            },
          },
        }),
        signal: AbortSignal.timeout(timeouts[attempt]),
      });
      const data = (await resp.json()) as {
        attachment_id?: string;
        error?: { message?: string; code?: number };
      };
      if (!resp.ok || data.error || !data.attachment_id) {
        const code = data.error?.code;
        const errMsg = data.error?.message || 'មិនអាច Upload វីដេអូទៅ Messenger បានទេ។';
        lastError = new Error(code ? `(#${code}) ${errMsg}` : errMsg);
        // Retry only on transient HTTP 5xx server errors from Meta
        if (resp.status >= 500 && attempt + 1 < timeouts.length) {
          continue;
        }
        return { attachmentId: '', timedOut: false, error: lastError };
      }
      return { attachmentId: data.attachment_id, timedOut: false };
    } catch (err) {
      const transient = isTimeoutOrTransientError(err);
      if (transient) sawTimeout = true;
      lastError = err instanceof Error ? err : new Error(String(err));
      if (!transient || attempt + 1 >= timeouts.length) {
        return { attachmentId: '', timedOut: sawTimeout, error: lastError };
      }
    }
  }

  return { attachmentId: '', timedOut: sawTimeout, error: lastError };
}

async function sendMessengerVideoByAttachmentId(params: {
  url: string;
  recipientId: string;
  attachmentId: string;
}): Promise<{ id: string; ok: true } | { ok: false; code?: number; message: string }> {
  const resp = await fetch(params.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: params.recipientId },
      messaging_type: 'RESPONSE',
      message: {
        attachment: {
          type: 'video',
          payload: { attachment_id: params.attachmentId },
        },
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await resp.json()) as {
    message_id?: string;
    error?: { message?: string; code?: number };
  };
  if (!resp.ok || data.error) {
    return {
      ok: false,
      code: data.error?.code,
      message: data.error?.message || 'មិនអាចផ្ញើវីដេអូទៅ Messenger បានទេ។',
    };
  }
  return { ok: true, id: data.message_id || `media_video_${Date.now()}` };
}

async function sendMessengerAttachmentPart(params: {
  fbPageId: string;
  pageAccessToken: string;
  recipientId: string;
  part: ReplyAttachmentInput;
}): Promise<{ id: string; url?: string; name?: string }> {
  const { fbPageId, pageAccessToken, recipientId, part } = params;
  const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/messages?${new URLSearchParams({
    access_token: pageAccessToken,
  }).toString()}`;

  const rawSafeHttpsUrl = isSafePublicMediaHttpsUrl(part.url);
  const safeHttpsUrl =
    rawSafeHttpsUrl &&
    part.type === 'audio' &&
    /^https:\/\/res\.cloudinary\.com\/[^/]+\/video\/upload\//i.test(rawSafeHttpsUrl)
      ? rawSafeHttpsUrl.replace(/\.(webm|ogg|oga|wav|opus|flac)(\?.*)?$/i, '.mp3$2')
      : rawSafeHttpsUrl;
  if (safeHttpsUrl) {
    if (part.type === 'video') {
      // 1) Try cached reusable attachment_id first (instant, zero timeout)
      const cachedId = getCachedVideoAttachmentId(fbPageId, safeHttpsUrl);
      if (cachedId) {
        try {
          const cachedSend = await sendMessengerVideoByAttachmentId({
            url,
            recipientId,
            attachmentId: cachedId,
          });
          if (cachedSend.ok) {
            return { id: cachedSend.id, url: safeHttpsUrl, name: part.name };
          }
          // Invalidate expired/invalid attachment_id and re-upload below
          deleteCachedVideoAttachmentId(fbPageId, safeHttpsUrl);
        } catch {
          deleteCachedVideoAttachmentId(fbPageId, safeHttpsUrl);
        }
      }

      // 2) Upload via /message_attachments first (duplicate-safe on retry!)
      const uploaded = await uploadReusableVideoAttachment({
        fbPageId,
        pageAccessToken,
        videoUrl: safeHttpsUrl,
      });
      if (uploaded.attachmentId) {
        setCachedVideoAttachmentId(fbPageId, safeHttpsUrl, uploaded.attachmentId);
        const sent = await sendMessengerVideoByAttachmentId({
          url,
          recipientId,
          attachmentId: uploaded.attachmentId,
        });
        if (!sent.ok) {
          deleteCachedVideoAttachmentId(fbPageId, safeHttpsUrl);
          throw new Error(sent.code ? `(#${sent.code}) ${sent.message}` : sent.message);
        }
        return { id: sent.id, url: safeHttpsUrl, name: part.name };
      }

      if (uploaded.timedOut) {
        throw new Error(
          'វីដេអូធំ ឬបណ្ដាញ Facebook យឺតពេក (Timeout) — សូមបង្រួមទំហំវីដេអូឱ្យតូចជាង ~10 MB ឬសាកផ្ញើម្ដងទៀត។',
        );
      }

      // 3) Fallback to direct URL send if /message_attachments returned a non-timeout error
      const fallbackResp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: recipientId },
          messaging_type: 'RESPONSE',
          message: {
            attachment: {
              type: 'video',
              payload: { url: safeHttpsUrl, is_reusable: true },
            },
          },
        }),
        signal: AbortSignal.timeout(30000),
      });
      const fallbackData = (await fallbackResp.json()) as {
        message_id?: string;
        error?: { message?: string; code?: number };
      };
      if (!fallbackResp.ok || fallbackData.error) {
        const code = fallbackData.error?.code;
        const errMsg =
          fallbackData.error?.message ||
          uploaded.error?.message ||
          'មិនអាចផ្ញើវីដេអូទៅ Messenger បានទេ។';
        throw new Error(code ? `(#${code}) ${errMsg}` : errMsg);
      }
      return {
        id: fallbackData.message_id || `media_video_${Date.now()}`,
        url: safeHttpsUrl,
        name: part.name,
      };
    }

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: {
          attachment: {
            type: part.type,
            payload: { url: safeHttpsUrl, is_reusable: true },
          },
        },
      }),
      signal: AbortSignal.timeout(25000),
    });
    const data = (await resp.json()) as {
      message_id?: string;
      error?: { message?: string; code?: number };
    };
    if (!resp.ok || data.error) {
      const code = data.error?.code;
      const errMsg = data.error?.message || `មិនអាចផ្ញើ ${part.type} ទៅ Messenger បានទេ។`;
      throw new Error(code ? `(#${code}) ${errMsg}` : errMsg);
    }
    return {
      id: data.message_id || `media_${part.type}_${Date.now()}`,
      url: safeHttpsUrl,
      name: part.name,
    };
  }

  if (part.type === 'video') {
    throw new Error('សម្រាប់វីដេអូ សូមប្រើ Link HTTPS ផ្ទាល់ (.mp4 ឬ CDN)។');
  }

  const parsed = parseValidatedMediaDataUrl(part.dataUrl, part.type);
  if (!parsed) {
    throw new Error(
      part.type === 'image'
        ? 'ទម្រង់ ឬទំហំរូបភាពមិនត្រឹមត្រូវ (អតិបរមា 450 KB)។'
        : 'ទម្រង់ ឬទំហំសំឡេងមិនត្រឹមត្រូវ (អតិបរមា 450 KB)។',
    );
  }

  const form = new FormData();
  form.append('recipient', JSON.stringify({ id: recipientId }));
  form.append('messaging_type', 'RESPONSE');
  form.append(
    'message',
    JSON.stringify({
      attachment: {
        type: part.type,
        payload: { is_reusable: true },
      },
    }),
  );
  const safeFileName = (part.name || `${part.type}.${parsed.ext}`).replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeFileName.includes('.') ? safeFileName : `${safeFileName}.${parsed.ext}`;
  const blob = new Blob([new Uint8Array(parsed.buffer)], { type: parsed.mime });
  form.append('filedata', blob, finalName);

  const resp = await fetch(url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(35000),
  });
  const data = (await resp.json()) as {
    message_id?: string;
    error?: { message?: string; code?: number };
  };
  if (!resp.ok || data.error) {
    const code = data.error?.code;
    const errMsg = data.error?.message || `មិនអាចផ្ញើឯកសារ ${part.type} ទៅ Messenger បានទេ។`;
    throw new Error(code ? `(#${code}) ${errMsg}` : errMsg);
  }
  return {
    id: data.message_id || `media_${part.type}_${Date.now()}`,
    url: part.dataUrl,
    name: part.name || finalName,
  };
}

export async function sendInteractionReply(params: {
  fbPageId: string;
  pageName: string;
  pageAccessToken: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  recipientId?: string;
  message?: string;
  attachments?: ReplyAttachmentInput[];
}): Promise<{
  id: string;
  createdTime: string;
  senderName: string;
  text: string;
  sentParts: ReplySentPart[];
  warnings?: string[];
}> {
  const {
    fbPageId,
    pageName,
    pageAccessToken,
    interactionType,
    externalId,
    recipientId = '',
    message = '',
    attachments = [],
  } = params;

  const trimmed = message.trim();
  const validAttachments = attachments.slice(0, 3);
  if (!trimmed && validAttachments.length === 0) {
    throw new Error('សូមវាយបញ្ចូលសារ ឬភ្ជាប់រូបភាព/សំឡេង/វីដេអូ ជាមុនសិន។');
  }
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    throw new Error('Invalid Facebook Page ID');
  }

  const createdTime = new Date().toISOString();
  const sentParts: ReplySentPart[] = [];
  const warnings: string[] = [];

  if (interactionType === 'chat') {
    if (!recipientId || !NUMERIC_ID_REGEX.test(recipientId)) {
      throw new Error('មិនមាន ID អ្នកទទួល Messenger ដើម្បីផ្ញើសារតបទេ។');
    }

    if (trimmed) {
      const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/messages?${new URLSearchParams({
        access_token: pageAccessToken,
      }).toString()}`;

      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipient: { id: recipientId },
          messaging_type: 'RESPONSE',
          message: { text: trimmed },
        }),
        signal: AbortSignal.timeout(12000),
      });

      const data = (await resp.json()) as {
        message_id?: string;
        error?: { message?: string; code?: number };
      };
      if (!resp.ok || data.error) {
        const code = data.error?.code;
        const errMsg = data.error?.message || 'មិនអាចផ្ញើសារ Messenger តបបានទេ។';
        throw new Error(code ? `(#${code}) ${errMsg}` : errMsg);
      }

      sentParts.push({
        type: 'text',
        id: data.message_id || `reply_${Date.now()}`,
      });
    }

    for (const part of validAttachments) {
      try {
        const sent = await sendMessengerAttachmentPart({
          fbPageId,
          pageAccessToken,
          recipientId,
          part,
        });
        sentParts.push({
          type: part.type,
          id: sent.id,
          url: sent.url,
          name: sent.name,
        });
      } catch (err) {
        const label =
          part.type === 'image' ? 'រូបភាព' : part.type === 'audio' ? 'សំឡេង' : 'វីដេអូ';
        warnings.push(
          `${label}: ${err instanceof Error ? err.message : 'មិនអាចផ្ញើបានទេ។'}`,
        );
      }
    }

    if (sentParts.length === 0) {
      throw new Error(warnings[0] || 'មិនអាចផ្ញើសារតបទៅ Messenger បានទេ។');
    }

    const summaryLabel =
      trimmed ||
      sentParts
        .map((p) =>
          p.type === 'image'
            ? '[រូបភាព]'
            : p.type === 'audio'
              ? '[សំឡេង Voice]'
              : p.type === 'video'
                ? '[វីដេអូ]'
                : '',
        )
        .filter(Boolean)
        .join(' ');

    return {
      id: sentParts[0].id,
      createdTime,
      senderName: pageName,
      text: trimmed || summaryLabel,
      sentParts,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  throw new Error('កម្មវិធីបានដកមុខងារ Comment ចេញហើយ — គាំទ្រតែ Messenger Chat ប៉ុណ្ណោះ។');
}

export async function subscribePageToAppWebhook(
  fbPageId: string,
  pageAccessToken: string,
): Promise<{ ok: boolean; feedSubscribed?: boolean; error?: string }> {
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    return { ok: false, error: 'Invalid Facebook Page ID' };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/subscribed_apps`;
  const tryFields = async (fields: string) => {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        subscribed_fields: fields,
        access_token: pageAccessToken,
      }).toString(),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await resp.json()) as {
      success?: boolean;
      error?: { message?: string; code?: number };
    };
    return { ok: resp.ok && !data.error && data.success !== false, data };
  };

  // First try subscribing both Messenger chat AND feed comments for Auto Comment Engine
  const withFeed = await tryFields('messages,messaging_postbacks,message_echoes,feed');
  if (withFeed.ok) {
    return { ok: true, feedSubscribed: true };
  }

  console.warn(
    `[webhook] Failed to subscribe feed field for page ${fbPageId}:`,
    withFeed.data.error?.code ?? '',
    withFeed.data.error?.message || 'unknown error',
  );

  // Fallback gracefully to Messenger-only if Page lacks feed/engagement permission
  const chatOnly = await tryFields('messages,messaging_postbacks,message_echoes');
  if (chatOnly.ok) {
    return { ok: true, feedSubscribed: false };
  }

  const code = chatOnly.data.error?.code ?? withFeed.data.error?.code;
  const msg =
    chatOnly.data.error?.message ||
    withFeed.data.error?.message ||
    'មិនអាចភ្ជាប់ Webhook ទៅ Page បានទេ។';
  return { ok: false, feedSubscribed: false, error: code ? `(#${code}) ${msg}` : msg };
}

function formatGraphError(
  status: number,
  err?: { message?: string; code?: number; error_subcode?: number },
  fallback = 'Meta Graph API error',
): string {
  const codePart = err?.code
    ? err.error_subcode
      ? `(#${err.code}/${err.error_subcode}) `
      : `(#${err.code}) `
    : '';
  return `${codePart}${err?.message || `HTTP ${status} ${fallback}`}`;
}

export async function sendCommentPublicReply(params: {
  commentId: string;
  message: string;
  pageAccessToken: string;
}): Promise<{ ok: boolean; id?: string; error?: string; code?: number }> {
  const cleanCommentId = params.commentId.trim();
  const cleanMsg = params.message.trim().slice(0, 500);
  if (!cleanCommentId || !cleanMsg) {
    return { ok: false, error: 'Missing commentId or reply message' };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(cleanCommentId)}/comments?${new URLSearchParams({
    access_token: params.pageAccessToken,
  }).toString()}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      message: cleanMsg,
    }).toString(),
    signal: AbortSignal.timeout(10000),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    id?: string;
    error?: { message?: string; code?: number; error_subcode?: number };
  };
  if (!resp.ok || data.error) {
    return {
      ok: false,
      code: data.error?.code,
      error: formatGraphError(resp.status, data.error, 'sending public comment reply'),
    };
  }
  return { ok: true, id: data.id };
}

export async function sendCommentPrivateReply(params: {
  fbPageId: string;
  commentId: string;
  message: string;
  pageAccessToken: string;
}): Promise<{ ok: boolean; id?: string; error?: string; code?: number }> {
  const cleanPageId = params.fbPageId.trim();
  const cleanCommentId = params.commentId.trim();
  const cleanMsg = params.message.trim().slice(0, 1000);
  if (!NUMERIC_ID_REGEX.test(cleanPageId) || !cleanCommentId || !cleanMsg) {
    return { ok: false, error: 'Missing fbPageId, commentId, or message' };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(cleanPageId)}/messages?${new URLSearchParams({
    access_token: params.pageAccessToken,
  }).toString()}`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { comment_id: cleanCommentId },
      message: { text: cleanMsg },
    }),
    signal: AbortSignal.timeout(10000),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    message_id?: string;
    error?: { message?: string; code?: number; error_subcode?: number };
  };
  if (resp.ok && !data.error) {
    return { ok: true, id: data.message_id };
  }

  // Fallback to /{comment_id}/private_replies only if Meta returns parameter/unsupported error (code 100)
  if (data.error?.code === 100) {
    const fallbackUrl = `${GRAPH_BASE}/${encodeURIComponent(cleanCommentId)}/private_replies?${new URLSearchParams({
      access_token: params.pageAccessToken,
    }).toString()}`;
    const fbResp = await fetch(fallbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ message: cleanMsg }).toString(),
      signal: AbortSignal.timeout(10000),
    });
    const fbData = (await fbResp.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string; code?: number; error_subcode?: number };
    };
    if (fbResp.ok && !fbData.error) {
      return { ok: true, id: fbData.id };
    }
    return {
      ok: false,
      code: fbData.error?.code ?? data.error?.code,
      error: formatGraphError(
        fbResp.status,
        fbData.error ?? data.error,
        'sending private reply',
      ),
    };
  }

  return {
    ok: false,
    code: data.error?.code,
    error: formatGraphError(resp.status, data.error, 'sending private reply'),
  };
}

export interface ScannedCommentResult {
  fbPageId: string;
  commentId: string;
  postId: string;
  parentId: string;
  commenterId: string;
  commenterName: string;
  message: string;
  occurredAt: string;
  permalinkUrl: string;
}

export async function fetchRecentPagePostComments(params: {
  fbPageId: string;
  pageAccessToken: string;
  limitPosts?: number;
  maxAgeHours?: number;
}): Promise<{
  postsScanned: number;
  comments: ScannedCommentResult[];
  skippedSelfCount: number;
  error?: string;
}> {
  const { fbPageId, pageAccessToken } = params;
  const limitPosts = Math.max(1, Math.min(10, params.limitPosts ?? 5));
  const maxAgeMs = Math.max(1, Math.min(168, params.maxAgeHours ?? 48)) * 60 * 60 * 1000;
  const cutoffMs = Date.now() - maxAgeMs;

  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    return { postsScanned: 0, comments: [], skippedSelfCount: 0, error: 'Invalid fbPageId' };
  }

  const fields = `id,permalink_url,created_time,comments.order(reverse_chronological).limit(20){id,from,message,created_time,parent{id}}`;
  const endpoints = ['posts', 'feed'];
  let lastError = '';

  for (const edge of endpoints) {
    const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/${edge}?${new URLSearchParams({
      fields,
      limit: String(limitPosts),
      access_token: pageAccessToken,
    }).toString()}`;

    const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
    const data = (await resp.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        permalink_url?: string;
        comments?: {
          data?: Array<{
            id?: string;
            message?: string;
            created_time?: string;
            from?: { id?: string; name?: string };
            parent?: { id?: string };
          }>;
        };
      }>;
      error?: { message?: string; code?: number; error_subcode?: number };
    };

    if (!resp.ok || data.error) {
      lastError = formatGraphError(resp.status, data.error, `fetching ${edge} comments`);
      continue;
    }

    const posts = Array.isArray(data.data) ? data.data : [];
    const comments: ScannedCommentResult[] = [];
    let skippedSelfCount = 0;

    for (const post of posts) {
      const postId = (post.id || '').trim();
      const permalinkUrl = (post.permalink_url || '').trim().slice(0, 300);
      const rawComments = Array.isArray(post.comments?.data) ? post.comments!.data : [];
      for (const c of rawComments) {
        const commentId = (c.id || '').trim();
        if (!commentId) continue;
        const commenterId = (c.from?.id || '').trim();
        if (commenterId && commenterId === fbPageId) {
          skippedSelfCount += 1;
          continue;
        }
        const createdMs = c.created_time ? Date.parse(c.created_time) : Date.now();
        if (!Number.isNaN(createdMs) && createdMs < cutoffMs) continue;

        comments.push({
          fbPageId,
          commentId,
          postId,
          parentId: (c.parent?.id || '').trim(),
          commenterId,
          commenterName: (c.from?.name || '').trim().slice(0, 120) || 'អតិថិជន Facebook',
          message: (c.message || '').trim().slice(0, 500),
          occurredAt: Number.isNaN(createdMs)
            ? new Date().toISOString()
            : new Date(createdMs).toISOString(),
          permalinkUrl,
        });
      }
    }

    return { postsScanned: posts.length, comments, skippedSelfCount };
  }

  return { postsScanned: 0, comments: [], skippedSelfCount: 0, error: lastError };
}

export async function inspectPageWebhookFields(
  fbPageId: string,
  pageAccessToken: string,
): Promise<{
  ok: boolean;
  subscribedFields: string[];
  hasMessages: boolean;
  hasFeed: boolean;
  error?: string;
}> {
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    return {
      ok: false,
      subscribedFields: [],
      hasMessages: false,
      hasFeed: false,
      error: 'Invalid fbPageId',
    };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/subscribed_apps?${new URLSearchParams({
    access_token: pageAccessToken,
  }).toString()}`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const data = (await resp.json().catch(() => ({}))) as {
    data?: Array<{ subscribed_fields?: string[] }>;
    error?: { message?: string; code?: number; error_subcode?: number };
  };
  if (!resp.ok || data.error) {
    return {
      ok: false,
      subscribedFields: [],
      hasMessages: false,
      hasFeed: false,
      error: formatGraphError(resp.status, data.error, 'checking subscribed_apps'),
    };
  }
  const fieldsSet = new Set<string>();
  for (const app of Array.isArray(data.data) ? data.data : []) {
    for (const f of Array.isArray(app.subscribed_fields) ? app.subscribed_fields : []) {
      fieldsSet.add(String(f));
    }
  }
  const subscribedFields = Array.from(fieldsSet);
  return {
    ok: true,
    subscribedFields,
    hasMessages: fieldsSet.has('messages'),
    hasFeed: fieldsSet.has('feed'),
  };
}

export async function sendMessengerSenderAction(params: {
  fbPageId: string;
  pageAccessToken: string;
  recipientId: string;
  action: 'typing_on' | 'typing_off';
}): Promise<{ ok: boolean }> {
  const { fbPageId, pageAccessToken, recipientId, action } = params;
  if (!NUMERIC_ID_REGEX.test(fbPageId) || !NUMERIC_ID_REGEX.test(recipientId)) {
    return { ok: false };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/messages?${new URLSearchParams({
    access_token: pageAccessToken,
  }).toString()}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipient: { id: recipientId },
      sender_action: action,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    return { ok: false };
  }
  const data = (await resp.json().catch(() => ({}))) as { error?: unknown };
  return { ok: !data.error };
}

interface CachedProfilePicEntry {
  url: string | null;
  expiresAt: number;
}

const MAX_PSID_CONV_CACHE = 2000;
const PSID_CONV_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const psidConversationIdCache = new Map<string, { convId: string; expiresAt: number }>();

const MAX_CUSTOMER_PROFILE_CACHE = 1500;
const PROFILE_PIC_FOUND_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const PROFILE_PIC_MISSING_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const customerProfileCache = new Map<string, CachedProfilePicEntry>();
const customerProfileInFlight = new Map<string, Promise<string | null>>();

const MAX_CUSTOMER_NAME_CACHE = 2000;
const CUSTOMER_NAME_FOUND_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CUSTOMER_NAME_MISSING_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const customerNameCache = new Map<string, { name: string | null; expiresAt: number }>();
const customerSummaryInFlight = new Map<string, Promise<{ name: string | null; url: string | null }>>();

export function getCachedCustomerName(fbPageId: string, psid: string): string | null {
  if (!NUMERIC_ID_REGEX.test(fbPageId) || !NUMERIC_ID_REGEX.test(psid)) return null;
  const cached = customerNameCache.get(`${fbPageId}:${psid}`);
  if (!cached || cached.expiresAt <= Date.now()) return null;
  return cached.name;
}

export async function fetchCustomerProfileSummary(params: {
  fbPageId: string;
  pageAccessToken: string;
  psid: string;
}): Promise<{ name: string | null; url: string | null; fromCache: boolean; rateLimited?: boolean }> {
  const { fbPageId, pageAccessToken, psid } = params;
  if (!NUMERIC_ID_REGEX.test(fbPageId) || !NUMERIC_ID_REGEX.test(psid)) {
    return { name: null, url: null, fromCache: true };
  }

  const cacheKey = `${fbPageId}:${psid}`;
  const now = Date.now();
  const cachedName = customerNameCache.get(cacheKey);
  const cachedPic = customerProfileCache.get(cacheKey);
  if (cachedName && cachedName.expiresAt > now) {
    return {
      name: cachedName.name,
      url: cachedPic && cachedPic.expiresAt > now ? cachedPic.url : null,
      fromCache: true,
    };
  }

  const existingPromise = customerSummaryInFlight.get(cacheKey);
  if (existingPromise) {
    const res = await existingPromise;
    return { ...res, fromCache: true };
  }

  // Never let webhook enrichment push Meta API into rate limit territory
  if (telemetryState.appUsage.maxPct >= 60) {
    return { name: null, url: null, fromCache: false, rateLimited: true };
  }

  let hitRateLimit = false;
  const requestPromise = (async (): Promise<{ name: string | null; url: string | null }> => {
    const query = new URLSearchParams({
      fields: 'name,first_name,last_name,profile_pic',
      access_token: pageAccessToken,
    });
    const url = `${GRAPH_BASE}/${encodeURIComponent(psid)}?${query.toString()}`;
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(4000),
      });
      const usage = parseGraphUsageInfo(resp, `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}`);
      if (usage.usagePct >= 60) {
        hitRateLimit = true;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        name?: unknown;
        first_name?: unknown;
        last_name?: unknown;
        profile_pic?: unknown;
        error?: { code?: number; message?: string };
      };
      if (data.error) {
        const msg = String(data.error.message || '');
        if (
          isMetaRateLimitErrorMessage(msg) ||
          [4, 17, 32, 613, 80001, 80002, 80006].includes(data.error.code ?? 0)
        ) {
          hitRateLimit = true;
          return { name: null, url: null };
        }
        setBoundedMapEntry(
          customerNameCache,
          cacheKey,
          { name: null, expiresAt: Date.now() + CUSTOMER_NAME_MISSING_TTL_MS },
          MAX_CUSTOMER_NAME_CACHE,
        );
        return { name: null, url: null };
      }

      const fullName =
        (typeof data.name === 'string' && data.name.trim()) ||
        [
          typeof data.first_name === 'string' ? data.first_name.trim() : '',
          typeof data.last_name === 'string' ? data.last_name.trim() : '',
        ]
          .filter(Boolean)
          .join(' ') ||
        null;
      const safeName = fullName ? fullName.slice(0, 120) : null;
      const validAvatar = isAllowedMetaAvatarUrl(data.profile_pic);

      setBoundedMapEntry(
        customerNameCache,
        cacheKey,
        {
          name: safeName,
          expiresAt: Date.now() + (safeName ? CUSTOMER_NAME_FOUND_TTL_MS : CUSTOMER_NAME_MISSING_TTL_MS),
        },
        MAX_CUSTOMER_NAME_CACHE,
      );
      setBoundedMapEntry(
        customerProfileCache,
        cacheKey,
        {
          url: validAvatar,
          expiresAt: Date.now() + (validAvatar ? PROFILE_PIC_FOUND_TTL_MS : PROFILE_PIC_MISSING_TTL_MS),
        },
        MAX_CUSTOMER_PROFILE_CACHE,
      );
      return { name: safeName, url: validAvatar };
    } catch {
      return { name: null, url: null };
    } finally {
      customerSummaryInFlight.delete(cacheKey);
    }
  })();

  customerSummaryInFlight.set(cacheKey, requestPromise);
  const resolved = await requestPromise;
  return { ...resolved, fromCache: false, rateLimited: hitRateLimit };
}

function isAllowedMetaAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
    if (!/^(?:[a-z0-9-]+\.)*(?:fbcdn\.net|fbsbx\.com|facebook\.com)$/i.test(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function fetchCustomerProfilePic(params: {
  fbPageId: string;
  pageAccessToken: string;
  psid: string;
  forceRefresh?: boolean;
}): Promise<{ url: string | null; fromCache: boolean; rateLimited?: boolean }> {
  const { fbPageId, pageAccessToken, psid, forceRefresh = false } = params;
  if (!NUMERIC_ID_REGEX.test(fbPageId) || !NUMERIC_ID_REGEX.test(psid)) {
    return { url: null, fromCache: true };
  }

  const cacheKey = `${fbPageId}:${psid}`;
  const now = Date.now();
  if (!forceRefresh) {
    const cached = customerProfileCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return { url: cached.url, fromCache: true };
    }
  }

  const existingPromise = customerProfileInFlight.get(cacheKey);
  if (existingPromise) {
    const url = await existingPromise;
    return { url, fromCache: true };
  }

  if (telemetryState.appUsage.maxPct >= 60) {
    return { url: null, fromCache: false, rateLimited: true };
  }

  let hitRateLimit = false;
  const requestPromise = (async (): Promise<string | null> => {
    const query = new URLSearchParams({
      fields: 'profile_pic',
      access_token: pageAccessToken,
    });
    const url = `${GRAPH_BASE}/${encodeURIComponent(psid)}?${query.toString()}`;
    try {
      const resp = await fetch(url, {
        signal: AbortSignal.timeout(8000),
      });
      const usage = parseGraphUsageInfo(resp, `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}`);
      if (usage.usagePct >= 60) {
        hitRateLimit = true;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        profile_pic?: unknown;
        error?: { code?: number; message?: string };
      };
      if (data.error) {
        const msg = String(data.error.message || '');
        if (isMetaRateLimitErrorMessage(msg) || [4, 17, 32, 613, 80001, 80002, 80006].includes(data.error.code ?? 0)) {
          hitRateLimit = true;
          return null; // Don't negative-cache transient rate limits
        }
        setBoundedMapEntry(
          customerProfileCache,
          cacheKey,
          { url: null, expiresAt: Date.now() + PROFILE_PIC_MISSING_TTL_MS },
          MAX_CUSTOMER_PROFILE_CACHE,
        );
        return null;
      }
      const validAvatar = isAllowedMetaAvatarUrl(data.profile_pic);
      setBoundedMapEntry(
        customerProfileCache,
        cacheKey,
        {
          url: validAvatar,
          expiresAt: Date.now() + (validAvatar ? PROFILE_PIC_FOUND_TTL_MS : PROFILE_PIC_MISSING_TTL_MS),
        },
        MAX_CUSTOMER_PROFILE_CACHE,
      );
      return validAvatar;
    } catch {
      return null;
    } finally {
      customerProfileInFlight.delete(cacheKey);
    }
  })();

  customerProfileInFlight.set(cacheKey, requestPromise);
  const resolved = await requestPromise;
  return { url: resolved, fromCache: false, rateLimited: hitRateLimit };
}

export async function fetchCustomerProfilePicsBatch(params: {
  fbPageId: string;
  pageAccessToken: string;
  psids: string[];
  forceRefresh?: boolean;
}): Promise<{
  profiles: Record<string, string | null>;
  cachedCount: number;
  fetchedCount: number;
  rateLimited: boolean;
}> {
  const { fbPageId, pageAccessToken, psids, forceRefresh = false } = params;
  const uniqueIds = Array.from(
    new Set(psids.map((id) => id.trim()).filter((id) => NUMERIC_ID_REGEX.test(id))),
  ).slice(0, 20);

  const profiles: Record<string, string | null> = {};
  let cachedCount = 0;
  let fetchedCount = 0;
  let rateLimited = false;

  const toFetch: string[] = [];
  const now = Date.now();
  for (const psid of uniqueIds) {
    if (!forceRefresh) {
      const cached = customerProfileCache.get(`${fbPageId}:${psid}`);
      if (cached && cached.expiresAt > now) {
        profiles[psid] = cached.url;
        cachedCount += 1;
        continue;
      }
    }
    toFetch.push(psid);
  }

  // Skip uncached avatar lookups altogether when Meta app rate limit is elevated (>=60%)
  if (telemetryState.appUsage.maxPct >= 60 && toFetch.length > 0) {
    return { profiles, cachedCount, fetchedCount: 0, rateLimited: true };
  }

  // Fetch uncached avatars in small concurrent batches (max 2) to stay gentle on Meta Rate Limits
  const CONCURRENCY = 2;
  for (let i = 0; i < toFetch.length; i += CONCURRENCY) {
    if (rateLimited) break;
    const chunk = toFetch.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      chunk.map(async (psid) => {
        const res = await fetchCustomerProfilePic({
          fbPageId,
          pageAccessToken,
          psid,
          forceRefresh,
        });
        return { psid, ...res };
      }),
    );
    for (const r of results) {
      if (r.rateLimited) {
        rateLimited = true;
      } else {
        profiles[r.psid] = r.url;
      }
      if (r.fromCache) cachedCount += 1;
      else fetchedCount += 1;
    }
  }

  return { profiles, cachedCount, fetchedCount, rateLimited };
}
