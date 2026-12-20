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
  }>;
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

      const existing = pageById.get(item.id);
      if (existing) {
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
  const fields = 'id,name,category,link,access_token';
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

  const [meResult] = await Promise.all([
    fetchGraphJson<{ id?: string; name?: string }>(meUrl, 4000).catch(() => null),
    collectPaginatedPages(
      accountsUrl,
      userAccessToken,
      pageById,
      { assetSource: 'account' },
      true,
      10,
    ),
  ]);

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

  await Promise.allSettled([
    (async () => {
      const bizRes = await fetchGraphJson<{
        data?: Array<{ id?: string; name?: string }>;
      }>(businessesUrl, 5000);
      if (!bizRes.ok || !Array.isArray(bizRes.body.data)) return;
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

      await Promise.allSettled(
        validBusinesses.flatMap((biz) => {
          const bizName = (biz.name || '').trim() || `Business Portfolio (${biz.id})`;
          return [
            collectPaginatedPages(
              `${GRAPH_BASE}/${encodeURIComponent(biz.id)}/owned_pages?${new URLSearchParams({
                fields,
                limit: '100',
                access_token: userAccessToken,
              }).toString()}`,
              userAccessToken,
              pageById,
              { assetSource: 'business', businessId: biz.id, businessName: bizName },
              false,
              3,
            ),
            collectPaginatedPages(
              `${GRAPH_BASE}/${encodeURIComponent(biz.id)}/client_pages?${new URLSearchParams({
                fields,
                limit: '100',
                access_token: userAccessToken,
              }).toString()}`,
              userAccessToken,
              pageById,
              { assetSource: 'business', businessId: biz.id, businessName: bizName },
              false,
              3,
            ),
          ];
        }),
      );
    })(),
    collectPaginatedPages(
      assignedUrl,
      userAccessToken,
      pageById,
      {
        assetSource: 'business',
        businessId: 'assigned',
        businessName: 'Business Portfolio (Assigned)',
      },
      false,
      5,
    ),
  ]);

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

function parseGraphUsageInfo(resp: Response): GraphUsageInfo {
  let maxPct = 0;
  let estimatedRegainMinutes = 0;

  for (const headerName of ['x-app-usage', 'x-page-usage']) {
    const raw = resp.headers.get(headerName);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as {
        call_count?: number;
        total_cputime?: number;
        total_time?: number;
        estimated_time_to_regain_access?: number;
      };
      maxPct = Math.max(
        maxPct,
        Number(parsed.call_count || 0),
        Number(parsed.total_cputime || 0),
        Number(parsed.total_time || 0),
      );
      if (typeof parsed.estimated_time_to_regain_access === 'number') {
        estimatedRegainMinutes = Math.max(
          estimatedRegainMinutes,
          parsed.estimated_time_to_regain_access,
        );
      }
    } catch {
      // Ignore malformed usage header
    }
  }

  // Parse Meta Business Portfolio / Page Business Use Case usage header
  const bucRaw = resp.headers.get('x-business-use-case-usage');
  if (bucRaw) {
    try {
      const bucParsed = JSON.parse(bucRaw) as Record<
        string,
        Array<{
          type?: string;
          call_count?: number;
          total_cputime?: number;
          total_time?: number;
          estimated_time_to_regain_access?: number;
        }>
      >;
      for (const entries of Object.values(bucParsed)) {
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          maxPct = Math.max(
            maxPct,
            Number(entry.call_count || 0),
            Number(entry.total_cputime || 0),
            Number(entry.total_time || 0),
          );
          if (typeof entry.estimated_time_to_regain_access === 'number') {
            estimatedRegainMinutes = Math.max(
              estimatedRegainMinutes,
              entry.estimated_time_to_regain_access,
            );
          }
        }
      }
    } catch {
      // Ignore malformed BUC usage header
    }
  }

  return { usagePct: maxPct, estimatedRegainMinutes };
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
  const { usagePct, estimatedRegainMinutes } = parseGraphUsageInfo(resp);
  const text = await resp.text();
  try {
    return {
      ok: resp.ok,
      status: resp.status,
      body: JSON.parse(text) as T,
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
  let commentSynced = false;
  let chatErrorMsg: string | null = null;
  let commentErrorMsg: string | null = null;
  let partialChat = false;
  let partialComment = false;
  let maxUsagePct = 0;
  let maxRegainMinutes = 0;
  let rateLimited = false;
  const deadlineMs = Date.now() + (liveMode ? 8000 : 18000);

  // 1. Fetch active conversations (Chats) per day (lightweight fields in liveMode to minimize Meta CPU/Business Portfolio quota)
  try {
    const convLimit = liveMode ? '25' : '50';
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
              'id,updated_time,participants,messages.limit(6){id,from,message,created_time,sticker,attachments{id,mime_type,name,file_url,image_data,video_data}},snippet',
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

  // 2. Fetch comments, nested replies, and commenter names across recent Page posts (including boosted/ad dark posts)
  if (!rateLimited) {
    try {
      const feedLimit = liveMode ? '25' : '35';
      const feedEndpoints = ['feed', 'published_posts', 'posts'] as const;
      const buildFeedUrl = (endpoint: string, fields: string, limitOverride?: string) =>
        `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/${endpoint}?${new URLSearchParams({
          fields,
          limit: limitOverride || feedLimit,
          access_token: pageAccessToken,
        }).toString()}`;

      const feedFieldVariants = liveMode
        ? [
            'id,created_time,permalink_url,comments.order(reverse_chronological).limit(50){id,created_time,from{id,name},message,attachment,permalink_url,comments.order(reverse_chronological).limit(20){id,created_time,from{id,name},message,attachment,permalink_url}}',
            'id,created_time,permalink_url,comments.order(reverse_chronological).limit(50){id,created_time,from{id,name},message,permalink_url,comments.order(reverse_chronological).limit(20){id,created_time,from{id,name},message,permalink_url}}',
            'id,created_time,permalink_url,comments.limit(50){id,created_time,from{id,name},message,permalink_url}',
          ]
        : [
            'id,created_time,permalink_url,comments.order(reverse_chronological).limit(100){id,created_time,from{id,name},message,attachment,permalink_url,comments.order(reverse_chronological).limit(50){id,created_time,from{id,name},message,attachment,permalink_url}}',
            'id,created_time,permalink_url,comments.order(reverse_chronological).limit(100){id,created_time,from{id,name},message,permalink_url,comments.order(reverse_chronological).limit(50){id,created_time,from{id,name},message,permalink_url}}',
            'id,created_time,permalink_url,comments.limit(100){id,created_time,from{id,name},message,permalink_url}',
          ];
      let feedEndpointIndex = 0;
      let feedVariantIndex = 0;
      let feedUrl: string | null = buildFeedUrl(feedEndpoints[0], feedFieldVariants[0]);
      const seenPostIds = new Set<string>();

      const recordComment = (
        comment: GraphCommentNode,
        postPermalink: string,
        parentAuthorName = '',
      ) => {
        const commentAuthorName =
          (comment.from?.name || '').trim().slice(0, 120) || 'អ្នកប្រើប្រាស់ Facebook';
        const commentAuthorId = comment.from?.id || '';
        const childReplies = comment.comments?.data ?? [];

        const allRepliesSorted = [...childReplies].reverse().sort((a, b) => {
          const ta = a.created_time ? Date.parse(a.created_time) : 0;
          const tb = b.created_time ? Date.parse(b.created_time) : 0;
          return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
        });

        const nonSelfReplies = allRepliesSorted.filter((reply) => {
          const rName = (reply.from?.name || '').trim();
          const rId = reply.from?.id || '';
          if (!rName && !rId) return false;
          if (commentAuthorId && rId) return rId !== commentAuthorId;
          return rName !== commentAuthorName;
        });

        const userReply = nonSelfReplies.find((r) => r.from?.id !== fbPageId);
        const bestReply = userReply ?? nonSelfReplies[0];
        const latestReplyNode =
          allRepliesSorted.length > 0 ? allRepliesSorted[allRepliesSorted.length - 1] : undefined;
        const latestContentNode = latestReplyNode ?? comment;
        const latestNodeAtt = parseCommentAttachment(latestContentNode.attachment)[0];
        const commentAtt = parseCommentAttachment(comment.attachment)[0];
        const latestAtt =
          latestNodeAtt ??
          (latestContentNode !== comment && !(latestContentNode.message || '').trim()
            ? commentAtt
            : undefined);
        const latestText =
          (latestContentNode.message || '').trim() ||
          (latestContentNode !== comment && !latestAtt ? (comment.message || '').trim() : '');

        const latestCommentSenderRole: 'customer' | 'responder' = (() => {
          if (!latestReplyNode) return 'customer';
          const lrId = latestReplyNode.from?.id || '';
          const lrName = (latestReplyNode.from?.name || '').trim();
          if (lrId && lrId === fbPageId) return 'responder';
          if (commentAuthorId && lrId) {
            return lrId === commentAuthorId ? 'customer' : 'responder';
          }
          if (lrName && lrName === commentAuthorName) return 'customer';
          return 'responder';
        })();
        const latestCommentSenderName = (
          (latestContentNode.from?.name || '').trim() ||
          (latestCommentSenderRole === 'customer' ? commentAuthorName : safePageName)
        ).slice(0, 120);

        const bestReplyAtt = parseCommentAttachment(bestReply?.attachment)[0];
        const bestReplyFallbackLabel =
          bestReplyAtt?.type === 'audio'
            ? 'Voice'
            : bestReplyAtt?.type === 'video'
              ? 'Video'
              : bestReplyAtt?.type === 'image' || bestReplyAtt?.type === 'sticker'
                ? 'Picture'
                : bestReplyAtt?.type === 'file'
                  ? bestReplyAtt.name || 'File'
                  : '';

        if (comment.created_time) {
          const isPageSelf = Boolean(comment.from?.id && comment.from.id === fbPageId);
          const dateKey = toLocalDateKey(comment.created_time, tzOffsetMinutes);
          const latestReplyDateKey = latestReplyNode?.created_time
            ? toLocalDateKey(latestReplyNode.created_time, tzOffsetMinutes)
            : '';
          const inDateRange = Boolean(dateKey && dateSet.has(dateKey));
          const replyInDateRange = Boolean(latestReplyDateKey && dateSet.has(latestReplyDateKey));
          if (!isPageSelf && dateKey && (inDateRange || replyInDateRange)) {
            const externalId = sanitizeSafeExternalId(
              `cmt_${comment.id || `${dateKey}_${interactions.length}`}`,
            );
            if (!seenExternalIds.has(externalId)) {
              seenExternalIds.add(externalId);
              if (inDateRange) {
                commentCounts.set(dateKey, (commentCounts.get(dateKey) ?? 0) + 1);
              }
              interactions.push({
                fbPageId,
                interactionType: 'comment',
                externalId,
                actorId: sanitizeActorId(comment.from?.id),
                actorName: commentAuthorName,
                message: latestText.slice(0, 300),
                date: dateKey,
                occurredAt: comment.created_time.slice(0, 40),
                permalinkUrl: sanitizePermalink(comment.permalink_url) || postPermalink,
                responderId: sanitizeActorId(bestReply?.from?.id),
                responderName: (bestReply?.from?.name || (bestReply ? safePageName : ''))
                  .trim()
                  .slice(0, 120),
                replyMessage: ((bestReply?.message || '').trim() || bestReplyFallbackLabel).slice(
                  0,
                  300,
                ),
                repliedAt: (bestReply?.created_time || '').trim().slice(0, 40),
                replyToName: parentAuthorName.slice(0, 120),
                mediaType: latestAtt?.type || '',
                mediaUrl: (latestAtt?.url || '').slice(0, 2000),
                mediaPreviewUrl: (latestAtt?.previewUrl || '').slice(0, 2000),
                mediaName: (latestAtt?.name || '').slice(0, 200),
                latestSenderRole: latestCommentSenderRole,
                latestSenderName: latestCommentSenderName,
              });
            }
          }
        }

        for (const reply of childReplies) {
          recordComment(reply, postPermalink, commentAuthorName);
        }
      };

      const commentDeadlineMs = Date.now() + (liveMode ? 8000 : 16000);
      const maxCommentPagination = liveMode ? 0 : 2;

      const processPostsList = async (postsList: NonNullable<GraphFeedResponse['data']>) => {
        for (const post of postsList) {
          if (post.id) {
            if (seenPostIds.has(post.id)) continue;
            seenPostIds.add(post.id);
          }
          const postPermalink = sanitizePermalink(post.permalink_url);
          const firstPageComments = post.comments?.data ?? [];
          if (post.comments?.paging?.next && liveMode) {
            partialComment = true;
          }
          for (const comment of firstPageComments) {
            recordComment(comment, postPermalink);
          }

          let nextCommentUrl = post.comments?.paging?.next;
          let commentPages = 0;
          while (
            nextCommentUrl &&
            isTrustedGraphNextUrl(nextCommentUrl) &&
            commentPages < maxCommentPagination &&
            Date.now() < commentDeadlineMs
          ) {
            try {
              const { ok: cOk, body: cBody, usagePct: cUsage, estimatedRegainMinutes: cRegain } =
                await fetchGraphJson<{
                  data?: GraphCommentNode[];
                  paging?: { next?: string };
                }>(nextCommentUrl, 6000);
              maxUsagePct = Math.max(maxUsagePct, cUsage);
              maxRegainMinutes = Math.max(maxRegainMinutes, cRegain);
              if (!cOk) break;
              for (const comment of cBody.data ?? []) {
                recordComment(comment, postPermalink);
              }
              nextCommentUrl = cBody.paging?.next;
              commentPages += 1;
            } catch {
              break;
            }
          }
        }
      };

      let feedPages = 0;
      let feedFetched = false;
      const maxFeedPages = liveMode ? 1 : 4;
      while (feedUrl && feedPages < maxFeedPages && Date.now() < commentDeadlineMs) {
        const feedRes = await fetchGraphJson<GraphFeedResponse>(
          feedUrl,
          liveMode ? 5500 : 8000,
        );
        maxUsagePct = Math.max(maxUsagePct, feedRes.usagePct);
        maxRegainMinutes = Math.max(maxRegainMinutes, feedRes.estimatedRegainMinutes);
        if (feedRes.status === 429 || feedRes.estimatedRegainMinutes > 0) {
          rateLimited = true;
        }
        const body: GraphFeedResponse = feedRes.body;
        if (!feedRes.ok || body.error) {
          const errCode = body.error?.code;
          const errMsg = body.error?.message || 'មិនអាចទាញទិន្នន័យ Comment ពី Facebook Page បានទេ';
          if (isMetaRateLimitCode(errCode) || isMetaRateLimitErrorMessage(errMsg)) {
            rateLimited = true;
          }
          const isFieldOrParamError =
            feedPages === 0 &&
            (errCode === 100 || /nonexisting field|unsupported|invalid parameter/i.test(errMsg));
          if (isFieldOrParamError && feedVariantIndex + 1 < feedFieldVariants.length) {
            feedVariantIndex += 1;
            feedUrl = buildFeedUrl(feedEndpoints[feedEndpointIndex], feedFieldVariants[feedVariantIndex]);
            continue;
          }
          // Fall back from /feed -> /published_posts -> /posts on non-rate-limit errors
          if (
            !rateLimited &&
            feedPages === 0 &&
            feedEndpointIndex + 1 < feedEndpoints.length
          ) {
            feedEndpointIndex += 1;
            feedVariantIndex = 0;
            commentErrorMsg = errCode ? `(#${errCode}) ${errMsg}` : errMsg;
            feedUrl = buildFeedUrl(feedEndpoints[feedEndpointIndex], feedFieldVariants[0]);
            continue;
          }
          throw new Error(errCode ? `(#${errCode}) ${errMsg}` : errMsg);
        }

        feedFetched = true;
        const postsList = body.data ?? [];
        if (
          !rateLimited &&
          feedPages === 0 &&
          postsList.length === 0 &&
          feedEndpointIndex + 1 < feedEndpoints.length
        ) {
          feedEndpointIndex += 1;
          feedVariantIndex = 0;
          feedUrl = buildFeedUrl(feedEndpoints[feedEndpointIndex], feedFieldVariants[0]);
          continue;
        }

        await processPostsList(postsList);

        if (!body.paging?.next || !isTrustedGraphNextUrl(body.paging.next)) {
          feedUrl = null;
        } else {
          if (feedPages + 1 >= maxFeedPages || liveMode) {
            partialComment = true;
          }
          feedUrl = body.paging.next;
        }
        feedPages += 1;
      }

      // Best-effort pass on /promotable_posts to capture comments on boosted posts & unpublished ad (dark) posts
      if (
        !rateLimited &&
        maxUsagePct < 65 &&
        Date.now() < commentDeadlineMs - 1000
      ) {
        try {
          const promoLimit = liveMode ? '15' : '25';
          let promoVariantIdx = 0;
          let promoPages = 0;
          const maxPromoPages = liveMode ? 1 : 2;
          let promoUrl: string | null = buildFeedUrl(
            'promotable_posts',
            feedFieldVariants[0],
            promoLimit,
          );
          while (promoUrl && promoPages < maxPromoPages && Date.now() < commentDeadlineMs) {
            const promoRes = await fetchGraphJson<GraphFeedResponse>(
              promoUrl,
              liveMode ? 4500 : 6500,
            );
            maxUsagePct = Math.max(maxUsagePct, promoRes.usagePct);
            maxRegainMinutes = Math.max(maxRegainMinutes, promoRes.estimatedRegainMinutes);
            if (promoRes.status === 429 || promoRes.estimatedRegainMinutes > 0) {
              rateLimited = true;
              break;
            }
            const pBody: GraphFeedResponse = promoRes.body;
            if (!promoRes.ok || pBody.error) {
              const pCode = pBody.error?.code;
              const pMsg = pBody.error?.message || '';
              if (isMetaRateLimitCode(pCode) || isMetaRateLimitErrorMessage(pMsg)) {
                rateLimited = true;
                break;
              }
              const isFieldErr =
                promoPages === 0 &&
                (pCode === 100 || /nonexisting field|unsupported|invalid parameter/i.test(pMsg));
              if (isFieldErr && promoVariantIdx + 1 < feedFieldVariants.length) {
                promoVariantIdx += 1;
                promoUrl = buildFeedUrl(
                  'promotable_posts',
                  feedFieldVariants[promoVariantIdx],
                  promoLimit,
                );
                continue;
              }
              break;
            }
            feedFetched = true;
            await processPostsList(pBody.data ?? []);
            if (!pBody.paging?.next || !isTrustedGraphNextUrl(pBody.paging.next)) {
              promoUrl = null;
            } else {
              promoUrl = pBody.paging.next;
            }
            promoPages += 1;
          }
        } catch {
          // Best-effort only: never fail primary /feed comment sync if /promotable_posts is unavailable
        }
      }

      if (feedFetched) {
        commentErrorMsg = null;
        commentSynced = true;
      } else {
        commentErrorMsg =
          commentErrorMsg || 'មិនទាន់ទាញទិន្នន័យ Comment ពី Facebook បានទេ (Timeout)';
        commentSynced = false;
      }
    } catch (err) {
      commentErrorMsg = err instanceof Error ? err.message : 'Feed comments unavailable';
      if (isMetaRateLimitErrorMessage(commentErrorMsg)) {
        rateLimited = true;
      }
    }
  }

  if (rateLimited && !chatSynced && !commentSynced) {
    throw new Error(
      commentErrorMsg || chatErrorMsg || '(#80002) Meta API rate limit reached',
    );
  }

  if (!chatSynced && !commentSynced) {
    throw new Error(
      commentErrorMsg || chatErrorMsg || 'មិនអាចទាញទិន្នន័យ Chat និង Comment ពី Facebook Page បានទេ',
    );
  }

  if (liveMode) {
    // In liveMode we only inspect the top window, so treat counts as lower-bound delta unless already higher
    partialChat = partialChat || !chatSynced || interactions.some((i) => i.interactionType === 'chat');
    partialComment =
      partialComment || !commentSynced || interactions.some((i) => i.interactionType === 'comment');
  }

  const chatItems = interactions
    .filter((i) => i.interactionType === 'chat')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const commentItems = interactions
    .filter((i) => i.interactionType === 'comment')
    .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

  const balancedInteractions = [...chatItems.slice(0, 200), ...commentItems.slice(0, 200)].sort(
    (a, b) => b.occurredAt.localeCompare(a.occurredAt),
  );

  const retryAfterMs =
    rateLimited || maxUsagePct >= 90
      ? Math.min(15 * 60 * 1000, Math.max(60 * 1000, maxRegainMinutes * 60 * 1000))
      : 0;

  return {
    metrics: sortedDates.map((date) => ({
      fbPageId,
      date,
      chatCount: chatCounts.get(date) ?? 0,
      commentCount: commentCounts.get(date) ?? 0,
      chatSynced,
      commentSynced,
      ...(partialChat ? { partialChat: true } : {}),
      ...(partialComment ? { partialComment: true } : {}),
      ...(chatSynced ? {} : chatErrorMsg ? { chatError: chatErrorMsg } : {}),
      ...(commentSynced ? {} : commentErrorMsg ? { commentError: commentErrorMsg } : {}),
    })),
    interactions: balancedInteractions.slice(0, 400),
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
          limit: '50',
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

    let rawMessages: GraphConversationMessageNode[] | null = null;
    try {
      rawMessages = await loadConvMessages(conversationId);
    } catch (firstErr) {
      if (actorId && NUMERIC_ID_REGEX.test(actorId)) {
        const lookupUrl = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/conversations?${new URLSearchParams({
          platform: 'messenger',
          user_id: actorId,
          fields: 'id',
          limit: '1',
          access_token: pageAccessToken,
        }).toString()}`;
        const lookupRes = await fetchGraphJson<{
          data?: Array<{ id?: string }>;
        }>(lookupUrl, 6000);
        const foundId = lookupRes.body.data?.[0]?.id;
        if (foundId) {
          conversationId = foundId;
          rawMessages = await loadConvMessages(conversationId);
        } else {
          throw firstErr;
        }
      } else {
        throw firstErr;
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

  // Comment thread
  const commentId = externalId.startsWith('cmt_') ? externalId.slice(4) : externalId;
  const commentVariants = [
    'id,created_time,from{id,name},message,attachment,permalink_url,parent{id,created_time,from{id,name},message,attachment},comments.order(chronological).limit(50){id,created_time,from{id,name},message,attachment}',
    'id,created_time,from{id,name},message,attachment,permalink_url,comments.order(chronological).limit(50){id,created_time,from{id,name},message,attachment}',
    'id,created_time,from{id,name},message,permalink_url,comments.order(chronological).limit(50){id,created_time,from{id,name},message}',
  ];

  let commentData: GraphDetailedCommentNode | null = null;
  let lastCommentErr = 'មិនអាចទាញព័ត៌មាន Comment បានទេ។';
  for (const fields of commentVariants) {
    const url = `${GRAPH_BASE}/${encodeURIComponent(commentId)}?${new URLSearchParams({
      fields,
      access_token: pageAccessToken,
    }).toString()}`;
    const res = await fetchGraphJson<GraphDetailedCommentNode>(url, 8000);
    if (res.ok && !res.body.error) {
      commentData = res.body;
      break;
    }
    lastCommentErr = res.body.error?.message || lastCommentErr;
    const code = res.body.error?.code;
    const isFieldErr =
      code === 100 || /nonexisting field|unsupported|invalid parameter/i.test(lastCommentErr);
    if (!isFieldErr) {
      throw new Error(code ? `(#${code}) ${lastCommentErr}` : lastCommentErr);
    }
  }

  if (!commentData) {
    throw new Error(lastCommentErr);
  }

  const rootAuthorId = sanitizeActorId(commentData.from?.id);
  const toCommentThreadMessage = (
    node: GraphDetailedCommentNode,
    fallbackIdx: number,
  ): ThreadMessage => {
    const senderId = sanitizeActorId(node.from?.id);
    const isResponder =
      senderId === fbPageId ||
      (Boolean(rootAuthorId) && Boolean(senderId) && senderId !== rootAuthorId) ||
      (node.id !== commentData?.id &&
        node.id !== commentData?.parent?.id &&
        senderId !== rootAuthorId);
    return {
      id: node.id || `cmt_${fallbackIdx}`,
      senderRole: isResponder ? 'responder' : 'customer',
      senderId,
      senderName: (node.from?.name || '').trim() || (isResponder ? pageName : 'អ្នកប្រើប្រាស់ Facebook'),
      text: (node.message || '').trim(),
      createdTime: node.created_time || '',
      attachments: parseCommentAttachment(node.attachment),
    };
  };

  const messages: ThreadMessage[] = [];
  const seenMsgIds = new Set<string>();
  const pushNode = (node: GraphDetailedCommentNode | undefined, idx: number) => {
    if (!node) return;
    const msg = toCommentThreadMessage(node, idx);
    if (seenMsgIds.has(msg.id)) return;
    seenMsgIds.add(msg.id);
    messages.push(msg);
  };

  if (commentData.parent && commentData.parent.id !== commentData.id) {
    pushNode(commentData.parent, 0);
  }
  pushNode(commentData, 1);
  for (const [idx, child] of (commentData.comments?.data ?? []).entries()) {
    pushNode(child, idx + 2);
  }

  return {
    interactionType: 'comment',
    fbPageId,
    pageName,
    threadId: commentData.id || commentId,
    recipientId: rootAuthorId,
    permalinkUrl: sanitizePermalink(commentData.permalink_url),
    messages,
    canReply: true,
  };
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
      signal: AbortSignal.timeout(20000),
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
    signal: AbortSignal.timeout(25000),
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

  // Comment replies on Meta Graph API support text/emoji only
  if (!trimmed) {
    throw new Error('ការឆ្លើយតប Comment គាំទ្រតែអក្សរ (Text + Emoji) ប៉ុណ្ណោះ។');
  }
  if (validAttachments.length > 0) {
    warnings.push('ការឆ្លើយតប Comment បានផ្ញើតែអក្សរ/Emoji (Meta មិនគាំទ្រផ្ញើសំឡេង/វីដេអូក្នុង Comment ទេ)។');
  }

  const commentId = externalId.startsWith('cmt_') ? externalId.slice(4) : externalId;
  const url = `${GRAPH_BASE}/${encodeURIComponent(commentId)}/comments?${new URLSearchParams({
    access_token: pageAccessToken,
  }).toString()}`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: trimmed }),
    signal: AbortSignal.timeout(10000),
  });

  const data = (await resp.json()) as {
    id?: string;
    error?: { message?: string; code?: number };
  };
  if (!resp.ok || data.error) {
    const code = data.error?.code;
    const errMsg = data.error?.message || 'មិនអាចឆ្លើយតប Comment បានទេ។';
    throw new Error(code ? `(#${code}) ${errMsg}` : errMsg);
  }

  const replyId = data.id || `cmt_reply_${Date.now()}`;
  return {
    id: replyId,
    createdTime,
    senderName: pageName,
    text: trimmed,
    sentParts: [{ type: 'text', id: replyId }],
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}

export async function subscribePageToAppWebhook(
  fbPageId: string,
  pageAccessToken: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!NUMERIC_ID_REGEX.test(fbPageId)) {
    return { ok: false, error: 'Invalid Facebook Page ID' };
  }
  const url = `${GRAPH_BASE}/${encodeURIComponent(fbPageId)}/subscribed_apps`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      subscribed_fields: 'feed,messages,messaging_postbacks,message_echoes',
      access_token: pageAccessToken,
    }).toString(),
    signal: AbortSignal.timeout(8000),
  });
  const data = (await resp.json()) as {
    success?: boolean;
    error?: { message?: string; code?: number };
  };
  if (!resp.ok || data.error || data.success === false) {
    const code = data.error?.code;
    const msg = data.error?.message || 'មិនអាចភ្ជាប់ Webhook ទៅ Page បានទេ។';
    return { ok: false, error: code ? `(#${code}) ${msg}` : msg };
  }
  return { ok: true };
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
