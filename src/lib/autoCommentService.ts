import { getSupabaseAccessToken, requireSupabase, supabase } from './supabase';
import type {
  AutoCommentMatchMode,
  AutoCommentRule,
  AutoCommentRuleInput,
  CommentQueueStatus,
  CommentReplyQueueItem,
} from '../types/report';

function mapRuleRow(row: Record<string, unknown>): AutoCommentRule {
  return {
    id: String(row['id'] ?? ''),
    ownerId: String(row['owner_id'] ?? ''),
    pageId: String(row['page_id'] ?? ''),
    fbPageId: String(row['fb_page_id'] ?? ''),
    pageName: String(row['page_name'] ?? ''),
    name: String(row['name'] ?? ''),
    postId: String(row['post_id'] ?? ''),
    matchMode: (row['match_mode'] === 'keywords' ? 'keywords' : 'all') as AutoCommentMatchMode,
    keywords: Array.isArray(row['keywords'])
      ? row['keywords'].map((k) => String(k)).filter(Boolean)
      : [],
    publicReplyEnabled: Boolean(row['public_reply_enabled']),
    publicReplyTemplates: Array.isArray(row['public_reply_templates'])
      ? row['public_reply_templates'].map((t) => String(t)).filter(Boolean)
      : [],
    privateReplyEnabled: row['private_reply_enabled'] !== false,
    privateReplyTemplates: Array.isArray(row['private_reply_templates'])
      ? row['private_reply_templates'].map((t) => String(t)).filter(Boolean)
      : [],
    delaySeconds: Math.max(0, Math.min(300, Number(row['delay_seconds'] ?? 5))),
    isActive: row['is_active'] !== false,
    triggeredCount: Number(row['triggered_count'] ?? 0),
    createdAt: row['created_at'] ? String(row['created_at']) : null,
    updatedAt: row['updated_at'] ? String(row['updated_at']) : null,
  };
}

function mapQueueRow(row: Record<string, unknown>): CommentReplyQueueItem {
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
    commentId: String(row['comment_id'] ?? ''),
    postId: String(row['post_id'] ?? ''),
    commenterId: String(row['commenter_id'] ?? ''),
    commenterName: String(row['commenter_name'] ?? ''),
    commentText: String(row['comment_text'] ?? ''),
    publicReplyText: String(row['public_reply_text'] ?? ''),
    privateReplyText: String(row['private_reply_text'] ?? ''),
    publicEnabled: Boolean(row['public_enabled']),
    privateEnabled: Boolean(row['private_enabled']),
    publicSent: Boolean(row['public_sent']),
    privateSent: Boolean(row['private_sent']),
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
  return `acr_${Date.now().toString(36)}_${rand}`;
}

function sanitizeRulePayload(input: AutoCommentRuleInput) {
  const keywords = input.keywords.map((k) => k.trim()).filter(Boolean).slice(0, 50);
  const publicTemplates = input.publicReplyTemplates
    .map((t) => t.trim().slice(0, 500))
    .filter(Boolean)
    .slice(0, 20);
  const privateTemplates = input.privateReplyTemplates
    .map((t) => t.trim().slice(0, 1000))
    .filter(Boolean)
    .slice(0, 20);

  return {
    page_id: input.pageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    fb_page_id: input.fbPageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    page_name: input.pageName.trim().slice(0, 80),
    name: input.name.trim().slice(0, 100),
    post_id: input.postId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    match_mode: input.matchMode === 'keywords' ? 'keywords' : 'all',
    keywords,
    public_reply_enabled: Boolean(input.publicReplyEnabled),
    public_reply_templates: publicTemplates,
    private_reply_enabled: Boolean(input.privateReplyEnabled),
    private_reply_templates: privateTemplates,
    delay_seconds: Math.max(0, Math.min(300, Math.round(Number(input.delaySeconds) || 0))),
    is_active: Boolean(input.isActive),
  };
}

export function subscribeAutoCommentRules(
  ownerId: string,
  onData: (rules: AutoCommentRule[]) => void,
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
      .from('auto_comment_rules')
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
    .channel(`auto_comment_rules_${ownerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'auto_comment_rules',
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

export async function createAutoCommentRule(
  ownerId: string,
  input: AutoCommentRuleInput,
): Promise<AutoCommentRule> {
  const client = requireSupabase();
  const id = makeRuleId();
  const payload = sanitizeRulePayload(input);
  const { data, error } = await client
    .from('auto_comment_rules')
    .insert({ id, owner_id: ownerId, ...payload })
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapRuleRow(data as Record<string, unknown>);
}

export async function updateAutoCommentRule(
  ruleId: string,
  input: AutoCommentRuleInput,
): Promise<AutoCommentRule> {
  const client = requireSupabase();
  const payload = sanitizeRulePayload(input);
  const { data, error } = await client
    .from('auto_comment_rules')
    .update(payload)
    .eq('id', ruleId)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  return mapRuleRow(data as Record<string, unknown>);
}

export async function toggleAutoCommentRuleActive(
  ruleId: string,
  isActive: boolean,
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('auto_comment_rules')
    .update({ is_active: isActive })
    .eq('id', ruleId);
  if (error) throw new Error(error.message);
}

export async function deleteAutoCommentRule(ruleId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('auto_comment_rules').delete().eq('id', ruleId);
  if (error) throw new Error(error.message);
}

export function subscribeCommentReplyQueue(
  ownerId: string,
  onData: (items: CommentReplyQueueItem[]) => void,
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
      .from('comment_reply_queue')
      .select('*')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false })
      .limit(300);

    if (cancelled) return;
    if (error) {
      onError?.(new Error(error.message));
      return;
    }
    onData((data || []).map((row) => mapQueueRow(row as Record<string, unknown>)));
  };

  void fetchAll();

  const channel = client
    .channel(`comment_reply_queue_${ownerId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'comment_reply_queue',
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

export async function deleteCommentQueueItem(queueId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('comment_reply_queue').delete().eq('id', queueId);
  if (error) throw new Error(error.message);
}

export async function clearAllCommentQueueItems(ownerId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('comment_reply_queue').delete().eq('owner_id', ownerId);
  if (error) throw new Error(error.message);
}

export interface AutoCommentTokenStatus {
  vaultConfigured: boolean;
  tokenCount: number;
  fbPageIds: string[];
  updatedAt: string | null;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = await getSupabaseAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

export async function fetchAutoCommentTokenStatus(): Promise<AutoCommentTokenStatus> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/auto-comment/token-status', {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  if (!resp.ok) {
    const body = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || 'មិនអាចពិនិត្យស្ថានភាព Page Token បានទេ។');
  }
  return (await resp.json()) as AutoCommentTokenStatus;
}

export interface SyncTokensResult {
  subscribedCount: number;
  feedSubscribedCount: number;
  savedCount: number;
  matchedCount: number;
  skippedCount: number;
  failedCount: number;
  errors: Array<{ fbPageId: string; message: string }>;
}

export async function syncAutoCommentTokensAndWebhooks(
  fbPageIds?: string[],
): Promise<SyncTokensResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/auto-comment/sync-tokens', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(fbPageIds && fbPageIds.length > 0 ? { fbPageIds } : {}),
  });
  const body = (await resp.json().catch(() => ({}))) as Partial<SyncTokensResult> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចភ្ជាប់ Webhook Feed និង Sync សិទ្ធិ Page បានទេ។');
  }
  return {
    subscribedCount: body.subscribedCount ?? 0,
    feedSubscribedCount: body.feedSubscribedCount ?? 0,
    savedCount: body.savedCount ?? 0,
    matchedCount: body.matchedCount ?? 0,
    skippedCount: body.skippedCount ?? 0,
    failedCount: body.failedCount ?? 0,
    errors: Array.isArray(body.errors) ? body.errors : [],
  };
}

export interface ProcessQueueResult {
  processed: number;
  sent: number;
  partial: number;
  retried: number;
  failed: number;
  recovered: number;
  waitingFutureCount: number;
  lastError: string | null;
}

export async function triggerProcessCommentQueue(options?: {
  ignoreSchedule?: boolean;
}): Promise<ProcessQueueResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/auto-comment/process-queue', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({ ignoreSchedule: options?.ignoreSchedule !== false }),
  });
  const body = (await resp.json().catch(() => ({}))) as Partial<ProcessQueueResult> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចដំណើរការ Queue បានទេ។');
  }
  return {
    processed: body.processed ?? 0,
    sent: body.sent ?? 0,
    partial: body.partial ?? 0,
    retried: body.retried ?? 0,
    failed: body.failed ?? 0,
    recovered: body.recovered ?? 0,
    waitingFutureCount: body.waitingFutureCount ?? 0,
    lastError: body.lastError ?? null,
  };
}

export interface AutoCommentDiagnosticPage {
  fbPageId: string;
  pageName: string;
  hasToken: boolean;
  subscribedFields: string[];
  hasMessages: boolean;
  hasFeed: boolean;
  error?: string;
}

export interface AutoCommentDiagnostics {
  supabaseAdminConfigured: boolean;
  encryptionKeyConfigured: boolean;
  webhookSecretConfigured: boolean;
  cronSecretConfigured: boolean;
  tokenCount: number;
  activeRulesCount: number;
  pendingCount: number;
  processingCount: number;
  stuckProcessingCount: number;
  failedCount: number;
  lastError: string | null;
  lastWebhookFeedAt: string | null;
  feedEventCount: number;
  lastSelfSkippedAt: string | null;
  pages: AutoCommentDiagnosticPage[];
}

export async function fetchAutoCommentDiagnostics(
  checkMeta = false,
): Promise<AutoCommentDiagnostics> {
  const headers = await getAuthHeaders();
  const url = checkMeta
    ? '/api/auto-comment/diagnostics?checkMeta=1'
    : '/api/auto-comment/diagnostics';
  const resp = await fetch(url, {
    method: 'GET',
    headers,
    credentials: 'include',
  });
  const body = (await resp.json().catch(() => ({}))) as Partial<AutoCommentDiagnostics> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចពិនិត្យស្ថានភាព Auto Comment បានទេ។');
  }
  return body as AutoCommentDiagnostics;
}

export interface ScanCommentsResult {
  pagesScanned: number;
  postsScanned: number;
  commentsFound: number;
  skippedSelfCount: number;
  enqueuedCount: number;
  duplicateCount: number;
  processed: number;
  sent: number;
  partial: number;
  retried: number;
  failed: number;
  lastError: string | null;
  errors: Array<{ pageName: string; message: string }>;
}

export async function scanRecentCommentsForAutoReply(options?: {
  limitPosts?: number;
  maxAgeHours?: number;
}): Promise<ScanCommentsResult> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/auto-comment/scan-comments', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify({
      limitPosts: options?.limitPosts ?? 5,
      maxAgeHours: options?.maxAgeHours ?? 48,
    }),
  });
  const body = (await resp.json().catch(() => ({}))) as Partial<ScanCommentsResult> & {
    error?: string;
  };
  if (!resp.ok) {
    throw new Error(body.error || 'មិនអាចស្កេន Comment ថ្មីៗពី Page បានទេ។');
  }
  return {
    pagesScanned: body.pagesScanned ?? 0,
    postsScanned: body.postsScanned ?? 0,
    commentsFound: body.commentsFound ?? 0,
    skippedSelfCount: body.skippedSelfCount ?? 0,
    enqueuedCount: body.enqueuedCount ?? 0,
    duplicateCount: body.duplicateCount ?? 0,
    processed: body.processed ?? 0,
    sent: body.sent ?? 0,
    partial: body.partial ?? 0,
    retried: body.retried ?? 0,
    failed: body.failed ?? 0,
    lastError: body.lastError ?? null,
    errors: Array.isArray(body.errors) ? body.errors : [],
  };
}

export async function retryCommentQueueItem(queueId: string): Promise<{ ok: boolean; status?: string }> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/auto-comment/retry', {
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
