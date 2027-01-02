import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { WebhookRealtimeEvent } from './realtimeHub.ts';

const DEFAULT_TZ_OFFSET_MINUTES = -420; // Cambodia (UTC+7)
const PAGES_CACHE_TTL_MS = 30_000;
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface AdminCachedPage {
  id: string;
  ownerId: string;
  fbPageId: string;
  name: string;
}

interface PageCacheEntry {
  fetchedAtMs: number;
  pages: AdminCachedPage[];
}

interface ExistingInteractionRow {
  id: string;
  owner_id: string;
  page_id: string;
  fb_page_id: string;
  page_name: string;
  interaction_type: 'chat' | 'comment';
  external_id: string;
  actor_id: string;
  actor_name: string;
  message: string;
  date: string;
  occurred_at: string;
  permalink_url: string;
  responder_id: string;
  responder_name: string;
  reply_message: string;
  replied_at: string;
  reply_to_name: string;
  media_type: string;
  media_url: string;
  media_preview_url: string;
  media_name: string;
  latest_sender_role: string;
  latest_sender_name: string;
}

const globalAdminState = globalThis as typeof globalThis & {
  __pagepulseSupabaseAdmin?: SupabaseClient | null;
  __pagepulseSupabaseAdminKey?: string;
  __pagepulseSupabasePageCache?: Map<string, PageCacheEntry>;
};

const pageCache = (globalAdminState.__pagepulseSupabasePageCache ??= new Map());

function getSupabaseAdminCredentials(): { url: string; serviceRoleKey: string } | null {
  const url = (
    process.env['SUPABASE_URL'] ||
    process.env['VITE_SUPABASE_URL'] ||
    ''
  ).trim();
  const serviceRoleKey = (process.env['SUPABASE_SERVICE_ROLE_KEY'] || '').trim();
  if (!url || !serviceRoleKey || !/^https?:\/\//i.test(url)) {
    return null;
  }
  return { url, serviceRoleKey };
}

export function isSupabaseAdminConfigured(): boolean {
  return getSupabaseAdminCredentials() !== null;
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const creds = getSupabaseAdminCredentials();
  if (!creds) return null;

  const cacheKey = `${creds.url}|${creds.serviceRoleKey.slice(0, 8)}`;
  if (globalAdminState.__pagepulseSupabaseAdmin && globalAdminState.__pagepulseSupabaseAdminKey === cacheKey) {
    return globalAdminState.__pagepulseSupabaseAdmin;
  }

  const client = createClient(creds.url, creds.serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  globalAdminState.__pagepulseSupabaseAdmin = client;
  globalAdminState.__pagepulseSupabaseAdminKey = cacheKey;
  return client;
}

export async function verifySupabaseAccessToken(
  authorizationHeader: string | undefined,
): Promise<{ uid: string; emailVerified: boolean; email: string } | null> {
  if (!authorizationHeader || !authorizationHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authorizationHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 8192) {
    return null;
  }

  const admin = getSupabaseAdmin();
  if (admin) {
    try {
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) return null;
      const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
      return {
        uid: data.user.id,
        emailVerified: Boolean(data.user.email_confirmed_at || meta['email_verified'] === true),
        email: (data.user.email || '').toLowerCase(),
      };
    } catch {
      return null;
    }
  }

  // Fallback verification via Supabase Auth REST using anon key when service role key is not set
  const url = (process.env['SUPABASE_URL'] || process.env['VITE_SUPABASE_URL'] || '').trim();
  const anonKey = (process.env['VITE_SUPABASE_ANON_KEY'] || '').trim();
  if (!url || !anonKey) return null;
  try {
    const resp = await fetch(`${url.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      id?: unknown;
      email?: unknown;
      email_confirmed_at?: unknown;
      user_metadata?: Record<string, unknown>;
    };
    if (typeof data.id !== 'string' || !data.id) return null;
    return {
      uid: data.id,
      emailVerified: Boolean(
        data.email_confirmed_at || data.user_metadata?.['email_verified'] === true,
      ),
      email: typeof data.email === 'string' ? data.email.toLowerCase() : '',
    };
  } catch {
    return null;
  }
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeHttpsUrl(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return trimmed.slice(0, maxLen);
    }
  } catch {
    // Ignore malformed URL
  }
  return '';
}

function sanitizeMediaType(
  value: unknown,
): '' | 'image' | 'video' | 'audio' | 'sticker' | 'file' {
  return value === 'image' ||
    value === 'video' ||
    value === 'audio' ||
    value === 'sticker' ||
    value === 'file'
    ? value
    : '';
}

function isSameMediaUrl(a?: string, b?: string): boolean {
  const sA = a || '';
  const sB = b || '';
  if (sA === sB) return true;
  if (!sA || !sB) return false;
  try {
    const uA = new URL(sA);
    const uB = new URL(sB);
    return uA.origin === uB.origin && uA.pathname === uB.pathname;
  } catch {
    return false;
  }
}

function isGenericActorName(name?: string): boolean {
  const trimmed = (name || '').trim();
  return (
    !trimmed ||
    trimmed === 'អតិថិជន Messenger' ||
    trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
    trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
    trimmed === 'អតិថិជនថ្មី'
  );
}

function buildInteractionId(pageId: string, externalId: string): string {
  return `${pageId}_${externalId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function parseIsoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function toLocalDateKey(iso: string): string {
  const ms = Date.parse(iso);
  const safeMs = Number.isNaN(ms) ? Date.now() : ms;
  const rawOffset = Number(process.env['APP_TZ_OFFSET_MINUTES']);
  const tzOffsetMinutes = Number.isFinite(rawOffset) ? rawOffset : DEFAULT_TZ_OFFSET_MINUTES;
  const d = new Date(safeMs - tzOffsetMinutes * 60 * 1000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate(),
  ).padStart(2, '0')}`;
}

export async function getActivePagesByFbId(
  admin: SupabaseClient,
  fbPageId: string,
  includeAllActive = false,
): Promise<AdminCachedPage[]> {
  const cacheKey = includeAllActive ? `${fbPageId}:all` : fbPageId;
  const cached = pageCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAtMs < PAGES_CACHE_TTL_MS) {
    return cached.pages;
  }

  const { data, error } = await admin
    .from('pages')
    .select('id, owner_id, fb_page_id, name, is_active, auto_sync_enabled')
    .eq('fb_page_id', fbPageId);

  if (error) {
    console.error('[supabaseAdmin] Failed to load active pages:', error.message);
    return [];
  }

  const pages: AdminCachedPage[] = [];
  for (const row of (data || []) as Array<Record<string, unknown>>) {
    if (row['is_active'] === false) continue;
    if (!includeAllActive && row['auto_sync_enabled'] === false) continue;
    const id = typeof row['id'] === 'string' ? row['id'] : '';
    const ownerId = typeof row['owner_id'] === 'string' ? row['owner_id'] : '';
    if (!id || !ownerId) continue;
    pages.push({
      id,
      ownerId,
      fbPageId,
      name: sanitizeText(row['name'], 80) || 'Facebook Page',
    });
  }

  pageCache.set(cacheKey, { fetchedAtMs: Date.now(), pages });
  return pages;
}

export function webhookEventKey(
  ev: Pick<WebhookRealtimeEvent, 'fbPageId' | 'externalId' | 'occurredAt'>,
): string {
  return `${ev.fbPageId}|${ev.externalId}|${ev.occurredAt}`;
}

export interface FeedCommentWebhookInput {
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

export async function persistFeedCommentsToSupabase(
  comments: FeedCommentWebhookInput[],
): Promise<{
  savedCommentKeys: Set<string>;
  savedCount: number;
}> {
  const savedCommentKeys = new Set<string>();
  if (comments.length === 0) {
    return { savedCommentKeys, savedCount: 0 };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { savedCommentKeys, savedCount: 0 };
  }

  let savedCount = 0;

  for (const cmt of comments) {
    if (!cmt.fbPageId || !cmt.commentId) continue;
    try {
      const targetPages = await getActivePagesByFbId(admin, cmt.fbPageId, true);
      if (targetPages.length === 0) continue;

      const rawExternalId = `cmt_${cmt.commentId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!rawExternalId || !ID_PATTERN.test(rawExternalId)) continue;

      const actorId = (cmt.commenterId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const actorName = sanitizeText(cmt.commenterName || '', 120) || 'អតិថិជន Facebook';
      const msgText = sanitizeText(cmt.message || '', 300);
      const occurredAt = sanitizeText(cmt.occurredAt || new Date().toISOString(), 40);
      const rawPermalink = sanitizeHttpsUrl(cmt.permalinkUrl, 300);
      const fallbackPermalink =
        cmt.postId && /^[0-9_]+$/.test(cmt.postId)
          ? `https://www.facebook.com/${cmt.postId}`
          : '';
      const permalinkUrl = (rawPermalink || fallbackPermalink).slice(0, 300);
      const dateKey = DATE_PATTERN.test(toLocalDateKey(occurredAt))
        ? toLocalDateKey(occurredAt)
        : toLocalDateKey(new Date().toISOString());

      let savedAny = false;
      for (const page of targetPages) {
        const directId = buildInteractionId(page.id, rawExternalId);
        const { error } = await admin.from('page_interactions').upsert(
          {
            id: directId,
            owner_id: page.ownerId,
            page_id: page.id,
            fb_page_id: page.fbPageId.slice(0, 64),
            page_name: page.name,
            interaction_type: 'comment',
            external_id: rawExternalId,
            actor_id: actorId,
            actor_name: actorName,
            message: msgText,
            date: dateKey,
            occurred_at: occurredAt,
            permalink_url: permalinkUrl,
            responder_id: '',
            responder_name: '',
            reply_message: '',
            replied_at: '',
            media_type: '',
            media_url: '',
            latest_sender_role: 'customer',
            latest_sender_name: actorName,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        );
        if (error) {
          console.error('[supabaseAdmin] Failed to persist feed comment:', error.code || error.message);
          continue;
        }
        savedAny = true;
      }

      if (savedAny) {
        savedCount += 1;
        savedCommentKeys.add(
          webhookEventKey({
            fbPageId: cmt.fbPageId,
            externalId: rawExternalId,
            occurredAt,
          }),
        );
      }
    } catch (err) {
      console.error(
        '[supabaseAdmin] Feed comment persist error:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return { savedCommentKeys, savedCount };
}

export async function persistWebhookEventsToSupabase(
  events: WebhookRealtimeEvent[],
): Promise<{
  savedCount: number;
  savedEventKeys: Set<string>;
  resolvedActorNamesByKey: Map<string, string>;
  failedCount: number;
}> {
  const savedEventKeys = new Set<string>();
  const resolvedActorNamesByKey = new Map<string, string>();
  const chatEvents = events.filter((ev) => ev.interactionType === 'chat' && ev.fbPageId);
  if (chatEvents.length === 0) {
    return { savedCount: 0, savedEventKeys, resolvedActorNamesByKey, failedCount: 0 };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { savedCount: 0, savedEventKeys, resolvedActorNamesByKey, failedCount: 0 };
  }

  let savedCount = 0;
  let failedCount = 0;

  for (const ev of chatEvents) {
    try {
      const targetPages = await getActivePagesByFbId(admin, ev.fbPageId);
      if (targetPages.length === 0) continue;

      const rawExternalId = ev.externalId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
      if (!rawExternalId || !ID_PATTERN.test(rawExternalId)) continue;

      const actorId = (ev.actorId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      const occurredAt = sanitizeText(ev.occurredAt || new Date().toISOString(), 40);
      const isReply = Boolean(ev.isReply);
      const msgText = sanitizeText(ev.message || '', 300);
      const replyText = sanitizeText(ev.replyMessage || ev.message || '', 300);
      const mediaType = sanitizeMediaType(ev.mediaType);
      const mediaUrl = sanitizeHttpsUrl(ev.mediaUrl, 2000);
      const permalinkUrl = sanitizeText(ev.permalinkUrl || '', 300);

      let handledAnyPage = false;

      for (const page of targetPages) {
        const directId = buildInteractionId(page.id, rawExternalId);
        let existing: ExistingInteractionRow | null = null;

        // Check by direct ID first
        const { data: directData } = await admin
          .from('page_interactions')
          .select('*')
          .eq('id', directId)
          .maybeSingle();

        if (directData) {
          existing = directData as ExistingInteractionRow;
        }

        // Prefer existing canonical non-chat_psid_ real-named thread for same (page_id, actor_id)
        if (actorId && (!existing || isGenericActorName(existing.actor_name))) {
          const { data: actorRows } = await admin
            .from('page_interactions')
            .select('*')
            .eq('page_id', page.id)
            .eq('actor_id', actorId)
            .eq('interaction_type', 'chat')
            .limit(10);

          let bestScore = existing
            ? (!isGenericActorName(existing.actor_name) ? 2 : 0) +
              (!existing.external_id.startsWith('chat_psid_') ? 1 : 0)
            : -1;
          let bestOccurred = existing?.occurred_at || '';
          for (const candidate of (actorRows || []) as ExistingInteractionRow[]) {
            const score =
              (!isGenericActorName(candidate.actor_name) ? 2 : 0) +
              (!candidate.external_id.startsWith('chat_psid_') ? 1 : 0);
            if (
              !existing ||
              score > bestScore ||
              (score === bestScore && (candidate.occurred_at || '') > bestOccurred)
            ) {
              existing = candidate;
              bestScore = score;
              bestOccurred = candidate.occurred_at || '';
            }
          }
        }

        const resolvedActorName = !isGenericActorName(existing?.actor_name)
          ? (existing!.actor_name || '').trim().slice(0, 120)
          : !isGenericActorName(ev.actorName)
            ? sanitizeText(ev.actorName, 120)
            : 'អតិថិជន Messenger';

        if (!isGenericActorName(resolvedActorName)) {
          resolvedActorNamesByKey.set(webhookEventKey(ev), resolvedActorName);
        }

        const evOccurredMs = parseIsoMs(occurredAt);
        const existingRepliedMs = parseIsoMs(existing?.replied_at);
        const existingIsNewerReply =
          !isReply && Boolean(existing?.replied_at && existingRepliedMs > evOccurredMs);
        const isNewerCustomerAfterReply =
          !isReply && Boolean(existing?.replied_at && evOccurredMs > existingRepliedMs);

        const nextMessage = isReply
          ? existing?.message || msgText
          : msgText || existing?.message || '';
        const nextOccurredAt = isReply
          ? existing?.occurred_at || occurredAt
          : occurredAt;
        const nextPermalink = permalinkUrl || existing?.permalink_url || '';
        const nextResponderId = isReply
          ? (ev.responderId || ev.fbPageId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
          : isNewerCustomerAfterReply
            ? ''
            : existing?.responder_id || '';
        const nextResponderName = isReply
          ? sanitizeText(ev.responderName || 'Page', 120)
          : isNewerCustomerAfterReply
            ? ''
            : existing?.responder_name || '';
        const nextReplyMessage = isReply
          ? replyText
          : isNewerCustomerAfterReply
            ? ''
            : existing?.reply_message || '';
        const nextRepliedAt = isReply
          ? sanitizeText(ev.repliedAt || occurredAt, 40)
          : isNewerCustomerAfterReply
            ? ''
            : existing?.replied_at || '';
        const nextMediaType = mediaType || sanitizeMediaType(existing?.media_type);
        const nextMediaUrl = mediaUrl || existing?.media_url || '';
        const nextLatestSenderRole: 'customer' | 'responder' =
          isReply || existingIsNewerReply ? 'responder' : 'customer';
        const nextLatestSenderName = isReply
          ? sanitizeText(ev.responderName || 'Page', 120)
          : existingIsNewerReply
            ? existing?.latest_sender_name || existing?.responder_name || 'Page'
            : resolvedActorName;

        const rawEventDateKey = toLocalDateKey(
          isReply ? nextRepliedAt || occurredAt : nextOccurredAt || occurredAt,
        );
        const eventDateKey = DATE_PATTERN.test(rawEventDateKey)
          ? rawEventDateKey
          : toLocalDateKey(new Date().toISOString());
        const nextDate =
          existing?.date && DATE_PATTERN.test(existing.date) && existing.date > eventDateKey
            ? existing.date
            : eventDateKey;

        if (existing) {
          const unchanged =
            existing.actor_name === resolvedActorName &&
            (existing.actor_id || '') === (actorId || existing.actor_id || '') &&
            (existing.message || '') === nextMessage &&
            existing.date === nextDate &&
            (existing.occurred_at || '') === nextOccurredAt &&
            (existing.permalink_url || '') === nextPermalink &&
            existing.page_name === page.name &&
            (existing.responder_id || '') === nextResponderId &&
            (existing.responder_name || '') === nextResponderName &&
            (existing.reply_message || '') === nextReplyMessage &&
            (existing.replied_at || '') === nextRepliedAt &&
            sanitizeMediaType(existing.media_type) === nextMediaType &&
            isSameMediaUrl(existing.media_url, nextMediaUrl) &&
            (existing.latest_sender_role || '') === nextLatestSenderRole &&
            (existing.latest_sender_name || '') === nextLatestSenderName;

          if (unchanged) {
            handledAnyPage = true;
            continue;
          }

          const { error: updateErr } = await admin
            .from('page_interactions')
            .update({
              actor_id: actorId || existing.actor_id || '',
              actor_name: resolvedActorName,
              message: nextMessage,
              date: nextDate,
              occurred_at: nextOccurredAt,
              permalink_url: nextPermalink,
              page_name: page.name,
              responder_id: nextResponderId,
              responder_name: nextResponderName,
              reply_message: nextReplyMessage,
              replied_at: nextRepliedAt,
              media_type: nextMediaType,
              media_url: nextMediaUrl,
              latest_sender_role: nextLatestSenderRole,
              latest_sender_name: nextLatestSenderName,
            })
            .eq('id', existing.id);

          if (updateErr) throw new Error(updateErr.message);
        } else {
          const dateKey = DATE_PATTERN.test(toLocalDateKey(occurredAt))
            ? toLocalDateKey(occurredAt)
            : toLocalDateKey(new Date().toISOString());

          const { error: insertErr } = await admin.from('page_interactions').upsert(
            {
              id: directId,
              owner_id: page.ownerId,
              page_id: page.id,
              fb_page_id: page.fbPageId.slice(0, 64),
              page_name: page.name,
              interaction_type: 'chat',
              external_id: rawExternalId,
              actor_id: actorId,
              actor_name: resolvedActorName,
              message: nextMessage,
              date: dateKey,
              occurred_at: nextOccurredAt,
              permalink_url: nextPermalink,
              responder_id: nextResponderId,
              responder_name: nextResponderName,
              reply_message: nextReplyMessage,
              replied_at: nextRepliedAt,
              reply_to_name: '',
              media_type: nextMediaType,
              media_url: nextMediaUrl,
              media_preview_url: '',
              media_name: '',
              latest_sender_role: nextLatestSenderRole,
              latest_sender_name: nextLatestSenderName,
            },
            { onConflict: 'id' },
          );

          if (insertErr) throw new Error(insertErr.message);
        }

        savedCount += 1;
        handledAnyPage = true;
      }

      if (handledAnyPage) {
        savedEventKeys.add(webhookEventKey(ev));
      }
    } catch (err) {
      failedCount += 1;
      console.error(
        `[supabaseAdmin] Failed to persist webhook event for page ${ev.fbPageId}:`,
        err instanceof Error ? err.message : 'Unknown error',
      );
    }
  }

  return { savedCount, savedEventKeys, resolvedActorNamesByKey, failedCount };
}

const GENERIC_ACTOR_NAMES = [
  'អតិថិជន Messenger',
  'អតិថិជន',
  'អ្នកប្រើប្រាស់ Facebook',
  'អ្នកប្រើប្រាស់ (A)',
  'អតិថិជនថ្មី',
  'Facebook User',
  'Messenger User',
  'Customer',
  '',
];

export async function lookupExistingCustomerNamesInSupabase(
  pairs: Array<{ fbPageId: string; actorId: string }>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const admin = getSupabaseAdmin();
  if (!admin || pairs.length === 0) return result;

  const byPage = new Map<string, Set<string>>();
  for (const p of pairs) {
    if (!p.fbPageId || !p.actorId) continue;
    const set = byPage.get(p.fbPageId) ?? new Set<string>();
    set.add(p.actorId);
    byPage.set(p.fbPageId, set);
  }

  for (const [fbPageId, actorSet] of byPage.entries()) {
    const actorIds = Array.from(actorSet).slice(0, 20);
    if (actorIds.length === 0) continue;
    try {
      const { data } = await admin
        .from('page_interactions')
        .select('actor_id, actor_name')
        .eq('fb_page_id', fbPageId)
        .eq('interaction_type', 'chat')
        .in('actor_id', actorIds)
        .limit(40);
      for (const row of (data || []) as Array<{ actor_id?: string; actor_name?: string }>) {
        const id = (row.actor_id || '').trim();
        const name = (row.actor_name || '').trim().slice(0, 120);
        if (id && name && !isGenericActorName(name)) {
          result.set(`${fbPageId}:${id}`, name);
        }
      }
    } catch {
      // Non-fatal lookup
    }
  }
  return result;
}

export async function updateCustomerActorNameInSupabase(
  fbPageId: string,
  actorId: string,
  actorName: string,
): Promise<void> {
  const safeName = sanitizeText(actorName, 120);
  if (!fbPageId || !actorId || isGenericActorName(safeName)) return;
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const orFilter = `actor_name.is.null,actor_name.in.(${GENERIC_ACTOR_NAMES.map((n) => `"${n}"`).join(',')})`;
  const latestSenderOrFilter = `latest_sender_name.is.null,latest_sender_name.in.(${GENERIC_ACTOR_NAMES.map((n) => `"${n}"`).join(',')})`;
  try {
    await admin
      .from('page_interactions')
      .update({ actor_name: safeName })
      .eq('fb_page_id', fbPageId)
      .eq('actor_id', actorId)
      .eq('interaction_type', 'chat')
      .or(orFilter);
    await admin
      .from('page_interactions')
      .update({ latest_sender_name: safeName })
      .eq('fb_page_id', fbPageId)
      .eq('actor_id', actorId)
      .eq('interaction_type', 'chat')
      .eq('latest_sender_role', 'customer')
      .or(latestSenderOrFilter);
  } catch {
    // Non-fatal background name backfill
  }
}

export interface DataDeletionStatusRecord {
  confirmationCode: string;
  status: 'completed' | 'pending_manual';
  deletedInteractions: number;
  deletedAlerts: number;
  requestedAt: string;
  completedAt: string | null;
}

const memoryDeletionLog = new Map<string, DataDeletionStatusRecord>();
const MAX_MEMORY_DELETION_LOG = 500;

function rememberDeletionRecord(record: DataDeletionStatusRecord): void {
  if (memoryDeletionLog.size >= MAX_MEMORY_DELETION_LOG) {
    const oldestKey = memoryDeletionLog.keys().next().value;
    if (oldestKey) memoryDeletionLog.delete(oldestKey);
  }
  memoryDeletionLog.set(record.confirmationCode, record);
}

export async function deleteFacebookUserDataAndRecordRequest(
  confirmationCode: string,
  fbUserId: string,
): Promise<DataDeletionStatusRecord> {
  const safeCode = confirmationCode.trim();
  const safeFbUserId = fbUserId.replace(/[^0-9]/g, '').slice(0, 64);
  const nowIso = new Date().toISOString();

  const admin = getSupabaseAdmin();
  if (!admin) {
    const fallbackRecord: DataDeletionStatusRecord = {
      confirmationCode: safeCode,
      status: 'pending_manual',
      deletedInteractions: 0,
      deletedAlerts: 0,
      requestedAt: nowIso,
      completedAt: null,
    };
    rememberDeletionRecord(fallbackRecord);
    return fallbackRecord;
  }

  let deletedInteractions = 0;
  let deletedAlerts = 0;
  let status: 'completed' | 'pending_manual' = 'completed';

  if (safeFbUserId) {
    try {
      const [intRes1, intRes2, alertRes1, alertRes2, commentQueueRes, inboxQueueRes] =
        await Promise.all([
          admin
            .from('page_interactions')
            .delete({ count: 'exact' })
            .eq('actor_id', safeFbUserId),
          admin
            .from('page_interactions')
            .delete({ count: 'exact' })
            .eq('responder_id', safeFbUserId),
          admin
            .from('missed_sla_alerts')
            .delete({ count: 'exact' })
            .eq('actor_id', safeFbUserId),
          admin
            .from('missed_sla_alerts')
            .delete({ count: 'exact' })
            .eq('responder_id', safeFbUserId),
          admin
            .from('comment_reply_queue')
            .delete({ count: 'exact' })
            .eq('commenter_id', safeFbUserId),
          admin
            .from('inbox_reply_queue')
            .delete({ count: 'exact' })
            .eq('sender_psid', safeFbUserId),
        ]);

      if (intRes1.error || intRes2.error || alertRes1.error || alertRes2.error) {
        status = 'pending_manual';
      } else {
        deletedInteractions =
          (intRes1.count ?? 0) +
          (intRes2.count ?? 0) +
          (commentQueueRes.error ? 0 : (commentQueueRes.count ?? 0)) +
          (inboxQueueRes.error ? 0 : (inboxQueueRes.count ?? 0));
        deletedAlerts = (alertRes1.count ?? 0) + (alertRes2.count ?? 0);
      }
    } catch {
      status = 'pending_manual';
    }
  }

  const completedAt = status === 'completed' ? new Date().toISOString() : null;
  const record: DataDeletionStatusRecord = {
    confirmationCode: safeCode,
    status,
    deletedInteractions,
    deletedAlerts,
    requestedAt: nowIso,
    completedAt,
  };

  rememberDeletionRecord(record);

  try {
    await admin.from('data_deletion_requests').upsert(
      {
        confirmation_code: safeCode,
        fb_user_id: safeFbUserId,
        status,
        deleted_interactions: deletedInteractions,
        deleted_alerts: deletedAlerts,
        requested_at: nowIso,
        completed_at: completedAt,
      },
      { onConflict: 'confirmation_code' },
    );
  } catch (err) {
    console.warn(
      '[supabaseAdmin] Could not store data_deletion_requests row (run updated schema.sql):',
      err instanceof Error ? err.message : 'Unknown error',
    );
  }

  return record;
}

export async function getDataDeletionRequestStatus(
  confirmationCode: string,
): Promise<DataDeletionStatusRecord | null> {
  const safeCode = confirmationCode.trim();
  const admin = getSupabaseAdmin();
  if (admin) {
    try {
      const { data, error } = await admin
        .from('data_deletion_requests')
        .select(
          'confirmation_code, status, deleted_interactions, deleted_alerts, requested_at, completed_at',
        )
        .eq('confirmation_code', safeCode)
        .maybeSingle();

      if (!error && data) {
        return {
          confirmationCode: String(data['confirmation_code'] ?? safeCode),
          status: data['status'] === 'pending_manual' ? 'pending_manual' : 'completed',
          deletedInteractions: Number(data['deleted_interactions'] ?? 0),
          deletedAlerts: Number(data['deleted_alerts'] ?? 0),
          requestedAt: String(data['requested_at'] ?? ''),
          completedAt: data['completed_at'] ? String(data['completed_at']) : null,
        };
      }
    } catch {
      // Fallback to in-memory map if table isn't created yet
    }
  }
  return memoryDeletionLog.get(safeCode) ?? null;
}

