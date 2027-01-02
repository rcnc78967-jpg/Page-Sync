import { getSupabaseAccessToken } from './supabase';

export interface FacebookAuthStatus {
  configured: boolean;
  connected: boolean;
  vaultTokenCount?: number;
  vaultPageIds?: string[];
  callbackUrl: string;
  webhookUrl?: string;
  webhookVerifyToken?: string;
  webhookActive?: boolean;
  webhookActivePages?: number;
  lastWebhookEventAt?: string | null;
  autoSyncCount: number;
}

export type AssetShareScope = 'both' | 'business' | 'account';

export interface FacebookAccountInfo {
  id: string;
  name: string;
}

export interface FacebookBusinessPortfolio {
  id: string;
  name: string;
}

export interface ManagedFacebookPage {
  id: string;
  name: string;
  category: string;
  link: string;
  assetSource?: 'account' | 'business';
  businessId?: string;
  businessName?: string;
  inAccount?: boolean;
  pictureUrl?: string;
}

export interface ManagedFacebookAssets {
  account: FacebookAccountInfo | null;
  businesses: FacebookBusinessPortfolio[];
  pages: ManagedFacebookPage[];
}

export interface SyncedPageMetric {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  chatSynced?: boolean;
  commentSynced?: boolean;
  chatError?: string;
  commentError?: string;
  partialChat?: boolean;
  partialComment?: boolean;
}

export interface SyncedPageInteraction {
  fbPageId: string;
  interactionType: 'comment' | 'chat';
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  permalinkUrl: string;
  responderId?: string;
  responderName?: string;
  replyMessage?: string;
  repliedAt?: string;
  replyToName?: string;
  mediaType?: '' | 'image' | 'video' | 'audio' | 'sticker' | 'file';
  mediaUrl?: string;
  mediaPreviewUrl?: string;
  mediaName?: string;
  latestSenderRole?: '' | 'customer' | 'responder';
  latestSenderName?: string;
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

export interface SyncResponse {
  results: SyncedPageMetric[];
  interactions: SyncedPageInteraction[];
  errors: Array<{ fbPageId: string; message: string }>;
  syncedAt: string;
  cached?: boolean;
  rateLimited?: boolean;
  usagePct?: number;
  retryAfterSec?: number;
  recommendedIntervalMs?: number;
  webhookActive?: boolean;
  rateLimitSnapshot?: MetaRateLimitSnapshot;
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

async function safeReadJson<T>(resp: Response, fallbackError: string): Promise<T> {
  const contentType = resp.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(fallbackError);
  }
  try {
    return (await resp.json()) as T;
  } catch {
    throw new Error(fallbackError);
  }
}

async function buildOptionalAuthHeaders(): Promise<Record<string, string>> {
  try {
    const token = await getSupabaseAccessToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export async function getFacebookAuthStatus(): Promise<FacebookAuthStatus> {
  const authHeaders = await buildOptionalAuthHeaders();
  const resp = await fetch('/api/auth/status', {
    credentials: 'include',
    headers: authHeaders,
  });
  const body = await safeReadJson<FacebookAuthStatus>(
    resp,
    'មិនអាចភ្ជាប់ទៅកាន់ Backend API (/api/auth/status) បានទេ។ សូមប្រាកដថាអ្នកបាន Deploy ជាមួយ Serverless API (/api/index) ឬបើកកម្មវិធីលើ AI Studio URL។',
  );
  if (!resp.ok) {
    throw new Error('មិនអាចពិនិត្យស្ថានភាពភ្ជាប់ Facebook បានទេ។');
  }
  return body;
}

export async function getFacebookAuthUrl(options?: {
  includeBusiness?: boolean;
  assetScope?: AssetShareScope;
}): Promise<string> {
  const params = new URLSearchParams();
  if (options?.assetScope) {
    params.set('assetScope', options.assetScope);
  } else if (options?.includeBusiness !== undefined) {
    params.set('includeBusiness', options.includeBusiness ? '1' : '0');
    params.set('assetScope', options.includeBusiness ? 'both' : 'account');
  } else {
    params.set('assetScope', 'both');
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  const resp = await fetch(`/api/auth/url${qs}`, { credentials: 'include' });
  const body = await safeReadJson<{ url?: string; error?: string }>(
    resp,
    'Backend API (/api/auth/url) មិនឆ្លើយតបជាទម្រង់ JSON ទេ។',
  );
  if (!resp.ok || !body.url) {
    throw new Error(body.error || 'មិនអាចបង្កើតតំណភ្ជាប់ Facebook OAuth បានទេ។');
  }
  return body.url;
}

export async function disconnectFacebook(): Promise<void> {
  const resp = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  if (!resp.ok) {
    throw new Error('មិនអាចផ្ដាច់គណនី Facebook បានទេ។');
  }
}

export async function fetchManagedFacebookAssets(): Promise<ManagedFacebookAssets> {
  const resp = await fetch('/api/facebook/pages', { credentials: 'include' });
  const body = await safeReadJson<{
    account?: FacebookAccountInfo | null;
    businesses?: FacebookBusinessPortfolio[];
    pages?: ManagedFacebookPage[];
    error?: string;
  }>(
    resp,
    'ម៉ាស៊ីនមេកំពុងរៀបចំ ឬឆ្លើយតបយឺតបន្តិច (/api/facebook/pages)។ សូមព្យាយាមម្ដងទៀត។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញបញ្ជី Page Facebook បានទេ។');
  }
  return {
    account: body.account ?? null,
    businesses: body.businesses ?? [],
    pages: body.pages ?? [],
  };
}

export async function fetchManagedFacebookPages(): Promise<ManagedFacebookPage[]> {
  const assets = await fetchManagedFacebookAssets();
  return assets.pages;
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

export interface SendReplyResult {
  id: string;
  createdTime: string;
  senderName: string;
  text: string;
  sentParts?: ReplySentPart[];
  warnings?: string[];
}

export async function fetchFacebookThread(params: {
  fbPageId: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  actorId?: string;
}): Promise<ThreadDetailResult> {
  const qs = new URLSearchParams({
    fbPageId: params.fbPageId,
    interactionType: params.interactionType,
    externalId: params.externalId,
  });
  if (params.actorId) {
    qs.set('actorId', params.actorId);
  }
  const authHeaders = await buildOptionalAuthHeaders();
  const resp = await fetch(`/api/facebook/thread?${qs.toString()}`, {
    credentials: 'include',
    headers: authHeaders,
  });
  const body = await safeReadJson<ThreadDetailResult & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេមិនឆ្លើយតបជាទម្រង់ JSON (/api/facebook/thread)។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញខ្លឹមសារសន្ទនាលម្អិតពី Facebook បានទេ។');
  }
  return body;
}

export async function sendMessengerTypingAction(params: {
  fbPageId: string;
  recipientId: string;
  action: 'typing_on' | 'typing_off';
}): Promise<void> {
  if (!params.fbPageId || !params.recipientId) return;
  try {
    const authHeaders = await buildOptionalAuthHeaders();
    await fetch('/api/facebook/sender-action', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(params),
    });
  } catch {
    // Non-fatal: typing indicator should never block sending the actual reply
  }
}

export async function sendFacebookReply(params: {
  fbPageId: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  recipientId?: string;
  message?: string;
  attachments?: ReplyAttachmentInput[];
}): Promise<SendReplyResult> {
  const authHeaders = await buildOptionalAuthHeaders();
  const resp = await fetch('/api/facebook/reply', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(params),
  });
  const body = await safeReadJson<SendReplyResult & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេមិនឆ្លើយតបជាទម្រង់ JSON (/api/facebook/reply)។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចផ្ញើសារឆ្លើយតបទៅ Facebook បានទេ។');
  }
  return body;
}

export async function syncFacebookPages(
  fbPageIds: string[],
  dates: string[],
  registerAutoSync = true,
  liveMode = false,
): Promise<SyncResponse> {
  const resp = await fetch('/api/facebook/sync', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fbPageIds,
      dates,
      tzOffsetMinutes: new Date().getTimezoneOffset(),
      registerAutoSync,
      liveMode,
    }),
  });
  const body = await safeReadJson<SyncResponse & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេកំពុងរៀបចំ ឬឆ្លើយតបយឺតបន្តិច (/api/facebook/sync)។ សូមព្យាយាមម្ដងទៀត។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញទិន្នន័យពី Facebook Page បានទេ។');
  }
  return body;
}

export async function subscribeFacebookWebhooks(fbPageIds?: string[]): Promise<{
  subscribedCount: number;
  failedCount: number;
  errors: Array<{ fbPageId: string; message: string }>;
}> {
  const token = await getSupabaseAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const resp = await fetch('/api/facebook/webhook/subscribe', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: JSON.stringify(fbPageIds ? { fbPageIds } : {}),
  });
  const body = await safeReadJson<{
    subscribedCount?: number;
    failedCount?: number;
    errors?: Array<{ fbPageId: string; message: string }>;
    error?: string;
  }>(resp, 'មិនអាចភ្ជាប់ Webhook ទៅ Page Facebook បានទេ។');
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចភ្ជាប់ Webhook ទៅ Page Facebook បានទេ។');
  }
  return {
    subscribedCount: body.subscribedCount ?? 0,
    failedCount: body.failedCount ?? 0,
    errors: body.errors ?? [],
  };
}

export async function fetchFacebookRateLimit(probe = false): Promise<MetaRateLimitSnapshot> {
  const qs = probe ? '?probe=1' : '';
  const resp = await fetch(`/api/facebook/rate-limit${qs}`, {
    credentials: 'include',
  });
  const body = await safeReadJson<MetaRateLimitSnapshot & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេមិនឆ្លើយតបជាទម្រង់ JSON (/api/facebook/rate-limit)។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញទិន្នន័យ Application Rate Limit ពី Meta បានទេ។');
  }
  return body;
}

export interface CustomerProfilesResponse {
  profiles: Record<string, string | null>;
  cachedCount: number;
  fetchedCount: number;
  rateLimited: boolean;
}

export async function fetchFacebookCustomerProfiles(params: {
  fbPageId: string;
  psids: string[];
  forceRefresh?: boolean;
}): Promise<CustomerProfilesResponse> {
  const authHeaders = await buildOptionalAuthHeaders();
  const resp = await fetch('/api/facebook/customer-profiles', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(params),
  });
  const body = await safeReadJson<CustomerProfilesResponse & { error?: string }>(
    resp,
    'ម៉ាស៊ីនមេមិនឆ្លើយតបជាទម្រង់ JSON (/api/facebook/customer-profiles)។',
  );
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចទាញរូបភាព Profile អតិថិជនបានទេ។');
  }
  return body;
}

