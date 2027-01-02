import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createEncryptedSession,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getRequestAppUrl,
  getSession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
} from './oauthHelpers.ts';
import {
  exchangeForLongLivedToken,
  fetchCustomerProfilePicsBatch,
  fetchCustomerProfileSummary,
  fetchDailyPageMetrics,
  fetchInteractionThread,
  fetchManagedAssets,
  fetchManagedPages,
  getCachedCustomerName,
  getMetaRateLimitSnapshot,
  isMetaRateLimitErrorMessage,
  probeMetaAppRateLimit,
  sendInteractionReply,
  sendMessengerSenderAction,
  subscribePageToAppWebhook,
  type DailyPageMetricResult,
  type ManagedFacebookAssetsResult,
  type ReplyAttachmentInput,
  type SyncedInteractionItem,
  type ThreadDetailResult,
} from './facebookGraph.ts';
import {
  broadcastPageUpdateToSse,
  getRecentWebhookInteractions,
  getWebhookSummaryForPages,
  getWebhookVerifyToken,
  isWebhookActiveForPage,
  processMetaFeedComments,
  processMetaInboxMessages,
  processMetaWebhookPayload,
  registerSseClient,
  sendSseEvent,
  unregisterSseClient,
  updateRecentWebhookActorName,
  verifyMetaWebhookSignature,
} from './realtimeHub.ts';
import {
  createSignedCloudinaryUpload,
  getCloudinaryConfig,
  isCloudinaryConfigured,
  type CloudinaryUploadKind,
} from './cloudinary.ts';
import {
  deleteFacebookUserDataAndRecordRequest,
  getDataDeletionRequestStatus,
  isSupabaseAdminConfigured,
  lookupExistingCustomerNamesInSupabase,
  persistFeedCommentsToSupabase,
  persistWebhookEventsToSupabase,
  updateCustomerActorNameInSupabase,
  verifySupabaseAccessToken,
  webhookEventKey,
} from './supabaseAdmin.ts';
import {
  enqueueAutoCommentJobs,
  getAutoCommentDiagnostics,
  getOwnerStoredPageToken,
  getOwnerTokenStatus,
  getStoredPageTokenForWebhook,
  processDueCommentQueueJobs,
  retryFailedQueueJob,
  saveEncryptedPageTokens,
  scanAndProcessRecentComments,
} from './autoCommentEngine.ts';
import {
  enqueueInboxAutoReplyJobs,
  processDueInboxReplyQueueJobs,
  retryInboxReplyJob,
} from './inboxAutoReplyEngine.ts';
import {
  createPackageOrderRecord,
  deletePackageOrderAdmin,
  isPackageOrderRateLimited,
  listPackageOrdersAdmin,
  reviewPackageOrderAdmin,
} from './packageOrders.ts';
import {
  dispatchWebPushForWebhookChat,
  dispatchWebPushForWebhookComments,
  getPublicWebPushConfig,
  getPushPreferencesForUser,
  isPushTestRateLimited,
  removePushSubscriptionForUser,
  savePushSubscriptionForUser,
  sendTestWebPushToUser,
  updatePushPreferencesForUser,
} from './webPush.ts';

const MASTER_DEVELOPER_EMAIL = 'darahouthr@gmail.com';

const FACEBOOK_AUTHORIZE_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FACEBOOK_TOKEN_URL = 'https://graph.facebook.com/v21.0/oauth/access_token';
const DEFAULT_FACEBOOK_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_manage_metadata',
  'pages_manage_engagement',
  'pages_messaging',
  'pages_read_user_content',
].join(',');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_ID_REGEX = /^[0-9]+$/;

function getCookieOptions(req: Request, path = '/') {
  const isHttps = getRequestAppUrl(req).startsWith('https://');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? ('none' as const) : ('lax' as const),
    path,
  };
}

function getFacebookCredentials(): {
  appId: string;
  appSecret: string;
  configId: string;
  scopes: string;
} {
  return {
    appId: (process.env['FACEBOOK_APP_ID'] || '').trim(),
    appSecret: (process.env['FACEBOOK_APP_SECRET'] || '').trim(),
    configId: (process.env['FACEBOOK_LOGIN_CONFIG_ID'] || '').trim(),
    scopes: (process.env['FACEBOOK_SCOPES'] || '').trim() || DEFAULT_FACEBOOK_SCOPES,
  };
}

interface LivePageCacheEntry {
  fetchedAtMs: number;
  minIntervalMs: number;
  backoffUntilMs: number;
  usagePct: number;
  metrics: DailyPageMetricResult[];
  interactions: SyncedInteractionItem[];
  syncedAt: string;
}

interface PageSyncOutput {
  metrics: DailyPageMetricResult[];
  interactions: SyncedInteractionItem[];
  usagePct: number;
  rateLimited: boolean;
  retryAfterMs: number;
  syncedAt: string;
}

const livePageSyncCache = new Map<string, LivePageCacheEntry>();
const pageBackoffUntilMap = new Map<string, { untilMs: number; usagePct: number }>();
const inFlightPageSyncs = new Map<string, Promise<PageSyncOutput>>();
const managedAssetsCache = new Map<
  string,
  { fetchedAtMs: number; assets: ManagedFacebookAssetsResult }
>();
const threadCache = new Map<
  string,
  { fetchedAtMs: number; backoffUntilMs: number; detail: ThreadDetailResult }
>();
const inFlightThreadRequests = new Map<string, Promise<ThreadDetailResult>>();

function computeAdaptiveLiveIntervalMs(
  usagePct: number,
  activePageCount: number,
  webhookActive: boolean,
): number {
  if (webhookActive) {
    // Webhook-first: Meta pushes events in <1s with 0% API usage; Graph reconciliation runs lightly every 3 minutes
    return usagePct >= 60 ? 300_000 : 180_000;
  }
  if (usagePct >= 80) return 180_000;
  if (usagePct >= 60) return 120_000;
  if (usagePct >= 40) return 90_000;
  const pageScaled = Math.max(60_000, Math.min(120_000, Math.max(1, activePageCount) * 3_000));
  return pageScaled;
}

function invalidateThreadCacheForPage(fbPageId: string): void {
  const prefix = `${fbPageId}:`;
  for (const key of threadCache.keys()) {
    if (key.startsWith(prefix)) {
      threadCache.delete(key);
    }
  }
}

function invalidateLiveCacheForPage(fbPageId: string): void {
  const prefix = `${fbPageId}:`;
  for (const key of livePageSyncCache.keys()) {
    if (key.startsWith(prefix)) {
      livePageSyncCache.delete(key);
    }
  }
  invalidateThreadCacheForPage(fbPageId);
}

function mergeWebhookInteractions(
  fbPageId: string,
  baseInteractions: SyncedInteractionItem[],
  requestedDates: string[],
  tzOffsetMinutes: number,
): SyncedInteractionItem[] {
  const webhookItems = getRecentWebhookInteractions(
    fbPageId,
    tzOffsetMinutes,
    new Set(requestedDates),
  );
  if (webhookItems.length === 0) return baseInteractions;

  const isPlaceholderName = (name?: string): boolean => {
    const trimmed = (name || '').trim();
    return (
      !trimmed ||
      trimmed === 'អតិថិជន Messenger' ||
      trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
      trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
      trimmed === 'អតិថិជនថ្មី'
    );
  };

  const byExternalId = new Map<string, SyncedInteractionItem>();
  const externalIdByActorId = new Map<string, string>();
  for (const item of baseInteractions) {
    byExternalId.set(item.externalId, item);
    if (item.interactionType === 'chat' && item.actorId) {
      const prevKey = externalIdByActorId.get(item.actorId);
      const prevItem = prevKey ? byExternalId.get(prevKey) : undefined;
      const itemIsCanonical = !item.externalId.startsWith('chat_psid_');
      const prevIsCanonical = prevItem ? !prevItem.externalId.startsWith('chat_psid_') : false;
      if (!prevItem || (itemIsCanonical && !prevIsCanonical)) {
        externalIdByActorId.set(item.actorId, item.externalId);
      }
    }
  }

  for (const wh of webhookItems) {
    if (wh.interactionType !== 'chat') continue;
    const matchedKey = byExternalId.has(wh.externalId)
      ? wh.externalId
      : wh.actorId
        ? externalIdByActorId.get(wh.actorId)
        : undefined;
    const existing = matchedKey ? byExternalId.get(matchedKey) : undefined;
    if (!existing || !matchedKey) {
      byExternalId.set(wh.externalId, wh);
      if (wh.actorId) {
        externalIdByActorId.set(wh.actorId, wh.externalId);
      }
      continue;
    }

    const resolvedActorName = !isPlaceholderName(existing.actorName)
      ? existing.actorName
      : !isPlaceholderName(wh.actorName)
        ? wh.actorName
        : 'អតិថិជន Messenger';

    const whTime = wh.repliedAt || wh.occurredAt;
    const exTime = existing.repliedAt || existing.occurredAt;
    if (whTime > exTime) {
      if (wh.latestSenderRole === 'customer') {
        byExternalId.set(matchedKey, {
          ...existing,
          actorName: resolvedActorName,
          message: wh.message || existing.message,
          occurredAt: wh.occurredAt,
          date: wh.date || existing.date,
          responderId: '',
          responderName: '',
          replyMessage: '',
          repliedAt: '',
          mediaType: wh.mediaType || existing.mediaType,
          mediaUrl: wh.mediaUrl || existing.mediaUrl,
          latestSenderRole: 'customer',
          latestSenderName: resolvedActorName,
        });
      } else {
        byExternalId.set(matchedKey, {
          ...existing,
          actorName: resolvedActorName,
          message: wh.message || existing.message,
          date: wh.date && wh.date > existing.date ? wh.date : existing.date,
          responderId: wh.responderId || existing.responderId,
          responderName: wh.responderName || existing.responderName,
          replyMessage: wh.replyMessage || existing.replyMessage,
          repliedAt: wh.repliedAt || existing.repliedAt,
          latestSenderRole: wh.latestSenderRole || existing.latestSenderRole,
          latestSenderName: wh.latestSenderName || existing.latestSenderName,
        });
      }
    } else if (existing.actorName !== resolvedActorName) {
      byExternalId.set(matchedKey, {
        ...existing,
        actorName: resolvedActorName,
      });
    }
  }
  return Array.from(byExternalId.values()).sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );
}

export function createApiApp() {
  const app = express();
  // Nginx / Vercel terminates TLS upstream and forwards X-Forwarded-Proto: https.
  app.set('trust proxy', 1);
  const jsonDefault = express.json({
    limit: '256kb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = buf;
    },
  });
  const jsonReply = express.json({ limit: '2mb' });
  const formUrlEncoded = express.urlencoded({ extended: false, limit: '64kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/facebook/reply') {
      jsonReply(req, res, next);
      return;
    }
    if (req.is('application/x-www-form-urlencoded')) {
      formUrlEncoded(req, res, next);
      return;
    }
    jsonDefault(req, res, next);
  });
  app.use(cookieParser());

  // 0. Health & server clock check (used by license evaluation to avoid client-clock skew)
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, serverTimeMs: Date.now() });
  });

  // Shared helper: authorize Page access via Facebook OAuth cookie OR verified Gmail user's encrypted page_tokens vault
  async function resolveAuthorizedPageSecret(
    req: Request,
    fbPageId: string,
  ): Promise<
    | {
        ok: true;
        pageSecret: { id: string; name: string; pageAccessToken: string };
        viaVault: boolean;
      }
    | { ok: false; status: number; error: string }
  > {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (session) {
      if (session.pages.size === 0) {
        try {
          const freshPages = await fetchManagedPages(session.accessToken);
          for (const p of freshPages) {
            session.pages.set(p.id, p);
          }
        } catch (err) {
          // If FB session hydration fails, fall through to vault check if Gmail JWT is present
          const supabaseUserFallback = await verifySupabaseAccessToken(req.headers.authorization);
          if (supabaseUserFallback?.emailVerified) {
            const stored = await getOwnerStoredPageToken(supabaseUserFallback.uid, fbPageId);
            if (stored) {
              return { ok: true, pageSecret: stored, viaVault: true };
            }
          }
          return {
            ok: false,
            status: 400,
            error:
              err instanceof Error
                ? err.message
                : 'មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិ Page Facebook បានទេ។',
          };
        }
      }
      const fromSession = session.pages.get(fbPageId);
      if (fromSession) {
        return {
          ok: true,
          pageSecret: {
            id: fromSession.id,
            name: fromSession.name,
            pageAccessToken: fromSession.pageAccessToken,
          },
          viaVault: false,
        };
      }
    }

    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (supabaseUser?.emailVerified) {
      const stored = await getOwnerStoredPageToken(supabaseUser.uid, fbPageId);
      if (stored) {
        return { ok: true, pageSecret: stored, viaVault: true };
      }
      return {
        ok: false,
        status: 403,
        error:
          'Page នេះមិនទាន់មាន Page Access Token រក្សាទុកក្នុងគណនី Gmail នេះទេ។ សូមភ្ជាប់ Facebook Page ម្ដងក្នុង «ការកំណត់» ដើម្បីអាចផ្ញើ Chat Bot ផ្ទាល់បាន។',
      };
    }

    if (session) {
      return {
        ok: false,
        status: 403,
        error: 'Page នេះមិនស្ថិតក្នុងគណនី Facebook ដែលបានភ្ជាប់ទេ។',
      };
    }

    return {
      ok: false,
      status: 401,
      error: 'សូមចូលគណនី Gmail ដែលបានភ្ជាប់ Page ឬភ្ជាប់គណនី Facebook ជាមុនសិន។',
    };
  }

  // 1. OAuth configuration, webhook readiness & connection status
  app.get('/api/auth/status', async (req, res) => {
    const { appId, appSecret } = getFacebookCredentials();
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    let vaultPageIds: string[] = [];
    let vaultTokenCount = 0;

    if (req.headers.authorization && isSupabaseAdminConfigured()) {
      const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
      if (supabaseUser?.emailVerified) {
        const tokenStatus = await getOwnerTokenStatus(supabaseUser.uid);
        vaultPageIds = tokenStatus.fbPageIds;
        vaultTokenCount = tokenStatus.tokenCount;
      }
    }

    const webhookSummary = session
      ? getWebhookSummaryForPages(session.pages.keys())
      : vaultPageIds.length > 0
        ? getWebhookSummaryForPages(vaultPageIds)
        : { activePages: 0, lastEventAt: null };
    res.json({
      configured: Boolean(appId && appSecret),
      connected: Boolean(session),
      vaultTokenCount,
      vaultPageIds,
      callbackUrl: getRedirectUri('/auth/callback', req),
      webhookUrl: getRedirectUri('/api/facebook/webhook', req),
      webhookVerifyToken: session ? getWebhookVerifyToken() : '',
      webhookActive: webhookSummary.activePages > 0,
      webhookActivePages: webhookSummary.activePages,
      lastWebhookEventAt: webhookSummary.lastEventAt,
      autoSyncCount: session ? session.autoSyncPageIds.size : 0,
    });
  });

  // 2. Mint Facebook authorization URL with CSRF state bound to browser cookie
  app.get('/api/auth/url', (req, res) => {
    const { appId, appSecret, configId, scopes } = getFacebookCredentials();
    if (!appId || !appSecret) {
      res.status(500).json({
        error:
          'FACEBOOK_APP_ID និង FACEBOOK_APP_SECRET មិនទាន់ត្រូវបានកំណត់នៅក្នុង Settings > Secrets នៅឡើយទេ។',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...getCookieOptions(req, '/auth/callback'),
      maxAge: 10 * 60 * 1000,
    });

    const rawAssetScope =
      typeof req.query['assetScope'] === 'string' ? req.query['assetScope'] : '';
    const includeBusiness =
      rawAssetScope === 'account'
        ? false
        : rawAssetScope === 'business' ||
          rawAssetScope === 'both' ||
          req.query['includeBusiness'] === '1' ||
          rawAssetScope === '';
    const scopeList = scopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (includeBusiness && !scopeList.includes('business_management')) {
      scopeList.push('business_management');
    }

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: getRedirectUri('/auth/callback', req),
      response_type: 'code',
      state,
    });

    if (configId) {
      params.set('config_id', configId);
      params.set('override_default_response_type', 'true');
    } else {
      params.set('auth_type', 'rerequest');
      params.set('scope', scopeList.join(','));
    }

    res.json({ url: `${FACEBOOK_AUTHORIZE_URL}?${params.toString()}` });
  });

  // 3. OAuth callback handler (register both with and without trailing slash)
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorCode =
      typeof req.query['error_code'] === 'string' ? req.query['error_code'] : undefined;
    const errorDesc =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : typeof req.query['error_message'] === 'string'
          ? req.query['error_message']
          : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, getCookieOptions(req, '/auth/callback'));

    if (error || errorCode || !code || !consumeOAuthState(state, stateNonce)) {
      const currentUrl = getRequestAppUrl(req);
      const currentHost = new URL(currentUrl).hostname;
      const friendlyError =
        errorCode === '1349048'
          ? `Domain (${currentHost}) ឬ Redirect URI (${currentUrl}/auth/callback) មិនទាន់បានបន្ថែមក្នុង Meta App ទេ។ សូមបន្ថែមក្នុង Meta for Developers → App Settings → Basic → App Domains និង Facebook Login → Settings → Valid OAuth Redirect URIs ហើយចុច Save Changes។`
          : errorDesc || error || (errorCode ? `Facebook OAuth error (${errorCode})` : 'Invalid OAuth state');

      res.status(400).type('html').send(renderOAuthCallbackHtml(false, friendlyError));
      return;
    }

    const { appId, appSecret } = getFacebookCredentials();
    if (!appId || !appSecret) {
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Facebook App credentials not configured'));
      return;
    }

    try {
      const tokenParams = new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: getRedirectUri('/auth/callback', req),
        code,
      });
      const tokenResp = await fetch(`${FACEBOOK_TOKEN_URL}?${tokenParams.toString()}`);
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: { message?: string };
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error?.message || 'Facebook token exchange failed');
      }

      const longLivedToken = await exchangeForLongLivedToken(
        tokenData.access_token,
        appId,
        appSecret,
      );
      // Skip preloading pages inside /auth/callback to avoid doubling Meta Graph API calls right after login.
      // /api/facebook/pages fetches and caches the asset list immediately once the popup closes.
      const encryptedSessionCookie = createEncryptedSession(longLivedToken, []);

      res.cookie(SESSION_COOKIE_NAME, encryptedSessionCookie, {
        ...getCookieOptions(req, '/'),
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Facebook OAuth callback error:', err);
      const rawMsg = err instanceof Error ? err.message : '';
      const safeMsg = rawMsg
        .replace(/access_token=[^&\s]+/gi, 'access_token=***')
        .replace(/client_secret=[^&\s]+/gi, 'client_secret=***')
        .replace(/EAA[A-Za-z0-9_-]{20,}/g, '***')
        .trim()
        .slice(0, 220);
      const isRateLimit = /\(#(?:4|17|32|613|80001|80002|80006)\)|rate limit|request limit/i.test(
        rawMsg,
      );
      const userMsg = isRateLimit
        ? 'Meta Graph API កំពុងជាប់ Limit បណ្ដោះអាសន្ន — សូមរង់ចាំ ២–៥ នាទី រួចសាកល្បងភ្ជាប់ម្ដងទៀត។'
        : safeMsg
          ? `មិនអាចភ្ជាប់គណនី Facebook បានទេ (${safeMsg})`
          : 'មិនអាចភ្ជាប់គណនី Facebook បានទេ។';
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, userMsg));
    }
  });

  // 4. Disconnect Facebook session (Origin CSRF checked)
  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSession(sidCookie);
    res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(req, '/'));
    res.json({ ok: true });
  });

  // 5. List Facebook Pages managed by the connected Facebook user (short 30s cache avoids Business Portfolio throttling)
  app.get('/api/facebook/pages', async (req, res) => {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'មិនទាន់បានភ្ជាប់គណនី Facebook ទេ។' });
      return;
    }

    const forceRefresh = req.query['refresh'] === '1';
    const tokenKey = crypto
      .createHash('sha256')
      .update(session.accessToken, 'utf8')
      .digest('hex')
      .slice(0, 24);
    const cachedAssets = managedAssetsCache.get(tokenKey);

    const ASSET_CACHE_TTL_MS = 5 * 60_000;
    const isCacheFresh =
      !forceRefresh && cachedAssets && Date.now() - cachedAssets.fetchedAtMs < ASSET_CACHE_TTL_MS;

    try {
      const assets = isCacheFresh
        ? cachedAssets.assets
        : await fetchManagedAssets(session.accessToken);

      if (!isCacheFresh) {
        if (managedAssetsCache.size > 200) {
          const firstKey = managedAssetsCache.keys().next().value;
          if (firstKey) managedAssetsCache.delete(firstKey);
        }
        managedAssetsCache.set(tokenKey, { fetchedAtMs: Date.now(), assets });
      }

      session.pages.clear();
      for (const p of assets.pages) {
        session.pages.set(p.id, p);
      }
      res.json({
        account: assets.account,
        businesses: assets.businesses,
        pages: assets.pages.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          link: p.link,
          assetSource: p.assetSource ?? 'account',
          businessId: p.businessId ?? '',
          businessName: p.businessName ?? '',
          inAccount: Boolean(p.inAccount),
          pictureUrl: p.pictureUrl ?? '',
        })),
      });
    } catch (err) {
      const rawMsg =
        err instanceof Error ? err.message : 'មិនអាចទាញបញ្ជី Page Facebook បានទេ។';
      const isRateLimit = isMetaRateLimitErrorMessage(rawMsg);

      // Serve last-known cached assets during transient Meta rate limits so the UI doesn't drop to 0 Pages
      if (isRateLimit && cachedAssets) {
        session.pages.clear();
        for (const p of cachedAssets.assets.pages) {
          session.pages.set(p.id, p);
        }
        res.json({
          account: cachedAssets.assets.account,
          businesses: cachedAssets.assets.businesses,
          pages: cachedAssets.assets.pages.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            link: p.link,
            assetSource: p.assetSource ?? 'account',
            businessId: p.businessId ?? '',
            businessName: p.businessName ?? '',
            inAccount: Boolean(p.inAccount),
            pictureUrl: p.pictureUrl ?? '',
          })),
          rateLimited: true,
        });
        return;
      }

      console.error('Failed to refresh managed Facebook pages:', err);
      const friendlyMsg = isRateLimit
        ? 'Meta Application Rate Limit (#4) បានពេញបណ្ដោះអាសន្ន — សូមបិទ Tab ចាស់ៗ ហើយរង់ចាំ ១០–៣០ នាទី (ឬមើលក្រាហ្វិកក្នុងទំព័រ Rate Limit) រួចចុច «សាកល្បងម្ដងទៀត»។'
        : rawMsg;
      res.status(isRateLimit ? 429 : 400).json({ error: friendlyMsg });
    }
  });

  // 5b. Meta Webhook Verification (GET) & Real-Time Event Receiver (POST)
  app.get('/api/facebook/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];

    if (mode === 'subscribe' && token === getWebhookVerifyToken() && typeof challenge === 'string') {
      res.status(200).type('text/plain').send(challenge);
      return;
    }
    res.sendStatus(403);
  });

  app.post('/api/facebook/webhook', async (req, res) => {
    const { appSecret } = getFacebookCredentials();
    let signatureVerified = false;
    if (appSecret) {
      const signature = req.headers['x-hub-signature-256'];
      const sigStr = Array.isArray(signature) ? signature[0] : signature;
      const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
      if (!verifyMetaWebhookSignature(rawBody, sigStr, appSecret)) {
        res.sendStatus(403);
        return;
      }
      signatureVerified = true;
    }

    try {
      const emitted = processMetaWebhookPayload(
        req.body,
        (fbPageId) => {
          // Only invalidate threadCache so opening a chat fetches fresh messages;
          // keep livePageSyncCache warm because mergeWebhookInteractions overlays webhook events immediately.
          invalidateThreadCacheForPage(fbPageId);
        },
        { skipBroadcast: true },
      );

      const isGenericName = (name?: string) => {
        const trimmed = (name || '').trim();
        return (
          !trimmed ||
          trimmed === 'អតិថិជន Messenger' ||
          trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
          trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
          trimmed === 'អតិថិជនថ្មី'
        );
      };

      // Step 1: Fill cached real customer names from server memory (0ms, 0 Meta API calls)
      for (const ev of emitted) {
        if (ev.interactionType !== 'chat' || !ev.actorId) continue;
        if (isGenericName(ev.actorName)) {
          const cachedName = getCachedCustomerName(ev.fbPageId, ev.actorId);
          if (cachedName && !isGenericName(cachedName)) {
            ev.actorName = cachedName;
            updateRecentWebhookActorName(ev.fbPageId, ev.actorId, cachedName);
          }
        }
      }

      // Step 2: Check Supabase for returning customers' real names BEFORE saving (0 Meta API calls)
      if (signatureVerified && isSupabaseAdminConfigured()) {
        const missingPairs = emitted
          .filter((ev) => ev.interactionType === 'chat' && ev.actorId && isGenericName(ev.actorName))
          .map((ev) => ({ fbPageId: ev.fbPageId, actorId: ev.actorId }));
        if (missingPairs.length > 0) {
          const dbNames = await lookupExistingCustomerNamesInSupabase(missingPairs);
          for (const ev of emitted) {
            if (!isGenericName(ev.actorName)) continue;
            const dbName = dbNames.get(`${ev.fbPageId}:${ev.actorId}`);
            if (dbName && !isGenericName(dbName)) {
              ev.actorName = dbName;
              updateRecentWebhookActorName(ev.fbPageId, ev.actorId, dbName);
            }
          }
        }
      }

      // Step 3: ONLY for brand-new customers still using a placeholder name, do 1 combined Meta call
      // (fields=name,first_name,last_name,profile_pic) BEFORE saving to Supabase so the very first
      // INSERT & Realtime event already carry the real name (skipped automatically when Meta usage >= 60%!)
      const profilePicByEventKey = new Map<string, string>();
      const newlyResolvedNames: Array<{ fbPageId: string; actorId: string; actorName: string }> = [];
      if (signatureVerified) {
        const newCustomers = emitted.filter(
          (ev) =>
            ev.interactionType === 'chat' &&
            !ev.isReply &&
            ev.actorId &&
            NUMERIC_ID_REGEX.test(ev.actorId) &&
            isGenericName(ev.actorName),
        );
        if (newCustomers.length > 0) {
          const pageTokenCache = new Map<string, string | null>();
          for (const ev of newCustomers.slice(0, 3)) {
            let pageAccessToken = pageTokenCache.get(ev.fbPageId);
            if (pageAccessToken === undefined) {
              const stored = await getStoredPageTokenForWebhook(ev.fbPageId);
              pageAccessToken = stored?.pageAccessToken ?? null;
              pageTokenCache.set(ev.fbPageId, pageAccessToken);
            }
            if (!pageAccessToken) continue;

            const summary = await fetchCustomerProfileSummary({
              fbPageId: ev.fbPageId,
              pageAccessToken,
              psid: ev.actorId,
            });
            if (summary.name && !isGenericName(summary.name)) {
              ev.actorName = summary.name;
              updateRecentWebhookActorName(ev.fbPageId, ev.actorId, summary.name);
              newlyResolvedNames.push({
                fbPageId: ev.fbPageId,
                actorId: ev.actorId,
                actorName: summary.name,
              });
            }
            if (summary.url) {
              profilePicByEventKey.set(webhookEventKey(ev), summary.url);
            }
            if (summary.rateLimited) break;
          }
        }
      }

      // Step 4: Persist into Supabase WITH the real customer name already attached
      let savedEventKeys = new Set<string>();
      let resolvedActorNamesByKey = new Map<string, string>();
      if (emitted.length > 0 && isSupabaseAdminConfigured()) {
        if (signatureVerified) {
          const persisted = await persistWebhookEventsToSupabase(emitted);
          savedEventKeys = persisted.savedEventKeys;
          resolvedActorNamesByKey = persisted.resolvedActorNamesByKey;
          // Ensure any legacy placeholder rows for the same customer are upgraded before returning 200
          if (newlyResolvedNames.length > 0) {
            await Promise.all(
              newlyResolvedNames.map((entry) =>
                updateCustomerActorNameInSupabase(entry.fbPageId, entry.actorId, entry.actorName),
              ),
            );
          }
        } else {
          console.warn(
            '[webhook] Skipping Supabase Admin write because FACEBOOK_APP_SECRET is not configured for signature verification.',
          );
        }
      }

      for (const ev of emitted) {
        const key = webhookEventKey(ev);
        const dbName = resolvedActorNamesByKey.get(key);
        if (dbName && !isGenericName(dbName) && isGenericName(ev.actorName)) {
          ev.actorName = dbName;
          updateRecentWebhookActorName(ev.fbPageId, ev.actorId, dbName);
        }
      }

      // Start Web Push dispatches in parallel so Vercel delivers them before returning 200
      const webPushPromises: Promise<unknown>[] = [];

      // Broadcast customer chat events immediately before Auto Comment / Auto Inbox delay waits
      const receivedAt = new Date().toISOString();
      for (const ev of emitted) {
        const key = webhookEventKey(ev);
        const profilePicUrl = profilePicByEventKey.get(key);
        broadcastPageUpdateToSse(ev.fbPageId, {
          reason: 'webhook_chat',
          event: ev,
          ...(profilePicUrl ? { profilePicUrl } : {}),
          savedToFirestore: savedEventKeys.has(key),
          receivedAt,
        });
      }
      if (emitted.length > 0 && signatureVerified && isSupabaseAdminConfigured()) {
        webPushPromises.push(dispatchWebPushForWebhookChat(emitted));
      }

      const feedComments = processMetaFeedComments(req.body);
      if (feedComments.length > 0) {
        // Persist & broadcast ALL incoming feed comments immediately (<1s, 0% Meta API rate limit)
        // even when no Auto Comment rule exists yet.
        let savedCommentKeys = new Set<string>();
        if (signatureVerified && isSupabaseAdminConfigured()) {
          const persistedComments = await persistFeedCommentsToSupabase(feedComments);
          savedCommentKeys = persistedComments.savedCommentKeys;
        }

        const commentReceivedAt = new Date().toISOString();
        for (const cmt of feedComments) {
          const externalId = `cmt_${cmt.commentId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
          const fallbackPermalink =
            cmt.postId && /^[0-9_]+$/.test(cmt.postId)
              ? `https://www.facebook.com/${cmt.postId}`
              : '';
          const commentEvent = {
            fbPageId: cmt.fbPageId,
            interactionType: 'comment' as const,
            externalId,
            actorId: cmt.commenterId,
            actorName: cmt.commenterName,
            message: cmt.message,
            occurredAt: cmt.occurredAt,
            isReply: false,
            permalinkUrl: cmt.permalinkUrl || fallbackPermalink,
          };
          const commentKey = webhookEventKey(commentEvent);
          broadcastPageUpdateToSse(cmt.fbPageId, {
            reason: 'webhook_comment',
            event: commentEvent,
            savedToFirestore: savedCommentKeys.has(commentKey),
            receivedAt: commentReceivedAt,
          });
        }
        if (signatureVerified && isSupabaseAdminConfigured()) {
          webPushPromises.push(dispatchWebPushForWebhookComments(feedComments));
        }

        if (isSupabaseAdminConfigured()) {
          if (signatureVerified) {
            const enqueued = await enqueueAutoCommentJobs(feedComments);
            if (enqueued.enqueuedCount > 0) {
              // Vercel freezes functions after returning 200; wait briefly for short delays (<= 4s) so Auto Reply fires immediately
              const waitSec =
                enqueued.minDelaySeconds !== null && enqueued.minDelaySeconds > 0
                  ? Math.min(enqueued.minDelaySeconds, 4)
                  : 0;
              if (waitSec > 0) {
                await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
              }
              await processDueCommentQueueJobs({
                limit: 5,
                ignoreSchedule: enqueued.minDelaySeconds !== null && enqueued.minDelaySeconds <= 4,
              });
            }
          } else {
            console.warn(
              '[webhook] Skipping Auto Comment enqueue because FACEBOOK_APP_SECRET is not configured for signature verification.',
            );
          }
        }
      }

      const inboxMessages = processMetaInboxMessages(req.body);
      if (inboxMessages.length > 0 && isSupabaseAdminConfigured()) {
        if (signatureVerified) {
          const enqueuedInbox = await enqueueInboxAutoReplyJobs(inboxMessages);
          if (enqueuedInbox.enqueuedCount > 0) {
            const waitSec =
              enqueuedInbox.minDelaySeconds !== null && enqueuedInbox.minDelaySeconds > 0
                ? Math.min(enqueuedInbox.minDelaySeconds, 4)
                : 0;
            if (waitSec > 0) {
              await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
            }
            await processDueInboxReplyQueueJobs({
              limit: 5,
              ignoreSchedule:
                enqueuedInbox.minDelaySeconds !== null && enqueuedInbox.minDelaySeconds <= 4,
            });
          }
        } else {
          console.warn(
            '[webhook] Skipping Inbox Auto-Reply enqueue because FACEBOOK_APP_SECRET is not configured for signature verification.',
          );
        }
      }
      if (webPushPromises.length > 0) {
        await Promise.race([
          Promise.allSettled(webPushPromises),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
    } catch (err) {
      console.error('Webhook processing error:', err);
    }

    res.status(200).send('EVENT_RECEIVED');
  });

  // 5c. Subscribe authorized Pages to Meta App Webhooks
  app.post('/api/facebook/webhook/subscribe', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
      return;
    }

    if (session.pages.size === 0) {
      try {
        const freshPages = await fetchManagedPages(session.accessToken);
        for (const p of freshPages) {
          session.pages.set(p.id, p);
        }
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិ Page Facebook បានទេ។',
        });
        return;
      }
    }

    const body = (req.body || {}) as { fbPageIds?: unknown };
    const requestedIds = Array.isArray(body.fbPageIds)
      ? body.fbPageIds.filter((id): id is string => typeof id === 'string' && NUMERIC_ID_REGEX.test(id))
      : Array.from(session.pages.keys());

    let subscribedCount = 0;
    let feedSubscribedCount = 0;
    const subscribedPages: Array<NonNullable<ReturnType<typeof session.pages.get>>> = [];
    const errors: Array<{ fbPageId: string; message: string }> = [];

    for (const fbPageId of requestedIds.slice(0, 50)) {
      const pageSecret = session.pages.get(fbPageId);
      if (!pageSecret) continue;
      const result = await subscribePageToAppWebhook(fbPageId, pageSecret.pageAccessToken);
      if (result.ok) {
        subscribedCount += 1;
        if (result.feedSubscribed) {
          feedSubscribedCount += 1;
        }
        subscribedPages.push(pageSecret);
      } else {
        errors.push({
          fbPageId,
          message: result.error || 'មិនអាចភ្ជាប់ Webhook ទៅ Page បានទេ។',
        });
      }
    }

    // Best-effort save encrypted page tokens if Supabase Bearer token is supplied
    let tokenSavedCount = 0;
    if (subscribedPages.length > 0 && isSupabaseAdminConfigured()) {
      const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
      if (supabaseUser && supabaseUser.emailVerified) {
        try {
          const saved = await saveEncryptedPageTokens(supabaseUser.uid, subscribedPages);
          tokenSavedCount = saved.savedCount;
        } catch (err) {
          console.warn(
            '[autoComment] Could not save encrypted page tokens on subscribe:',
            err instanceof Error ? err.message : 'Unknown error',
          );
        }
      }
    }

    res.json({
      subscribedCount,
      feedSubscribedCount,
      tokenSavedCount,
      failedCount: errors.length,
      errors,
    });
  });

  // 5d. Real-Time Server-Sent Events (SSE) stream for instant browser updates
  app.get('/api/facebook/stream', async (req, res) => {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const clientId = registerSseClient(res, () => new Set(session.pages.keys()));
    sendSseEvent(res, 'connected', {
      connectedAt: new Date().toISOString(),
      pageCount: session.pages.size,
      webhookSummary: getWebhookSummaryForPages(session.pages.keys()),
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        res.write(': keepalive\n\n');
      }
    }, 20_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregisterSseClient(clientId);
    });
  });

  // 6. Sync daily Chat & Comment metrics for authorized Facebook Pages
  app.post('/api/facebook/sync', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
      return;
    }

    const body = req.body as {
      fbPageIds?: unknown;
      dates?: unknown;
      tzOffsetMinutes?: unknown;
      registerAutoSync?: unknown;
      liveMode?: unknown;
    };

    if (!Array.isArray(body.fbPageIds) || !Array.isArray(body.dates)) {
      res.status(400).json({ error: 'ទម្រង់ទិន្នន័យស្នើសុំមិនត្រឹមត្រូវ។' });
      return;
    }

    const liveMode = body.liveMode === true;
    const rawTz = typeof body.tzOffsetMinutes === 'number' ? body.tzOffsetMinutes : -420;
    const tzOffsetMinutes = Math.max(-840, Math.min(840, Math.round(rawTz)));
    session.tzOffsetMinutes = tzOffsetMinutes;

    const requestedPageIds = body.fbPageIds
      .filter((id): id is string => typeof id === 'string' && NUMERIC_ID_REGEX.test(id))
      .slice(0, 50);

    const requestedDates = body.dates
      .filter((d): d is string => typeof d === 'string' && DATE_REGEX.test(d))
      .slice(0, 31);

    if (requestedPageIds.length === 0 || requestedDates.length === 0) {
      res.status(400).json({ error: 'សូមជ្រើសរើស Page និងកាលបរិច្ឆេទត្រឹមត្រូវ។' });
      return;
    }

    // Populate managed pages on stateless/cold-start invocations
    if (session.pages.size === 0) {
      try {
        const freshPages = await fetchManagedPages(session.accessToken);
        for (const p of freshPages) {
          session.pages.set(p.id, p);
        }
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិ Page Facebook បានទេ។',
        });
        return;
      }
    }

    if (body.registerAutoSync === true) {
      session.autoSyncPageIds.clear();
      for (const id of requestedPageIds) {
        if (session.pages.has(id)) {
          session.autoSyncPageIds.add(id);
        }
      }
    }

    const results: DailyPageMetricResult[] = [];
    const interactions: SyncedInteractionItem[] = [];
    const errors: Array<{ fbPageId: string; message: string }> = [];
    const syncedAt = new Date().toISOString();
    const sortedDatesKey = [...requestedDates].sort().join(',');
    let anyRateLimited = false;
    let allCached = liveMode;
    let maxUsagePct = 0;
    let maxRetryAfterMs = 0;
    let anyWebhookActive = false;

    if (livePageSyncCache.size > 500) {
      const oldestKey = livePageSyncCache.keys().next().value;
      if (oldestKey) livePageSyncCache.delete(oldestKey);
    }

    // Initial/manual sync runs 1 page at a time to avoid Meta rate-limit spikes; normal Live Auto-Sync uses 3 concurrent pages
    const CONCURRENCY = liveMode ? 3 : 1;
    for (let i = 0; i < requestedPageIds.length; i += CONCURRENCY) {
      const batchIds = requestedPageIds.slice(i, i + CONCURRENCY);
      await Promise.all(
        batchIds.map(async (fbPageId) => {
          const pageSecret = session.pages.get(fbPageId);
          if (!pageSecret) {
            errors.push({
              fbPageId,
              message: 'Page នេះមិនស្ថិតក្នុងគណនី Facebook ដែលបានភ្ជាប់ទេ។',
            });
            return;
          }

          if (isWebhookActiveForPage(fbPageId)) {
            anyWebhookActive = true;
          }

          const cacheKey = `${fbPageId}:${tzOffsetMinutes}:${sortedDatesKey}`;
          const cached = livePageSyncCache.get(cacheKey);
          const pageBackoff = pageBackoffUntilMap.get(fbPageId);
          const nowMs = Date.now();

          if (pageBackoff) {
            maxUsagePct = Math.max(maxUsagePct, pageBackoff.usagePct);
          }

          // Circuit breaker: respect Meta Business Portfolio / Page cooldown window
          const activeBackoffUntil = Math.max(
            cached?.backoffUntilMs ?? 0,
            pageBackoff?.untilMs ?? 0,
          );
          if (nowMs < activeBackoffUntil) {
            anyRateLimited = true;
            maxRetryAfterMs = Math.max(maxRetryAfterMs, activeBackoffUntil - nowMs);
            if (cached) {
              for (const m of cached.metrics) results.push(m);
              for (const item of mergeWebhookInteractions(
                fbPageId,
                cached.interactions,
                requestedDates,
                tzOffsetMinutes,
              )) {
                interactions.push(item);
              }
            } else {
              for (const item of mergeWebhookInteractions(
                fbPageId,
                [],
                requestedDates,
                tzOffsetMinutes,
              )) {
                interactions.push(item);
              }
              if (!liveMode) {
                errors.push({
                  fbPageId,
                  message: `Meta កំពុងកម្រិត Rate Limit បណ្ដោះអាសន្ន — សូមរង់ចាំ ${Math.ceil((activeBackoffUntil - nowMs) / 1000)} វិនាទីទៀត។`,
                });
              }
            }
            return;
          }

          if (liveMode && cached) {
            const effectiveIntervalMs = isWebhookActiveForPage(fbPageId)
              ? Math.max(cached.minIntervalMs, 60_000)
              : cached.minIntervalMs;
            maxUsagePct = Math.max(maxUsagePct, cached.usagePct);
            if (nowMs - cached.fetchedAtMs < effectiveIntervalMs) {
              for (const m of cached.metrics) results.push(m);
              for (const item of mergeWebhookInteractions(
                fbPageId,
                cached.interactions,
                requestedDates,
                tzOffsetMinutes,
              )) {
                interactions.push(item);
              }
              return;
            }
          }

          allCached = false;

          try {
            const inFlightKey = `${cacheKey}:${liveMode ? 'live' : 'full'}`;
            let syncPromise = inFlightPageSyncs.get(inFlightKey);
            if (!syncPromise) {
              syncPromise = (async () => {
                const outcome = await fetchDailyPageMetrics(
                  fbPageId,
                  pageSecret.pageAccessToken,
                  requestedDates,
                  tzOffsetMinutes,
                  { liveMode, pageName: pageSecret.name },
                );
                return {
                  ...outcome,
                  syncedAt: new Date().toISOString(),
                };
              })();
              inFlightPageSyncs.set(inFlightKey, syncPromise);
              syncPromise.finally(() => {
                inFlightPageSyncs.delete(inFlightKey);
              });
            }

            const {
              metrics: pageMetrics,
              interactions: pageInteractions,
              usagePct,
              rateLimited: pageRateLimited,
              retryAfterMs,
              syncedAt: entrySyncedAt,
            } = await syncPromise;

            maxUsagePct = Math.max(maxUsagePct, usagePct);

            if (pageRateLimited || retryAfterMs > 0) {
              anyRateLimited = true;
              const backoffMs = Math.max(60_000, retryAfterMs);
              const backoffUntilMs = Date.now() + backoffMs;
              maxRetryAfterMs = Math.max(maxRetryAfterMs, backoffMs);
              pageBackoffUntilMap.set(fbPageId, { untilMs: backoffUntilMs, usagePct });
              livePageSyncCache.set(cacheKey, {
                fetchedAtMs: Date.now(),
                minIntervalMs: 45_000,
                backoffUntilMs,
                usagePct,
                metrics: pageMetrics,
                interactions: pageInteractions,
                syncedAt: entrySyncedAt,
              });
            } else {
              const minIntervalMs = computeAdaptiveLiveIntervalMs(
                usagePct,
                requestedPageIds.length,
                isWebhookActiveForPage(fbPageId),
              );
              pageBackoffUntilMap.delete(fbPageId);
              livePageSyncCache.set(cacheKey, {
                fetchedAtMs: Date.now(),
                minIntervalMs,
                backoffUntilMs: 0,
                usagePct,
                metrics: pageMetrics,
                interactions: pageInteractions,
                syncedAt: entrySyncedAt,
              });
            }

            for (const m of pageMetrics) {
              results.push(m);
              session.cachedMetrics.set(`${fbPageId}_${m.date}`, {
                ...m,
                syncedAt: entrySyncedAt,
              });
            }
            for (const item of mergeWebhookInteractions(
              fbPageId,
              pageInteractions,
              requestedDates,
              tzOffsetMinutes,
            )) {
              interactions.push(item);
            }
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : 'បរាជ័យក្នុងការទាញទិន្នន័យពី Facebook';
            if (isMetaRateLimitErrorMessage(errMsg)) {
              anyRateLimited = true;
              const backoffMs = 90_000;
              const backoffUntilMs = Date.now() + backoffMs;
              maxUsagePct = Math.max(maxUsagePct, 95);
              maxRetryAfterMs = Math.max(maxRetryAfterMs, backoffMs);
              pageBackoffUntilMap.set(fbPageId, { untilMs: backoffUntilMs, usagePct: 95 });
              livePageSyncCache.set(cacheKey, {
                fetchedAtMs: cached?.fetchedAtMs ?? Date.now(),
                minIntervalMs: 45_000,
                backoffUntilMs,
                usagePct: 95,
                metrics: cached?.metrics ?? [],
                interactions: cached?.interactions ?? [],
                syncedAt: cached?.syncedAt ?? syncedAt,
              });
              if (cached) {
                for (const m of cached.metrics) results.push(m);
                for (const item of mergeWebhookInteractions(
                  fbPageId,
                  cached.interactions,
                  requestedDates,
                  tzOffsetMinutes,
                )) {
                  interactions.push(item);
                }
                return;
              }
            }
            if (!liveMode || !isMetaRateLimitErrorMessage(errMsg)) {
              errors.push({
                fbPageId,
                message: errMsg,
              });
            }
          }
        }),
      );
    }

    const recommendedIntervalMs = anyRateLimited
      ? Math.max(30_000, maxRetryAfterMs)
      : computeAdaptiveLiveIntervalMs(maxUsagePct, requestedPageIds.length, anyWebhookActive);

    const sessionPageIds = new Set(session.pages.keys());
    const rawSnapshot = getMetaRateLimitSnapshot(
      sessionPageIds.size > 0 ? sessionPageIds : undefined,
    );
    const rateLimitSnapshot =
      sessionPageIds.size > 0
        ? rawSnapshot
        : { ...rawSnapshot, pageUsages: [], businessUseCases: [] };

    res.json({
      results,
      interactions,
      errors,
      syncedAt,
      cached: allCached,
      rateLimited: anyRateLimited,
      usagePct: maxUsagePct,
      retryAfterSec: maxRetryAfterMs > 0 ? Math.ceil(maxRetryAfterMs / 1000) : 0,
      recommendedIntervalMs,
      webhookActive: anyWebhookActive,
      rateLimitSnapshot,
    });
  });

  // 6b. Real Meta Application Rate Limit telemetry snapshot (optional ?probe=1 sends 1 lightweight /me check)
  app.get('/api/facebook/rate-limit', async (req, res) => {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
      return;
    }

    const shouldProbe = req.query['probe'] === '1' || req.query['probe'] === 'true';
    const sessionPageIds = new Set(session.pages.keys());
    const filterSet = sessionPageIds.size > 0 ? sessionPageIds : undefined;

    try {
      const rawSnapshot = shouldProbe
        ? await probeMetaAppRateLimit(session.accessToken, filterSet)
        : getMetaRateLimitSnapshot(filterSet);
      const snapshot =
        sessionPageIds.size > 0
          ? rawSnapshot
          : { ...rawSnapshot, pageUsages: [], businessUseCases: [] };
      res.json(snapshot);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'មិនអាចពិនិត្យ Application Rate Limit ពី Meta បានទេ។';
      res.status(502).json({ error: message });
    }
  });

  // 7. Fetch full conversation/comment thread including image, video, audio/voice attachments
  app.get('/api/facebook/thread', async (req, res) => {
    const fbPageId =
      typeof req.query['fbPageId'] === 'string' ? req.query['fbPageId'].trim() : '';
    const interactionType = req.query['interactionType'] === 'chat' ? 'chat' : null;
    const externalId =
      typeof req.query['externalId'] === 'string' ? req.query['externalId'].trim() : '';
    const actorId =
      typeof req.query['actorId'] === 'string' ? req.query['actorId'].trim() : '';

    if (
      !NUMERIC_ID_REGEX.test(fbPageId) ||
      !interactionType ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(externalId)
    ) {
      res.status(400).json({ error: 'កម្មវិធីនេះគាំទ្រតែ Messenger Chat ប៉ុណ្ណោះ។' });
      return;
    }

    const authResult = await resolveAuthorizedPageSecret(req, fbPageId);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const { pageSecret } = authResult;

    const threadKey = `${fbPageId}:${interactionType}:${externalId}`;
    const existingThreadCache = threadCache.get(threadKey);
    const nowMs = Date.now();
    const currentAppUsagePct = getMetaRateLimitSnapshot().appUsage.maxPct;
    const threadCacheTtlMs = currentAppUsagePct >= 50 ? 45_000 : 25_000;

    if (existingThreadCache) {
      if (
        nowMs < existingThreadCache.backoffUntilMs ||
        nowMs - existingThreadCache.fetchedAtMs < threadCacheTtlMs
      ) {
        res.json(existingThreadCache.detail);
        return;
      }
    }

    try {
      let threadPromise = inFlightThreadRequests.get(threadKey);
      if (!threadPromise) {
        threadPromise = fetchInteractionThread({
          fbPageId,
          pageName: pageSecret.name,
          pageAccessToken: pageSecret.pageAccessToken,
          interactionType,
          externalId,
          actorId,
        });
        inFlightThreadRequests.set(threadKey, threadPromise);
        threadPromise.finally(() => {
          inFlightThreadRequests.delete(threadKey);
        });
      }
      const detail = await threadPromise;
      if (threadCache.size > 300) {
        const firstKey = threadCache.keys().next().value;
        if (firstKey) threadCache.delete(firstKey);
      }
      threadCache.set(threadKey, {
        fetchedAtMs: Date.now(),
        backoffUntilMs: 0,
        detail,
      });
      res.json(detail);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? err.message
          : 'មិនអាចទាញខ្លឹមសារសន្ទនាលម្អិតពី Facebook បានទេ។';
      if (isMetaRateLimitErrorMessage(errMsg) && existingThreadCache) {
        threadCache.set(threadKey, {
          ...existingThreadCache,
          backoffUntilMs: Date.now() + 90_000,
        });
        res.json(existingThreadCache.detail);
        return;
      }
      res.status(400).json({ error: errMsg });
    }
  });

  // 7b. Stream Meta CDN voice/audio media with Content-Length so the client can download 0%-100% before playback
  app.get('/api/facebook/media-proxy', async (req, res) => {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
      if (!supabaseUser?.emailVerified) {
        res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ឬចូលគណនី Gmail ជាមុនសិន។' });
        return;
      }
    }

    const rawUrl = typeof req.query['url'] === 'string' ? req.query['url'].trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'តំណសំឡេងមិនត្រឹមត្រូវទេ។' });
      return;
    }

    const isAllowedMetaHost = (hostname: string) =>
      /^(?:[a-z0-9-]+\.)*(?:fbcdn\.net|fbsbx\.com|facebook\.com)$/i.test(hostname);

    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      !isAllowedMetaHost(parsed.hostname)
    ) {
      res.status(400).json({ error: 'មិនអនុញ្ញាតឱ្យទាញពីតំណនេះទេ។' });
      return;
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 45000);
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const upstream = await fetch(parsed.toString(), {
        signal: abortController.signal,
        redirect: 'follow',
      });

      if (upstream.url) {
        try {
          const finalUrl = new URL(upstream.url);
          if (finalUrl.protocol !== 'https:' || !isAllowedMetaHost(finalUrl.hostname)) {
            res.status(403).json({ error: 'តំណបញ្ជូនបន្តមិនត្រូវបានអនុញ្ញាតទេ។' });
            return;
          }
        } catch {
          res.status(400).json({ error: 'តំណបញ្ជូនបន្តមិនត្រឹមត្រូវទេ។' });
          return;
        }
      }

      if (!upstream.ok || !upstream.body) {
        res.status(upstream.status || 502).json({
          error: 'មិនអាចទាញឯកសារសំឡេងពី Facebook បានទេ។',
        });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mp4';
      const contentLength = upstream.headers.get('content-length');
      res.setHeader('Content-Type', contentType);
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      res.setHeader('Cache-Control', 'private, max-age=3600');

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            res.write(Buffer.from(value));
          }
        }
        res.end();
      } finally {
        reader.releaseLock();
      }
    } catch (err) {
      if (!res.headersSent) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'មិនអាចទាញឯកសារសំឡេងបានទេ។',
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
    }
  });

  // 8. Reply directly to a Messenger conversation or Comment from the Web App
  app.post('/api/facebook/reply', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const body = req.body as {
      fbPageId?: unknown;
      interactionType?: unknown;
      externalId?: unknown;
      recipientId?: unknown;
      message?: unknown;
      attachments?: unknown;
    };

    const fbPageId = typeof body.fbPageId === 'string' ? body.fbPageId.trim() : '';
    const interactionType = body.interactionType === 'chat' ? 'chat' : null;
    const externalId = typeof body.externalId === 'string' ? body.externalId.trim() : '';
    const recipientId = typeof body.recipientId === 'string' ? body.recipientId.trim() : '';
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 3) : [];
    const attachments: ReplyAttachmentInput[] = [];
    for (const raw of rawAttachments) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as { type?: unknown; dataUrl?: unknown; url?: unknown; name?: unknown };
      if (item.type !== 'image' && item.type !== 'audio' && item.type !== 'video') continue;
      attachments.push({
        type: item.type,
        dataUrl: typeof item.dataUrl === 'string' ? item.dataUrl : undefined,
        url: typeof item.url === 'string' ? item.url : undefined,
        name: typeof item.name === 'string' ? item.name.slice(0, 120) : undefined,
      });
    }

    if (
      !NUMERIC_ID_REGEX.test(fbPageId) ||
      !interactionType ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(externalId) ||
      (!message && attachments.length === 0) ||
      message.length > 2000
    ) {
      res.status(400).json({ error: 'សូមពិនិត្យទិន្នន័យ និងសារឆ្លើយតបម្ដងទៀត។' });
      return;
    }

    const authResult = await resolveAuthorizedPageSecret(req, fbPageId);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const { pageSecret } = authResult;

    try {
      const reply = await sendInteractionReply({
        fbPageId,
        pageName: pageSecret.name,
        pageAccessToken: pageSecret.pageAccessToken,
        interactionType,
        externalId,
        recipientId,
        message,
        attachments,
      });
      // Only invalidate this specific thread cache (not the entire Page's sync cache) to save Meta API quota
      threadCache.delete(`${fbPageId}:${interactionType}:${externalId}`);
      if (recipientId && NUMERIC_ID_REGEX.test(recipientId)) {
        threadCache.delete(`${fbPageId}:${interactionType}:chat_psid_${recipientId}`);
      }
      broadcastPageUpdateToSse(fbPageId, {
        reason: 'manual_reply',
        receivedAt: new Date().toISOString(),
      });
      res.json(reply);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'មិនអាចផ្ញើសារឆ្លើយតបទៅ Facebook បានទេ។',
      });
    }
  });

  // 8b. Show Messenger typing indicator ("...") while Bot waits between steps
  app.post('/api/facebook/sender-action', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const body = req.body as {
      fbPageId?: unknown;
      recipientId?: unknown;
      action?: unknown;
    };
    const fbPageId = typeof body.fbPageId === 'string' ? body.fbPageId.trim() : '';
    const recipientId = typeof body.recipientId === 'string' ? body.recipientId.trim() : '';
    const action =
      body.action === 'typing_on'
        ? 'typing_on'
        : body.action === 'typing_off'
          ? 'typing_off'
          : null;

    if (!NUMERIC_ID_REGEX.test(fbPageId) || !NUMERIC_ID_REGEX.test(recipientId) || !action) {
      res.status(400).json({ error: 'Invalid sender action payload' });
      return;
    }

    const authResult = await resolveAuthorizedPageSecret(req, fbPageId);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }
    const { pageSecret } = authResult;

    try {
      const result = await sendMessengerSenderAction({
        fbPageId,
        pageAccessToken: pageSecret.pageAccessToken,
        recipientId,
        action,
      });
      res.json(result);
    } catch {
      res.json({ ok: false });
    }
  });

  // 8c. Cached batch lookup for Messenger customer profile pictures (rate-limit-safe)
  app.post('/api/facebook/customer-profiles', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const body = req.body as {
      fbPageId?: unknown;
      psids?: unknown;
      forceRefresh?: unknown;
    };
    const fbPageId = typeof body.fbPageId === 'string' ? body.fbPageId.trim() : '';
    const rawPsids = Array.isArray(body.psids) ? body.psids : [];
    const psids = rawPsids
      .filter((x): x is string => typeof x === 'string')
      .map((x) => x.trim())
      .filter((x) => NUMERIC_ID_REGEX.test(x))
      .slice(0, 20);
    const forceRefresh = Boolean(body.forceRefresh);

    if (!NUMERIC_ID_REGEX.test(fbPageId) || psids.length === 0) {
      res.json({ profiles: {}, cachedCount: 0, fetchedCount: 0, rateLimited: false });
      return;
    }

    const authResult = await resolveAuthorizedPageSecret(req, fbPageId);
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.error });
      return;
    }

    const result = await fetchCustomerProfilePicsBatch({
      fbPageId,
      pageAccessToken: authResult.pageSecret.pageAccessToken,
      psids,
      forceRefresh,
    });
    res.json(result);
  });

  // 9. Cloudinary direct signed upload status & signature routes
  app.get('/api/cloudinary/status', (_req, res) => {
    res.json({ configured: isCloudinaryConfigured() });
  });

  app.post('/api/cloudinary/sign', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }

    const config = getCloudinaryConfig();
    if (!config) {
      res.status(503).json({
        error:
          'Cloudinary មិនទាន់ត្រូវបានកំណត់នៅលើ Server ទេ។ សូមបន្ថែម CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY និង CLOUDINARY_API_SECRET ក្នុង Secrets / Vercel Environment Variables។',
      });
      return;
    }

    // Require either a verified Supabase Auth Bearer token or an active Facebook OAuth session
    const fbSession = getSession(req.cookies?.[SESSION_COOKIE_NAME] as string | undefined);
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);

    const isSupabaseAuthorized = Boolean(supabaseUser && supabaseUser.emailVerified);
    if (!isSupabaseAuthorized && !fbSession) {
      res.status(401).json({
        error: 'សូមចូលគណនី (Google Login) ឬភ្ជាប់ Facebook ជាមុនសិន ដើម្បី Upload ឯកសារ។',
      });
      return;
    }

    const rawKind = (req.body as { kind?: unknown } | undefined)?.kind;
    const kind: CloudinaryUploadKind | null =
      rawKind === 'image' || rawKind === 'audio' || rawKind === 'video' ? rawKind : null;
    if (!kind) {
      res.status(400).json({ error: 'ប្រភេទឯកសារមិនត្រឹមត្រូវទេ (image, audio, ឬ video)។' });
      return;
    }

    const ownerKey = supabaseUser?.uid || fbSession?.sid || 'shared';
    const signed = createSignedCloudinaryUpload({
      config,
      kind,
      ownerKey,
    });
    res.json(signed);
  });

  // 10. Meta App Review — Official Data Deletion Request Callback & Status Lookup
  const DATA_DELETION_CODE_REGEX = /^ppdel_[a-f0-9]{16,40}$/;

  function decodeBase64Url(input: string): Buffer {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    return Buffer.from(`${normalized}${'='.repeat(padLen)}`, 'base64');
  }

  function parseAndVerifyMetaSignedRequest(
    signedRequest: string,
    appSecret: string,
  ): { user_id?: string; algorithm?: string } | null {
    const parts = signedRequest.split('.');
    if (parts.length !== 2) return null;
    const [encodedSig, encodedPayload] = parts;
    if (!encodedSig || !encodedPayload) return null;

    let sigBuf: Buffer;
    let payloadBuf: Buffer;
    try {
      sigBuf = decodeBase64Url(encodedSig);
      payloadBuf = decodeBase64Url(encodedPayload);
    } catch {
      return null;
    }

    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(encodedPayload)
      .digest();

    if (sigBuf.length !== expectedSig.length || !crypto.timingSafeEqual(sigBuf, expectedSig)) {
      return null;
    }

    try {
      const parsed = JSON.parse(payloadBuf.toString('utf8')) as {
        user_id?: unknown;
        algorithm?: unknown;
      };
      if (String(parsed.algorithm || '').toUpperCase() !== 'HMAC-SHA256') {
        return null;
      }
      const userId =
        typeof parsed.user_id === 'string' && NUMERIC_ID_REGEX.test(parsed.user_id)
          ? parsed.user_id
          : '';
      return {
        algorithm: 'HMAC-SHA256',
        user_id: userId,
      };
    } catch {
      return null;
    }
  }

  app.post('/api/facebook/data-deletion', async (req, res) => {
    const { appSecret } = getFacebookCredentials();
    if (!appSecret) {
      res.status(503).json({ error: 'FACEBOOK_APP_SECRET is not configured on the server.' });
      return;
    }

    const bodyObj = (req.body || {}) as { signed_request?: unknown };
    const signedRequest =
      typeof bodyObj.signed_request === 'string' ? bodyObj.signed_request.trim() : '';
    if (!signedRequest) {
      res.status(400).json({ error: 'Missing signed_request parameter.' });
      return;
    }

    const verified = parseAndVerifyMetaSignedRequest(signedRequest, appSecret);
    if (!verified || !verified.user_id) {
      res.status(403).json({ error: 'Invalid Meta signed_request signature.' });
      return;
    }

    const confirmationCode = `ppdel_${crypto.randomBytes(12).toString('hex')}`;
    await deleteFacebookUserDataAndRecordRequest(confirmationCode, verified.user_id);

    const statusUrl = `${getRequestAppUrl(req)}/data-deletion?code=${confirmationCode}`;
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      url: statusUrl,
      confirmation_code: confirmationCode,
    });
  });

  app.post('/api/facebook/deauthorize', (req, res) => {
    const { appSecret } = getFacebookCredentials();
    if (!appSecret) {
      res.status(503).json({ error: 'FACEBOOK_APP_SECRET is not configured on the server.' });
      return;
    }

    const bodyObj = (req.body || {}) as { signed_request?: unknown };
    const signedRequest =
      typeof bodyObj.signed_request === 'string' ? bodyObj.signed_request.trim() : '';
    if (!signedRequest) {
      res.status(400).json({ error: 'Missing signed_request parameter.' });
      return;
    }

    const verified = parseAndVerifyMetaSignedRequest(signedRequest, appSecret);
    if (!verified || !verified.user_id) {
      res.status(403).json({ error: 'Invalid Meta signed_request signature.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true });
  });

  app.get('/api/facebook/data-deletion/status', async (req, res) => {
    const rawCode = typeof req.query['code'] === 'string' ? req.query['code'].trim() : '';
    if (!DATA_DELETION_CODE_REGEX.test(rawCode)) {
      res.status(400).json({ error: 'Invalid confirmation code format.' });
      return;
    }

    const record = await getDataDeletionRequestStatus(rawCode);
    if (!record) {
      res.status(404).json({ error: 'Confirmation code not found.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      confirmationCode: record.confirmationCode,
      status: record.status,
      deletedInteractions: record.deletedInteractions,
      deletedAlerts: record.deletedAlerts,
      requestedAt: record.requestedAt,
      completedAt: record.completedAt,
    });
  });

  // 11. Auto Comment Engine APIs (encrypted page tokens + queue processing + optional cron)
  app.get('/api/auto-comment/token-status', async (req, res) => {
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const status = await getOwnerTokenStatus(supabaseUser.uid);
    res.json(status);
  });

  app.post('/api/auto-comment/sync-tokens', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    if (!session) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
      return;
    }
    if (!isSupabaseAdminConfigured()) {
      res.status(503).json({
        error: 'មិនទាន់បានកំណត់ SUPABASE_SERVICE_ROLE_KEY នៅលើ Server ទេ។',
      });
      return;
    }

    if (session.pages.size === 0) {
      try {
        const freshPages = await fetchManagedPages(session.accessToken);
        for (const p of freshPages) {
          session.pages.set(p.id, p);
        }
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'មិនអាចទាញបញ្ជី Page Facebook បានទេ។',
        });
        return;
      }
    }

    const body = (req.body || {}) as { fbPageIds?: unknown };
    const requestedIds = Array.isArray(body.fbPageIds)
      ? body.fbPageIds.filter(
          (id): id is string => typeof id === 'string' && NUMERIC_ID_REGEX.test(id),
        )
      : Array.from(session.pages.keys());

    const targetPages = requestedIds
      .slice(0, 50)
      .map((id) => session.pages.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    let subscribedCount = 0;
    let feedSubscribedCount = 0;
    const errors: Array<{ fbPageId: string; message: string }> = [];

    for (const pageSecret of targetPages) {
      const subRes = await subscribePageToAppWebhook(pageSecret.id, pageSecret.pageAccessToken);
      if (subRes.ok) {
        subscribedCount += 1;
        if (subRes.feedSubscribed) feedSubscribedCount += 1;
      } else {
        errors.push({
          fbPageId: pageSecret.id,
          message: subRes.error || 'មិនអាចភ្ជាប់ Webhook ទៅ Page បានទេ។',
        });
      }
    }

    try {
      const saved = await saveEncryptedPageTokens(supabaseUser.uid, targetPages);
      res.json({
        subscribedCount,
        feedSubscribedCount,
        savedCount: saved.savedCount,
        matchedCount: saved.matchedCount,
        skippedCount: saved.skippedCount,
        failedCount: errors.length,
        errors,
      });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'មិនអាចរក្សាទុក Page Token ដែលអ៊ិនគ្រីបបានទេ។',
      });
    }
  });

  app.post('/api/auto-comment/process-queue', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const body = (req.body || {}) as { ignoreSchedule?: unknown };
    const result = await processDueCommentQueueJobs({
      ownerId: supabaseUser.uid,
      limit: 12,
      ignoreSchedule: body.ignoreSchedule !== false,
    });
    res.json(result);
  });

  app.get('/api/auto-comment/diagnostics', async (req, res) => {
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const checkMeta = req.query['checkMeta'] === '1' || req.query['checkMeta'] === 'true';
    res.setHeader('Cache-Control', 'no-store');
    const diagnostics = await getAutoCommentDiagnostics(supabaseUser.uid, { checkMeta });
    res.json(diagnostics);
  });

  app.post('/api/auto-comment/scan-comments', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    try {
      const body = (req.body || {}) as { limitPosts?: unknown; maxAgeHours?: unknown };
      const limitPosts = typeof body.limitPosts === 'number' ? body.limitPosts : 5;
      const maxAgeHours = typeof body.maxAgeHours === 'number' ? body.maxAgeHours : 48;
      const result = await scanAndProcessRecentComments({
        ownerId: supabaseUser.uid,
        limitPosts,
        maxAgeHours,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'មិនអាចស្កេន Comment ថ្មីៗពី Facebook Page បានទេ។',
      });
    }
  });

  app.post('/api/auto-comment/retry', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const queueId =
      typeof (req.body as { queueId?: unknown } | undefined)?.queueId === 'string'
        ? ((req.body as { queueId: string }).queueId).trim()
        : '';
    if (!queueId) {
      res.status(400).json({ error: 'Missing queueId' });
      return;
    }
    const result = await retryFailedQueueJob(supabaseUser.uid, queueId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/auto-comment/cron', async (req, res) => {
    const cronSecret = (process.env['CRON_SECRET'] || '').trim();
    if (!cronSecret) {
      res.status(503).json({ error: 'CRON_SECRET is not configured on the server.' });
      return;
    }
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const providedBuf = Buffer.from(authHeader.slice('Bearer '.length).trim(), 'utf8');
    const expectedBuf = Buffer.from(cronSecret, 'utf8');
    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const [commentQueueResult, inboxQueueResult] = await Promise.all([
      processDueCommentQueueJobs({ limit: 15 }),
      processDueInboxReplyQueueJobs({ limit: 10 }),
    ]);
    res.json({
      ...commentQueueResult,
      inbox: inboxQueueResult,
    });
  });

  // 12. Inbox Auto-Reply Chat Bot APIs (reuses existing encrypted page_tokens & cron)
  app.post('/api/inbox-auto-reply/process-queue', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const body = (req.body || {}) as { ignoreSchedule?: unknown };
    const result = await processDueInboxReplyQueueJobs({
      ownerId: supabaseUser.uid,
      limit: 10,
      ignoreSchedule: body.ignoreSchedule !== false,
    });
    res.json(result);
  });

  app.post('/api/inbox-auto-reply/retry', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return;
    }
    const queueId =
      typeof (req.body as { queueId?: unknown } | undefined)?.queueId === 'string'
        ? ((req.body as { queueId: string }).queueId).trim()
        : '';
    if (!queueId) {
      res.status(400).json({ error: 'Missing queueId' });
      return;
    }
    const result = await retryInboxReplyJob(supabaseUser.uid, queueId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // 13. Package Orders (public Form Cart submission + Master Developer queue)
  const requireMasterDeveloper = async (
    req: Request,
    res: express.Response,
  ): Promise<{ uid: string; email: string } | null> => {
    const supabaseUser = await verifySupabaseAccessToken(req.headers.authorization);
    if (!supabaseUser || !supabaseUser.emailVerified) {
      res.status(401).json({ error: 'សូមចូលគណនី Google ជាមុនសិន។' });
      return null;
    }
    if ((supabaseUser.email || '').trim().toLowerCase() !== MASTER_DEVELOPER_EMAIL) {
      res.status(403).json({ error: 'មានតែ Master Developer ប៉ុណ្ណោះដែលអាចគ្រប់គ្រងការបញ្ជាទិញបាន។' });
      return null;
    }
    return { uid: supabaseUser.uid, email: supabaseUser.email };
  };

  const getClientIpKey = (req: Request): string => {
    const forwarded = req.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const first = typeof raw === 'string' ? raw.split(',')[0]?.trim() : '';
    return (first || req.ip || 'unknown').slice(0, 80);
  };

  app.post('/api/orders', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    if (isPackageOrderRateLimited(getClientIpKey(req))) {
      res.status(429).json({
        error: 'អ្នកបានផ្ញើសំណើញឹកញាប់ពេក។ សូមរង់ចាំបន្តិចហើយសាកល្បងម្ដងទៀត។',
      });
      return;
    }
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid || !authUser.email) {
      res.status(401).json({
        ok: false,
        requireAuth: true,
        error: 'សូមភ្ជាប់គណនី Google ជាមុនសិន ទើបអាចដាក់ស្នើទិញកញ្ចប់បាន។',
      });
      return;
    }

    const body = (req.body || {}) as {
      customerName?: unknown;
      customerContact?: unknown;
      note?: unknown;
      packageId?: unknown;
      billingCycle?: unknown;
      addons?: unknown;
    };

    const result = await createPackageOrderRecord({
      ownerId: authUser.uid,
      customerName: body.customerName,
      customerEmail: authUser.email,
      customerContact: body.customerContact,
      note: body.note,
      packageId: body.packageId,
      billingCycle: body.billingCycle,
      addons: body.addons,
    });

    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        tableMissing: Boolean(result.tableMissing),
        requireAuth: Boolean(result.requireAuth),
      });
      return;
    }
    res.status(result.status).json({ ok: true, order: result.order });
  });

  app.get('/api/admin/orders', async (req, res) => {
    const dev = await requireMasterDeveloper(req, res);
    if (!dev) return;
    res.setHeader('Cache-Control', 'no-store');
    const result = await listPackageOrdersAdmin();
    if (!result.ok) {
      res.status(result.tableMissing ? 503 : 500).json({
        ok: false,
        orders: [],
        tableMissing: Boolean(result.tableMissing),
        error: result.error,
      });
      return;
    }
    res.json({ ok: true, orders: result.orders });
  });

  app.patch('/api/admin/orders/:id', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const dev = await requireMasterDeveloper(req, res);
    if (!dev) return;
    const orderId = String(req.params['id'] || '').trim();
    const rawAction = (req.body as { action?: unknown } | undefined)?.action;
    const action =
      rawAction === 'approve' || rawAction === 'reject' || rawAction === 'pending'
        ? rawAction
        : null;
    if (!action) {
      res.status(400).json({ error: 'Invalid order action' });
      return;
    }
    const result = await reviewPackageOrderAdmin(orderId, action, dev.email);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      order: result.order,
      licenseUpdated: Boolean(result.licenseUpdated),
      licenseMessage: result.licenseMessage || '',
    });
  });

  app.delete('/api/admin/orders/:id', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const dev = await requireMasterDeveloper(req, res);
    if (!dev) return;
    const orderId = String(req.params['id'] || '').trim();
    const result = await deletePackageOrderAdmin(orderId);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // Web Push Notification Routes (Closed-Browser Alerts)
  app.get('/api/push/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getPublicWebPushConfig());
  });

  app.get('/api/push/status', async (req, res) => {
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const endpoint = typeof req.query['endpoint'] === 'string' ? req.query['endpoint'] : '';
    const status = await getPushPreferencesForUser(authUser.uid, endpoint);
    res.setHeader('Cache-Control', 'no-store');
    res.json(status);
  });

  app.post('/api/push/subscribe', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid) {
      res.status(401).json({ error: 'សូមភ្ជាប់គណនី Google ជាមុនសិន។' });
      return;
    }
    const body = (req.body || {}) as {
      subscription?: unknown;
      notifyChat?: unknown;
      notifyComment?: unknown;
      deviceLabel?: unknown;
    };
    const result = await savePushSubscriptionForUser({
      ownerId: authUser.uid,
      subscription: body.subscription,
      notifyChat: body.notifyChat,
      notifyComment: body.notifyComment,
      deviceLabel: body.deviceLabel,
    });
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        tableMissing: Boolean(result.tableMissing),
      });
      return;
    }
    res.json({ ok: true, id: result.id });
  });

  app.patch('/api/push/preferences', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body || {}) as {
      endpoint?: unknown;
      notifyChat?: unknown;
      notifyComment?: unknown;
    };
    const result = await updatePushPreferencesForUser({
      ownerId: authUser.uid,
      endpoint: typeof body.endpoint === 'string' ? body.endpoint : '',
      notifyChat: typeof body.notifyChat === 'boolean' ? body.notifyChat : undefined,
      notifyComment: typeof body.notifyComment === 'boolean' ? body.notifyComment : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        tableMissing: Boolean(result.tableMissing),
      });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/push/subscribe', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const body = (req.body || {}) as { endpoint?: unknown };
    const endpoint = typeof body.endpoint === 'string' ? body.endpoint : '';
    const result = await removePushSubscriptionForUser(authUser.uid, endpoint);
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        tableMissing: Boolean(result.tableMissing),
      });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const authUser = await verifySupabaseAccessToken(req.headers.authorization).catch(() => null);
    if (!authUser || !authUser.emailVerified || !authUser.uid) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (isPushTestRateLimited(authUser.uid)) {
      res.status(429).json({
        ok: false,
        error: 'អ្នកបានចុចសាកល្បងញឹកញាប់ពេក។ សូមរង់ចាំ ១ នាទី។',
      });
      return;
    }
    const result = await sendTestWebPushToUser(authUser.uid);
    if (!result.ok) {
      res.status(result.status).json({
        ok: false,
        error: result.error,
        tableMissing: Boolean(result.tableMissing),
      });
      return;
    }
    res.json({ ok: true, sent: result.sent });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('Unhandled API error:', err);
      if (res.headersSent) return;
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Internal server error',
      });
    },
  );

  return app;
}
