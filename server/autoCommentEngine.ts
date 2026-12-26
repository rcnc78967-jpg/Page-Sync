import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  sendCommentPrivateReply,
  sendCommentPublicReply,
} from './facebookGraph.ts';
import type { ManagedFacebookPageSecret } from './oauthHelpers.ts';
import type { WebhookFeedCommentEvent } from './realtimeHub.ts';
import { getSupabaseAdmin } from './supabaseAdmin.ts';

const NUMERIC_ID_REGEX = /^[0-9]+$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const QUEUE_PACING_MS = 1200;

interface AutoCommentRuleRow {
  id: string;
  owner_id: string;
  page_id: string;
  fb_page_id: string;
  page_name: string;
  name: string;
  post_id: string;
  match_mode: 'all' | 'keywords';
  keywords: string[] | null;
  public_reply_enabled: boolean;
  public_reply_templates: string[] | null;
  private_reply_enabled: boolean;
  private_reply_templates: string[] | null;
  delay_seconds: number;
  is_active: boolean;
  triggered_count: number;
}

interface PageTokenRow {
  fb_page_id: string;
  owner_id: string;
  page_id: string;
  page_name: string;
  encrypted_token: string;
  token_iv: string;
  token_tag: string;
}

interface QueueRow {
  id: string;
  owner_id: string;
  page_id: string;
  fb_page_id: string;
  page_name: string;
  rule_id: string;
  rule_name: string;
  comment_id: string;
  post_id: string;
  commenter_id: string;
  commenter_name: string;
  comment_text: string;
  public_reply_text: string;
  private_reply_text: string;
  public_enabled: boolean;
  private_enabled: boolean;
  public_sent: boolean;
  private_sent: boolean;
  status: 'pending' | 'processing' | 'sent' | 'partial' | 'failed' | 'skipped';
  error_message: string;
  attempts: number;
  max_attempts: number;
  next_run_at: string;
  sent_at: string | null;
}

function getTokenEncryptionKey(): Buffer | null {
  const secret = (
    process.env['SESSION_SECRET'] ||
    process.env['FACEBOOK_APP_SECRET'] ||
    ''
  ).trim();
  if (!secret) return null;
  return crypto.createHash('sha256').update(`pagepulse-page-token-v1:${secret}`, 'utf8').digest();
}

export function isTokenVaultConfigured(): boolean {
  return getTokenEncryptionKey() !== null && getSupabaseAdmin() !== null;
}

function encryptToken(plaintext: string): {
  encryptedToken: string;
  tokenIv: string;
  tokenTag: string;
} {
  const key = getTokenEncryptionKey();
  if (!key) {
    throw new Error(
      'មិនទាន់បានកំណត់ SESSION_SECRET ឬ FACEBOOK_APP_SECRET នៅលើ Server ទេ។',
    );
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    encryptedToken: encrypted.toString('base64'),
    tokenIv: iv.toString('base64'),
    tokenTag: tag.toString('base64'),
  };
}

function decryptToken(encryptedToken: string, tokenIv: string, tokenTag: string): string {
  const key = getTokenEncryptionKey();
  if (!key) {
    throw new Error('Server encryption key is not configured.');
  }
  const iv = Buffer.from(tokenIv, 'base64');
  const tag = Buffer.from(tokenTag, 'base64');
  const ciphertext = Buffer.from(encryptedToken, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function pickRandomTemplate(templates: string[] | null | undefined, maxLen: number): string {
  const valid = (Array.isArray(templates) ? templates : [])
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);
  if (valid.length === 0) return '';
  const idx = crypto.randomInt(0, valid.length);
  return valid[idx].slice(0, maxLen);
}

function applyTemplateVariables(
  template: string,
  commenterName: string,
  pageName: string,
  maxLen: number,
): string {
  if (!template) return '';
  const safeName = commenterName.trim() || 'បង';
  const safePage = pageName.trim() || 'Page';
  return template
    .replace(/\{\{\s*name\s*\}\}/gi, safeName)
    .replace(/\{\{\s*page\s*\}\}/gi, safePage)
    .trim()
    .slice(0, maxLen);
}

function buildQueueId(fbPageId: string, commentId: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${fbPageId}:${commentId}`, 'utf8')
    .digest('hex')
    .slice(0, 28);
  return `cq_${digest}`;
}

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/access_token=[^&\s]+/gi, 'access_token=***')
    .replace(/EAA[A-Za-z0-9_-]{20,}/g, '***')
    .trim()
    .slice(0, 480);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function saveEncryptedPageTokens(
  ownerId: string,
  fbPages: ManagedFacebookPageSecret[],
): Promise<{ savedCount: number; matchedCount: number; skippedCount: number }> {
  const admin = getSupabaseAdmin();
  const key = getTokenEncryptionKey();
  if (!admin || !key || fbPages.length === 0) {
    return { savedCount: 0, matchedCount: 0, skippedCount: fbPages.length };
  }

  // Only persist tokens for Pages that exist in public.pages owned by this user (respects FK & ownership)
  const { data: userPages, error: pagesErr } = await admin
    .from('pages')
    .select('id, fb_page_id, name')
    .eq('owner_id', ownerId);

  if (pagesErr) {
    throw new Error(pagesErr.message);
  }

  const pageByFbId = new Map<string, { id: string; name: string }>();
  for (const row of (userPages || []) as Array<{
    id?: string;
    fb_page_id?: string;
    name?: string;
  }>) {
    const fbId = typeof row.fb_page_id === 'string' ? row.fb_page_id.trim() : '';
    const pageId = typeof row.id === 'string' ? row.id.trim() : '';
    if (fbId && pageId && NUMERIC_ID_REGEX.test(fbId)) {
      pageByFbId.set(fbId, {
        id: pageId,
        name: sanitizeShortText(row.name, 120) || 'Facebook Page',
      });
    }
  }

  const nowIso = new Date().toISOString();
  const rowsToUpsert: Array<{
    fb_page_id: string;
    owner_id: string;
    page_id: string;
    page_name: string;
    encrypted_token: string;
    token_iv: string;
    token_tag: string;
    updated_at: string;
  }> = [];

  let matchedCount = 0;
  for (const fbPage of fbPages) {
    if (!NUMERIC_ID_REGEX.test(fbPage.id) || !fbPage.pageAccessToken) continue;
    const localPage = pageByFbId.get(fbPage.id);
    if (!localPage) continue;
    matchedCount += 1;
    const enc = encryptToken(fbPage.pageAccessToken);
    rowsToUpsert.push({
      fb_page_id: fbPage.id,
      owner_id: ownerId,
      page_id: localPage.id,
      page_name: sanitizeShortText(fbPage.name || localPage.name, 120) || 'Facebook Page',
      encrypted_token: enc.encryptedToken,
      token_iv: enc.tokenIv,
      token_tag: enc.tokenTag,
      updated_at: nowIso,
    });
  }

  if (rowsToUpsert.length === 0) {
    return {
      savedCount: 0,
      matchedCount: 0,
      skippedCount: fbPages.length,
    };
  }

  const { error: upsertErr } = await admin
    .from('page_tokens')
    .upsert(rowsToUpsert, { onConflict: 'fb_page_id' });

  if (upsertErr) {
    throw new Error(upsertErr.message);
  }

  return {
    savedCount: rowsToUpsert.length,
    matchedCount,
    skippedCount: Math.max(0, fbPages.length - matchedCount),
  };
}

export async function getOwnerTokenStatus(ownerId: string): Promise<{
  vaultConfigured: boolean;
  tokenCount: number;
  fbPageIds: string[];
  updatedAt: string | null;
}> {
  const admin = getSupabaseAdmin();
  const vaultConfigured = isTokenVaultConfigured();
  if (!admin) {
    return { vaultConfigured, tokenCount: 0, fbPageIds: [], updatedAt: null };
  }

  const { data, error } = await admin
    .from('page_tokens')
    .select('fb_page_id, updated_at')
    .eq('owner_id', ownerId);

  if (error) {
    return { vaultConfigured, tokenCount: 0, fbPageIds: [], updatedAt: null };
  }

  const rows = (data || []) as Array<{ fb_page_id?: string; updated_at?: string }>;
  const fbPageIds = rows
    .map((r) => (typeof r.fb_page_id === 'string' ? r.fb_page_id : ''))
    .filter(Boolean);
  const latestUpdated = rows.reduce<string | null>((acc, r) => {
    const val = typeof r.updated_at === 'string' ? r.updated_at : '';
    if (!val) return acc;
    return !acc || val > acc ? val : acc;
  }, null);

  return {
    vaultConfigured,
    tokenCount: fbPageIds.length,
    fbPageIds,
    updatedAt: latestUpdated,
  };
}

function ruleMatchesComment(
  rule: AutoCommentRuleRow,
  comment: WebhookFeedCommentEvent,
): boolean {
  if (!rule.is_active) return false;
  if (!rule.public_reply_enabled && !rule.private_reply_enabled) return false;

  // Optional post_id scope (Meta sends "{page_id}_{post_id}" or just "{post_id}")
  const targetPostId = (rule.post_id || '').trim();
  if (targetPostId) {
    const commentPostId = (comment.postId || '').trim();
    const matchesExact = commentPostId === targetPostId;
    const matchesSuffix = commentPostId.endsWith(`_${targetPostId}`);
    if (!matchesExact && !matchesSuffix) return false;
  }

  if (rule.match_mode === 'keywords') {
    const keywords = (Array.isArray(rule.keywords) ? rule.keywords : [])
      .map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''))
      .filter(Boolean);
    if (keywords.length === 0) return false;
    const haystack = (comment.message || '').trim().toLowerCase();
    if (!haystack) return false;
    return keywords.some((kw) => haystack.includes(kw));
  }

  return true;
}

export async function enqueueAutoCommentJobs(
  comments: WebhookFeedCommentEvent[],
): Promise<{ enqueuedCount: number; skippedCount: number }> {
  const admin = getSupabaseAdmin();
  if (!admin || comments.length === 0) {
    return { enqueuedCount: 0, skippedCount: 0 };
  }

  let enqueuedCount = 0;
  let skippedCount = 0;

  for (const comment of comments) {
    if (!NUMERIC_ID_REGEX.test(comment.fbPageId) || !comment.commentId) {
      skippedCount += 1;
      continue;
    }

    try {
      // Load page token owner so we only match rules belonging to the Page owner
      const { data: tokenRow } = await admin
        .from('page_tokens')
        .select('owner_id, page_id, page_name')
        .eq('fb_page_id', comment.fbPageId)
        .maybeSingle();

      if (!tokenRow || typeof tokenRow['owner_id'] !== 'string') {
        skippedCount += 1;
        continue;
      }

      const ownerId = tokenRow['owner_id'] as string;
      const pageId = sanitizeShortText(tokenRow['page_id'], 128);
      const pageName = sanitizeShortText(tokenRow['page_name'], 120) || 'Facebook Page';

      const { data: rulesData, error: rulesErr } = await admin
        .from('auto_comment_rules')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('is_active', true)
        .in('fb_page_id', [comment.fbPageId, '']);

      if (rulesErr || !rulesData || rulesData.length === 0) {
        skippedCount += 1;
        continue;
      }

      const rules = rulesData as AutoCommentRuleRow[];
      // Prefer Page-specific rules over global ("all pages") rules
      const sortedRules = [...rules].sort((a, b) => {
        const aSpecific = a.fb_page_id === comment.fbPageId ? 0 : 1;
        const bSpecific = b.fb_page_id === comment.fbPageId ? 0 : 1;
        if (aSpecific !== bSpecific) return aSpecific - bSpecific;
        const aPost = a.post_id ? 0 : 1;
        const bPost = b.post_id ? 0 : 1;
        return aPost - bPost;
      });

      const matchedRule = sortedRules.find((r) => ruleMatchesComment(r, comment));
      if (!matchedRule) {
        skippedCount += 1;
        continue;
      }

      const publicTemplate = matchedRule.public_reply_enabled
        ? pickRandomTemplate(matchedRule.public_reply_templates, 500)
        : '';
      const privateTemplate = matchedRule.private_reply_enabled
        ? pickRandomTemplate(matchedRule.private_reply_templates, 1000)
        : '';

      const publicReplyText = applyTemplateVariables(
        publicTemplate,
        comment.commenterName,
        pageName,
        500,
      );
      const privateReplyText = applyTemplateVariables(
        privateTemplate,
        comment.commenterName,
        pageName,
        1000,
      );

      if (!publicReplyText && !privateReplyText) {
        skippedCount += 1;
        continue;
      }

      const delaySec = Math.max(0, Math.min(300, Number(matchedRule.delay_seconds) || 0));
      const nextRunAt = new Date(Date.now() + delaySec * 1000).toISOString();
      const queueId = buildQueueId(comment.fbPageId, comment.commentId);

      const { data: insertedRows, error: insertErr } = await admin
        .from('comment_reply_queue')
        .upsert(
          {
            id: queueId,
            owner_id: ownerId,
            page_id: pageId,
            fb_page_id: comment.fbPageId,
            page_name: pageName,
            rule_id: matchedRule.id,
            rule_name: sanitizeShortText(matchedRule.name, 120),
            comment_id: comment.commentId.slice(0, 128),
            post_id: sanitizeShortText(comment.postId, 128),
            commenter_id: sanitizeShortText(comment.commenterId, 64),
            commenter_name: sanitizeShortText(comment.commenterName, 120) || 'អតិថិជន Facebook',
            comment_text: sanitizeShortText(comment.message, 500),
            public_reply_text: publicReplyText,
            private_reply_text: privateReplyText,
            public_enabled: Boolean(matchedRule.public_reply_enabled && publicReplyText),
            private_enabled: Boolean(matchedRule.private_reply_enabled && privateReplyText),
            public_sent: false,
            private_sent: false,
            status: 'pending',
            error_message: '',
            attempts: 0,
            max_attempts: 3,
            next_run_at: nextRunAt,
          },
          { onConflict: 'fb_page_id,comment_id', ignoreDuplicates: true },
        )
        .select('id');

      if (insertErr) {
        console.error('[autoComment] Failed to enqueue job:', insertErr.message);
        skippedCount += 1;
        continue;
      }

      if (Array.isArray(insertedRows) && insertedRows.length > 0) {
        enqueuedCount += 1;
      } else {
        skippedCount += 1;
      }
    } catch (err) {
      console.error(
        '[autoComment] Enqueue error:',
        err instanceof Error ? err.message : 'Unknown error',
      );
      skippedCount += 1;
    }
  }

  return { enqueuedCount, skippedCount };
}

async function incrementRuleTriggeredCount(
  admin: SupabaseClient,
  ruleId: string,
): Promise<void> {
  if (!ruleId || !SAFE_ID_REGEX.test(ruleId)) return;
  try {
    const { data } = await admin
      .from('auto_comment_rules')
      .select('triggered_count')
      .eq('id', ruleId)
      .maybeSingle();
    if (!data) return;
    const current = Number(data['triggered_count'] ?? 0);
    await admin
      .from('auto_comment_rules')
      .update({ triggered_count: current + 1 })
      .eq('id', ruleId);
  } catch {
    // Non-fatal counter update
  }
}

async function executeQueueJob(
  admin: SupabaseClient,
  job: QueueRow,
): Promise<'sent' | 'partial' | 'failed' | 'retried'> {
  const { data: tokenData, error: tokenErr } = await admin
    .from('page_tokens')
    .select('fb_page_id, owner_id, page_id, page_name, encrypted_token, token_iv, token_tag')
    .eq('fb_page_id', job.fb_page_id)
    .maybeSingle();

  if (tokenErr || !tokenData) {
    const errMsg = 'រកមិនឃើញ Page Access Token សម្រាប់ Page នេះទេ។ សូមចុច «Sync សិទ្ធិ» ម្ដងទៀត។';
    await admin
      .from('comment_reply_queue')
      .update({ status: 'failed', error_message: errMsg })
      .eq('id', job.id);
    return 'failed';
  }

  let pageAccessToken: string;
  try {
    const tRow = tokenData as PageTokenRow;
    pageAccessToken = decryptToken(tRow.encrypted_token, tRow.token_iv, tRow.token_tag);
  } catch {
    await admin
      .from('comment_reply_queue')
      .update({
        status: 'failed',
        error_message: 'មិនអាច decrypt Page Access Token បានទេ។ សូម Sync សិទ្ធិម្ដងទៀត។',
      })
      .eq('id', job.id);
    return 'failed';
  }

  let publicSent = Boolean(job.public_sent);
  let privateSent = Boolean(job.private_sent);
  const errors: string[] = [];

  if (job.public_enabled && !publicSent && job.public_reply_text.trim()) {
    const pubRes = await sendCommentPublicReply({
      commentId: job.comment_id,
      message: job.public_reply_text,
      pageAccessToken,
    });
    if (pubRes.ok) {
      publicSent = true;
    } else {
      errors.push(`Public: ${sanitizeErrorMessage(pubRes.error || 'Failed')}`);
    }
  }

  if (job.private_enabled && !privateSent && job.private_reply_text.trim()) {
    const privRes = await sendCommentPrivateReply({
      fbPageId: job.fb_page_id,
      commentId: job.comment_id,
      message: job.private_reply_text,
      pageAccessToken,
    });
    if (privRes.ok) {
      privateSent = true;
    } else {
      errors.push(`Inbox: ${sanitizeErrorMessage(privRes.error || 'Failed')}`);
    }
  }

  const allDone =
    (!job.public_enabled || publicSent) && (!job.private_enabled || privateSent);
  const anyDone =
    (job.public_enabled && publicSent) || (job.private_enabled && privateSent);

  if (allDone) {
    await admin
      .from('comment_reply_queue')
      .update({
        public_sent: publicSent,
        private_sent: privateSent,
        status: 'sent',
        error_message: '',
        sent_at: new Date().toISOString(),
      })
      .eq('id', job.id);
    await incrementRuleTriggeredCount(admin, job.rule_id);
    return 'sent';
  }

  const errMsg = sanitizeErrorMessage(errors.join(' | ') || 'Unknown Meta API error');
  const canRetry = job.attempts < job.max_attempts;

  if (canRetry) {
    const backoffSeconds = Math.min(300, 30 * Math.pow(2, Math.max(0, job.attempts - 1)));
    const nextRunAt = new Date(Date.now() + backoffSeconds * 1000).toISOString();
    await admin
      .from('comment_reply_queue')
      .update({
        public_sent: publicSent,
        private_sent: privateSent,
        status: 'pending',
        error_message: errMsg,
        next_run_at: nextRunAt,
      })
      .eq('id', job.id);
    return 'retried';
  }

  const finalStatus: 'partial' | 'failed' = anyDone ? 'partial' : 'failed';
  await admin
    .from('comment_reply_queue')
    .update({
      public_sent: publicSent,
      private_sent: privateSent,
      status: finalStatus,
      error_message: errMsg,
      sent_at: anyDone ? new Date().toISOString() : null,
    })
    .eq('id', job.id);
  if (anyDone) {
    await incrementRuleTriggeredCount(admin, job.rule_id);
  }
  return finalStatus;
}

export async function processDueCommentQueueJobs(options?: {
  ownerId?: string;
  limit?: number;
}): Promise<{
  processed: number;
  sent: number;
  partial: number;
  retried: number;
  failed: number;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { processed: 0, sent: 0, partial: 0, retried: 0, failed: 0 };
  }

  const limit = Math.max(1, Math.min(20, options?.limit ?? 8));
  const nowIso = new Date().toISOString();

  let query = admin
    .from('comment_reply_queue')
    .select('*')
    .eq('status', 'pending')
    .lte('next_run_at', nowIso)
    .order('next_run_at', { ascending: true })
    .limit(limit);

  if (options?.ownerId) {
    query = query.eq('owner_id', options.ownerId);
  }

  const { data: dueRows, error } = await query;
  if (error || !dueRows || dueRows.length === 0) {
    return { processed: 0, sent: 0, partial: 0, retried: 0, failed: 0 };
  }

  let processed = 0;
  let sent = 0;
  let partial = 0;
  let retried = 0;
  let failed = 0;

  for (let i = 0; i < dueRows.length; i += 1) {
    const candidate = dueRows[i] as QueueRow;

    // Atomic claim so concurrent webhook/cron/UI calls never double-send the same comment
    const { data: claimed, error: claimErr } = await admin
      .from('comment_reply_queue')
      .update({
        status: 'processing',
        attempts: candidate.attempts + 1,
      })
      .eq('id', candidate.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();

    if (claimErr || !claimed) continue;

    if (processed > 0) {
      await delay(QUEUE_PACING_MS);
    }

    const result = await executeQueueJob(admin, claimed as QueueRow);
    processed += 1;
    if (result === 'sent') sent += 1;
    else if (result === 'partial') partial += 1;
    else if (result === 'retried') retried += 1;
    else failed += 1;
  }

  return { processed, sent, partial, retried, failed };
}

export async function retryFailedQueueJob(
  ownerId: string,
  queueId: string,
): Promise<{ ok: boolean; status?: string; error?: string }> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, error: 'Supabase Admin មិនទាន់ត្រូវបានកំណត់នៅលើ Server ទេ។' };
  }
  if (!SAFE_ID_REGEX.test(queueId)) {
    return { ok: false, error: 'Queue ID មិនត្រឹមត្រូវទេ។' };
  }

  const { data: claimed, error: claimErr } = await admin
    .from('comment_reply_queue')
    .update({
      status: 'processing',
      attempts: 1,
      error_message: '',
      next_run_at: new Date().toISOString(),
    })
    .eq('id', queueId)
    .eq('owner_id', ownerId)
    .in('status', ['failed', 'partial', 'pending'])
    .select('*')
    .maybeSingle();

  if (claimErr || !claimed) {
    return { ok: false, error: 'រកមិនឃើញកំណត់ត្រា Queue នេះសម្រាប់ផ្ញើឡើងវិញទេ។' };
  }

  const result = await executeQueueJob(admin, claimed as QueueRow);
  return { ok: true, status: result };
}
