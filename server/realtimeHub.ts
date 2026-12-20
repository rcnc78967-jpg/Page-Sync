import crypto from 'node:crypto';
import type { Response } from 'express';
import type { SyncedInteractionItem } from './facebookGraph.ts';

export interface WebhookPageActivity {
  fbPageId: string;
  lastEventAtMs: number;
  lastEventType: 'chat' | 'comment';
  eventCount: number;
}

export interface WebhookRealtimeEvent {
  fbPageId: string;
  interactionType: 'chat' | 'comment';
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  occurredAt: string;
  isReply: boolean;
  responderId?: string;
  responderName?: string;
  replyMessage?: string;
  repliedAt?: string;
  permalinkUrl?: string;
  mediaType?: '' | 'image' | 'video' | 'audio' | 'sticker' | 'file';
  mediaUrl?: string;
}

interface SseClientEntry {
  id: string;
  res: Response;
  getPageIds: () => Set<string>;
}

const globalHub = globalThis as typeof globalThis & {
  __pagepulseSseClients?: Map<string, SseClientEntry>;
  __pagepulseWebhookActivity?: Map<string, WebhookPageActivity>;
  __pagepulseRecentWebhookEvents?: Map<string, WebhookRealtimeEvent[]>;
};

const sseClients = (globalHub.__pagepulseSseClients ??= new Map());
const webhookActivityByPage = (globalHub.__pagepulseWebhookActivity ??= new Map());
const recentWebhookEventsByPage = (globalHub.__pagepulseRecentWebhookEvents ??= new Map());

const MAX_RECENT_EVENTS_PER_PAGE = 50;
const WEBHOOK_ACTIVE_WINDOW_MS = 15 * 60 * 1000;

export function getWebhookVerifyToken(): string {
  const explicit = (process.env['FACEBOOK_WEBHOOK_VERIFY_TOKEN'] || '').trim();
  if (explicit) return explicit;
  const appSecret = (process.env['FACEBOOK_APP_SECRET'] || '').trim();
  if (appSecret) {
    return `pp_${crypto
      .createHmac('sha256', appSecret)
      .update('pagepulse-webhook-verify-v1', 'utf8')
      .digest('hex')
      .slice(0, 24)}`;
  }
  return 'pagepulse_webhook_verify';
}

export function verifyMetaWebhookSignature(
  rawBody: Buffer | undefined,
  signatureHeader: string | undefined,
  appSecret: string,
): boolean {
  if (!appSecret) return false;
  if (!rawBody || !signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const expected = `sha256=${crypto
    .createHmac('sha256', appSecret)
    .update(rawBody)
    .digest('hex')}`;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signatureHeader.trim(), 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function registerSseClient(
  res: Response,
  getPageIds: () => Set<string>,
): string {
  const id = crypto.randomBytes(12).toString('hex');
  sseClients.set(id, { id, res, getPageIds });
  return id;
}

export function unregisterSseClient(clientId: string): void {
  sseClients.delete(clientId);
}

export function sendSseEvent(
  res: Response,
  eventName: string,
  payload: unknown,
): void {
  if (res.writableEnded || res.destroyed) return;
  try {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // Client disconnected
  }
}

export function broadcastPageUpdateToSse(
  fbPageId: string,
  payload: Record<string, unknown>,
): number {
  let delivered = 0;
  for (const [id, client] of sseClients.entries()) {
    if (client.res.writableEnded || client.res.destroyed) {
      sseClients.delete(id);
      continue;
    }
    const pageIds = client.getPageIds();
    if (pageIds.size === 0 || pageIds.has(fbPageId)) {
      sendSseEvent(client.res, 'page_update', {
        fbPageId,
        ...payload,
      });
      delivered += 1;
    }
  }
  return delivered;
}

export function isWebhookActiveForPage(fbPageId: string): boolean {
  const activity = webhookActivityByPage.get(fbPageId);
  if (!activity) return false;
  return Date.now() - activity.lastEventAtMs <= WEBHOOK_ACTIVE_WINDOW_MS;
}

export function getWebhookSummaryForPages(fbPageIds: Iterable<string>): {
  activePages: number;
  lastEventAt: string | null;
} {
  let activePages = 0;
  let latestMs = 0;
  const now = Date.now();
  for (const id of fbPageIds) {
    const act = webhookActivityByPage.get(id);
    if (!act) continue;
    if (now - act.lastEventAtMs <= WEBHOOK_ACTIVE_WINDOW_MS) {
      activePages += 1;
    }
    if (act.lastEventAtMs > latestMs) {
      latestMs = act.lastEventAtMs;
    }
  }
  return {
    activePages,
    lastEventAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
  };
}

function recordWebhookEvent(event: WebhookRealtimeEvent): void {
  const existingAct = webhookActivityByPage.get(event.fbPageId);
  webhookActivityByPage.set(event.fbPageId, {
    fbPageId: event.fbPageId,
    lastEventAtMs: Date.now(),
    lastEventType: event.interactionType,
    eventCount: (existingAct?.eventCount ?? 0) + 1,
  });

  const list = recentWebhookEventsByPage.get(event.fbPageId) ?? [];
  list.unshift(event);
  if (list.length > MAX_RECENT_EVENTS_PER_PAGE) {
    list.length = MAX_RECENT_EVENTS_PER_PAGE;
  }
  recentWebhookEventsByPage.set(event.fbPageId, list);
}

export function getRecentWebhookInteractions(
  fbPageId: string,
  tzOffsetMinutes: number,
  targetDates: Set<string>,
): SyncedInteractionItem[] {
  const list = recentWebhookEventsByPage.get(fbPageId);
  if (!list || list.length === 0) return [];
  const results: SyncedInteractionItem[] = [];
  for (const ev of list) {
    const ms = Date.parse(ev.occurredAt);
    if (Number.isNaN(ms)) continue;
    const localMs = ms - tzOffsetMinutes * 60 * 1000;
    const d = new Date(localMs);
    const dateKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    if (!targetDates.has(dateKey)) continue;
    results.push({
      fbPageId: ev.fbPageId,
      interactionType: ev.interactionType,
      externalId: ev.externalId,
      actorId: ev.actorId,
      actorName: ev.actorName,
      message: ev.message,
      date: dateKey,
      occurredAt: ev.occurredAt,
      permalinkUrl: ev.permalinkUrl || '',
      responderId: ev.responderId || '',
      responderName: ev.responderName || '',
      replyMessage: ev.replyMessage || '',
      repliedAt: ev.repliedAt || '',
      replyToName: '',
      mediaType: ev.mediaType || '',
      mediaUrl: ev.mediaUrl || '',
      latestSenderRole: ev.isReply ? 'responder' : 'customer',
      latestSenderName: ev.isReply ? ev.responderName || 'Page' : ev.actorName,
    });
  }
  return results;
}

interface MetaWebhookAttachment {
  type?: string;
  payload?: { url?: string };
}

interface MetaWebhookMessagingItem {
  sender?: { id?: string };
  recipient?: { id?: string };
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    attachments?: MetaWebhookAttachment[];
  };
  postback?: {
    title?: string;
  };
}

interface MetaWebhookChangeItem {
  field?: string;
  value?: {
    item?: string;
    verb?: string;
    comment_id?: string;
    parent_id?: string;
    post_id?: string;
    created_time?: number | string;
    message?: string;
    from?: { id?: string; name?: string };
    post?: { permalink_url?: string };
    photo?: string;
    video?: string;
  };
}

interface MetaWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    time?: number;
    messaging?: MetaWebhookMessagingItem[];
    changes?: MetaWebhookChangeItem[];
  }>;
}

function mapAttachmentType(raw?: string): '' | 'image' | 'video' | 'audio' | 'sticker' | 'file' {
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (lower === 'image') return 'image';
  if (lower === 'video') return 'video';
  if (lower === 'audio') return 'audio';
  if (lower === 'sticker') return 'sticker';
  return 'file';
}

function toIsoTimestamp(raw: number | string | undefined): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const num = Number(raw);
    if (!Number.isNaN(num) && Number.isFinite(num)) {
      const ms = num > 1e12 ? num : num * 1000;
      return new Date(ms).toISOString();
    }
    const parsed = Date.parse(raw);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

export function processMetaWebhookPayload(
  payload: unknown,
  onPageDirty?: (fbPageId: string) => void,
): WebhookRealtimeEvent[] {
  const data = payload as MetaWebhookPayload | null;
  if (!data || data.object !== 'page' || !Array.isArray(data.entry)) {
    return [];
  }

  const emitted: WebhookRealtimeEvent[] = [];

  for (const entry of data.entry) {
    const fbPageId = (entry.id || '').trim();
    if (!fbPageId || !/^[0-9]+$/.test(fbPageId)) continue;

    // 1. Messenger real-time messages & echoes
    if (Array.isArray(entry.messaging)) {
      for (const m of entry.messaging) {
        const msgText = (m.message?.text || m.postback?.title || '').trim();
        const firstAtt = m.message?.attachments?.[0];
        if (!msgText && !firstAtt) continue;

        const isEcho = Boolean(m.message?.is_echo || m.sender?.id === fbPageId);
        const customerId = isEcho ? m.recipient?.id || '' : m.sender?.id || '';
        const occurredAt = toIsoTimestamp(m.timestamp ?? entry.time);
        const externalId = `chat_psid_${customerId || m.message?.mid || Date.now()}`.replace(
          /[^a-zA-Z0-9_-]/g,
          '_',
        );

        const ev: WebhookRealtimeEvent = {
          fbPageId,
          interactionType: 'chat',
          externalId,
          actorId: customerId,
          actorName: customerId ? `អតិថិជន Messenger` : 'អតិថិជន Messenger',
          message: msgText.slice(0, 300),
          occurredAt,
          isReply: isEcho,
          ...(isEcho
            ? {
                responderId: fbPageId,
                responderName: 'Page',
                replyMessage: msgText.slice(0, 300),
                repliedAt: occurredAt,
              }
            : {}),
          mediaType: mapAttachmentType(firstAtt?.type),
          mediaUrl: firstAtt?.payload?.url || '',
        };

        recordWebhookEvent(ev);
        emitted.push(ev);
        onPageDirty?.(fbPageId);
        broadcastPageUpdateToSse(fbPageId, {
          reason: 'webhook_chat',
          event: ev,
          receivedAt: new Date().toISOString(),
        });
      }
    }

    // 2. Page Feed Comments (customer comments + replies)
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        if (change.field !== 'feed' || !change.value) continue;
        const val = change.value;
        if (val.item !== 'comment') continue;
        if (val.verb === 'remove' || val.verb === 'hide') continue;

        const commentId = (val.comment_id || '').trim();
        if (!commentId) continue;

        const fromId = (val.from?.id || '').trim();
        const fromName = (val.from?.name || '').trim();
        const isPageReply = Boolean(fromId && fromId === fbPageId);
        const occurredAt = toIsoTimestamp(val.created_time ?? entry.time);
        const targetId =
          isPageReply && val.parent_id ? val.parent_id : commentId;
        const externalId = `cmt_${targetId}`.replace(/[^a-zA-Z0-9_-]/g, '_');

        const ev: WebhookRealtimeEvent = {
          fbPageId,
          interactionType: 'comment',
          externalId,
          actorId: isPageReply ? '' : fromId,
          actorName: isPageReply ? 'អ្នកប្រើប្រាស់ Facebook' : fromName || 'អ្នកប្រើប្រាស់ Facebook',
          message: (val.message || '').trim().slice(0, 300),
          occurredAt,
          isReply: isPageReply,
          ...(isPageReply
            ? {
                responderId: fromId,
                responderName: fromName || 'Page',
                replyMessage: (val.message || '').trim().slice(0, 300),
                repliedAt: occurredAt,
              }
            : {}),
          permalinkUrl: val.post?.permalink_url || '',
          mediaType: val.photo ? 'image' : val.video ? 'video' : '',
          mediaUrl: val.photo || val.video || '',
        };

        recordWebhookEvent(ev);
        emitted.push(ev);
        onPageDirty?.(fbPageId);
        broadcastPageUpdateToSse(fbPageId, {
          reason: 'webhook_comment',
          event: ev,
          receivedAt: new Date().toISOString(),
        });
      }
    }
  }

  return emitted;
}
