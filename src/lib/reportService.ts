import { requireSupabase, supabase } from './supabase';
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
import {
  getInteractionEffectiveDate,
  getLocalDateStringFromIso,
  getTodayDateString,
  shiftDateString,
} from './dateUtils';

export type Unsubscribe = () => void;

const PAGES_TABLE = 'pages';
const REPORTS_TABLE = 'daily_reports';
const INTERACTIONS_TABLE = 'page_interactions';
const MISSED_SLA_TABLE = 'missed_sla_alerts';
const CHAT_BOTS_TABLE = 'chat_bots';

function generateRecordId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function getLimitForRangeDays(rangeDays: number): number {
  if (rangeDays <= 1) return 1000;
  if (rangeDays <= 7) return 2000;
  return 4000;
}

function getReportLimitForRangeDays(rangeDays: number): number {
  if (rangeDays <= 1) return 200;
  if (rangeDays <= 7) return 500;
  return 1500;
}

function mapPageRow(d: Record<string, unknown>): FacebookPage {
  return {
    id: String(d['id'] ?? ''),
    ownerId: String(d['owner_id'] ?? ''),
    name: String(d['name'] ?? ''),
    category: String(d['category'] ?? ''),
    pageHandle: String(d['page_handle'] ?? ''),
    fbPageId: String(d['fb_page_id'] ?? ''),
    avatarUrl: String(d['avatar_url'] ?? ''),
    autoSyncEnabled: Boolean(d['auto_sync_enabled'] ?? false),
    lastSyncedAt: String(d['last_synced_at'] ?? ''),
    dailyChatTarget: Number(d['daily_chat_target'] ?? 0),
    dailyCommentTarget: Number(d['daily_comment_target'] ?? 0),
    isActive: Boolean(d['is_active'] ?? true),
    createdAt: (d['created_at'] as string | null) ?? null,
    updatedAt: (d['updated_at'] as string | null) ?? null,
  };
}

function mapDailyReportRow(d: Record<string, unknown>): DailyReport {
  return {
    id: String(d['id'] ?? ''),
    ownerId: String(d['owner_id'] ?? ''),
    pageId: String(d['page_id'] ?? ''),
    pageName: String(d['page_name'] ?? ''),
    date: String(d['date'] ?? ''),
    chatCount: Number(d['chat_count'] ?? 0),
    commentCount: Number(d['comment_count'] ?? 0),
    note: String(d['note'] ?? ''),
    syncSource: d['sync_source'] === 'facebook' ? 'facebook' : 'manual',
    createdAt: (d['created_at'] as string | null) ?? null,
    updatedAt: (d['updated_at'] as string | null) ?? null,
  };
}

function sanitizeMediaType(val?: string): InteractionMediaType {
  return val === 'image' || val === 'video' || val === 'audio' || val === 'sticker' || val === 'file'
    ? val
    : '';
}

function sanitizeSenderRole(val?: string): InteractionSenderRole {
  return val === 'customer' || val === 'responder' ? val : '';
}

function sanitizeHttpsUrl(val: string | undefined, maxLen: number): string {
  const trimmed = (val || '').trim();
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

function mapPageInteractionRow(d: Record<string, unknown>): PageInteraction {
  return {
    id: String(d['id'] ?? ''),
    ownerId: String(d['owner_id'] ?? ''),
    pageId: String(d['page_id'] ?? ''),
    fbPageId: String(d['fb_page_id'] ?? ''),
    pageName: String(d['page_name'] ?? ''),
    interactionType: d['interaction_type'] === 'chat' ? 'chat' : 'comment',
    externalId: String(d['external_id'] ?? ''),
    actorId: String(d['actor_id'] ?? ''),
    actorName: String(d['actor_name'] ?? ''),
    message: String(d['message'] ?? ''),
    date: String(d['date'] ?? ''),
    occurredAt: String(d['occurred_at'] ?? ''),
    permalinkUrl: String(d['permalink_url'] ?? ''),
    responderId: String(d['responder_id'] ?? ''),
    responderName: String(d['responder_name'] ?? ''),
    replyMessage: String(d['reply_message'] ?? ''),
    repliedAt: String(d['replied_at'] ?? ''),
    replyToName: String(d['reply_to_name'] ?? ''),
    mediaType: sanitizeMediaType(typeof d['media_type'] === 'string' ? d['media_type'] : ''),
    mediaUrl: String(d['media_url'] ?? ''),
    mediaPreviewUrl: String(d['media_preview_url'] ?? ''),
    mediaName: String(d['media_name'] ?? ''),
    latestSenderRole: sanitizeSenderRole(
      typeof d['latest_sender_role'] === 'string' ? d['latest_sender_role'] : '',
    ),
    latestSenderName: String(d['latest_sender_name'] ?? ''),
    createdAt: (d['created_at'] as string | null) ?? null,
    updatedAt: (d['updated_at'] as string | null) ?? null,
  };
}

function mapMissedSlaRow(d: Record<string, unknown>): MissedSlaAlert {
  return {
    id: String(d['id'] ?? ''),
    ownerId: String(d['owner_id'] ?? ''),
    pageId: String(d['page_id'] ?? ''),
    fbPageId: String(d['fb_page_id'] ?? ''),
    pageName: String(d['page_name'] ?? ''),
    interactionId: String(d['interaction_id'] ?? ''),
    interactionType: d['interaction_type'] === 'chat' ? 'chat' : 'comment',
    externalId: String(d['external_id'] ?? ''),
    actorId: String(d['actor_id'] ?? ''),
    actorName: String(d['actor_name'] ?? ''),
    message: String(d['message'] ?? ''),
    date: String(d['date'] ?? ''),
    occurredAt: String(d['occurred_at'] ?? ''),
    detectedOverdueAt: String(d['detected_overdue_at'] ?? ''),
    responderId: String(d['responder_id'] ?? ''),
    responderName: String(d['responder_name'] ?? ''),
    replyMessage: String(d['reply_message'] ?? ''),
    repliedAt: String(d['replied_at'] ?? ''),
    status: d['status'] === 'replied_late' ? 'replied_late' : 'unreplied',
    durationMs: Number(d['duration_ms'] ?? 0),
    permalinkUrl: String(d['permalink_url'] ?? ''),
    createdAt: (d['created_at'] as string | null) ?? null,
    updatedAt: (d['updated_at'] as string | null) ?? null,
  };
}

function mapChatBotRow(d: Record<string, unknown>): ChatBot {
  const rawSteps = Array.isArray(d['steps']) ? (d['steps'] as Array<Record<string, unknown>>) : [];
  const steps: ChatBotStep[] = rawSteps.slice(0, SCHEMA_LIMITS.BOT_MAX_STEPS).map((s, idx) => ({
    id: String(s?.['id'] ?? `step_${idx}`),
    type: s?.['type'] === 'image' || s?.['type'] === 'audio' || s?.['type'] === 'video' ? s['type'] : 'text',
    delaySeconds: clampInt(Number(s?.['delaySeconds'] ?? 0), 0, SCHEMA_LIMITS.BOT_STEP_DELAY_MAX),
    text: String(s?.['text'] ?? ''),
    dataUrl: String(s?.['dataUrl'] ?? ''),
    url: String(s?.['url'] ?? ''),
    name: String(s?.['name'] ?? ''),
  }));
  const rawPageId = String(d['page_id'] ?? '').trim();
  const rawPageIds = Array.isArray(d['page_ids'])
    ? (d['page_ids'] as unknown[])
        .map((v) => (typeof v === 'string' ? v.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) : ''))
        .filter(Boolean)
    : [];
  const pageIds = Array.from(new Set(rawPageIds.length > 0 ? rawPageIds : rawPageId ? [rawPageId] : []));
  return {
    id: String(d['id'] ?? ''),
    ownerId: String(d['owner_id'] ?? ''),
    pageId: pageIds[0] || '',
    pageIds,
    pageName: String(d['page_name'] ?? ''),
    title: String(d['title'] ?? ''),
    category: String(d['category'] ?? ''),
    emoji: String(d['emoji'] ?? ''),
    text: String(d['text'] ?? ''),
    imageDataUrl: String(d['image_data_url'] ?? ''),
    imageUrl: String(d['image_url'] ?? ''),
    audioDataUrl: String(d['audio_data_url'] ?? ''),
    audioUrl: String(d['audio_url'] ?? ''),
    audioName: String(d['audio_name'] ?? ''),
    videoUrl: String(d['video_url'] ?? ''),
    videoName: String(d['video_name'] ?? ''),
    steps,
    sortOrder: Number(d['sort_order'] ?? 0),
    isActive: Boolean(d['is_active'] ?? true),
    createdAt: (d['created_at'] as string | null) ?? null,
    updatedAt: (d['updated_at'] as string | null) ?? null,
  };
}

function sortDailyReports(items: DailyReport[]): DailyReport[] {
  return items.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.pageName.localeCompare(b.pageName, 'km');
  });
}

function parseActivityMs(item: { date: string; occurredAt?: string; repliedAt?: string }): number {
  const occMs = item.occurredAt ? Date.parse(item.occurredAt) : Number.NaN;
  const repMs = item.repliedAt ? Date.parse(item.repliedAt) : Number.NaN;
  const best = Math.max(Number.isNaN(occMs) ? 0 : occMs, Number.isNaN(repMs) ? 0 : repMs);
  if (best > 0) return best;
  const dateMs = item.date ? Date.parse(`${item.date}T00:00:00`) : Number.NaN;
  return Number.isNaN(dateMs) ? 0 : dateMs;
}

function sortPageInteractions(items: PageInteraction[]): PageInteraction[] {
  return items.sort((a, b) => {
    const aMs = parseActivityMs(a);
    const bMs = parseActivityMs(b);
    if (aMs !== bMs) return bMs - aMs;
    const aDate = getInteractionEffectiveDate(a);
    const bDate = getInteractionEffectiveDate(b);
    return bDate.localeCompare(aDate);
  });
}

function sortMissedSlaAlerts(items: MissedSlaAlert[]): MissedSlaAlert[] {
  return items.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.occurredAt || '').localeCompare(a.occurredAt || '');
  });
}

export interface DateWindowOptions {
  minDate: string;
  rangeDays: number;
}

function createDebouncedRefetch(fn: () => Promise<void>, waitMs = 200) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    trigger() {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void fn();
      }, waitMs);
    },
    cancel() {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}

export function subscribePages(
  uid: string,
  onData: (pages: FacebookPage[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  const load = async () => {
    const { data, error } = await supabase!
      .from(PAGES_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .limit(200);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, PAGES_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const items = ((data || []) as Array<Record<string, unknown>>).map(mapPageRow);
    items.sort((a, b) => a.name.localeCompare(b.name, 'km'));
    onData(items);
  };

  const debounced = createDebouncedRefetch(load);
  void load();

  const channel = supabase
    .channel(`pages_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: PAGES_TABLE, filter: `owner_id=eq.${uid}` },
      () => debounced.trigger(),
    )
    .subscribe();

  return () => {
    active = false;
    debounced.cancel();
    void supabase!.removeChannel(channel);
  };
}

export function subscribeDailyReports(
  uid: string,
  options: DateWindowOptions,
  onData: (reports: DailyReport[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  const maxDocs = getReportLimitForRangeDays(options.rangeDays);
  const load = async () => {
    const { data, error } = await supabase!
      .from(REPORTS_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .gte('date', options.minDate)
      .order('date', { ascending: false })
      .limit(maxDocs);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, REPORTS_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const items = ((data || []) as Array<Record<string, unknown>>).map(mapDailyReportRow);
    onData(sortDailyReports(items));
  };

  const debounced = createDebouncedRefetch(load);
  void load();

  const channel = supabase
    .channel(`reports_${uid}_${options.minDate}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: REPORTS_TABLE, filter: `owner_id=eq.${uid}` },
      () => debounced.trigger(),
    )
    .subscribe();

  return () => {
    active = false;
    debounced.cancel();
    void supabase!.removeChannel(channel);
  };
}

export function subscribePageInteractions(
  uid: string,
  options: DateWindowOptions,
  onData: (interactions: PageInteraction[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  let hasLoadedOnce = false;
  let byId = new Map<string, PageInteraction>();
  const maxDocs = getLimitForRangeDays(options.rangeDays);
  const safeMinDate = SCHEMA_LIMITS.DATE_PATTERN.test(options.minDate)
    ? options.minDate
    : getTodayDateString();
  // Widen by 1 day in the DB query so UTC ISO timestamps near midnight in UTC+7 (Cambodia)
  // and previously stuck rows with an old `date` column are never dropped by PostgREST.
  const widenedDate = shiftDateString(safeMinDate, -1);

  const isInWindow = (item: PageInteraction): boolean =>
    item.date >= safeMinDate ||
    Boolean(item.occurredAt && item.occurredAt >= widenedDate) ||
    Boolean(item.repliedAt && item.repliedAt >= widenedDate);

  const dedupeChatInteractionsByActor = (raw: PageInteraction[]): PageInteraction[] => {
    const out: PageInteraction[] = [];
    const chatIndexByActor = new Map<string, number>();

    const latestTs = (it: PageInteraction) => {
      const base = it.occurredAt || it.date;
      return it.repliedAt && it.repliedAt > base ? it.repliedAt : base;
    };

    for (const item of raw) {
      if (item.interactionType !== 'chat' || !item.actorId) {
        out.push(item);
        continue;
      }
      const key = `${item.pageId}::${item.actorId}`;
      const existingIdx = chatIndexByActor.get(key);
      if (existingIdx === undefined) {
        chatIndexByActor.set(key, out.length);
        out.push(item);
        continue;
      }

      const prev = out[existingIdx];
      const prevIsPsid = prev.externalId.startsWith('chat_psid_');
      const currIsPsid = item.externalId.startsWith('chat_psid_');
      const canonical = !currIsPsid && prevIsPsid ? item : prev;
      const newer = latestTs(item) > latestTs(prev) ? item : prev;

      const bestName = !isGenericActorName(item.actorName)
        ? item.actorName
        : !isGenericActorName(prev.actorName)
          ? prev.actorName
          : canonical.actorName;

      const bestDate =
        newer.date > canonical.date
          ? newer.date
          : canonical.date;

      const mergedLatestRole = newer.latestSenderRole || canonical.latestSenderRole;
      const mergedLatestName =
        mergedLatestRole === 'customer'
          ? bestName
          : newer.latestSenderName || canonical.latestSenderName;

      out[existingIdx] = {
        ...canonical,
        actorName: bestName,
        date: bestDate,
        message: newer.message || canonical.message,
        occurredAt: newer.occurredAt || canonical.occurredAt,
        responderId: newer.responderId || canonical.responderId,
        responderName: newer.responderName || canonical.responderName,
        replyMessage: newer.replyMessage || canonical.replyMessage,
        repliedAt: newer.repliedAt || canonical.repliedAt,
        mediaType: newer.mediaType || canonical.mediaType,
        mediaUrl: newer.mediaUrl || canonical.mediaUrl,
        mediaPreviewUrl: newer.mediaPreviewUrl || canonical.mediaPreviewUrl,
        mediaName: newer.mediaName || canonical.mediaName,
        latestSenderRole: mergedLatestRole,
        latestSenderName: mergedLatestName,
      };
    }

    return out;
  };

  const emitSnapshot = () => {
    if (!active) return;
    const deduped = dedupeChatInteractionsByActor(Array.from(byId.values()));
    const sorted = sortPageInteractions(deduped).slice(0, maxDocs);
    onData(sorted);
  };

  // Track recent Realtime patches so an in-flight HTTP load() cannot revert a newer push
  const recentPatches = new Map<string, { item: PageInteraction | null; atMs: number }>();

  const load = async () => {
    const loadStartedAt = Date.now();
    const { data, error } = await supabase!
      .from(INTERACTIONS_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .or(`date.gte.${safeMinDate},occurred_at.gte.${widenedDate},replied_at.gte.${widenedDate}`)
      .order('occurred_at', { ascending: false })
      .order('date', { ascending: false })
      .limit(maxDocs);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, INTERACTIONS_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const nextMap = new Map<string, PageInteraction>();
    for (const row of (data || []) as Array<Record<string, unknown>>) {
      const mapped = mapPageInteractionRow(row);
      if (mapped.id) nextMap.set(mapped.id, mapped);
    }
    // Re-apply any Realtime events that arrived while load() was in flight
    for (const [id, patch] of recentPatches.entries()) {
      if (patch.atMs >= loadStartedAt) {
        if (patch.item && isInWindow(patch.item)) {
          nextMap.set(id, patch.item);
        } else {
          nextMap.delete(id);
        }
      } else if (loadStartedAt - patch.atMs > 15_000) {
        recentPatches.delete(id);
      }
    }
    byId = nextMap;
    hasLoadedOnce = true;
    emitSnapshot();
  };

  const debounced = createDebouncedRefetch(load, 150);
  void load();

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      debounced.trigger();
    }
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }

  let hasSubscribedBefore = false;
  const channel = supabase
    .channel(`interactions_${uid}_${safeMinDate}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: INTERACTIONS_TABLE, filter: `owner_id=eq.${uid}` },
      (payload) => {
        if (!active) return;
        const eventType = payload.eventType;
        if (eventType === 'DELETE') {
          const oldRow = payload.old as Record<string, unknown> | undefined;
          const deletedId = typeof oldRow?.['id'] === 'string' ? oldRow['id'] : '';
          if (deletedId) {
            recentPatches.set(deletedId, { item: null, atMs: Date.now() });
            if (byId.delete(deletedId) || !hasLoadedOnce) {
              emitSnapshot();
            }
            return;
          }
          debounced.trigger();
          return;
        }
        const newRow = payload.new as Record<string, unknown> | undefined;
        if (newRow && typeof newRow['id'] === 'string' && newRow['id']) {
          const mapped = mapPageInteractionRow(newRow);
          const nowMs = Date.now();
          if (isInWindow(mapped)) {
            recentPatches.set(mapped.id, { item: mapped, atMs: nowMs });
            byId.set(mapped.id, mapped);
            emitSnapshot();
          } else if (byId.has(mapped.id)) {
            recentPatches.set(mapped.id, { item: null, atMs: nowMs });
            byId.delete(mapped.id);
            emitSnapshot();
          }
          return;
        }
        debounced.trigger();
      },
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (hasSubscribedBefore) {
          debounced.trigger();
        }
        hasSubscribedBefore = true;
      }
    });

  return () => {
    active = false;
    debounced.cancel();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    void supabase!.removeChannel(channel);
  };
}

export function subscribeMissedSlaAlerts(
  uid: string,
  options: DateWindowOptions,
  onData: (alerts: MissedSlaAlert[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  const maxDocs = getLimitForRangeDays(options.rangeDays);
  const load = async () => {
    const { data, error } = await supabase!
      .from(MISSED_SLA_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .gte('date', options.minDate)
      .order('date', { ascending: false })
      .limit(maxDocs);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, MISSED_SLA_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const items = ((data || []) as Array<Record<string, unknown>>).map(mapMissedSlaRow);
    onData(sortMissedSlaAlerts(items));
  };

  const debounced = createDebouncedRefetch(load, 250);
  void load();

  const channel = supabase
    .channel(`missed_sla_${uid}_${options.minDate}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: MISSED_SLA_TABLE, filter: `owner_id=eq.${uid}` },
      () => debounced.trigger(),
    )
    .subscribe();

  return () => {
    active = false;
    debounced.cancel();
    void supabase!.removeChannel(channel);
  };
}

function isMissingAvatarColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code ?? '');
  const msg = String(err.message ?? '');
  return (
    /avatar_url/i.test(msg) &&
    (code === '42703' || code === 'PGRST204' || /does not exist|schema cache/i.test(msg))
  );
}

let avatarColumnUnavailable = false;

export async function createPage(uid: string, input: FacebookPageInput): Promise<string> {
  const sb = requireSupabase();
  const id = generateRecordId('pg');
  const fbPageId = (input.fbPageId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.FB_PAGE_ID_MAX);
  const avatarUrl = sanitizeHttpsUrl(input.avatarUrl, SCHEMA_LIMITS.PAGE_AVATAR_URL_MAX);

  const basePayload: Record<string, unknown> = {
    id,
    owner_id: uid,
    name: sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
    category: sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX) || 'ទូទៅ',
    page_handle: sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX),
    fb_page_id: fbPageId,
    auto_sync_enabled: Boolean(fbPageId && input.autoSyncEnabled),
    last_synced_at: '',
    daily_chat_target: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    daily_comment_target: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    is_active: Boolean(input.isActive),
  };

  let { error } = await sb.from(PAGES_TABLE).insert(
    !avatarColumnUnavailable && avatarUrl
      ? { ...basePayload, avatar_url: avatarUrl }
      : basePayload,
  );

  if (error && !avatarColumnUnavailable && isMissingAvatarColumnError(error)) {
    avatarColumnUnavailable = true;
    const retry = await sb.from(PAGES_TABLE).insert(basePayload);
    error = retry.error;
  }

  if (error) {
    if (error.message && error.message.includes('PAGE_TRIAL_ALREADY_USED:')) {
      throw new Error(
        'Facebook Page នេះធ្លាប់បានប្រើសាកល្បង Free ៧ ថ្ងៃរួចហើយនៅលើ Gmail ផ្សេង។ សូមទិញកញ្ចប់សេវាកម្មបន្ថែម ដើម្បីភ្ជាប់ Page នេះម្ដងទៀត។',
      );
    }
    if (error.message && error.message.includes('PAGE_LIMIT_REACHED:')) {
      const match = error.message.match(/PAGE_LIMIT_REACHED:(\d+)\/(\d+)/);
      const maxPages = match?.[2] ?? '';
      throw new Error(
        `អ្នកបានភ្ជាប់ Page ពេញកម្រិតកញ្ចប់របស់អ្នកហើយ${maxPages ? ` (${maxPages} Pages)` : ''}។ សូមទាក់ទង Developer តាម Telegram ដើម្បី Upgrade កញ្ចប់។`,
      );
    }
    handleFirestoreError(error, OperationType.CREATE, `${PAGES_TABLE}/${id}`);
  }
  return id;
}

export async function updatePage(
  uid: string,
  pageId: string,
  previousName: string,
  input: FacebookPageInput,
): Promise<void> {
  const sb = requireSupabase();
  const cleanName = sanitizeText(input.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';
  const fbPageId = (input.fbPageId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.FB_PAGE_ID_MAX);
  const avatarUrl =
    input.avatarUrl !== undefined
      ? sanitizeHttpsUrl(input.avatarUrl, SCHEMA_LIMITS.PAGE_AVATAR_URL_MAX)
      : undefined;

  const basePayload: Record<string, unknown> = {
    name: cleanName,
    category: sanitizeText(input.category, SCHEMA_LIMITS.CATEGORY_MAX) || 'ទូទៅ',
    page_handle: sanitizeText(input.pageHandle, SCHEMA_LIMITS.HANDLE_MAX),
    fb_page_id: fbPageId,
    auto_sync_enabled: Boolean(fbPageId && input.autoSyncEnabled),
    daily_chat_target: clampInt(input.dailyChatTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    daily_comment_target: clampInt(input.dailyCommentTarget, SCHEMA_LIMITS.TARGET_MIN, SCHEMA_LIMITS.TARGET_MAX),
    is_active: Boolean(input.isActive),
  };

  let { error } = await sb
    .from(PAGES_TABLE)
    .update(
      !avatarColumnUnavailable && avatarUrl
        ? { ...basePayload, avatar_url: avatarUrl }
        : basePayload,
    )
    .eq('id', pageId);

  if (error && !avatarColumnUnavailable && isMissingAvatarColumnError(error)) {
    avatarColumnUnavailable = true;
    const retry = await sb.from(PAGES_TABLE).update(basePayload).eq('id', pageId);
    error = retry.error;
  }

  if (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${PAGES_TABLE}/${pageId}`);
  }

  // Keep denormalized page_name in sync when renamed
  if (uid && previousName && previousName !== cleanName) {
    await Promise.allSettled([
      sb.from(REPORTS_TABLE).update({ page_name: cleanName }).eq('owner_id', uid).eq('page_id', pageId),
      sb.from(INTERACTIONS_TABLE).update({ page_name: cleanName }).eq('owner_id', uid).eq('page_id', pageId),
      sb.from(MISSED_SLA_TABLE).update({ page_name: cleanName }).eq('owner_id', uid).eq('page_id', pageId),
    ]);
  }
}

export async function updatePageAvatarUrl(pageId: string, rawAvatarUrl: string): Promise<boolean> {
  if (avatarColumnUnavailable) return false;
  const avatarUrl = sanitizeHttpsUrl(rawAvatarUrl, SCHEMA_LIMITS.PAGE_AVATAR_URL_MAX);
  if (!avatarUrl) return false;
  const sb = requireSupabase();
  const { error } = await sb.from(PAGES_TABLE).update({ avatar_url: avatarUrl }).eq('id', pageId);
  if (error) {
    if (isMissingAvatarColumnError(error)) {
      avatarColumnUnavailable = true;
      return false;
    }
    return false;
  }
  return true;
}

export async function togglePageActive(pageId: string, isActive: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(PAGES_TABLE).update({ is_active: isActive }).eq('id', pageId);
  if (error) handleFirestoreError(error, OperationType.UPDATE, `${PAGES_TABLE}/${pageId}`);
}

export async function togglePageAutoSync(pageId: string, autoSyncEnabled: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb
    .from(PAGES_TABLE)
    .update({ auto_sync_enabled: autoSyncEnabled })
    .eq('id', pageId);
  if (error) handleFirestoreError(error, OperationType.UPDATE, `${PAGES_TABLE}/${pageId}`);
}

export async function deletePageAndReports(uid: string, pageId: string): Promise<void> {
  const sb = requireSupabase();
  // Foreign key ON DELETE CASCADE clears daily_reports, page_interactions, and missed_sla_alerts automatically
  const { error } = await sb.from(PAGES_TABLE).delete().eq('owner_id', uid).eq('id', pageId);
  if (error) handleFirestoreError(error, OperationType.DELETE, `${PAGES_TABLE}/${pageId}`);
}

export async function deleteAllPagesAndData(uid: string, pageIds: string[]): Promise<void> {
  if (pageIds.length === 0) return;
  const sb = requireSupabase();
  const CHUNK = 100;
  for (let i = 0; i < pageIds.length; i += CHUNK) {
    const chunk = pageIds.slice(i, i + CHUNK);
    const { error } = await sb.from(PAGES_TABLE).delete().eq('owner_id', uid).in('id', chunk);
    if (error) handleFirestoreError(error, OperationType.DELETE, PAGES_TABLE);
  }
}

export function buildReportId(pageId: string, date: string): string {
  return `${pageId}_${date}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export async function upsertDailyReport(
  uid: string,
  page: FacebookPage,
  input: DailyReportInput,
): Promise<void> {
  const sb = requireSupabase();
  const reportId = buildReportId(input.pageId, input.date);
  const safeSyncSource: SyncSource = input.syncSource === 'facebook' ? 'facebook' : 'manual';

  const { error } = await sb.from(REPORTS_TABLE).upsert(
    {
      id: reportId,
      owner_id: uid,
      page_id: input.pageId,
      page_name: sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page',
      date: input.date,
      chat_count: clampInt(input.chatCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX),
      comment_count: clampInt(input.commentCount, SCHEMA_LIMITS.COUNT_MIN, SCHEMA_LIMITS.COUNT_MAX),
      note: sanitizeText(input.note, SCHEMA_LIMITS.NOTE_MAX),
      sync_source: safeSyncSource,
    },
    { onConflict: 'id' },
  );

  if (error) handleFirestoreError(error, OperationType.WRITE, `${REPORTS_TABLE}/${reportId}`);
}

export async function applySyncedMetricsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingReports: DailyReport[],
  metrics: SyncedPageMetric[],
  syncedAtIso: string,
  options?: {
    skipHeartbeatWrite?: boolean;
    forceLastSyncedPageIds?: Set<string>;
    knownInteractionCounts?: Map<string, { chat: number; comment: number }>;
  },
): Promise<number> {
  if (!metrics || metrics.length === 0) return 0;
  const sb = requireSupabase();

  const pageByFbId = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId) pageByFbId.set(p.fbPageId, p);
  }

  const existingById = new Map<string, DailyReport>();
  for (const r of existingReports) existingById.set(r.id, r);

  const rowsToUpsert: Array<Record<string, unknown>> = [];
  const touchedPageIds = new Set<string>();

  for (const m of metrics) {
    const page = pageByFbId.get(m.fbPageId);
    if (!page || !SCHEMA_LIMITS.DATE_PATTERN.test(m.date)) continue;

    const reportId = buildReportId(page.id, m.date);
    const known = options?.knownInteractionCounts?.get(reportId);
    const existing = existingById.get(reportId);

    const chatCount = clampInt(
      Math.max(m.chatCount, known?.chat ?? 0, options?.skipHeartbeatWrite ? (existing?.chatCount ?? 0) : 0),
      SCHEMA_LIMITS.COUNT_MIN,
      SCHEMA_LIMITS.COUNT_MAX,
    );
    const commentCount = clampInt(
      Math.max(m.commentCount, known?.comment ?? 0, options?.skipHeartbeatWrite ? (existing?.commentCount ?? 0) : 0),
      SCHEMA_LIMITS.COUNT_MIN,
      SCHEMA_LIMITS.COUNT_MAX,
    );
    const pageName = sanitizeText(page.name, SCHEMA_LIMITS.PAGE_NAME_MAX) || 'Facebook Page';

    if (
      existing &&
      existing.chatCount === chatCount &&
      existing.commentCount === commentCount &&
      existing.pageName === pageName &&
      existing.syncSource === 'facebook'
    ) {
      if (options?.forceLastSyncedPageIds?.has(page.id) || !options?.skipHeartbeatWrite) {
        touchedPageIds.add(page.id);
      }
      continue;
    }

    rowsToUpsert.push({
      id: reportId,
      owner_id: uid,
      page_id: page.id,
      page_name: pageName,
      date: m.date,
      chat_count: chatCount,
      comment_count: commentCount,
      note: existing?.note ?? '',
      sync_source: 'facebook',
    });
    touchedPageIds.add(page.id);
  }

  if (rowsToUpsert.length > 0) {
    const CHUNK = 100;
    for (let i = 0; i < rowsToUpsert.length; i += CHUNK) {
      const chunk = rowsToUpsert.slice(i, i + CHUNK);
      const { error } = await sb.from(REPORTS_TABLE).upsert(chunk, { onConflict: 'id' });
      if (error) handleFirestoreError(error, OperationType.WRITE, REPORTS_TABLE);
    }
  }

  if (options?.forceLastSyncedPageIds) {
    for (const id of options.forceLastSyncedPageIds) touchedPageIds.add(id);
  }

  const safeSyncedAt = sanitizeText(syncedAtIso || new Date().toISOString(), SCHEMA_LIMITS.LAST_SYNCED_MAX);
  if (touchedPageIds.size > 0 && (!options?.skipHeartbeatWrite || rowsToUpsert.length > 0 || (options?.forceLastSyncedPageIds?.size ?? 0) > 0)) {
    await sb
      .from(PAGES_TABLE)
      .update({ last_synced_at: safeSyncedAt })
      .eq('owner_id', uid)
      .in('id', Array.from(touchedPageIds));
  }

  return rowsToUpsert.length;
}

export function buildInteractionId(pageId: string, externalId: string): string {
  return `${pageId}_${externalId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export async function applySyncedInteractionsToFirestore(
  uid: string,
  pages: FacebookPage[],
  existingInteractions: PageInteraction[],
  interactions: SyncedPageInteraction[],
  excludedIds?: Set<string>,
): Promise<number> {
  if (!interactions || interactions.length === 0) return 0;
  const sb = requireSupabase();

  const pageByFbId = new Map<string, FacebookPage>();
  for (const p of pages) {
    if (p.fbPageId) pageByFbId.set(p.fbPageId, p);
  }

  const existingById = new Map<string, PageInteraction>();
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

  // Sort so canonical Graph API threads (chat_t_...) are processed before webhook placeholders (chat_psid_...)
  const sortedIncoming = [...interactions].sort((a, b) => {
    const aPsid = a.externalId.startsWith('chat_psid_') ? 1 : 0;
    const bPsid = b.externalId.startsWith('chat_psid_') ? 1 : 0;
    if (aPsid !== bPsid) return aPsid - bPsid;
    const aReal = isGenericActorName(a.actorName) ? 1 : 0;
    const bReal = isGenericActorName(b.actorName) ? 1 : 0;
    return aReal - bReal;
  });

  const rowsToUpsert: Array<Record<string, unknown>> = [];
  const seenIds = new Set<string>();
  const orphanIdsToDelete = new Set<string>();
  const seenCanonicalByPageActor = new Map<string, Record<string, unknown>>();

  for (const item of sortedIncoming) {
    const page = pageByFbId.get(item.fbPageId);
    if (!page || !SCHEMA_LIMITS.DATE_PATTERN.test(item.date)) continue;

    let externalId = item.externalId
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, SCHEMA_LIMITS.EXTERNAL_ID_MAX);
    if (!externalId || !SCHEMA_LIMITS.ID_PATTERN.test(externalId)) continue;

    const actorId = (item.actorId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX);
    const interactionType = item.interactionType === 'chat' ? 'chat' : 'comment';
    const pageActorKey = interactionType === 'chat' && actorId ? `${page.id}|${actorId}` : '';

    if (pageActorKey && externalId.startsWith('chat_psid_')) {
      const batchCanonical = seenCanonicalByPageActor.get(pageActorKey);
      if (batchCanonical) {
        const whTime = item.repliedAt || item.occurredAt || '';
        const baseTime = String(batchCanonical['replied_at'] || batchCanonical['occurred_at'] || '');
        if (whTime > baseTime) {
          const prevDate = String(batchCanonical['date'] || '');
          const nextDate = getInteractionEffectiveDate({
            date: item.date > prevDate ? item.date : prevDate,
            occurredAt: item.occurredAt,
            repliedAt: item.repliedAt,
          });
          if (SCHEMA_LIMITS.DATE_PATTERN.test(nextDate)) {
            batchCanonical['date'] = nextDate;
          }
          if (item.latestSenderRole === 'customer') {
            batchCanonical['message'] =
              sanitizeText(item.message || '', SCHEMA_LIMITS.NOTE_MAX) || batchCanonical['message'];
            batchCanonical['occurred_at'] =
              sanitizeText(item.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX) ||
              batchCanonical['occurred_at'];
            batchCanonical['latest_sender_role'] = 'customer';
            batchCanonical['latest_sender_name'] = batchCanonical['actor_name'];
          } else if (item.latestSenderRole === 'responder') {
            batchCanonical['responder_id'] =
              (item.responderId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX) ||
              batchCanonical['responder_id'];
            batchCanonical['responder_name'] =
              sanitizeText(item.responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) ||
              batchCanonical['responder_name'];
            batchCanonical['reply_message'] =
              sanitizeText(item.replyMessage || '', SCHEMA_LIMITS.NOTE_MAX) ||
              batchCanonical['reply_message'];
            batchCanonical['replied_at'] =
              sanitizeText(item.repliedAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX) ||
              batchCanonical['replied_at'];
            batchCanonical['latest_sender_role'] = 'responder';
            batchCanonical['latest_sender_name'] =
              sanitizeText(item.latestSenderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) ||
              batchCanonical['latest_sender_name'];
          }
        }
        continue;
      }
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
    const actorName = !isGenericActorName(rawActorName)
      ? rawActorName
      : existing && !isGenericActorName(existing.actorName)
        ? existing.actorName
        : rawActorName;

    if (pageActorKey && !externalId.startsWith('chat_psid_')) {
      const orphans = existingPsidOrphansByPageActor.get(pageActorKey);
      if (orphans && orphans.length > 0) {
        for (const orphan of orphans) {
          if (orphan.id !== interactionId) {
            orphanIdsToDelete.add(orphan.id);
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

    const candidateDates = [
      existing?.date || '',
      existingCanonicalForId?.date || '',
      item.date,
      getLocalDateStringFromIso(occurredAt, ''),
      getLocalDateStringFromIso(repliedAt, ''),
    ].filter((d) => SCHEMA_LIMITS.DATE_PATTERN.test(d));
    const resolvedDate = candidateDates.sort().pop() || item.date;

    const row: Record<string, unknown> = {
      id: interactionId,
      owner_id: uid,
      page_id: page.id,
      fb_page_id: sanitizeText(page.fbPageId, SCHEMA_LIMITS.FB_PAGE_ID_MAX),
      page_name: pageName,
      interaction_type: interactionType,
      external_id: externalId,
      actor_id: actorId,
      actor_name: actorName,
      message,
      date: resolvedDate,
      occurred_at: occurredAt,
      permalink_url: permalinkUrl,
      responder_id: responderId,
      responder_name: responderName,
      reply_message: replyMessage,
      replied_at: repliedAt,
      reply_to_name: replyToName,
      media_type: mediaType,
      media_url: mediaUrl,
      media_preview_url: mediaPreviewUrl,
      media_name: mediaName,
      latest_sender_role: latestSenderRole,
      latest_sender_name: latestSenderName,
    };

    if (pageActorKey && !externalId.startsWith('chat_psid_')) {
      const orphans = existingPsidOrphansByPageActor.get(pageActorKey);
      if (orphans && orphans.length > 0) {
        for (const orphan of orphans) {
          const orphanTime = orphan.repliedAt || orphan.occurredAt || '';
          const prepTime = String(row['replied_at'] || row['occurred_at'] || '');
          if (orphanTime > prepTime) {
            const orphanBestDate = getInteractionEffectiveDate(orphan);
            if (
              SCHEMA_LIMITS.DATE_PATTERN.test(orphanBestDate) &&
              orphanBestDate > String(row['date'] || '')
            ) {
              row['date'] = orphanBestDate;
            }
            if (orphan.latestSenderRole === 'customer') {
              row['message'] = orphan.message || row['message'];
              row['occurred_at'] = orphan.occurredAt || row['occurred_at'];
              row['media_type'] = orphan.mediaType || row['media_type'];
              row['media_url'] = orphan.mediaUrl || row['media_url'];
              row['latest_sender_role'] = 'customer';
              row['latest_sender_name'] = row['actor_name'];
            } else if (orphan.latestSenderRole === 'responder') {
              row['reply_message'] = orphan.replyMessage || row['reply_message'];
              row['replied_at'] = orphan.repliedAt || row['replied_at'];
              row['responder_id'] = orphan.responderId || row['responder_id'];
              row['responder_name'] = orphan.responderName || row['responder_name'];
              row['latest_sender_role'] = 'responder';
              row['latest_sender_name'] = orphan.latestSenderName || row['latest_sender_name'];
            }
          }
        }
      }
      seenCanonicalByPageActor.set(pageActorKey, row);
    }

    if (
      existing &&
      existing.actorName === row['actor_name'] &&
      existing.actorId === row['actor_id'] &&
      existing.message === row['message'] &&
      existing.date === row['date'] &&
      existing.occurredAt === row['occurred_at'] &&
      existing.permalinkUrl === row['permalink_url'] &&
      existing.pageName === row['page_name'] &&
      existing.responderId === row['responder_id'] &&
      existing.responderName === row['responder_name'] &&
      existing.replyMessage === row['reply_message'] &&
      existing.repliedAt === row['replied_at'] &&
      existing.replyToName === row['reply_to_name'] &&
      (existing.mediaType || '') === row['media_type'] &&
      isSameMediaUrl(existing.mediaUrl, String(row['media_url'] || '')) &&
      isSameMediaUrl(existing.mediaPreviewUrl, String(row['media_preview_url'] || '')) &&
      (existing.mediaName || '') === row['media_name'] &&
      (existing.latestSenderRole || '') === row['latest_sender_role'] &&
      (existing.latestSenderName || '') === row['latest_sender_name']
    ) {
      continue;
    }

    rowsToUpsert.push(row);
  }

  let savedCount = 0;
  const CHUNK = 100;
  for (let i = 0; i < rowsToUpsert.length; i += CHUNK) {
    const chunk = rowsToUpsert.slice(i, i + CHUNK);
    const { error } = await sb.from(INTERACTIONS_TABLE).upsert(chunk, { onConflict: 'id' });
    if (error) handleFirestoreError(error, OperationType.WRITE, INTERACTIONS_TABLE);
    savedCount += chunk.length;
  }

  if (orphanIdsToDelete.size > 0) {
    const orphanList = Array.from(orphanIdsToDelete);
    for (let i = 0; i < orphanList.length; i += CHUNK) {
      const chunk = orphanList.slice(i, i + CHUNK);
      const { error } = await sb
        .from(INTERACTIONS_TABLE)
        .delete()
        .eq('owner_id', uid)
        .in('id', chunk);
      if (error) handleFirestoreError(error, OperationType.DELETE, INTERACTIONS_TABLE);
    }
  }

  return savedCount;
}

export async function deleteDailyReport(reportId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(REPORTS_TABLE).delete().eq('id', reportId);
  if (error) handleFirestoreError(error, OperationType.DELETE, `${REPORTS_TABLE}/${reportId}`);
}

export async function deleteDailyReportsBatch(reportIds: string[]): Promise<void> {
  if (reportIds.length === 0) return;
  const sb = requireSupabase();
  const CHUNK = 100;
  for (let i = 0; i < reportIds.length; i += CHUNK) {
    const chunk = reportIds.slice(i, i + CHUNK);
    const { error } = await sb.from(REPORTS_TABLE).delete().in('id', chunk);
    if (error) handleFirestoreError(error, OperationType.DELETE, REPORTS_TABLE);
  }
}

export async function deletePageInteraction(interactionId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(INTERACTIONS_TABLE).delete().eq('id', interactionId);
  if (error) handleFirestoreError(error, OperationType.DELETE, `${INTERACTIONS_TABLE}/${interactionId}`);
}

export async function deletePageInteractionsBatch(interactionIds: string[]): Promise<void> {
  if (interactionIds.length === 0) return;
  const sb = requireSupabase();
  const CHUNK = 100;
  for (let i = 0; i < interactionIds.length; i += CHUNK) {
    const chunk = interactionIds.slice(i, i + CHUNK);
    const { error } = await sb.from(INTERACTIONS_TABLE).delete().in('id', chunk);
    if (error) handleFirestoreError(error, OperationType.DELETE, INTERACTIONS_TABLE);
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
  const sb = requireSupabase();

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

  const updatePayload: Record<string, unknown> = {
    responder_id: responderId,
    responder_name: responderName,
    reply_message: replyMessage,
    replied_at: repliedAt,
    message: replyMessage,
    media_type: '',
    media_url: '',
    media_preview_url: '',
    media_name: '',
    latest_sender_role: 'responder',
    latest_sender_name: responderName,
  };
  if (!reply.preserveExistingRepliedAt) {
    const replyDateKey = getLocalDateStringFromIso(repliedAt, '');
    if (SCHEMA_LIMITS.DATE_PATTERN.test(replyDateKey)) {
      updatePayload['date'] = replyDateKey;
    }
  }

  const { error } = await sb
    .from(INTERACTIONS_TABLE)
    .update(updatePayload)
    .eq('id', interactionId);

  if (error) handleFirestoreError(error, OperationType.UPDATE, `${INTERACTIONS_TABLE}/${interactionId}`);
}

export async function markCommentReplyStatus(
  interactionId: string,
  replied: boolean,
  responderName?: string,
): Promise<void> {
  if (!SCHEMA_LIMITS.ID_PATTERN.test(interactionId)) {
    throw new Error('លេខសម្គាល់ Comment មិនត្រឹមត្រូវ');
  }
  const sb = requireSupabase();
  const cleanResponder =
    sanitizeText(responderName || '', SCHEMA_LIMITS.ACTOR_NAME_MAX) || 'អ្នកឆ្លើយតប Page';
  const payload: Record<string, unknown> = replied
    ? {
        responder_name: cleanResponder,
        replied_at: new Date().toISOString(),
        latest_sender_role: 'responder',
        latest_sender_name: cleanResponder,
      }
    : {
        responder_id: '',
        responder_name: '',
        reply_message: '',
        replied_at: '',
        latest_sender_role: 'customer',
      };
  const { error } = await sb
    .from(INTERACTIONS_TABLE)
    .update(payload)
    .eq('id', interactionId);
  if (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${INTERACTIONS_TABLE}/${interactionId}`);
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
  const sb = requireSupabase();

  const nowIso = new Date().toISOString().slice(0, SCHEMA_LIMITS.LAST_SYNCED_MAX);
  const rowsToUpsert: Array<Record<string, unknown>> = [];

  for (const c of candidates) {
    if (
      !SCHEMA_LIMITS.ID_PATTERN.test(c.alertId) ||
      !SCHEMA_LIMITS.ID_PATTERN.test(c.interaction.id) ||
      !SCHEMA_LIMITS.ID_PATTERN.test(c.interaction.externalId) ||
      !SCHEMA_LIMITS.DATE_PATTERN.test(c.interaction.date)
    ) {
      continue;
    }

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

    const existing = existingAlertsById.get(c.alertId);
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
    }

    rowsToUpsert.push({
      id: c.alertId,
      owner_id: uid,
      page_id: it.pageId,
      fb_page_id: (it.fbPageId || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, SCHEMA_LIMITS.FB_PAGE_ID_MAX),
      page_name: pageName,
      interaction_id: it.id,
      interaction_type: it.interactionType === 'chat' ? 'chat' : 'comment',
      external_id: it.externalId,
      actor_id: (it.actorId || '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, SCHEMA_LIMITS.ACTOR_ID_MAX),
      actor_name: actorName,
      message,
      date: it.date,
      occurred_at: sanitizeText(it.occurredAt || '', SCHEMA_LIMITS.LAST_SYNCED_MAX),
      detected_overdue_at: existing?.detectedOverdueAt || nowIso,
      responder_id: responderId,
      responder_name: responderName,
      reply_message: replyMessage,
      replied_at: repliedAt,
      status: c.status,
      duration_ms: safeDurationMs,
      permalink_url: permalinkUrl,
    });
  }

  if (rowsToUpsert.length === 0) return 0;

  const CHUNK = 100;
  for (let i = 0; i < rowsToUpsert.length; i += CHUNK) {
    const chunk = rowsToUpsert.slice(i, i + CHUNK);
    const { error } = await sb.from(MISSED_SLA_TABLE).upsert(chunk, { onConflict: 'id' });
    if (error) handleFirestoreError(error, OperationType.WRITE, MISSED_SLA_TABLE);
  }

  return rowsToUpsert.length;
}

export async function deleteMissedSlaAlert(alertId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(MISSED_SLA_TABLE).delete().eq('id', alertId);
  if (error) handleFirestoreError(error, OperationType.DELETE, `${MISSED_SLA_TABLE}/${alertId}`);
}

export async function deleteMissedSlaAlertsBatch(alertIds: string[]): Promise<void> {
  if (alertIds.length === 0) return;
  const sb = requireSupabase();
  const CHUNK = 100;
  for (let i = 0; i < alertIds.length; i += CHUNK) {
    const chunk = alertIds.slice(i, i + CHUNK);
    const { error } = await sb.from(MISSED_SLA_TABLE).delete().in('id', chunk);
    if (error) handleFirestoreError(error, OperationType.DELETE, MISSED_SLA_TABLE);
  }
}

export async function clearAllUserReportsData(uid: string): Promise<void> {
  const sb = requireSupabase();
  const [r1, r2, r3] = await Promise.all([
    sb.from(REPORTS_TABLE).delete().eq('owner_id', uid),
    sb.from(INTERACTIONS_TABLE).delete().eq('owner_id', uid),
    sb.from(MISSED_SLA_TABLE).delete().eq('owner_id', uid),
  ]);
  if (r1.error) handleFirestoreError(r1.error, OperationType.DELETE, REPORTS_TABLE);
  if (r2.error) handleFirestoreError(r2.error, OperationType.DELETE, INTERACTIONS_TABLE);
  if (r3.error) handleFirestoreError(r3.error, OperationType.DELETE, MISSED_SLA_TABLE);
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
  const sb = requireSupabase();
  const page1Id = generateRecordId('pg');
  const page2Id = generateRecordId('pg');

  const samplePages = [
    {
      id: page1Id,
      owner_id: uid,
      name: 'Angkor Urban Fashion',
      category: 'លក់សម្លៀកបំពាក់',
      page_handle: 'fb.com/angkorurbanfashion',
      fb_page_id: '',
      auto_sync_enabled: false,
      last_synced_at: '',
      daily_chat_target: 45,
      daily_comment_target: 30,
      is_active: true,
    },
    {
      id: page2Id,
      owner_id: uid,
      name: 'Phnom Penh Tech Hub',
      category: 'គ្រឿងអេឡិចត្រូនិច',
      page_handle: 'fb.com/pptechhub',
      fb_page_id: '',
      auto_sync_enabled: false,
      last_synced_at: '',
      daily_chat_target: 35,
      daily_comment_target: 25,
      is_active: true,
    },
  ];

  const { error: pagesErr } = await sb.from(PAGES_TABLE).insert(samplePages);
  if (pagesErr) handleFirestoreError(pagesErr, OperationType.WRITE, PAGES_TABLE);

  const sampleMetrics = [
    { daysAgo: 3, p1Chat: 38, p1Com: 24, p1Note: 'Post ម៉ូតអាវថ្មី', p2Chat: 29, p2Com: 19, p2Note: 'Review កាសថ្មី' },
    { daysAgo: 2, p1Chat: 46, p1Com: 31, p1Note: 'Boost Video ផ្សព្វផ្សាយ', p2Chat: 34, p2Com: 22, p2Note: 'ប្រូម៉ូសិនចុងសប្តាហ៍' },
    { daysAgo: 1, p1Chat: 52, p1Com: 37, p1Note: 'Live លក់ពេលល្ងាច', p2Chat: 41, p2Com: 28, p2Note: 'សំណួរអំពីតម្លៃ Laptop' },
    { daysAgo: 0, p1Chat: 49, p1Com: 29, p1Note: 'របាយការណ៍ប្រចាំថ្ងៃនេះ', p2Chat: 37, p2Com: 25, p2Note: 'អតិថិជនសួរពីការដឹកជញ្ជូន' },
  ];

  const reportRows = sampleMetrics.flatMap((row) => {
    const dateStr = formatDateOffset(row.daysAgo);
    return [
      {
        id: buildReportId(page1Id, dateStr),
        owner_id: uid,
        page_id: page1Id,
        page_name: samplePages[0].name,
        date: dateStr,
        chat_count: row.p1Chat,
        comment_count: row.p1Com,
        note: row.p1Note,
        sync_source: 'manual',
      },
      {
        id: buildReportId(page2Id, dateStr),
        owner_id: uid,
        page_id: page2Id,
        page_name: samplePages[1].name,
        date: dateStr,
        chat_count: row.p2Chat,
        comment_count: row.p2Com,
        note: row.p2Note,
        sync_source: 'manual',
      },
    ];
  });

  const { error: reportsErr } = await sb.from(REPORTS_TABLE).upsert(reportRows, { onConflict: 'id' });
  if (reportsErr) handleFirestoreError(reportsErr, OperationType.WRITE, REPORTS_TABLE);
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
      (raw.id || `step_${valid.length}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) ||
      `step_${valid.length}`;
    const delaySeconds = clampInt(raw.delaySeconds ?? 0, 0, SCHEMA_LIMITS.BOT_STEP_DELAY_MAX);
    const text = type === 'text' ? (raw.text || '').trim().slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX) : '';
    const dataUrl =
      type === 'image'
        ? sanitizeBotDataUrl(raw.dataUrl || '', 'image')
        : type === 'audio'
          ? sanitizeBotDataUrl(raw.dataUrl || '', 'audio')
          : '';
    const url = type === 'text' || dataUrl ? '' : sanitizeBotHttpsUrl(raw.url || '');
    const name = type === 'text' ? '' : sanitizeText(raw.name || '', SCHEMA_LIMITS.BOT_NAME_MAX);

    if (type === 'text' && !text) continue;
    if (type === 'video' && !url) continue;
    if ((type === 'image' || type === 'audio') && !dataUrl && !url) continue;

    valid.push({ id, type, delaySeconds, text, dataUrl, url, name });
  }
  return valid;
}

function normalizeChatBotRow(input: ChatBotInput) {
  const incomingIds = Array.isArray(input.pageIds)
    ? input.pageIds
    : input.pageId
      ? [input.pageId]
      : [];
  const pageIds = Array.from(
    new Set(
      incomingIds
        .map((raw) => (raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128))
        .filter(Boolean),
    ),
  ).slice(0, 100);
  const pageId = pageIds[0] || '';
  const title = sanitizeText(input.title, SCHEMA_LIMITS.BOT_TITLE_MAX) || 'Bot';
  const category = sanitizeText(input.category || '', SCHEMA_LIMITS.BOT_CATEGORY_MAX);
  const emoji = sanitizeText(input.emoji || '', SCHEMA_LIMITS.BOT_EMOJI_MAX);
  const steps = sanitizeChatBotSteps(input.steps);
  const usingSteps = steps.length > 0;

  const text = usingSteps ? '' : (input.text || '').trim().slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX);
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
    page_id: pageId,
    page_ids: pageIds,
    page_name: pageName,
    title,
    category,
    emoji,
    text,
    image_data_url: imageDataUrl,
    image_url: imageUrl,
    audio_data_url: audioDataUrl,
    audio_url: audioUrl,
    audio_name: audioName,
    video_url: videoUrl,
    video_name: videoName,
    steps,
    sort_order: sortOrder,
    is_active: isActive,
  };
}

function isMissingPageIdsColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const msg = (err.message || '').toLowerCase();
  return (
    (err.code === 'PGRST204' || err.code === '42703') && msg.includes('page_ids')
  ) || msg.includes("column 'page_ids'") || msg.includes('column "page_ids"');
}

export function subscribeChatBots(
  uid: string,
  onData: (bots: ChatBot[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  const load = async () => {
    const { data, error } = await supabase!
      .from(CHAT_BOTS_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .limit(200);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, CHAT_BOTS_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const items = ((data || []) as Array<Record<string, unknown>>).map(mapChatBotRow);
    items.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.title.localeCompare(b.title, 'km');
    });
    onData(items);
  };

  const debounced = createDebouncedRefetch(load);
  void load();

  const channel = supabase
    .channel(`chat_bots_${uid}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: CHAT_BOTS_TABLE, filter: `owner_id=eq.${uid}` },
      () => debounced.trigger(),
    )
    .subscribe();

  return () => {
    active = false;
    debounced.cancel();
    void supabase!.removeChannel(channel);
  };
}

export async function createChatBot(uid: string, input: ChatBotInput): Promise<string> {
  const sb = requireSupabase();
  const payload = normalizeChatBotRow(input);
  const id = generateRecordId('bot');
  const { error } = await sb.from(CHAT_BOTS_TABLE).insert({
    id,
    owner_id: uid,
    ...payload,
  });
  if (error && isMissingPageIdsColumnError(error)) {
    if (payload.page_ids.length > 1) {
      throw new Error(
        'មិនទាន់បានបន្ថែមជួរឈរ page_ids ក្នុង Supabase ទេ។ សូម Run SQL: alter table public.chat_bots add column if not exists page_ids text[] not null default \'{}\'::text[]; រួចសាកល្បងម្ដងទៀត។',
      );
    }
    const { page_ids: _omit, ...legacyPayload } = payload;
    const retry = await sb.from(CHAT_BOTS_TABLE).insert({
      id,
      owner_id: uid,
      ...legacyPayload,
    });
    if (retry.error) handleFirestoreError(retry.error, OperationType.CREATE, `${CHAT_BOTS_TABLE}/${id}`);
    return id;
  }
  if (error) handleFirestoreError(error, OperationType.CREATE, `${CHAT_BOTS_TABLE}/${id}`);
  return id;
}

export async function updateChatBot(botId: string, input: ChatBotInput): Promise<void> {
  const sb = requireSupabase();
  const payload = normalizeChatBotRow(input);
  const { error } = await sb.from(CHAT_BOTS_TABLE).update(payload).eq('id', botId);
  if (error && isMissingPageIdsColumnError(error)) {
    if (payload.page_ids.length > 1) {
      throw new Error(
        'មិនទាន់បានបន្ថែមជួរឈរ page_ids ក្នុង Supabase ទេ។ សូម Run SQL: alter table public.chat_bots add column if not exists page_ids text[] not null default \'{}\'::text[]; រួចសាកល្បងម្ដងទៀត។',
      );
    }
    const { page_ids: _omit, ...legacyPayload } = payload;
    const retry = await sb.from(CHAT_BOTS_TABLE).update(legacyPayload).eq('id', botId);
    if (retry.error) handleFirestoreError(retry.error, OperationType.UPDATE, `${CHAT_BOTS_TABLE}/${botId}`);
    return;
  }
  if (error) handleFirestoreError(error, OperationType.UPDATE, `${CHAT_BOTS_TABLE}/${botId}`);
}

export async function toggleChatBotActive(botId: string, isActive: boolean): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(CHAT_BOTS_TABLE).update({ is_active: isActive }).eq('id', botId);
  if (error) handleFirestoreError(error, OperationType.UPDATE, `${CHAT_BOTS_TABLE}/${botId}`);
}

export async function deleteChatBot(botId: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.from(CHAT_BOTS_TABLE).delete().eq('id', botId);
  if (error) handleFirestoreError(error, OperationType.DELETE, `${CHAT_BOTS_TABLE}/${botId}`);
}
