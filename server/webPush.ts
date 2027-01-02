import crypto from 'crypto';
import * as webPush from 'web-push';
import { getActivePagesByFbId, getSupabaseAdmin } from './supabaseAdmin.ts';

const DEFAULT_VAPID_SUBJECT = 'mailto:darahouthr@gmail.com';
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const PUSH_TEST_LIMIT = 5;
const PUSH_TEST_WINDOW_MS = 60_000;
const testHitsByUser = new Map<string, number[]>();

let vapidInitializedKey = '';

function getVapidConfig(): {
  configured: boolean;
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  const publicKey = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const rawSubject = (process.env.VAPID_SUBJECT || '').trim();
  const subject =
    rawSubject.startsWith('mailto:') || rawSubject.startsWith('https://')
      ? rawSubject
      : DEFAULT_VAPID_SUBJECT;
  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

function ensureVapidConfigured(): boolean {
  const cfg = getVapidConfig();
  if (!cfg.configured) return false;
  const sig = `${cfg.publicKey}|${cfg.subject}`;
  if (vapidInitializedKey !== sig) {
    try {
      webPush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
      vapidInitializedKey = sig;
    } catch {
      return false;
    }
  }
  return true;
}

export function getPublicWebPushConfig(): {
  configured: boolean;
  publicKey: string;
} {
  const cfg = getVapidConfig();
  if (!cfg.configured || !ensureVapidConfigured()) {
    return { configured: false, publicKey: '' };
  }
  return { configured: true, publicKey: cfg.publicKey };
}

function isAllowedPushEndpoint(rawUrl: string): boolean {
  if (!rawUrl || rawUrl.length < 20 || rawUrl.length > 1000) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  // Block loopback, raw IPs, and internal hosts
  if (
    host === 'localhost' ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  ) {
    return false;
  }
  return (
    host === 'fcm.googleapis.com' ||
    host === 'android.googleapis.com' ||
    host.endsWith('.googleapis.com') ||
    host.endsWith('.push.services.mozilla.com') ||
    host.endsWith('.notify.windows.com') ||
    host === 'web.push.apple.com' ||
    host.endsWith('.push.apple.com')
  );
}

function isMissingPushTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('push_subscriptions') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function makeSubscriptionId(ownerId: string, endpoint: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${ownerId}|${endpoint}`)
    .digest('hex')
    .slice(0, 32);
  return `ps_${digest}`;
}

function sanitizeLabel(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLen);
}

export function isPushTestRateLimited(userId: string): boolean {
  const now = Date.now();
  const prev = (testHitsByUser.get(userId) || []).filter((t) => now - t < PUSH_TEST_WINDOW_MS);
  if (prev.length >= PUSH_TEST_LIMIT) {
    testHitsByUser.set(userId, prev);
    return true;
  }
  prev.push(now);
  testHitsByUser.set(userId, prev);
  return false;
}

export interface SavePushSubscriptionResult {
  ok: boolean;
  status: number;
  id?: string;
  error?: string;
  tableMissing?: boolean;
}

export async function savePushSubscriptionForUser(params: {
  ownerId: string;
  subscription: unknown;
  notifyChat?: unknown;
  notifyComment?: unknown;
  deviceLabel?: unknown;
}): Promise<SavePushSubscriptionResult> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'ប្រព័ន្ធទិន្នន័យមិនទាន់រួចរាល់។' };
  }

  const sub = params.subscription as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown };
  } | null;

  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!isAllowedPushEndpoint(endpoint)) {
    return { ok: false, status: 400, error: 'Push endpoint មិនត្រឹមត្រូវ ឬមិនត្រូវបានអនុញ្ញាត។' };
  }
  if (p256dh.length < 20 || p256dh.length > 300 || !BASE64URL_RE.test(p256dh)) {
    return { ok: false, status: 400, error: 'ទិន្នន័យសោ Push (p256dh) មិនត្រឹមត្រូវ។' };
  }
  if (auth.length < 8 || auth.length > 100 || !BASE64URL_RE.test(auth)) {
    return { ok: false, status: 400, error: 'ទិន្នន័យសោ Push (auth) មិនត្រឹមត្រូវ។' };
  }

  const notifyChat = typeof params.notifyChat === 'boolean' ? params.notifyChat : true;
  const notifyComment = typeof params.notifyComment === 'boolean' ? params.notifyComment : true;
  const deviceLabel = sanitizeLabel(params.deviceLabel, 120);
  const id = makeSubscriptionId(params.ownerId, endpoint);

  const { error } = await admin.from('push_subscriptions').upsert(
    {
      id,
      owner_id: params.ownerId,
      endpoint,
      p256dh,
      auth,
      notify_chat: notifyChat,
      notify_comment: notifyComment,
      device_label: deviceLabel,
    },
    { onConflict: 'id' },
  );

  if (error) {
    if (isMissingPushTableError(error)) {
      return {
        ok: false,
        status: 503,
        tableMissing: true,
        error: 'មិនទាន់មានតារាង push_subscriptions ក្នុង Supabase ទេ។',
      };
    }
    console.error('[webPush] Failed to save subscription:', error.code || 'db_error');
    return { ok: false, status: 500, error: 'មិនអាចរក្សាទុកការកំណត់ Web Push បានទេ។' };
  }

  return { ok: true, status: 200, id };
}

export async function removePushSubscriptionForUser(
  ownerId: string,
  endpoint: string,
): Promise<{ ok: boolean; status: number; error?: string; tableMissing?: boolean }> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'ប្រព័ន្ធទិន្នន័យមិនទាន់រួចរាល់។' };
  }
  const cleanEndpoint = endpoint.trim();
  if (!cleanEndpoint) {
    return { ok: false, status: 400, error: 'Missing endpoint' };
  }
  const { error } = await admin
    .from('push_subscriptions')
    .delete()
    .eq('owner_id', ownerId)
    .eq('endpoint', cleanEndpoint);

  if (error) {
    if (isMissingPushTableError(error)) {
      return { ok: false, status: 503, tableMissing: true, error: 'មិនទាន់មានតារាង push_subscriptions ទេ។' };
    }
    return { ok: false, status: 500, error: 'មិនអាចបិទ Web Push បានទេ។' };
  }
  return { ok: true, status: 200 };
}

export async function getPushPreferencesForUser(
  ownerId: string,
  endpoint: string,
): Promise<{
  ok: boolean;
  subscribed: boolean;
  notifyChat: boolean;
  notifyComment: boolean;
  tableMissing?: boolean;
  error?: string;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, subscribed: false, notifyChat: true, notifyComment: true, error: 'Supabase unavailable' };
  }
  const cleanEndpoint = endpoint.trim();
  if (!cleanEndpoint) {
    return { ok: true, subscribed: false, notifyChat: true, notifyComment: true };
  }
  const { data, error } = await admin
    .from('push_subscriptions')
    .select('id, notify_chat, notify_comment')
    .eq('owner_id', ownerId)
    .eq('endpoint', cleanEndpoint)
    .maybeSingle();

  if (error) {
    if (isMissingPushTableError(error)) {
      return { ok: false, subscribed: false, notifyChat: true, notifyComment: true, tableMissing: true };
    }
    return { ok: false, subscribed: false, notifyChat: true, notifyComment: true, error: 'Query failed' };
  }
  if (!data) {
    return { ok: true, subscribed: false, notifyChat: true, notifyComment: true };
  }
  const row = data as Record<string, unknown>;
  return {
    ok: true,
    subscribed: true,
    notifyChat: row['notify_chat'] !== false,
    notifyComment: row['notify_comment'] !== false,
  };
}

export async function updatePushPreferencesForUser(params: {
  ownerId: string;
  endpoint: string;
  notifyChat?: boolean;
  notifyComment?: boolean;
}): Promise<{ ok: boolean; status: number; error?: string; tableMissing?: boolean }> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'ប្រព័ន្ធទិន្នន័យមិនទាន់រួចរាល់។' };
  }
  const cleanEndpoint = params.endpoint.trim();
  if (!cleanEndpoint) {
    return { ok: false, status: 400, error: 'Missing endpoint' };
  }
  const patch: Record<string, boolean> = {};
  if (typeof params.notifyChat === 'boolean') patch['notify_chat'] = params.notifyChat;
  if (typeof params.notifyComment === 'boolean') patch['notify_comment'] = params.notifyComment;
  if (Object.keys(patch).length === 0) {
    return { ok: true, status: 200 };
  }
  const { error } = await admin
    .from('push_subscriptions')
    .update(patch)
    .eq('owner_id', params.ownerId)
    .eq('endpoint', cleanEndpoint);

  if (error) {
    if (isMissingPushTableError(error)) {
      return { ok: false, status: 503, tableMissing: true, error: 'មិនទាន់មានតារាង push_subscriptions ទេ។' };
    }
    return { ok: false, status: 500, error: 'មិនអាចរក្សាទុកជម្រើស Web Push បានទេ។' };
  }
  return { ok: true, status: 200 };
}

interface PushPayload {
  kind: 'chat' | 'comment' | 'test';
  title: string;
  body: string;
  url: string;
  tag: string;
}

async function sendToSubscriptions(
  ownerIds: string[],
  kind: 'chat' | 'comment' | 'test',
  payload: PushPayload,
): Promise<{ sent: number; failed: number; removed: number; tableMissing?: boolean }> {
  if (ownerIds.length === 0 || !ensureVapidConfigured()) {
    return { sent: 0, failed: 0, removed: 0 };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  let query = admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, notify_chat, notify_comment')
    .in('owner_id', Array.from(new Set(ownerIds)));

  if (kind === 'chat') {
    query = query.eq('notify_chat', true);
  } else if (kind === 'comment') {
    query = query.eq('notify_comment', true);
  }

  const { data, error } = await query;
  if (error) {
    if (isMissingPushTableError(error)) {
      return { sent: 0, failed: 0, removed: 0, tableMissing: true };
    }
    return { sent: 0, failed: 0, removed: 0 };
  }

  const rows = (data || []) as Array<Record<string, unknown>>;
  if (rows.length === 0) {
    return { sent: 0, failed: 0, removed: 0 };
  }

  const encodedPayload = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    rows.map(async (row) => {
      const id = String(row['id'] || '');
      const endpoint = String(row['endpoint'] || '');
      const p256dh = String(row['p256dh'] || '');
      const auth = String(row['auth'] || '');
      if (!isAllowedPushEndpoint(endpoint) || !p256dh || !auth) return;

      const subscription: webPush.PushSubscription = {
        endpoint,
        keys: { p256dh, auth },
      };

      try {
        await webPush.sendNotification(subscription, encodedPayload, {
          TTL: 3600,
          urgency: kind === 'chat' ? 'high' : 'normal',
        });
        sent += 1;
      } catch (err) {
        failed += 1;
        const statusCode =
          err && typeof err === 'object' && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          if (id) expiredIds.push(id);
        }
      }
    }),
  );

  if (expiredIds.length > 0) {
    await admin.from('push_subscriptions').delete().in('id', expiredIds);
  }

  return { sent, failed, removed: expiredIds.length };
}

export async function sendTestWebPushToUser(ownerId: string): Promise<{
  ok: boolean;
  status: number;
  sent?: number;
  error?: string;
  tableMissing?: boolean;
}> {
  if (!ensureVapidConfigured()) {
    return {
      ok: false,
      status: 503,
      error: 'មិនទាន់កំណត់ VAPID_PUBLIC_KEY និង VAPID_PRIVATE_KEY លើ Server ទេ។',
    };
  }
  const result = await sendToSubscriptions([ownerId], 'test', {
    kind: 'test',
    title: 'PagePulse — សាកល្បង Web Push',
    body: 'ប្រព័ន្ធដំណឹងក្រៅ Browser ដំណើរការល្អហើយ!',
    url: '/?open=live-chat',
    tag: 'pagepulse-test',
  });
  if (result.tableMissing) {
    return {
      ok: false,
      status: 503,
      tableMissing: true,
      error: 'មិនទាន់មានតារាង push_subscriptions ក្នុង Supabase ទេ។',
    };
  }
  if (result.sent === 0) {
    return {
      ok: false,
      status: 400,
      error: 'មិនទាន់មានឧបករណ៍ណាបានបើក Web Push សម្រាប់គណនីនេះទេ។',
    };
  }
  return { ok: true, status: 200, sent: result.sent };
}

export async function dispatchWebPushForWebhookChat(events: Array<{
  fbPageId: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  actorName?: string;
  message?: string;
  isReply?: boolean;
}>): Promise<void> {
  if (!ensureVapidConfigured()) return;
  const admin = getSupabaseAdmin();
  if (!admin) return;

  const incoming = events.filter((e) => e.interactionType === 'chat' && !e.isReply && e.fbPageId);
  for (const ev of incoming) {
    try {
      const targetPages = await getActivePagesByFbId(admin, ev.fbPageId);
      if (targetPages.length === 0) continue;
      const actor = sanitizeLabel(ev.actorName, 60) || 'អតិថិជន';
      const snippet = sanitizeLabel(ev.message, 120) || 'បានផ្ញើសារថ្មីចូល Messenger';
      const byOwner = new Map<string, string>();
      for (const page of targetPages) {
        if (!byOwner.has(page.ownerId)) {
          byOwner.set(page.ownerId, page.name || 'Facebook Page');
        }
      }
      await Promise.all(
        Array.from(byOwner.entries()).map(([ownerId, pageName]) =>
          sendToSubscriptions([ownerId], 'chat', {
            kind: 'chat',
            title: `Chat ថ្មី · ${pageName}`,
            body: `${actor}: ${snippet}`,
            url: '/?open=live-chat',
            tag: `chat-${ev.fbPageId}-${ev.externalId}`.slice(0, 80),
          }),
        ),
      );
    } catch {
      // Never break webhook response
    }
  }
}

export async function dispatchWebPushForWebhookComments(comments: Array<{
  fbPageId: string;
  commentId: string;
  commenterName?: string;
  message?: string;
}>): Promise<void> {
  if (!ensureVapidConfigured()) return;
  const admin = getSupabaseAdmin();
  if (!admin) return;

  for (const cmt of comments) {
    if (!cmt.fbPageId || !cmt.commentId) continue;
    try {
      const targetPages = await getActivePagesByFbId(admin, cmt.fbPageId, true);
      if (targetPages.length === 0) continue;
      const actor = sanitizeLabel(cmt.commenterName, 60) || 'អតិថិជន Facebook';
      const snippet = sanitizeLabel(cmt.message, 120) || 'បាន Comment លើ Post របស់អ្នក';
      const byOwner = new Map<string, string>();
      for (const page of targetPages) {
        if (!byOwner.has(page.ownerId)) {
          byOwner.set(page.ownerId, page.name || 'Facebook Page');
        }
      }
      await Promise.all(
        Array.from(byOwner.entries()).map(([ownerId, pageName]) =>
          sendToSubscriptions([ownerId], 'comment', {
            kind: 'comment',
            title: `Comment ថ្មី · ${pageName}`,
            body: `${actor}: ${snippet}`,
            url: '/?open=live-comments',
            tag: `cmt-${cmt.fbPageId}-${cmt.commentId}`.slice(0, 80),
          }),
        ),
      );
    } catch {
      // Never break webhook response
    }
  }
}
