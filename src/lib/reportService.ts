import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  clampInt,
  sanitizeText,
  SCHEMA_LIMITS,
  type ChatBot,
  type ChatBotInput,
  type ChatBotStep,
  type ChatBotStepType,
  type DailyReport,
  type DailyReportInput,
  type FacebookPage,
  type FacebookPageInput,
  type InteractionMediaType,
  type InteractionSenderRole,
  type MissedSlaAlert,
  type MissedSlaStatus,
  type PageInteraction,
  type SyncSource,
} from '../types/report';
import type { SyncedPageInteraction, SyncedPageMetric } from './facebookApi';

const PAGES_COLLECTION = 'pages';
const REPORTS_COLLECTION = 'dailyReports';
const INTERACTIONS_COLLECTION = 'pageInteractions';
const MISSED_SLA_COLLECTION = 'missedSlaAlerts';
const CHAT_BOTS_COLLECTION = 'chatBots';

export function subscribePages(
  uid: string,
  onData: (pages: FacebookPage[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, PAGES_COLLECTION),
    where('ownerId', '==', uid),
    limit(100),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: FacebookPage[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? ''),
          name: String(d.name ?? ''),
          category: String(d.category ?? ''),
          pageHandle: String(d.pageHandle ?? ''),
          fbPageId: String(d.fbPageId ?? ''),
          autoSyncEnabled: Boolean(d.autoSyncEnabled ?? false),
          lastSyncedAt: String(d.lastSyncedAt ?? ''),
          dailyChatTarget: Number(d.dailyChatTarget ?? 0),
          dailyCommentTarget: Number(d.dailyCommentTarget ?? 0),
          isActive: Boolean(d.isActive ?? true),
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      });
      items.sort((a, b) => a.name.localeCompare(b.name, 'km'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, PAGES_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export interface DateWindowOptions {
  minDate: string;
  rangeDays: number;
}

function getLimitForRangeDays(rangeDays: number): number {
  if (rangeDays <= 1) return 250;
  if (rangeDays <= 7) return 500;
  if (rangeDays <= 14) return 750;
  return 1000;
}

function getReportLimitForRangeDays(rangeDays: number): number {
  if (rangeDays <= 1) return 100;
  if (rangeDays <= 7) return 200;
  if (rangeDays <= 14) return 350;
  return 500;
}

function mapDailyReportDoc(id: string, d: DocumentData): DailyReport {
  const rawSource = d.syncSource === 'facebook' ? 'facebook' : 'manual';
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    pageId: String(d.pageId ?? ''),
    pageName: String(d.pageName ?? ''),
    date: String(d.date ?? ''),
    chatCount: Number(d.chatCount ?? 0),
    commentCount: Number(d.commentCount ?? 0),
    note: String(d.note ?? ''),
    syncSource: rawSource,
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

function sortDailyReports(items: DailyReport[]): DailyReport[] {
  items.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return a.pageName.localeCompare(b.pageName, 'km');
  });
  return items;
}

export function subscribeDailyReports(
  uid: string,
  options: DateWindowOptions,
  onData: (reports: DailyReport[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const maxDocs = getReportLimitForRangeDays(options.rangeDays);
  const indexedQuery = query(
    collection(db, REPORTS_COLLECTION),
    where('ownerId', '==', uid),
    where('date', '>=', options.minDate),
    limit(maxDocs),
  );

  let active = true;
  let fallbackUnsub: Unsubscribe | null = null;

  const primaryUnsub = onSnapshot(
    indexedQuery,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) =>
        mapDailyReportDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
      );
      onData(sortDailyReports(items));
    },
    (error) => {
      if (isMissingIndexError(error) && active) {
        console.warn(
          '[Firestore] Missing composite index (ownerId, date) on dailyReports; falling back to single-field query until index is created.',
          error,
        );
        const fallbackQuery = query(
          collection(db, REPORTS_COLLECTION),
          where('ownerId', '==', uid),
          limit(500),
        );
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          (snapshot) => {
            const items = snapshot.docs
              .map((docSnap) =>
                mapDailyReportDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
              )
              .filter((item) => !item.date || item.date >= options.minDate);
            onData(sortDailyReports(items));
          },
          (fallbackError) => {
            try {
              handleFirestoreError(fallbackError, OperationType.LIST, REPORTS_COLLECTION);
            } catch (wrapped) {
              onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          },
        );
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, REPORTS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  return () => {
    active = false;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

function isMissingIndexError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message) : '';
  return code === 'failed-precondition' || message.toLowerCase().includes('requires an index');
}

function mapPageInteractionDoc(id: string, d: DocumentData): PageInteraction {
  const interactionType = d.interactionType === 'chat' ? 'chat' : 'comment';
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    pageId: String(d.pageId ?? ''),
    fbPageId: String(d.fbPageId ?? ''),
    pageName: String(d.pageName ?? ''),
    interactionType,
    externalId: String(d.externalId ?? ''),
    actorId: String(d.actorId ?? ''),
    actorName: String(d.actorName ?? ''),
    message: String(d.message ?? ''),
    date: String(d.date ?? ''),
    occurredAt: String(d.occurredAt ?? ''),
    permalinkUrl: String(d.permalinkUrl ?? ''),
    responderId: String(d.responderId ?? ''),
    responderName: String(d.responderName ?? ''),
    replyMessage: String(d.replyMessage ?? ''),
    repliedAt: String(d.repliedAt ?? ''),
    replyToName: String(d.replyToName ?? ''),
    mediaType:
      d.mediaType === 'image' ||
      d.mediaType === 'video' ||
      d.mediaType === 'audio' ||
      d.mediaType === 'sticker' ||
      d.mediaType === 'file'
        ? d.mediaType
        : '',
    mediaUrl: String(d.mediaUrl ?? ''),
    mediaPreviewUrl: String(d.mediaPreviewUrl ?? ''),
    mediaName: String(d.mediaName ?? ''),
    latestSenderRole:
      d.latestSenderRole === 'customer' || d.latestSenderRole === 'responder'
        ? d.latestSenderRole
        : '',
    latestSenderName: String(d.latestSenderName ?? ''),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

function sortPageInteractions(items: PageInteraction[]): PageInteraction[] {
  items.sort((a, b) => {
    const aBase = a.occurredAt || a.date;
    const aLatest = a.repliedAt && a.repliedAt > aBase ? a.repliedAt : aBase;
    const bBase = b.occurredAt || b.date;
    const bLatest = b.repliedAt && b.repliedAt > bBase ? b.repliedAt : bBase;
    const timeCmp = bLatest.localeCompare(aLatest);
    if (timeCmp !== 0) return timeCmp;
    return a.actorName.localeCompare(b.actorName, 'km');
  });
  return items;
}

function mapMissedSlaAlertDoc(id: string, d: DocumentData): MissedSlaAlert {
  const interactionType = d.interactionType === 'chat' ? 'chat' : 'comment';
  const status: MissedSlaStatus = d.status === 'replied_late' ? 'replied_late' : 'unreplied';
  return {
    id,
    ownerId: String(d.ownerId ?? ''),
    pageId: String(d.pageId ?? ''),
    fbPageId: String(d.fbPageId ?? ''),
    pageName: String(d.pageName ?? ''),
    interactionId: String(d.interactionId ?? ''),
    interactionType,
    externalId: String(d.externalId ?? ''),
    actorId: String(d.actorId ?? ''),
    actorName: String(d.actorName ?? ''),
    message: String(d.message ?? ''),
    date: String(d.date ?? ''),
    occurredAt: String(d.occurredAt ?? ''),
    detectedOverdueAt: String(d.detectedOverdueAt ?? ''),
    responderId: String(d.responderId ?? ''),
    responderName: String(d.responderName ?? ''),
    replyMessage: String(d.replyMessage ?? ''),
    repliedAt: String(d.repliedAt ?? ''),
    status,
    durationMs: Number(d.durationMs ?? 0),
    permalinkUrl: String(d.permalinkUrl ?? ''),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

function sortMissedSlaAlerts(items: MissedSlaAlert[]): MissedSlaAlert[] {
  items.sort((a, b) => {
    const aTime = a.detectedOverdueAt || a.occurredAt || a.date;
    const bTime = b.detectedOverdueAt || b.occurredAt || b.date;
    return bTime.localeCompare(aTime);
  });
  return items;
}

export function subscribePageInteractions(
  uid: string,
  options: DateWindowOptions,
  onData: (interactions: PageInteraction[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const maxDocs = getLimitForRangeDays(options.rangeDays);
  const indexedQuery = query(
    collection(db, INTERACTIONS_COLLECTION),
    where('ownerId', '==', uid),
    where('date', '>=', options.minDate),
    limit(maxDocs),
  );

  let active = true;
  let fallbackUnsub: Unsubscribe | null = null;

  const primaryUnsub = onSnapshot(
    indexedQuery,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) =>
        mapPageInteractionDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
      );
      onData(sortPageInteractions(items));
    },
    (error) => {
      if (isMissingIndexError(error) && active) {
        console.warn(
          '[Firestore] Missing composite index (ownerId, date) on pageInteractions; falling back to single-field query until index is created.',
          error,
        );
        const fallbackQuery = query(
          collection(db, INTERACTIONS_COLLECTION),
          where('ownerId', '==', uid),
          limit(1000),
        );
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          (snapshot) => {
            const items = snapshot.docs
              .map((docSnap) =>
                mapPageInteractionDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
              )
              .filter((item) => !item.date || item.date >= options.minDate);
            onData(sortPageInteractions(items));
          },
          (fallbackError) => {
            try {
              handleFirestoreError(fallbackError, OperationType.LIST, INTERACTIONS_COLLECTION);
            } catch (wrapped) {
              onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          },
        );
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, INTERACTIONS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  return () => {
    active = false;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export function subscribeMissedSlaAlerts(
  uid: string,
  options: DateWindowOptions,
  onData: (alerts: MissedSlaAlert[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const maxDocs = getLimitForRangeDays(options.rangeDays);
  const indexedQuery = query(
    collection(db, MISSED_SLA_COLLECTION),
    where('ownerId', '==', uid),
    where('date', '>=', options.minDate),
    limit(maxDocs),
  );

  let active = true;
  let fallbackUnsub: Unsubscribe | null = null;

  const primaryUnsub = onSnapshot(
    indexedQuery,
    (snapshot) => {
      const items = snapshot.docs.map((docSnap) =>
        mapMissedSlaAlertDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
      );
      onData(sortMissedSlaAlerts(items));
    },
    (error) => {
      if (isMissingIndexError(error) && active) {
        console.warn(
          '[Firestore] Missing composite index (ownerId, date) on missedSlaAlerts; falling back to single-field query until index is created.',
          error,
        );
        const fallbackQuery = query(
          collection(db, MISSED_SLA_COLLECTION),
          where('ownerId', '==', uid),
          limit(1000),
        );
        fallbackUnsub = onSnapshot(
          fallbackQuery,
          (snapshot) => {
            const items = snapshot.docs
              .map((docSnap) =>
                mapMissedSlaAlertDoc(docSnap.id, docSnap.data() as Record<string, unknown>),
              )
              .filter((item) => !item.date || item.date >= options.minDate);
            onData(sortMissedSlaAlerts(items));
          },
          (fallbackError) => {
            try {
              handleFirestoreError(fallbackError, OperationType.LIST, MISSED_SLA_COLLECTION);
            } catch (wrapped) {
              onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
            }
          },
        );
        return;
      }
      try {
        handleFirestoreError(error, OperationType.LIST, MISSED_SLA_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );

  return () => {
    active = false;
    primaryUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

export async function createPage(uid: string, input: FacebookPageInput): Promise<string> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX);
  const category = sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX);
  const pageHandle = sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX);
  const fbPageId = sanitizeText(input.fbPageId ?? '', SCHEMA_LIMITS.FB_PAGE_ID_MAX);

  if (name.length < SCHEMA_LIMITS.PAGE_NAME_MIN) {
    throw new Error('សូមបញ្ចូលឈ្មោះ Page');
  }
  if (category.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new Error('សូមជ្រើសរើសប្រភេទ Page');
  }
  if (!SCHEMA_LIMITS.FB_PAGE_ID_PATTERN.test(fbPageId)) {
    throw new Error('លេខសម្គាល់ Facebook Page មិនត្រឹមត្រូវ');
  }

  const pageRef = doc(collection(db, PAGES_COLLECTION));
  const payload = {
    ownerId: uid,
    name,
    category,
    pageHandle,
    fbPageId,
    autoSyncEnabled: Boolean(fbPageId && input.autoSyncEnabled),
    dailyChatTarget: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    dailyCommentTarget: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    isActive: Boolean(input.isActive),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(pageRef, payload);
    return pageRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${PAGES_COLLECTION}/${pageRef.id}`);
  }
}

export async function updatePage(
  uid: string,
  pageId: string,
  previousName: string,
  input: FacebookPageInput,
): Promise<void> {
  const name = sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX);
  const category = sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX);
  const pageHandle = sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX);
  const fbPageId = sanitizeText(input.fbPageId ?? '', SCHEMA_LIMITS.FB_PAGE_ID_MAX);

  if (name.length < SCHEMA_LIMITS.PAGE_NAME_MIN) {
    throw new Error('សូមបញ្ចូលឈ្មោះ Page');
  }
  if (category.length < SCHEMA_LIMITS.CATEGORY_MIN) {
    throw new Error('សូមជ្រើសរើសប្រភេទ Page');
  }
  if (!SCHEMA_LIMITS.FB_PAGE_ID_PATTERN.test(fbPageId)) {
    throw new Error('លេខសម្គាល់ Facebook Page មិនត្រឹមត្រូវ');
  }

  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      name,
      category,
      pageHandle,
      fbPageId,
      autoSyncEnabled: Boolean(fbPageId && input.autoSyncEnabled),
      dailyChatTarget: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
      dailyCommentTarget: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
      isActive: Boolean(input.isActive),
      updatedAt: serverTimestamp(),
    });

    if (name !== previousName) {
      const q = query(
        collection(db, REPORTS_COLLECTION),
        where('ownerId', '==', uid),
        where('pageId', '==', pageId),
        limit(200),
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.update(d.ref, {
            pageName: name,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function togglePageActive(pageId: string, isActive: boolean): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function togglePageAutoSync(pageId: string, autoSyncEnabled: boolean): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    await updateDoc(pageRef, {
      autoSyncEnabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function deletePageAndReports(uid: string, pageId: string): Promise<void> {
  const pageRef = doc(db, PAGES_COLLECTION, pageId);
  try {
    const [reportsSnap, interactionsSnap, missedSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, REPORTS_COLLECTION),
          where('ownerId', '==', uid),
          where('pageId', '==', pageId),
          limit(200),
        ),
      ),
      getDocs(
        query(
          collection(db, INTERACTIONS_COLLECTION),
          where('ownerId', '==', uid),
          where('pageId', '==', pageId),
          limit(250),
        ),
      ),
      getDocs(
        query(
          collection(db, MISSED_SLA_COLLECTION),
          where('ownerId', '==', uid),
          where('pageId', '==', pageId),
          limit(250),
        ),
      ),
    ]);

    const batch = writeBatch(db);
    reportsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    interactionsSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    missedSnap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    batch.delete(pageRef);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${PAGES_COLLECTION}/${pageId}`);
  }
}

export async function deleteAllPagesAndData(uid: string, pageIds: string[]): Promise<void> {
  const BATCH_LIMIT = 400;

  const drainCollection = async (collectionName: string) => {
    while (true) {
      const snap = await getDocs(
        query(
          collection(db, collectionName),
          where('ownerId', '==', uid),
          limit(BATCH_LIMIT),
        ),
      );
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
      await batch.commit();
      if (snap.size < BATCH_LIMIT) break;
    }
  };

  try {
    await drainCollection(REPORTS_COLLECTION);
    await drainCollection(INTERACTIONS_COLLECTION);
    await drainCollection(MISSED_SLA_COLLECTION);

    if (pageIds.length > 0) {
      for (let i = 0; i < pageIds.length; i += BATCH_LIMIT) {
        const chunk = pageIds.slice(i, i + BATCH_LIMIT);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, PAGES_COLLECTION, id)));
        await batch.commit();
      }
    }
    await drainCollection(PAGES_COLLECTION);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, PAGES_COLLECTION);
  }
}

export function buildReportId(pageId: string, date: string): string {
  return `${pageId}_${date}`;
}

export async function upsertDailyReport(
  uid: string,
  page: FacebookPage,
  input: DailyReportInput,
): Promise<void> {
  if (!SCHEMA_LIMITS.DATE_PATTERN.test(input.date)) {
    throw new Error('ទម្រង់កាលបរិច្ឆេទមិនត្រឹមត្រូវ');
  }
  if (!SCHEMA_LIMITS.ID_PATTERN.test(page.id)) {
    throw new Error('លេខសម្គាល់ Page មិនត្រឹមត្រូវ');
  }

  const reportId = buildReportId(page.id, input.date);
  const reportRef = doc(db, REPORTS_COLLECTION, reportId);
  const chatCount = clampInt(input.chatCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);
  const commentCount = clampInt(input.commentCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX);
  const note = sanitizeText(input.note, SCHEMA_LIMITS.NOTE_MAX);
  const syncSource: SyncSource = input.syncSource === 'facebook' ? 'facebook' : 'manual';

  try {
    const existingSnap = await getDoc(reportRef);
    if (existingSnap.exists()) {
      await updateDoc(reportRef, {
        chatCount,
        commentCount,
        note,
        syncSource,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reportRef, {
        ownerId: uid,
        pageId: page.id,
        pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
        date: input.date,
        chatCount,
        commentCount,
        note,
        syncSource,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${REPORTS_COLLECTION}/${reportId}`);
  }
}

export async function applySyncedMetricsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingReports: DailyReport[],
  metrics: SyncedPageMetric[],
  syncedAt: string,
  options?: {
    skipHeartbeatWrite?: boolean;
    forceLastSyncedPageIds?: Set<string>;
    knownInteractionCounts?: Map<string, { chat: number; comment: number }>;
  },
): Promise<number> {
  const pageByFbId = new Map<string, FacebookPage>();
  const pageById = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId && SCHEMA_LIMITS.ID_PATTERN.test(p.id)) {
      pageByFbId.set(p.fbPageId, p);
      pageById.set(p.id, p);
    }
  }

  const existingById = new Map<string, DailyReport>();
  for (const r of existingReports) {
    existingById.set(r.id, r);
  }

  const touchedPageIds = new Set<string>();
  const verifiedPageExists = new Map<string, boolean>();
  let updatedCount = 0;

  for (const metric of metrics) {
    const page = pageByFbId.get(metric.fbPageId);
    if (!page) continue;
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(metric.date)) continue;

    const reportId = buildReportId(page.id, metric.date);
    if (!SCHEMA_LIMITS.ID_PATTERN.test(reportId)) continue;
    const reportRef = doc(db, REPORTS_COLLECTION, reportId);
    let existing: Pick<DailyReport, 'chatCount' | 'commentCount' | 'syncSource'> | undefined =
      existingById.get(reportId);

    const knownForDay = options?.knownInteractionCounts?.get(reportId);

    const resolveTargetCounts = (
      current?: Pick<DailyReport, 'chatCount' | 'commentCount' | 'syncSource'>,
    ) => {
      let rawChat =
        metric.chatSynced === false && current ? current.chatCount : metric.chatCount;
      let rawComment =
        metric.commentSynced === false && current ? current.commentCount : metric.commentCount;
      if (metric.partialChat) {
        if (current) rawChat = Math.max(current.chatCount, rawChat);
        if (knownForDay) rawChat = Math.max(rawChat, knownForDay.chat);
      }
      if (metric.partialComment) {
        if (current) rawComment = Math.max(current.commentCount, rawComment);
        if (knownForDay) rawComment = Math.max(rawComment, knownForDay.comment);
      }
      return {
        chatCount: clampInt(rawChat, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX),
        commentCount: clampInt(rawComment, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX),
      };
    };

    // Fast in-memory no-op short-circuit before touching Firestore
    if (existing) {
      const quickCounts = resolveTargetCounts(existing);
      if (
        existing.chatCount === quickCounts.chatCount &&
        existing.commentCount === quickCounts.commentCount &&
        existing.syncSource === 'facebook'
      ) {
        touchedPageIds.add(page.id);
        continue;
      }
    }

    try {
      let parentExists = verifiedPageExists.get(page.id);
      if (parentExists === undefined) {
        const pageSnap = await getDoc(doc(db, PAGES_COLLECTION, page.id));
        parentExists = pageSnap.exists() && pageSnap.data()?.ownerId === uid;
        verifiedPageExists.set(page.id, parentExists);
      }
      if (!parentExists) {
        touchedPageIds.delete(page.id);
        continue;
      }

      if (!existing) {
        const snap = await getDoc(reportRef);
        if (snap.exists()) {
          const d = snap.data();
          existing = {
            chatCount: Number(d.chatCount ?? 0),
            commentCount: Number(d.commentCount ?? 0),
            syncSource: d.syncSource === 'facebook' ? 'facebook' : 'manual',
          };
        }
      }

      const { chatCount, commentCount } = resolveTargetCounts(existing);

      touchedPageIds.add(page.id);

      // Skip no-op report writes when counts already match
      if (
        existing &&
        existing.chatCount === chatCount &&
        existing.commentCount === commentCount &&
        existing.syncSource === 'facebook'
      ) {
        continue;
      }

      if (existing) {
        await updateDoc(reportRef, {
          chatCount,
          commentCount,
          syncSource: 'facebook',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(reportRef, {
          ownerId: uid,
          pageId: page.id,
          pageName: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
          date: metric.date,
          chatCount,
          commentCount,
          note: '',
          syncSource: 'facebook',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      updatedCount += 1;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${REPORTS_COLLECTION}/${reportId}`);
    }
  }

  const safeSyncedAt = sanitizeText(syncedAt, SCHEMA_LIMITS.LAST_SYNCED_MAX);
  const nowMs = Date.now();
  for (const pageId of touchedPageIds) {
    const pageObj = pageById.get(pageId);
    const lastMs = pageObj?.lastSyncedAt ? Date.parse(pageObj.lastSyncedAt) : NaN;
    const heartbeatFresh = !Number.isNaN(lastMs) && nowMs - lastMs < 60_000;
    const forceThisPage = options?.forceLastSyncedPageIds?.has(pageId) ?? false;

    if (options?.skipHeartbeatWrite && updatedCount === 0 && !forceThisPage && heartbeatFresh) {
      continue;
    }
    if (verifiedPageExists.get(pageId) === false) continue;

    const pageRef = doc(db, PAGES_COLLECTION, pageId);
    try {
      await updateDoc(pageRef, {
        lastSyncedAt: safeSyncedAt,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${PAGES_COLLECTION}/${pageId}`);
    }
  }

  return updatedCount;
}

export function buildInteractionId(pageId: string, externalId: string): string {
  const combined = `${pageId}_${externalId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return combined.slice(0, 128);
}

export async function applySyncedInteractionsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingInteractions: PageInteraction[],
  interactions: SyncedPageInteraction[],
  excludedIds?: Set<string>,
): Promise<number> {
  if (!interactions || interactions.length === 0) return 0;

  const pageByFbId = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId) {
      pageByFbId.set(p.fbPageId, p);
    }
  }

  const sanitizeMediaType = (val?: string): InteractionMediaType =>
    val === 'image' || val === 'video' || val === 'audio' || val === 'sticker' || val === 'file'
      ? val
      : '';

  const sanitizeSenderRole = (val?: string): InteractionSenderRole =>
    val === 'customer' || val === 'responder' ? val : '';

  const sanitizeHttpsUrl = (val: string | undefined, maxLen: number): string => {
    const trimmed = (val || '').trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return trimmed.slice(0, maxLen);
      }
    } catch {
      // Ignore malformed media URL
    }
    return '';
  };

  const isSameMediaUrl = (a?: string, b?: string): boolean => {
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
  };

  const isGenericActorName = (name?: string): boolean => {
    const trimmed = (name || '').trim();
    return (
      !trimmed ||
      trimmed === 'អតិថិជន Messenger' ||
      trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
      trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
      trimmed === 'អតិថិជនថ្មី'
    );
  };

  type ExistingInteractionFields = Pick<
    PageInteraction,
    | 'actorId'
    | 'actorName'
    | 'message'
    | 'occurredAt'
    | 'permalinkUrl'
    | 'pageName'
    | 'responderId'
    | 'responderName'
    | 'replyMessage'
    | 'repliedAt'
    | 'replyToName'
    | 'mediaType'
    | 'mediaUrl'
    | 'mediaPreviewUrl'
    | 'mediaName'
    | 'latestSenderRole'
    | 'latestSenderName'
  >;

  const existingById = new Map<string, ExistingInteractionFields>();
  const existingCanonicalByPageActor = new Map<string, PageInteraction>();
  const existingPsidOrphansByPageActor = new Map<string, PageInteraction[]>();
  for (const item of existingInteractions) {
    existingById.set(item.id, item);
    if (item.interactionType === 'chat' && item.actorId) {
      const key = `${item.pageId}|${item.actorId}`;
      if (item.externalId.startsWith('chat_psid_')) {
        const list = existingPsidOrphansByPageActor.get(key) ?? [];
        list.push(item);
        existingPsidOrphansByPageActor.set(key, list);
      } else {
        const prev = existingCanonicalByPageActor.get(key);
        const prevReal = prev ? !isGenericActorName(prev.actorName) : false;
        const currReal = !isGenericActorName(item.actorName);
        if (
          !prev ||
          (currReal && !prevReal) ||
          (currReal === prevReal && (item.occurredAt || '') > (prev.occurredAt || ''))
        ) {
          existingCanonicalByPageActor.set(key, item);
        }
      }
    }
  }

  interface PreparedInteraction {
    interactionId: string;
    page: FacebookPage;
    fbPageId: string;
    pageName: string;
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
    mediaType: InteractionMediaType;
    mediaUrl: string;
    mediaPreviewUrl: string;
    mediaName: string;
    latestSenderRole: InteractionSenderRole;
    latestSenderName: string;
    existing?: Pick<
      PageInteraction,
      | 'actorId'
      | 'actorName'
      | 'message'
      | 'occurredAt'
      | 'permalinkUrl'
      | 'pageName'
      | 'responderId'
      | 'responderName'
      | 'replyMessage'
      | 'repliedAt'
      | 'replyToName'
      | 'mediaType'
      | 'mediaUrl'
      | 'mediaPreviewUrl'
      | 'mediaName'
      | 'latestSenderRole'
      | 'latestSenderName'
    >;
  }

  const candidates: PreparedInteraction[] = [];
  const seenIds = new Set<string>();
  const orphanIdsToDelete = new Set<string>();
  const ownerVerifiedPageIds = new Set<string>();

  // Sort incoming items so canonical (non-chat_psid_) Graph API threads are processed before webhook placeholders
  const sortedIncoming = [...interactions].sort((a, b) => {
    const aPsid = a.externalId.startsWith('chat_psid_') ? 1 : 0;
    const bPsid = b.externalId.startsWith('chat_psid_') ? 1 : 0;
    if (aPsid !== bPsid) return aPsid - bPsid;
    const aReal = isGenericActorName(a.actorName) ? 1 : 0;
    const bReal = isGenericActorName(b.actorName) ? 1 : 0;
    return aReal - bReal;
  });

  const seenCanonicalByPageActor = new Map<string, PreparedInteraction>();

  for (const item of sortedIncoming) {
    const page = pageByFbId.get(item.fbPageId);
    if (!page) continue;
    if (!SCHEMA_LIMITS.DATE_PATTERN.test(item.date)) continue;

    let externalId = item.externalId
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX);
    if (!externalId || !SCHEMA_LIMITS.ID_PATTERN.test(externalId)) continue;

    const actorId = (item.actorId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
    const interactionType = item.interactionType === 'chat' ? 'chat' : 'comment';
    const pageActorKey = interactionType === 'chat' && actorId ? `${page.id}|${actorId}` : '';

    // 1. If a webhook placeholder matches a canonical Graph API thread already in this batch, skip creating duplicate
    if (pageActorKey && externalId.startsWith('chat_psid_')) {
      const batchCanonical = seenCanonicalByPageActor.get(pageActorKey);
      if (batchCanonical) {
        const whTime = item.repliedAt || item.occurredAt || '';
        const baseTime = batchCanonical.repliedAt || batchCanonical.occurredAt || '';
        if (whTime > baseTime) {
          if (item.latestSenderRole === 'customer') {
            batchCanonical.message =
              sanitizeText(item.message || '', SCHEMA_LIMITS.NOTE_MAX) || batchCanonical.message;
            batchCanonical.occurredAt =
              sanitizeText(item.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX) ||
              batchCanonical.occurredAt;
            batchCanonical.latestSenderRole = 'customer';
            batchCanonical.latestSenderName = batchCanonical.actorName;
          } else if (item.latestSenderRole === 'responder') {
            batchCanonical.responderId =
              (item.responderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX) ||
              batchCanonical.responderId;
            batchCanonical.responderName =
              sanitizeText(item.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) ||
              batchCanonical.responderName;
            batchCanonical.replyMessage =
              sanitizeText(item.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX) ||
              batchCanonical.replyMessage;
            batchCanonical.repliedAt =
              sanitizeText(item.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX) ||
              batchCanonical.repliedAt;
            batchCanonical.latestSenderRole = 'responder';
            batchCanonical.latestSenderName =
              sanitizeText(item.latestSenderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) ||
              batchCanonical.latestSenderName;
          }
        }
        continue;
      }

      // 2. If a canonical Graph API doc already exists in Firestore for this (pageId, actorId), update it instead
      const existingCanonical = existingCanonicalByPageActor.get(pageActorKey);
      if (existingCanonical && SCHEMA_LIMITS.ID_PATTERN.test(existingCanonical.externalId)) {
        externalId = existingCanonical.externalId;
      }
    }

    const existingCanonicalForId =
      pageActorKey && !externalId.startsWith('chat_psid_')
        ? existingCanonicalByPageActor.get(pageActorKey)
        : undefined;
    const interactionId =
      externalId === existingCanonicalForId?.externalId
        ? existingCanonicalForId.id
        : buildInteractionId(page.id, externalId);
    if (!SCHEMA_LIMITS.ID_PATTERN.test(interactionId) || seenIds.has(interactionId)) continue;
    if (excludedIds && excludedIds.has(interactionId)) continue;
    seenIds.add(interactionId);

    const existing = existingById.get(interactionId);
    const pageName = sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';
    const rawActorName =
      sanitizeText(item.actorName, SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកប្រើប្រាស់ Facebook';
    const actorName =
      !isGenericActorName(rawActorName)
        ? rawActorName
        : existing && !isGenericActorName(existing.actorName)
          ? existing.actorName
          : rawActorName;

    // 3. Schedule cleanup of any orphaned chat_psid_ duplicate docs in Firestore for this (pageId, actorId)
    if (pageActorKey && !externalId.startsWith('chat_psid_')) {
      const orphans = existingPsidOrphansByPageActor.get(pageActorKey);
      if (orphans && orphans.length > 0) {
        for (const orphan of orphans) {
          if (orphan.id !== interactionId) {
            orphanIdsToDelete.add(orphan.id);
            ownerVerifiedPageIds.add(page.id);
          }
        }
      }
    }

    const message = sanitizeText(item.message || '', SCHEMA_LIMITS.NOTE_MAX);
    const occurredAt = sanitizeText(item.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
    const permalinkUrl = sanitizeText(item.permalinkUrl || '', SCHEMA_LIMITS.PERMALINK_MAX);
    const responderId = (item.responderId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
    const responderName = sanitizeText(item.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
    const replyMessage = sanitizeText(item.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX);
    const repliedAt = sanitizeText(item.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
    const replyToName = sanitizeText(item.replyToName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
    const mediaType = sanitizeMediaType(item.mediaType);
    const mediaUrl = sanitizeHttpsUrl(item.mediaUrl, SCHEMA_LIMITS.MEDIA_URL_MAX);
    const mediaPreviewUrl = sanitizeHttpsUrl(item.mediaPreviewUrl, SCHEMA_LIMITS.MEDIA_URL_MAX);
    const mediaName = sanitizeText(item.mediaName || '', SCHEMA_LIMITS.MEDIA_NAME_MAX);
    const latestSenderRole = sanitizeSenderRole(item.latestSenderRole);
    const latestSenderName = sanitizeText(
      !isGenericActorName(item.latestSenderName)
        ? item.latestSenderName || ''
        : latestSenderRole === 'customer'
          ? actorName
          : item.latestSenderName || '',
      SCHEMA_LIMITS.ACTOR_NAME_MAX,
    );
    const fbPageId = sanitizeText(page.fbPageId, SCHEMA_LIMITS.FB_PAGE_ID_MAX);

    const prepared: PreparedInteraction = {
      interactionId,
      page,
      fbPageId,
      pageName,
      interactionType,
      externalId,
      actorId,
      actorName,
      message,
      date: existingCanonicalForId?.date || item.date,
      occurredAt,
      permalinkUrl,
      responderId,
      responderName,
      replyMessage,
      repliedAt,
      replyToName,
      mediaType,
      mediaUrl,
      mediaPreviewUrl,
      mediaName,
      latestSenderRole,
      latestSenderName,
      existing,
    };

    // Merge newer message/reply state from any existing orphaned chat_psid_ doc before deleting it
    if (pageActorKey && !externalId.startsWith('chat_psid_')) {
      const orphans = existingPsidOrphansByPageActor.get(pageActorKey);
      if (orphans && orphans.length > 0) {
        for (const orphan of orphans) {
          const orphanTime = orphan.repliedAt || orphan.occurredAt || '';
          const prepTime = prepared.repliedAt || prepared.occurredAt || '';
          if (orphanTime > prepTime) {
            if (orphan.latestSenderRole === 'customer') {
              prepared.message = orphan.message || prepared.message;
              prepared.occurredAt = orphan.occurredAt || prepared.occurredAt;
              prepared.mediaType = orphan.mediaType || prepared.mediaType;
              prepared.mediaUrl = orphan.mediaUrl || prepared.mediaUrl;
              prepared.latestSenderRole = 'customer';
              prepared.latestSenderName = prepared.actorName;
            } else if (orphan.latestSenderRole === 'responder') {
              prepared.replyMessage = orphan.replyMessage || prepared.replyMessage;
              prepared.repliedAt = orphan.repliedAt || prepared.repliedAt;
              prepared.responderId = orphan.responderId || prepared.responderId;
              prepared.responderName = orphan.responderName || prepared.responderName;
              prepared.latestSenderRole = 'responder';
              prepared.latestSenderName = orphan.latestSenderName || prepared.latestSenderName;
            }
          }
        }
      }
      seenCanonicalByPageActor.set(pageActorKey, prepared);
    }

    if (
      existing &&
      existing.actorName === prepared.actorName &&
      existing.actorId === prepared.actorId &&
      existing.message === prepared.message &&
      existing.occurredAt === prepared.occurredAt &&
      existing.permalinkUrl === prepared.permalinkUrl &&
      existing.pageName === prepared.pageName &&
      existing.responderId === prepared.responderId &&
      existing.responderName === prepared.responderName &&
      existing.replyMessage === prepared.replyMessage &&
      existing.repliedAt === prepared.repliedAt &&
      existing.replyToName === prepared.replyToName &&
      (existing.mediaType || '') === prepared.mediaType &&
      isSameMediaUrl(existing.mediaUrl, prepared.mediaUrl) &&
      isSameMediaUrl(existing.mediaPreviewUrl, prepared.mediaPreviewUrl) &&
      (existing.mediaName || '') === prepared.mediaName &&
      (existing.latestSenderRole || '') === prepared.latestSenderRole &&
      (existing.latestSenderName || '') === prepared.latestSenderName
    ) {
      continue;
    }

    candidates.push(prepared);
  }

  if (candidates.length === 0 && orphanIdsToDelete.size === 0) return 0;

  // Verify parent Page documents once per unique page.id
  const verifiedPageExists = new Map<string, boolean>();
  const uniquePageIds = Array.from(new Set(candidates.map((c) => c.page.id)));
  try {
    await Promise.all(
      uniquePageIds.map(async (pageId) => {
        const pageSnap = await getDoc(doc(db, PAGES_COLLECTION, pageId));
        verifiedPageExists.set(pageId, pageSnap.exists() && pageSnap.data()?.ownerId === uid);
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, PAGES_COLLECTION);
  }

  const validCandidates = candidates.filter((c) => verifiedPageExists.get(c.page.id) === true);
  const canDeleteOrphans = orphanIdsToDelete.size > 0 && ownerVerifiedPageIds.size > 0;
  if (validCandidates.length === 0 && !canDeleteOrphans) return 0;

  // For candidates missing from in-memory cache, verify existence in Firestore so we never call set on existing docs
  const missingCacheCandidates = validCandidates.filter((c) => !c.existing);
  const GET_CHUNK = 20;
  for (let i = 0; i < missingCacheCandidates.length; i += GET_CHUNK) {
    const chunk = missingCacheCandidates.slice(i, i + GET_CHUNK);
    try {
      await Promise.all(
        chunk.map(async (c) => {
          const snap = await getDoc(doc(db, INTERACTIONS_COLLECTION, c.interactionId));
          if (snap.exists()) {
            const d = snap.data();
            c.existing = {
              actorId: String(d.actorId ?? ''),
              actorName: String(d.actorName ?? ''),
              message: String(d.message ?? ''),
              occurredAt: String(d.occurredAt ?? ''),
              permalinkUrl: String(d.permalinkUrl ?? ''),
              pageName: String(d.pageName ?? ''),
              responderId: String(d.responderId ?? ''),
              responderName: String(d.responderName ?? ''),
              replyMessage: String(d.replyMessage ?? ''),
              repliedAt: String(d.repliedAt ?? ''),
              replyToName: String(d.replyToName ?? ''),
              mediaType: sanitizeMediaType(typeof d.mediaType === 'string' ? d.mediaType : ''),
              mediaUrl: String(d.mediaUrl ?? ''),
              mediaPreviewUrl: String(d.mediaPreviewUrl ?? ''),
              mediaName: String(d.mediaName ?? ''),
              latestSenderRole: sanitizeSenderRole(
                typeof d.latestSenderRole === 'string' ? d.latestSenderRole : '',
              ),
              latestSenderName: String(d.latestSenderName ?? ''),
            };
          }
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, INTERACTIONS_COLLECTION);
    }
  }

  const toWrite = validCandidates.filter((c) => {
    if (!c.existing) return true;
    return !(
      c.existing.actorName === c.actorName &&
      c.existing.actorId === c.actorId &&
      c.existing.message === c.message &&
      c.existing.occurredAt === c.occurredAt &&
      c.existing.permalinkUrl === c.permalinkUrl &&
      c.existing.pageName === c.pageName &&
      c.existing.responderId === c.responderId &&
      c.existing.responderName === c.responderName &&
      c.existing.replyMessage === c.replyMessage &&
      c.existing.repliedAt === c.repliedAt &&
      c.existing.replyToName === c.replyToName &&
      (c.existing.mediaType || '') === c.mediaType &&
      isSameMediaUrl(c.existing.mediaUrl, c.mediaUrl) &&
      isSameMediaUrl(c.existing.mediaPreviewUrl, c.mediaPreviewUrl) &&
      (c.existing.mediaName || '') === c.mediaName &&
      (c.existing.latestSenderRole || '') === c.latestSenderRole &&
      (c.existing.latestSenderName || '') === c.latestSenderName
    );
  });

  if (toWrite.length === 0 && orphanIdsToDelete.size === 0) return 0;

  const WRITE_CHUNK = 100;
  let savedCount = 0;
  for (let i = 0; i < toWrite.length; i += WRITE_CHUNK) {
    const chunk = toWrite.slice(i, i + WRITE_CHUNK);
    const batch = writeBatch(db);
    for (const c of chunk) {
      const docRef = doc(db, INTERACTIONS_COLLECTION, c.interactionId);
      if (c.existing) {
        batch.update(docRef, {
          actorId: c.actorId,
          actorName: c.actorName,
          message: c.message,
          occurredAt: c.occurredAt,
          permalinkUrl: c.permalinkUrl,
          pageName: c.pageName,
          responderId: c.responderId,
          responderName: c.responderName,
          replyMessage: c.replyMessage,
          repliedAt: c.repliedAt,
          replyToName: c.replyToName,
          mediaType: c.mediaType,
          mediaUrl: c.mediaUrl,
          mediaPreviewUrl: c.mediaPreviewUrl,
          mediaName: c.mediaName,
          latestSenderRole: c.latestSenderRole,
          latestSenderName: c.latestSenderName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(docRef, {
          ownerId: uid,
          pageId: c.page.id,
          fbPageId: c.fbPageId,
          pageName: c.pageName,
          interactionType: c.interactionType,
          externalId: c.externalId,
          actorId: c.actorId,
          actorName: c.actorName,
          message: c.message,
          date: c.date,
          occurredAt: c.occurredAt,
          permalinkUrl: c.permalinkUrl,
          responderId: c.responderId,
          responderName: c.responderName,
          replyMessage: c.replyMessage,
          repliedAt: c.repliedAt,
          replyToName: c.replyToName,
          mediaType: c.mediaType,
          mediaUrl: c.mediaUrl,
          mediaPreviewUrl: c.mediaPreviewUrl,
          mediaName: c.mediaName,
          latestSenderRole: c.latestSenderRole,
          latestSenderName: c.latestSenderName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    try {
      await batch.commit();
      savedCount += chunk.length;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${INTERACTIONS_COLLECTION}/${chunk[0]?.interactionId ?? ''}`,
      );
    }
  }

  // Delete orphaned duplicate chat_psid_ docs once their canonical thread is persisted
  if (orphanIdsToDelete.size > 0) {
    const orphanList = Array.from(orphanIdsToDelete);
    for (let i = 0; i < orphanList.length; i += WRITE_CHUNK) {
      const chunk = orphanList.slice(i, i + WRITE_CHUNK);
      const batch = writeBatch(db);
      for (const orphanId of chunk) {
        batch.delete(doc(db, INTERACTIONS_COLLECTION, orphanId));
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.DELETE,
          `${INTERACTIONS_COLLECTION}/${chunk[0] ?? ''}`,
        );
      }
    }
  }

  return savedCount;
}

export async function deleteDailyReport(reportId: string): Promise<void> {
  const reportRef = doc(db, REPORTS_COLLECTION, reportId);
  try {
    await deleteDoc(reportRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${REPORTS_COLLECTION}/${reportId}`);
  }
}

export async function deleteDailyReportsBatch(reportIds: string[]): Promise<void> {
  if (reportIds.length === 0) return;
  const CHUNK = 100;
  for (let i = 0; i < reportIds.length; i += CHUNK) {
    const chunk = reportIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, REPORTS_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${REPORTS_COLLECTION}/${chunk[0] ?? ''}`);
    }
  }
}

export async function deletePageInteraction(interactionId: string): Promise<void> {
  const docRef = doc(db, INTERACTIONS_COLLECTION, interactionId);
  try {
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${INTERACTIONS_COLLECTION}/${interactionId}`);
  }
}

export async function deletePageInteractionsBatch(interactionIds: string[]): Promise<void> {
  if (interactionIds.length === 0) return;
  const CHUNK = 100;
  for (let i = 0; i < interactionIds.length; i += CHUNK) {
    const chunk = interactionIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, INTERACTIONS_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `${INTERACTIONS_COLLECTION}/${chunk[0] ?? ''}`,
      );
    }
  }
}

export async function recordInteractionReply(
  interactionId: string,
  reply: {
    text: string;
    createdTime: string;
    responderName?: string;
    responderId?: string;
    preserveExistingRepliedAt?: string;
  },
): Promise<void> {
  if (!SCHEMA_LIMITS.ID_PATTERN.test(interactionId)) {
    throw new Error('លេខសម្គាល់សកម្មភាពមិនត្រឹមត្រូវ');
  }

  const responderId = (reply.responderId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
  const responderName =
    sanitizeText(reply.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកឆ្លើយតប Page';
  const replyMessage = sanitizeText(reply.text || '', SCHEMA_LIMITS.NOTE_MAX);
  const repliedAt = sanitizeText(
    reply.preserveExistingRepliedAt || reply.createdTime || new Date().toISOString(),
    SCHEMA_LIMITS.LAST_SYNCED_MAX,
  );

  const docRef = doc(db, INTERACTIONS_COLLECTION, interactionId);
  try {
    await updateDoc(docRef, {
      responderId,
      responderName,
      replyMessage,
      repliedAt,
      message: replyMessage,
      mediaType: '',
      mediaUrl: '',
      mediaPreviewUrl: '',
      mediaName: '',
      latestSenderRole: 'responder',
      latestSenderName: responderName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${INTERACTIONS_COLLECTION}/${interactionId}`);
  }
}

export function buildMissedSlaAlertId(
  interactionId: string,
  occurredAt: string,
  date: string,
): string {
  const ms = occurredAt ? Date.parse(occurredAt) : Number.NaN;
  const suffix = !Number.isNaN(ms) ? String(ms) : date.replace(/[^0-9]/g, '') || '0';
  const safeBase = interactionId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 108);
  return `${safeBase}_${suffix}`.slice(0, 128);
}

export interface MissedSlaAlertCandidate {
  alertId: string;
  interaction: PageInteraction;
  pageName: string;
  status: MissedSlaStatus;
  durationMs: number;
}

export async function syncMissedSlaAlertsBatch(
  uid: string,
  candidates: MissedSlaAlertCandidate[],
  existingAlertsById: Map<string, MissedSlaAlert>,
): Promise<number> {
  if (candidates.length === 0) return 0;

  // Verify parent Page documents once per unique pageId
  const verifiedPageExists = new Map<string, boolean>();
  const uniquePageIds = Array.from(new Set(candidates.map((c) => c.interaction.pageId)));
  try {
    await Promise.all(
      uniquePageIds.map(async (pageId) => {
        if (!SCHEMA_LIMITS.ID_PATTERN.test(pageId)) {
          verifiedPageExists.set(pageId, false);
          return;
        }
        const snap = await getDoc(doc(db, PAGES_COLLECTION, pageId));
        verifiedPageExists.set(pageId, snap.exists() && snap.data()?.ownerId === uid);
      }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, PAGES_COLLECTION);
  }

  const validCandidates = candidates.filter(
    (c) =>
      verifiedPageExists.get(c.interaction.pageId) === true &&
      SCHEMA_LIMITS.ID_PATTERN.test(c.alertId) &&
      SCHEMA_LIMITS.ID_PATTERN.test(c.interaction.id) &&
      SCHEMA_LIMITS.ID_PATTERN.test(c.interaction.externalId) &&
      SCHEMA_LIMITS.DATE_PATTERN.test(c.interaction.date),
  );
  if (validCandidates.length === 0) return 0;

  // Check Firestore for candidates not present in in-memory cache so we never call setDoc on an existing alert
  const existingSnapshotMap = new Map<string, MissedSlaAlert>();
  for (const [id, alert] of existingAlertsById.entries()) {
    existingSnapshotMap.set(id, alert);
  }

  const missingInCache = validCandidates.filter((c) => !existingSnapshotMap.has(c.alertId));
  const GET_CHUNK = 20;
  for (let i = 0; i < missingInCache.length; i += GET_CHUNK) {
    const chunk = missingInCache.slice(i, i + GET_CHUNK);
    try {
      await Promise.all(
        chunk.map(async (c) => {
          const ref = doc(db, MISSED_SLA_COLLECTION, c.alertId);
          const snap = await getDocFromServer(ref).catch(() => getDoc(ref));
          if (snap.exists()) {
            const d = snap.data();
            existingSnapshotMap.set(c.alertId, {
              id: snap.id,
              ownerId: String(d.ownerId ?? ''),
              pageId: String(d.pageId ?? ''),
              fbPageId: String(d.fbPageId ?? ''),
              pageName: String(d.pageName ?? ''),
              interactionId: String(d.interactionId ?? ''),
              interactionType: d.interactionType === 'chat' ? 'chat' : 'comment',
              externalId: String(d.externalId ?? ''),
              actorId: String(d.actorId ?? ''),
              actorName: String(d.actorName ?? ''),
              message: String(d.message ?? ''),
              date: String(d.date ?? ''),
              occurredAt: String(d.occurredAt ?? ''),
              detectedOverdueAt: String(d.detectedOverdueAt ?? ''),
              responderId: String(d.responderId ?? ''),
              responderName: String(d.responderName ?? ''),
              replyMessage: String(d.replyMessage ?? ''),
              repliedAt: String(d.repliedAt ?? ''),
              status: d.status === 'replied_late' ? 'replied_late' : 'unreplied',
              durationMs: Number(d.durationMs ?? 0),
              permalinkUrl: String(d.permalinkUrl ?? ''),
              createdAt: d.createdAt ?? null,
              updatedAt: d.updatedAt ?? null,
            });
          }
        }),
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, MISSED_SLA_COLLECTION);
    }
  }

  const nowIso = new Date().toISOString().slice(0, SCHEMA_LIMITS.LAST_SYNCED_MAX);
  const WRITE_CHUNK = 5;
  let saved = 0;

  for (let i = 0; i < validCandidates.length; i += WRITE_CHUNK) {
    const chunk = validCandidates.slice(i, i + WRITE_CHUNK);
    const batch = writeBatch(db);
    let ops = 0;

    for (const c of chunk) {
      const it = c.interaction;
      const pageName = sanitizeText(c.pageName, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';
      const actorName =
        sanitizeText(it.actorName, SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកប្រើប្រាស់ Facebook';
      const message = sanitizeText(it.message || '', SCHEMA_LIMITS.NOTE_MAX);
      const responderId = (it.responderId || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
      const responderName = sanitizeText(it.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
      const replyMessage = sanitizeText(it.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX);
      const repliedAt = sanitizeText(it.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
      const permalinkUrl = sanitizeText(it.permalinkUrl || '', SCHEMA_LIMITS.PERMALINK_MAX);
      const safeDurationMs = clampInt(c.durationMs, 0, 31536000000);

      const existing = existingSnapshotMap.get(c.alertId);
      const docRef = doc(db, MISSED_SLA_COLLECTION, c.alertId);

      if (existing) {
        const needsUpdate =
          existing.status !== c.status ||
          (c.status === 'replied_late' &&
            (existing.responderName !== responderName ||
              existing.repliedAt !== repliedAt ||
              existing.durationMs !== safeDurationMs)) ||
          existing.pageName !== pageName ||
          existing.actorName !== actorName;

        if (!needsUpdate) continue;

        batch.update(docRef, {
          pageName,
          actorName,
          message,
          responderId,
          responderName,
          replyMessage,
          repliedAt,
          status: c.status,
          durationMs: safeDurationMs,
          permalinkUrl,
          updatedAt: serverTimestamp(),
        });
        ops += 1;
      } else {
        batch.set(docRef, {
          ownerId: uid,
          pageId: it.pageId,
          fbPageId: (it.fbPageId || '')
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, SCHEMA_LIMITS.FB_PAGE_ID_MAX),
          pageName,
          interactionId: it.id,
          interactionType: it.interactionType === 'chat' ? 'chat' : 'comment',
          externalId: it.externalId,
          actorId: (it.actorId || '')
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX),
          actorName,
          message,
          date: it.date,
          occurredAt: sanitizeText(it.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX),
          detectedOverdueAt: nowIso,
          responderId,
          responderName,
          replyMessage,
          repliedAt,
          status: c.status,
          durationMs: safeDurationMs,
          permalinkUrl,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ops += 1;
      }
    }

    if (ops > 0) {
      try {
        await batch.commit();
        saved += ops;
      } catch {
        // Retry each candidate individually using fresh server state so one stale/conflicting doc never blocks the batch
        let lastErr: unknown = null;
        let lastFailedId = chunk[0]?.alertId ?? '';
        for (const c of chunk) {
          const it = c.interaction;
          const docRef = doc(db, MISSED_SLA_COLLECTION, c.alertId);
          const pageName = sanitizeText(c.pageName, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';
          const actorName =
            sanitizeText(it.actorName, SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកប្រើប្រាស់ Facebook';
          const message = sanitizeText(it.message || '', SCHEMA_LIMITS.NOTE_MAX);
          const responderId = (it.responderId || '')
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
          const responderName = sanitizeText(it.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX);
          const replyMessage = sanitizeText(it.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX);
          const repliedAt = sanitizeText(it.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX);
          const permalinkUrl = sanitizeText(it.permalinkUrl || '', SCHEMA_LIMITS.PERMALINK_MAX);
          const safeDurationMs = clampInt(c.durationMs, 0, 31536000000);
          try {
            const liveSnap = await getDocFromServer(docRef);
            if (liveSnap.exists()) {
              await updateDoc(docRef, {
                pageName,
                actorName,
                message,
                responderId,
                responderName,
                replyMessage,
                repliedAt,
                status: c.status,
                durationMs: safeDurationMs,
                permalinkUrl,
                updatedAt: serverTimestamp(),
              });
            } else {
              await setDoc(docRef, {
                ownerId: uid,
                pageId: it.pageId,
                fbPageId: (it.fbPageId || '')
                  .replace(/[^a-zA-Z0-9_-]/g, '')
                  .slice(0, SCHEMA_LIMITS.FB_PAGE_ID_MAX),
                pageName,
                interactionId: it.id,
                interactionType: it.interactionType === 'chat' ? 'chat' : 'comment',
                externalId: it.externalId,
                actorId: (it.actorId || '')
                  .replace(/[^a-zA-Z0-9_-]/g, '')
                  .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX),
                actorName,
                message,
                date: it.date,
                occurredAt: sanitizeText(it.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX),
                detectedOverdueAt: nowIso,
                responderId,
                responderName,
                replyMessage,
                repliedAt,
                status: c.status,
                durationMs: safeDurationMs,
                permalinkUrl,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            saved += 1;
          } catch (singleErr) {
            lastErr = singleErr;
            lastFailedId = c.alertId;
          }
        }
        if (lastErr) {
          handleFirestoreError(
            lastErr,
            OperationType.WRITE,
            `${MISSED_SLA_COLLECTION}/${lastFailedId}`,
          );
        }
      }
    }
  }

  return saved;
}

export async function deleteMissedSlaAlert(alertId: string): Promise<void> {
  const docRef = doc(db, MISSED_SLA_COLLECTION, alertId);
  try {
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${MISSED_SLA_COLLECTION}/${alertId}`);
  }
}

export async function deleteMissedSlaAlertsBatch(alertIds: string[]): Promise<void> {
  if (alertIds.length === 0) return;
  const CHUNK = 100;
  for (let i = 0; i < alertIds.length; i += CHUNK) {
    const chunk = alertIds.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const id of chunk) {
      batch.delete(doc(db, MISSED_SLA_COLLECTION, id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `${MISSED_SLA_COLLECTION}/${chunk[0] ?? ''}`,
      );
    }
  }
}

async function deleteAllOwnedDocsInCollection(collectionName: string, uid: string): Promise<void> {
  const MAX_PASSES = 30;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const q = query(
      collection(db, collectionName),
      where('ownerId', '==', uid),
      limit(300),
    );
    let snap;
    try {
      snap = await getDocs(q);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, collectionName);
      return;
    }
    if (snap.empty) return;

    const CHUNK = 100;
    for (let i = 0; i < snap.docs.length; i += CHUNK) {
      const chunk = snap.docs.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `${collectionName}/${chunk[0]?.id ?? ''}`);
      }
    }

    if (snap.docs.length < 300) return;
  }
}

export async function clearAllUserReportsData(uid: string): Promise<void> {
  await Promise.all([
    deleteAllOwnedDocsInCollection(REPORTS_COLLECTION, uid),
    deleteAllOwnedDocsInCollection(INTERACTIONS_COLLECTION, uid),
    deleteAllOwnedDocsInCollection(MISSED_SLA_COLLECTION, uid),
  ]);
}

function formatDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function seedSampleData(uid: string): Promise<void> {
  const page1Ref = doc(collection(db, PAGES_COLLECTION));
  const page2Ref = doc(collection(db, PAGES_COLLECTION));

  const samplePages = [
    {
      ref: page1Ref,
      name: 'Angkor Urban Fashion',
      category: 'លក់សម្លៀកបំពាក់',
      pageHandle: 'fb.com/angkorurbanfashion',
      dailyChatTarget: 45,
      dailyCommentTarget: 30,
    },
    {
      ref: page2Ref,
      name: 'Phnom Penh Tech Hub',
      category: 'គ្រឿងអេឡិចត្រូនិច',
      pageHandle: 'fb.com/pptechhub',
      dailyChatTarget: 35,
      dailyCommentTarget: 25,
    },
  ];

  try {
    const pagesBatch = writeBatch(db);
    samplePages.forEach((p) => {
      pagesBatch.set(p.ref, {
        ownerId: uid,
        name: p.name,
        category: p.category,
        pageHandle: p.pageHandle,
        fbPageId: '',
        autoSyncEnabled: false,
        dailyChatTarget: p.dailyChatTarget,
        dailyCommentTarget: p.dailyCommentTarget,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await pagesBatch.commit();

    const sampleMetrics = [
      { daysAgo: 3, p1Chat: 38, p1Com: 24, p1Note: 'Post ម៉ូតអាវថ្មី', p2Chat: 29, p2Com: 19, p2Note: 'Review កាសថ្មី' },
      { daysAgo: 2, p1Chat: 46, p1Com: 31, p1Note: 'Boost Video ផ្សព្វផ្សាយ', p2Chat: 34, p2Com: 22, p2Note: 'ប្រូម៉ូសិនចុងសប្តាហ៍' },
      { daysAgo: 1, p1Chat: 52, p1Com: 37, p1Note: 'Live លក់ពេលល្ងាច', p2Chat: 41, p2Com: 28, p2Note: 'សំណួរអំពីតម្លៃ Laptop' },
      { daysAgo: 0, p1Chat: 49, p1Com: 29, p1Note: 'របាយការណ៍ប្រចាំថ្ងៃនេះ', p2Chat: 37, p2Com: 25, p2Note: 'អតិថិជនសួរពីការដឹកជញ្ជូន' },
    ];

    const reportsBatch = writeBatch(db);
    sampleMetrics.forEach((row) => {
      const dateStr = formatDateOffset(row.daysAgo);
      reportsBatch.set(doc(db, REPORTS_COLLECTION, buildReportId(page1Ref.id, dateStr)), {
        ownerId: uid,
        pageId: page1Ref.id,
        pageName: samplePages[0].name,
        date: dateStr,
        chatCount: row.p1Chat,
        commentCount: row.p1Com,
        note: row.p1Note,
        syncSource: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      reportsBatch.set(doc(db, REPORTS_COLLECTION, buildReportId(page2Ref.id, dateStr)), {
        ownerId: uid,
        pageId: page2Ref.id,
        pageName: samplePages[1].name,
        date: dateStr,
        chatCount: row.p2Chat,
        commentCount: row.p2Com,
        note: row.p2Note,
        syncSource: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await reportsBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${PAGES_COLLECTION} & ${REPORTS_COLLECTION}`);
  }
}

function sanitizeBotHttpsUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return trimmed.slice(0, SCHEMA_LIMITS.MEDIA_URL_MAX);
    }
  } catch {
    // Ignore malformed URL
  }
  return '';
}

function sanitizeBotDataUrl(raw: string, kind: 'image' | 'audio'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > SCHEMA_LIMITS.BOT_DATA_URL_MAX) return '';
  const regex =
    kind === 'image'
      ? /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/
      : /^data:audio\/(mpeg|mp3|mp4|x-m4a|m4a|ogg|webm|wav|aac);base64,[A-Za-z0-9+/=]+$/;
  return regex.test(trimmed) ? trimmed : '';
}

function sanitizeChatBotSteps(rawSteps?: ChatBotStep[]): ChatBotStep[] {
  if (!Array.isArray(rawSteps)) return [];
  const valid: ChatBotStep[] = [];
  for (const raw of rawSteps.slice(0, SCHEMA_LIMITS.BOT_MAX_STEPS)) {
    const type: ChatBotStepType =
      raw.type === 'image' || raw.type === 'audio' || raw.type === 'video' ? raw.type : 'text';
    const id =
      (raw.id || `step_${valid.length}`)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64) || `step_${valid.length}`;
    const delaySeconds = clampInt(raw.delaySeconds ?? 0, 0, SCHEMA_LIMITS.BOT_STEP_DELAY_MAX);
    const text = type === 'text' ? (raw.text || '').trim().slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX) : '';
    const dataUrl =
      type === 'image'
        ? sanitizeBotDataUrl(raw.dataUrl || '', 'image')
        : type === 'audio'
          ? sanitizeBotDataUrl(raw.dataUrl || '', 'audio')
          : '';
    const url =
      type === 'text' || dataUrl ? '' : sanitizeBotHttpsUrl(raw.url || '');
    const name = type === 'text' ? '' : sanitizeText(raw.name || '', SCHEMA_LIMITS.BOT_NAME_MAX);

    if (type === 'text' && !text) continue;
    if (type === 'video' && !url) continue;
    if ((type === 'image' || type === 'audio') && !dataUrl && !url) continue;

    valid.push({ id, type, delaySeconds, text, dataUrl, url, name });
  }
  return valid;
}

function normalizeChatBotPayload(input: ChatBotInput) {
  const pageId = (input.pageId || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);
  const title = sanitizeText(input.title, SCHEMA_LIMITS.BOT_TITLE_MAX) || 'Bot';
  const category = sanitizeText(input.category || '', SCHEMA_LIMITS.BOT_CATEGORY_MAX);
  const emoji = sanitizeText(input.emoji || '', SCHEMA_LIMITS.BOT_EMOJI_MAX);
  const steps = sanitizeChatBotSteps(input.steps);
  const usingSteps = steps.length > 0;

  // When using multi-step sequence, keep legacy media fields empty to avoid duplicating base64 payloads
  const text = usingSteps
    ? ''
    : (input.text || '').trim().slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX);
  const imageDataUrl = usingSteps ? '' : sanitizeBotDataUrl(input.imageDataUrl, 'image');
  const imageUrl = usingSteps || imageDataUrl ? '' : sanitizeBotHttpsUrl(input.imageUrl);
  const audioDataUrl = usingSteps ? '' : sanitizeBotDataUrl(input.audioDataUrl, 'audio');
  const audioUrl = usingSteps || audioDataUrl ? '' : sanitizeBotHttpsUrl(input.audioUrl);
  const audioName = usingSteps ? '' : sanitizeText(input.audioName || '', SCHEMA_LIMITS.BOT_NAME_MAX);
  const videoUrl = usingSteps ? '' : sanitizeBotHttpsUrl(input.videoUrl);
  const videoName = usingSteps ? '' : sanitizeText(input.videoName || '', SCHEMA_LIMITS.BOT_NAME_MAX);
  const pageName = pageId ? sanitizeText(input.pageName || '', SCHEMA_LIMITS.PAGE_NAME_MAX) : '';
  const sortOrder = clampInt(input.sortOrder ?? 0, 0, 100000);
  const isActive = Boolean(input.isActive);

  let approxBytes =
    text.length +
    imageDataUrl.length +
    imageUrl.length +
    audioDataUrl.length +
    audioUrl.length +
    videoUrl.length;
  for (const s of steps) {
    approxBytes += s.text.length + s.dataUrl.length + s.url.length + s.name.length + 64;
  }
  if (approxBytes > SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX) {
    throw new Error(
      `ទំហំទិន្នន័យ Bot ធំពេក (លើស ${Math.round(SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX / 1024)} KB)។ សូម Upload រូបភាព/សំឡេង/វីដេអូតាម Cloudinary ដើម្បីផ្ទុកឯកសារធំៗបានច្រើន។`,
    );
  }

  return {
    pageId,
    pageName,
    title,
    category,
    emoji,
    text,
    imageDataUrl,
    imageUrl,
    audioDataUrl,
    audioUrl,
    audioName,
    videoUrl,
    videoName,
    steps,
    sortOrder,
    isActive,
  };
}

export function subscribeChatBots(
  uid: string,
  onData: (bots: ChatBot[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(
    collection(db, CHAT_BOTS_COLLECTION),
    where('ownerId', '==', uid),
    limit(200),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatBot[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const rawSteps = Array.isArray(d.steps) ? (d.steps as Array<Record<string, unknown>>) : [];
        const steps: ChatBotStep[] = rawSteps.slice(0, SCHEMA_LIMITS.BOT_MAX_STEPS).map((s, idx) => ({
          id: String(s?.id ?? `step_${idx}`),
          type:
            s?.type === 'image' || s?.type === 'audio' || s?.type === 'video' ? s.type : 'text',
          delaySeconds: clampInt(Number(s?.delaySeconds ?? 0), 0, SCHEMA_LIMITS.BOT_STEP_DELAY_MAX),
          text: String(s?.text ?? ''),
          dataUrl: String(s?.dataUrl ?? ''),
          url: String(s?.url ?? ''),
          name: String(s?.name ?? ''),
        }));
        return {
          id: docSnap.id,
          ownerId: String(d.ownerId ?? ''),
          pageId: String(d.pageId ?? ''),
          pageName: String(d.pageName ?? ''),
          title: String(d.title ?? ''),
          category: String(d.category ?? ''),
          emoji: String(d.emoji ?? ''),
          text: String(d.text ?? ''),
          imageDataUrl: String(d.imageDataUrl ?? ''),
          imageUrl: String(d.imageUrl ?? ''),
          audioDataUrl: String(d.audioDataUrl ?? ''),
          audioUrl: String(d.audioUrl ?? ''),
          audioName: String(d.audioName ?? ''),
          videoUrl: String(d.videoUrl ?? ''),
          videoName: String(d.videoName ?? ''),
          steps,
          sortOrder: Number(d.sortOrder ?? 0),
          isActive: Boolean(d.isActive ?? true),
          createdAt: d.createdAt ?? null,
          updatedAt: d.updatedAt ?? null,
        };
      });
      items.sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return a.title.localeCompare(b.title, 'km');
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CHAT_BOTS_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function createChatBot(uid: string, input: ChatBotInput): Promise<string> {
  const payload = normalizeChatBotPayload(input);
  const botRef = doc(collection(db, CHAT_BOTS_COLLECTION));
  try {
    await setDoc(botRef, {
      ownerId: uid,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return botRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${CHAT_BOTS_COLLECTION}/${botRef.id}`);
  }
}

export async function updateChatBot(botId: string, input: ChatBotInput): Promise<void> {
  const payload = normalizeChatBotPayload(input);
  const botRef = doc(db, CHAT_BOTS_COLLECTION, botId);
  try {
    await updateDoc(botRef, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_BOTS_COLLECTION}/${botId}`);
  }
}

export async function toggleChatBotActive(botId: string, isActive: boolean): Promise<void> {
  const botRef = doc(db, CHAT_BOTS_COLLECTION, botId);
  try {
    await updateDoc(botRef, {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${CHAT_BOTS_COLLECTION}/${botId}`);
  }
}

export async function deleteChatBot(botId: string): Promise<void> {
  const botRef = doc(db, CHAT_BOTS_COLLECTION, botId);
  try {
    await deleteDoc(botRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${CHAT_BOTS_COLLECTION}/${botId}`);
  }
}

