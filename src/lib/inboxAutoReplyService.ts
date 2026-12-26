import { getSupabaseAccessToken, requireSupabase, supabase } from './supabase';
import type {
  CommentQueueStatus,
  InboxAutoReplyRule,
  InboxAutoReplyRuleInput,
  InboxReplyMatchMode,
  InboxReplyQueueItem,
} from '../types/report';

function mapRuleRow(row: Record<string, unknown>): InboxAutoReplyRule {
  const rawMode = String(row['match_mode'] ?? 'keywords');
  const matchMode: InboxReplyMatchMode =
    rawMode === 'exact' || rawMode === 'all' ? rawMode : 'keywords';

  return {
    id: String(row['id'] ?? ''),
    ownerId: String(row['owner_id'] ?? ''),
    pageId: String(row['page_id'] ?? ''),
    fbPageId: String(row['fb_page_id'] ?? ''),
    pageName: String(row['page_name'] ?? ''),
    name: String(row['name'] ?? ''),
    matchMode,
    keywords: Array.isArray(row['keywords'])
      ? row['keywords'].map((k) => String(k)).filter(Boolean)
      : [],
    chatBotId: String(row['chat_bot_id'] ?? ''),
    chatBotTitle: String(row['chat_bot_title'] ?? ''),
    replyTemplates: Array.isArray(row['reply_templates'])
      ? row['reply_templates'].map((t) => String(t)).filter(Boolean)
      : [],
    cooldownSeconds: Math.max(0, Math.min(86400, Number(row['cooldown_seconds'] ?? 300))),
    delaySeconds: Math.max(0, Math.min(300, Number(row['delay_seconds'] ?? 0))),
    isActive: row['is_active'] !== false,
    triggeredCount: Number(row['triggered_count'] ?? 0),
    createdAt: row['created_at'] ? String(row['created_at']) : null,
    updatedAt: row['updated_at'] ? String(row['updated_at']) : null,
  };
}

function mapQueueRow(row: Record<string, unknown>): InboxReplyQueueItem {
  const rawStatus = String(row['status'] ?? 'pending');
  const status: CommentQueueStatus =
    rawStatus === 'processing' ||
    rawStatus === 'sent' ||
    rawStatus === 'partial' ||
    rawStatus === 'failed' ||
    rawStatus === 'skipped'
      ? rawStatus
      : 'pending';

  return {
    id: String(row['id'] ?? ''),
    ownerId: String(row['owner_id'] ?? ''),
    pageId: String(row['page_id'] ?? ''),
    fbPageId: String(row['fb_page_id'] ?? ''),
    pageName: String(row['page_name'] ?? ''),
    ruleId: String(row['rule_id'] ?? ''),
    ruleName: String(row['rule_name'] ?? ''),
    messageId: String(row['message_id'] ?? ''),
    senderPsid: String(row['sender_psid'] ?? ''),
    incomingText: String(row['incoming_text'] ?? ''),
    chatBotId: String(row['chat_bot_id'] ?? ''),
    replyText: String(row['reply_text'] ?? ''),
    status,
    errorMessage: String(row['error_message'] ?? ''),
    attempts: Number(row['attempts'] ?? 0),
    maxAttempts: Number(row['max_attempts'] ?? 3),
    nextRunAt: String(row['next_run_at'] ?? ''),
    sentAt: row['sent_at'] ? String(row['sent_at']) : null,
    createdAt: String(row['created_at'] ?? ''),
    updatedAt: String(row['updated_at'] ?? ''),
  };
}

function makeRuleId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `iar_${Date.now().toString(36)}_${rand}`;
}

function sanitizeRulePayload(input: InboxAutoReplyRuleInput) {
  const keywords = input.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 50);
  const replyTemplates = input.replyTemplates
    .map((t) => t.trim().slice(0, 2000))
    .filter(Boolean)
    .slice(0, 20);
  const matchMode: InboxReplyMatchMode =
    input.matchMode === 'exact' || input.matchMode === 'all' ? input.matchMode : 'keywords';

  return {
    page_id: input.pageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    fb_page_id: input.fbPageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    page_name: input.pageName.trim().slice(0, 80),
    name: input.name.trim().slice(0, 100),
    match_mode: matchMode,
    keywords,
    chat_bot_id: input.chatBotId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    chat_bot_title: input.chatBotTitle.trim().slice(0, 80),
    reply_templates: replyTemplates,
    cooldown_seconds: Math.max(0, Math.min(86400, Math.round(Number(input.cooldownSeconds) || 0))),
    delay_seconds: Math.max(0, Math.min(300, Math.round(Number(input.delaySeconds) || 0))),
    is_active: Boolean(input.isActive),
  };
}

export function subscribeInboxAutoReplyRules(
  ownerId: string,
  onData: (rules: InboxAutoReplyRule[]) => void,
  onError?: (err: Error) => void,
): () => void {
  if (!supabase) {
    onData([]);
    return () => {};
  }
  const client = supabase;
  let cancelled = false;

  const fetchAll = async () => {
    const { data, error } = await client
      .from('inbox_auto_reply_rules')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false });

    if (cancelled) return;
    if (error) {
      onError?.(new Error(error.message));
      return;
    }
    onData((data || []).map((row) => mapRuleRow(row as Record<string, unknown>)));
  };

  void fetchAll();

  const channel = client
    .channel(`inbox_auto_reply_rules_${ownerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'inbox_auto_reply_rules',
        filter: `owner_id=eq.${ownerId}`,
      },
      () => {
        void fetchAll();
      },
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}

export async function createInboxAutoReplyRule(
  ownerId: string,
  input: InboxAutoReplyRuleInput,
): Promise<InboxAutoReplyRule> {
  const client = requireSupabase();
  const id = makeRuleId();
  const payload = sanitizeRulePayload(input);
  const { data, error } = await client
    .from('inbox_auto_reply_rules')
    .insert({ id, owner_id: ownerId, ...payload })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapRuleRow(data as Record<string, unknown>);
}

export async function updateInboxAutoReplyRule(
  ruleId: string,
  input: InboxAutoReplyRuleInput,
): Promise<InboxAutoReplyRule> {
  const client = requireSupabase();
  const payload = sanitizeRulePayload(input);
  const { data, error } = await client
    .from('inbox_auto_reply_rules')
    .update(payload)
    .eq('id', ruleId)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapRuleRow(data as Record<string, unknown>);
}

export async function toggleInboxAutoReplyRuleActive(
  ruleId: string,
  isActive: boolean,
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('inbox_auto_reply_rules')
    .update({ is_active: isActive })
    .eq('id', ruleId);
  if (error) throw new Error(error.message);
}

export async function deleteInboxAutoReplyRule(ruleId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('inbox_auto_reply_rules').delete().eq('id', ruleId);
  if (error) throw new Error(error.message);
}

export function subscribeInboxReplyQueue(
  ownerId: string,
  onData: (items: InboxReplyQueueItem[]) => void,
  onError?: (err: Error) => void,
): () => void {
  if (!supabase) {
    onData([]);
    return () => {};
  }
  const client = supabase;
  let cancelled = false;

  const fetchAll = async () => {
    const { data, error } = await client
      .from('inbox_reply_queue')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(120);

    if (cancelled) return;
    if (error) {
      onError?.(new Error(error.message));
      return;
    }
    onData((data || []).map((row) => mapQueueRow(row as Record<string, unknown>)));
  };

  void fetchAll();

  const channel = client
    .channel(`inbox_reply_queue_${ownerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'inbox_reply_queue',
        filter: `owner_id=eq.${ownerId}`,
      },
      () => {
        void fetchAll();
      },
    )
    .subscribe();

  return () => {
    cancelled = true;
    void client.removeChannel(channel);
  };
}

export async function deleteInboxQueueItem(queueId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('inbox_reply_queue').delete().eq('id', queueId);
  if (error) throw new Error(error.message);
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export interface ProcessInboxQueueResult {
  processed: number;
  sent: number;
  partial: number;
  retried: number;
  failed: number;
  lastError: string | null;
}

export async function triggerProcessInboxReplyQueue(options?: {
  ignoreSchedule?: boolean;
}): Promise<ProcessInboxQueueResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/inbox-auto-reply/process-queue', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ ignoreSchedule: options?.ignoreSchedule !== false }),
  });
  const body = (await resp.json().catch(() => ({}))) as Partial<ProcessInboxQueueResult> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចដំណើរការ Inbox Auto-Reply Queue បានទេ។');
  }
  return {
    processed: body.processed ?? 0,
    sent: body.sent ?? 0,
    partial: body.partial ?? 0,
    retried: body.retried ?? 0,
    failed: body.failed ?? 0,
    lastError: body.lastError ?? null,
  };
}

export async function retryInboxReplyQueueItem(
  queueId: string,
): Promise<{ ok: boolean; status?: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/inbox-auto-reply/retry', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ queueId }),
  });
  const body = (await resp.json().catch(() => ({}))) as {
    ok?: boolean;
    status?: string;
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចផ្ញើឡើងវិញបានទេ។');
  }
  return { ok: Boolean(body.ok), status: body.status };
}
