import fs from 'node:fs';
import path from 'node:path';
import {
  cert,
  getApp,
  getApps,
  initializeApp,
  type App,
  type ServiceAccount,
} from 'firebase-admin/app';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';
import type { WebhookRealtimeEvent } from './realtimeHub.ts';

const DEFAULT_DATABASE_ID = 'ai-studio-pagepulse-0025f58e-c966-4f88-b41e-9941ef37c319';
const DEFAULT_TZ_OFFSET_MINUTES = -420; // Cambodia (UTC+7)
const PAGES_CACHE_TTL_MS = 30_000;
const INTERACTION_COLLECTION = 'pageInteractions';
const PAGES_COLLECTION = 'pages';

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface RawServiceAccountJson {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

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

const globalAdminState = globalThis as typeof globalThis & {
  __pagepulseFirebaseAdminApp?: App | null;
  __pagepulseFirebaseAdminDb?: Firestore | null;
  __pagepulseFirebaseAdminInitFailed?: boolean;
  __pagepulseAdminPageCache?: Map<string, PageCacheEntry>;
};

const pageCache = (globalAdminState.__pagepulseAdminPageCache ??= new Map());

function readAppletConfig(): { projectId?: string; firestoreDatabaseId?: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return {};
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: unknown;
      firestoreDatabaseId?: unknown;
    };
    return {
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId.trim() : undefined,
      firestoreDatabaseId:
        typeof parsed.firestoreDatabaseId === 'string'
          ? parsed.firestoreDatabaseId.trim()
          : undefined,
    };
  } catch {
    return {};
  }
}

function parseServiceAccountFromEnv(): (ServiceAccount & { projectId: string }) | null {
  let raw = (process.env['FIREBASE_SERVICE_ACCOUNT_JSON'] || '').trim();
  if (!raw) return null;

  // Strip wrapping shell quotes if accidentally included in env UI
  if (
    (raw.startsWith("'") && raw.endsWith("'")) ||
    (raw.startsWith('"') && raw.endsWith('"'))
  ) {
    raw = raw.slice(1, -1).trim();
  }

  let jsonText = raw;
  if (!raw.startsWith('{')) {
    try {
      const decoded = Buffer.from(raw, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        jsonText = decoded;
      }
    } catch {
      return null;
    }
  }

  let parsed: RawServiceAccountJson;
  try {
    parsed = JSON.parse(jsonText) as RawServiceAccountJson;
  } catch {
    console.error('[firebaseAdmin] Invalid FIREBASE_SERVICE_ACCOUNT_JSON format.');
    return null;
  }

  const projectId = (parsed.project_id || '').trim();
  const clientEmail = (parsed.client_email || '').trim();
  const privateKey = (parsed.private_key || '').replace(/\\n/g, '\n').trim();

  if (!projectId || !clientEmail || !privateKey) {
    console.error(
      '[firebaseAdmin] FIREBASE_SERVICE_ACCOUNT_JSON missing project_id, client_email, or private_key.',
    );
    return null;
  }

  return { projectId, clientEmail, privateKey };
}

function getAdminFirestore(): Firestore | null {
  if (globalAdminState.__pagepulseFirebaseAdminDb) {
    return globalAdminState.__pagepulseFirebaseAdminDb;
  }
  if (globalAdminState.__pagepulseFirebaseAdminInitFailed) {
    return null;
  }

  const creds = parseServiceAccountFromEnv();
  if (!creds) {
    return null;
  }

  try {
    const appletConfig = readAppletConfig();
    const databaseId =
      (process.env['FIREBASE_DATABASE_ID'] || '').trim() ||
      appletConfig.firestoreDatabaseId ||
      DEFAULT_DATABASE_ID;

    const app = getApps().length
      ? getApp()
      : initializeApp({
          credential: cert(creds),
          projectId: creds.projectId || appletConfig.projectId,
        });

    const db =
      databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);

    globalAdminState.__pagepulseFirebaseAdminApp = app;
    globalAdminState.__pagepulseFirebaseAdminDb = db;
    return db;
  } catch (err) {
    globalAdminState.__pagepulseFirebaseAdminInitFailed = true;
    console.error(
      '[firebaseAdmin] Initialization failed:',
      err instanceof Error ? err.message : 'Unknown error',
    );
    return null;
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean((process.env['FIREBASE_SERVICE_ACCOUNT_JSON'] || '').trim());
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

async function getActivePagesByFbId(
  db: Firestore,
  fbPageId: string,
): Promise<AdminCachedPage[]> {
  const cached = pageCache.get(fbPageId);
  if (cached && Date.now() - cached.fetchedAtMs < PAGES_CACHE_TTL_MS) {
    return cached.pages;
  }

  const snap = await db.collection(PAGES_COLLECTION).where('fbPageId', '==', fbPageId).get();
  const pages: AdminCachedPage[] = [];
  for (const docSnap of snap.docs) {
    const d = docSnap.data();
    if (d['isActive'] === false || d['autoSyncEnabled'] === false) continue;
    const ownerId = typeof d['ownerId'] === 'string' ? d['ownerId'].trim() : '';
    if (!ownerId || !ID_PATTERN.test(ownerId) || !ID_PATTERN.test(docSnap.id)) continue;
    pages.push({
      id: docSnap.id,
      ownerId,
      fbPageId,
      name: sanitizeText(d['name'], 80) || 'Facebook Page',
    });
  }

  pageCache.set(fbPageId, { fetchedAtMs: Date.now(), pages });
  return pages;
}

export function webhookEventKey(ev: Pick<WebhookRealtimeEvent, 'fbPageId' | 'externalId' | 'occurredAt'>): string {
  return `${ev.fbPageId}|${ev.externalId}|${ev.occurredAt}`;
}

export async function persistWebhookEventsToFirestore(
  events: WebhookRealtimeEvent[],
): Promise<{ savedCount: number; savedEventKeys: Set<string>; failedCount: number }> {
  const savedEventKeys = new Set<string>();
  const chatEvents = events.filter((ev) => ev.interactionType === 'chat' && ev.fbPageId);
  if (chatEvents.length === 0) {
    return { savedCount: 0, savedEventKeys, failedCount: 0 };
  }

  const db = getAdminFirestore();
  if (!db) {
    return { savedCount: 0, savedEventKeys, failedCount: 0 };
  }

  let savedCount = 0;
  let failedCount = 0;

  for (const ev of chatEvents) {
    try {
      const targetPages = await getActivePagesByFbId(db, ev.fbPageId);
      if (targetPages.length === 0) {
        continue;
      }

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
        let existingDocId: string | null = null;
        let existingData: Record<string, unknown> | null = null;

        const directSnap = await db.collection(INTERACTION_COLLECTION).doc(directId).get();
        if (directSnap.exists) {
          existingDocId = directSnap.id;
          existingData = directSnap.data() ?? null;
        }
        const directActorName =
          existingData && typeof existingData['actorName'] === 'string'
            ? existingData['actorName']
            : '';
        if (actorId && (!existingData || isGenericActorName(directActorName))) {
          // Single-field equality query (no composite index required) to prefer canonical real-named thread
          const actorSnap = await db
            .collection(INTERACTION_COLLECTION)
            .where('actorId', '==', actorId)
            .limit(20)
            .get();
          let bestScore = -1;
          let bestOccurred = '';
          for (const candidate of actorSnap.docs) {
            const cd = candidate.data();
            if (cd['pageId'] !== page.id || cd['interactionType'] !== 'chat') continue;
            const cExt = typeof cd['externalId'] === 'string' ? cd['externalId'] : '';
            const cName = typeof cd['actorName'] === 'string' ? cd['actorName'] : '';
            const cOcc = typeof cd['occurredAt'] === 'string' ? cd['occurredAt'] : '';
            const score =
              (!isGenericActorName(cName) ? 2 : 0) + (!cExt.startsWith('chat_psid_') ? 1 : 0);
            if (!existingData || score > bestScore || (score === bestScore && cOcc > bestOccurred)) {
              existingDocId = candidate.id;
              existingData = cd;
              bestScore = score;
              bestOccurred = cOcc;
            }
          }
        }

        const existingActorName =
          existingData && typeof existingData['actorName'] === 'string'
            ? existingData['actorName']
            : '';
        const resolvedActorName = !isGenericActorName(existingActorName)
          ? existingActorName.trim().slice(0, 120)
          : !isGenericActorName(ev.actorName)
            ? sanitizeText(ev.actorName, 120)
            : 'អតិថិជន Messenger';

        const existingRepliedAt =
          existingData && typeof existingData['repliedAt'] === 'string'
            ? existingData['repliedAt']
            : '';
        const existingIsNewerReply =
          !isReply && Boolean(existingRepliedAt && existingRepliedAt > occurredAt);

        const existingDate =
          existingData && typeof existingData['date'] === 'string' && DATE_PATTERN.test(existingData['date'])
            ? existingData['date']
            : '';
        const existingExternalId =
          existingData && typeof existingData['externalId'] === 'string' && ID_PATTERN.test(existingData['externalId'])
            ? existingData['externalId']
            : rawExternalId;

        const existingMessage =
          existingData && typeof existingData['message'] === 'string' ? existingData['message'] : '';
        const existingOccurredAt =
          existingData && typeof existingData['occurredAt'] === 'string'
            ? existingData['occurredAt']
            : '';
        const existingPermalink =
          existingData && typeof existingData['permalinkUrl'] === 'string'
            ? existingData['permalinkUrl']
            : '';
        const existingResponderId =
          existingData && typeof existingData['responderId'] === 'string'
            ? existingData['responderId']
            : '';
        const existingResponderName =
          existingData && typeof existingData['responderName'] === 'string'
            ? existingData['responderName']
            : '';
        const existingReplyMessage =
          existingData && typeof existingData['replyMessage'] === 'string'
            ? existingData['replyMessage']
            : '';
        const existingReplyToName =
          existingData && typeof existingData['replyToName'] === 'string'
            ? existingData['replyToName']
            : '';
        const existingMediaType = sanitizeMediaType(existingData?.['mediaType']);
        const existingMediaUrl =
          existingData && typeof existingData['mediaUrl'] === 'string'
            ? existingData['mediaUrl']
            : '';
        const existingMediaPreviewUrl =
          existingData && typeof existingData['mediaPreviewUrl'] === 'string'
            ? existingData['mediaPreviewUrl']
            : '';
        const existingMediaName =
          existingData && typeof existingData['mediaName'] === 'string'
            ? existingData['mediaName']
            : '';
        const existingLatestSenderRole =
          existingData && typeof existingData['latestSenderRole'] === 'string'
            ? existingData['latestSenderRole']
            : '';
        const existingLatestSenderName =
          existingData && typeof existingData['latestSenderName'] === 'string'
            ? existingData['latestSenderName']
            : '';

        const nextMessage = isReply ? existingMessage || msgText : msgText || existingMessage;
        const nextOccurredAt = isReply ? existingOccurredAt || occurredAt : occurredAt;
        const nextPermalink = permalinkUrl || existingPermalink;
        const nextResponderId = isReply
          ? (ev.responderId || ev.fbPageId).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
          : existingResponderId;
        const nextResponderName = isReply
          ? sanitizeText(ev.responderName || 'Page', 120)
          : existingResponderName;
        const nextReplyMessage = isReply ? replyText : existingReplyMessage;
        const nextRepliedAt = isReply
          ? sanitizeText(ev.repliedAt || occurredAt, 40)
          : existingRepliedAt;
        const nextMediaType = mediaType || existingMediaType;
        const nextMediaUrl = mediaUrl || existingMediaUrl;
        const nextLatestSenderRole: 'customer' | 'responder' =
          isReply || existingIsNewerReply ? 'responder' : 'customer';
        const nextLatestSenderName = isReply
          ? sanitizeText(ev.responderName || 'Page', 120)
          : existingIsNewerReply
            ? existingLatestSenderName || existingResponderName || 'Page'
            : resolvedActorName;

        const docId = existingDocId || directId;
        const docRef = db.collection(INTERACTION_COLLECTION).doc(docId);

        if (existingData) {
          const unchanged =
            existingActorName === resolvedActorName &&
            (typeof existingData['actorId'] === 'string' ? existingData['actorId'] : '') ===
              (actorId || (typeof existingData['actorId'] === 'string' ? existingData['actorId'] : '')) &&
            existingMessage === nextMessage &&
            existingOccurredAt === nextOccurredAt &&
            existingPermalink === nextPermalink &&
            (typeof existingData['pageName'] === 'string' ? existingData['pageName'] : '') === page.name &&
            existingResponderId === nextResponderId &&
            existingResponderName === nextResponderName &&
            existingReplyMessage === nextReplyMessage &&
            existingRepliedAt === nextRepliedAt &&
            existingMediaType === nextMediaType &&
            isSameMediaUrl(existingMediaUrl, nextMediaUrl) &&
            existingLatestSenderRole === nextLatestSenderRole &&
            existingLatestSenderName === nextLatestSenderName;

          if (unchanged) {
            handledAnyPage = true;
            continue;
          }

          await docRef.update({
            actorId:
              actorId ||
              (typeof existingData['actorId'] === 'string' ? existingData['actorId'] : ''),
            actorName: resolvedActorName,
            message: nextMessage,
            occurredAt: nextOccurredAt,
            permalinkUrl: nextPermalink,
            pageName: page.name,
            responderId: nextResponderId,
            responderName: nextResponderName,
            replyMessage: nextReplyMessage,
            repliedAt: nextRepliedAt,
            replyToName: existingReplyToName,
            mediaType: nextMediaType,
            mediaUrl: nextMediaUrl,
            mediaPreviewUrl: existingMediaPreviewUrl,
            mediaName: existingMediaName,
            latestSenderRole: nextLatestSenderRole,
            latestSenderName: nextLatestSenderName,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          await docRef.set({
            ownerId: page.ownerId,
            pageId: page.id,
            fbPageId: page.fbPageId.slice(0, 64),
            pageName: page.name,
            interactionType: 'chat',
            externalId: existingExternalId,
            actorId,
            actorName: resolvedActorName,
            message: nextMessage,
            date: existingDate || toLocalDateKey(occurredAt),
            occurredAt: nextOccurredAt,
            permalinkUrl: nextPermalink,
            responderId: nextResponderId,
            responderName: nextResponderName,
            replyMessage: nextReplyMessage,
            repliedAt: nextRepliedAt,
            replyToName: '',
            mediaType: nextMediaType,
            mediaUrl: nextMediaUrl,
            mediaPreviewUrl: '',
            mediaName: '',
            latestSenderRole: nextLatestSenderRole,
            latestSenderName: nextLatestSenderName,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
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
        `[firebaseAdmin] Failed to persist webhook event for page ${ev.fbPageId}:`,
        err instanceof Error ? err.message : 'Unknown error',
      );
    }
  }

  return { savedCount, savedEventKeys, failedCount };
}
