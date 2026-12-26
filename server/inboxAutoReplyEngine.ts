import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  sendInteractionReply,
  type ReplyAttachmentInput,
} from './facebookGraph.ts';
import { decryptToken } from './autoCommentEngine.ts';
import type { WebhookInboxMessageEvent } from './realtimeHub.ts';
import { checkUserAutoReplyQuota, recordAutoReplyUsage } from './quotaService.ts';
import { getSupabaseAdmin } from './supabaseAdmin.ts';

const NUMERIC_ID_REGEX = /^[0-9]+$/;
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const STUCK_PROCESSING_MS = 2 * 60 * 1000;
const STEP_PACING_MAX_MS = 2000;
const JOB_PACING_MS = 800;

interface InboxAutoReplyRuleRow {
  id: string;
  owner_id: string;
  page_id: string;
  fb_page_id: string;
  page_name: string;
  name: string;
  match_mode: 'keywords' | 'exact' | 'all';
  keywords: string[] | null;
  chat_bot_id: string;
  chat_bot_title: string;
  reply_templates: string[] | null;
  cooldown_seconds: number;
  delay_seconds: number;
  is_active: boolean;
  triggered_count: number;
}

interface InboxQueueRow {
  id: string;
  owner_id: string;
  page_id: string;
  fb_page_id: string;
  page_name: string;
  rule_id: string;
  rule_name: string;
  message_id: string;
  sender_psid: string;
  incoming_text: string;
  chat_bot_id: string;
  reply_text: string;
  status: 'pending' | 'processing' | 'sent' | 'partial' | 'failed' | 'skipped';
  error_message: string;
  attempts: number;
  max_attempts: number;
  next_run_at: string;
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

interface ChatBotStepJson {
  id?: string;
  type?: string;
  delaySeconds?: number;
  text?: string;
  dataUrl?: string;
  url?: string;
  name?: string;
}

interface ChatBotRow {
  id: string;
  owner_id: string;
  title: string;
  text: string;
  image_data_url: string;
  image_url: string;
  audio_data_url: string;
  audio_url: string;
  audio_name: string;
  video_url: string;
  video_name: string;
  steps: ChatBotStepJson[] | null;
  is_active: boolean;
}

function sanitizeShortText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/access_token=[^&\s]+/gi, 'access_token=***')
    .replace(/EAA[A-Za-z0-9_-]{20,}/g, '***')
    .trim()
    .slice(0, 480);
}

function pickRandomTemplate(templates: string[] | null | undefined, maxLen: number): string {
  const valid = (Array.isArray(templates) ? templates : [])
    .map((t) => (typeof t === 'string' ? t.trim() : ''))
    .filter(Boolean);
  if (valid.length === 0) return '';
  return valid[crypto.randomInt(0, valid.length)].slice(0, maxLen);
}

function applyTemplateVariables(template: string, pageName: string, maxLen: number): string {
  if (!template) return '';
  const safePage = pageName.trim() || 'Page';
  return template
    .replace(/\{\{\s*page\s*\}\}/gi, safePage)
    .replace(/\{\{\s*name\s*\}\}/gi, 'បង')
    .trim()
    .slice(0, maxLen);
}

function buildQueueId(fbPageId: string, messageId: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${fbPageId}:${messageId}`, 'utf8')
    .digest('hex')
    .slice(0, 28);
  return `irq_${digest}`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ruleMatchesMessage(
  rule: InboxAutoReplyRuleRow,
  text: string,
): boolean {
  if (!rule.is_active) return false;
  const hasBot = Boolean(rule.chat_bot_id && rule.chat_bot_id.trim());
  const hasTemplates =
    Array.isArray(rule.reply_templates) && rule.reply_templates.some((t) => t && t.trim());
  if (!hasBot && !hasTemplates) return false;

  const normalized = text.trim().toLowerCase();
  if (rule.match_mode === 'all') {
    return true;
  }

  const keywords = (Array.isArray(rule.keywords) ? rule.keywords : [])
    .map((k) => (typeof k === 'string' ? k.trim().toLowerCase() : ''))
    .filter(Boolean);
  if (keywords.length === 0 || !normalized) return false;

  if (rule.match_mode === 'exact') {
    return keywords.some((kw) => normalized === kw);
  }
  return keywords.some((kw) => normalized.includes(kw));
}

function matchPriority(rule: InboxAutoReplyRuleRow, fbPageId: string): number {
  const pageScore = rule.fb_page_id === fbPageId ? 0 : 10;
  const modeScore = rule.match_mode === 'exact' ? 0 : rule.match_mode === 'keywords' ? 1 : 2;
  return pageScore + modeScore;
}

export async function enqueueInboxAutoReplyJobs(
  messages: WebhookInboxMessageEvent[],
): Promise<{ enqueuedCount: number; skippedCount: number; minDelaySeconds: number | null }> {
  const admin = getSupabaseAdmin();
  if (!admin || messages.length === 0) {
    return { enqueuedCount: 0, skippedCount: 0, minDelaySeconds: null };
  }

  let enqueuedCount = 0;
  let skippedCount = 0;
  let minDelaySeconds: number | null = null;

  for (const msg of messages) {
    if (!NUMERIC_ID_REGEX.test(msg.fbPageId) || !NUMERIC_ID_REGEX.test(msg.senderPsid) || !msg.messageId) {
      skippedCount += 1;
      continue;
    }

    try {
      const { data: tokenRow } = await admin
        .from('page_tokens')
        .select('owner_id, page_id, page_name')
        .eq('fb_page_id', msg.fbPageId)
        .maybeSingle();

      if (!tokenRow || typeof tokenRow['owner_id'] !== 'string') {
        skippedCount += 1;
        continue;
      }

      const ownerId = tokenRow['owner_id'] as string;
      const pageId = sanitizeShortText(tokenRow['page_id'], 128);
      const pageName = sanitizeShortText(tokenRow['page_name'], 120) || 'Facebook Page';

      const { data: rulesData, error: rulesErr } = await admin
        .from('inbox_auto_reply_rules')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('is_active', true)
        .in('fb_page_id', [msg.fbPageId, '']);

      if (rulesErr || !rulesData || rulesData.length === 0) {
        skippedCount += 1;
        continue;
      }

      const sortedRules = [...(rulesData as InboxAutoReplyRuleRow[])].sort(
        (a, b) => matchPriority(a, msg.fbPageId) - matchPriority(b, msg.fbPageId),
      );
      const matchedRule = sortedRules.find((r) => ruleMatchesMessage(r, msg.text));
      if (!matchedRule) {
        skippedCount += 1;
        continue;
      }

      // Per-customer cooldown check to prevent spamming the same user repeatedly
      const cooldownSec = Math.max(0, Math.min(86400, Number(matchedRule.cooldown_seconds) || 0));
      if (cooldownSec > 0) {
        const sinceIso = new Date(Date.now() - cooldownSec * 1000).toISOString();
        const { data: recentRow } = await admin
          .from('inbox_reply_queue')
          .select('id')
          .eq('fb_page_id', msg.fbPageId)
          .eq('sender_psid', msg.senderPsid)
          .eq('rule_id', matchedRule.id)
          .in('status', ['pending', 'processing', 'sent', 'partial'])
          .gte('created_at', sinceIso)
          .limit(1)
          .maybeSingle();
        if (recentRow) {
          skippedCount += 1;
          continue;
        }
      }

      const template = pickRandomTemplate(matchedRule.reply_templates, 2000);
      const replyText = applyTemplateVariables(template, pageName, 2000);
      const chatBotId = sanitizeShortText(matchedRule.chat_bot_id, 128);

      if (!chatBotId && !replyText) {
        skippedCount += 1;
        continue;
      }

      const delaySec = Math.max(0, Math.min(300, Number(matchedRule.delay_seconds) || 0));
      const nextRunAt = new Date(Date.now() + delaySec * 1000).toISOString();
      const queueId = buildQueueId(msg.fbPageId, msg.messageId);

      const { data: insertedRows, error: insertErr } = await admin
        .from('inbox_reply_queue')
        .upsert(
          {
            id: queueId,
            owner_id: ownerId,
            page_id: pageId,
            fb_page_id: msg.fbPageId,
            page_name: pageName,
            rule_id: matchedRule.id,
            rule_name: sanitizeShortText(matchedRule.name, 120),
            message_id: msg.messageId.slice(0, 200),
            sender_psid: msg.senderPsid.slice(0, 64),
            incoming_text: sanitizeShortText(msg.text, 500),
            chat_bot_id: chatBotId,
            reply_text: replyText,
            status: 'pending',
            error_message: '',
            attempts: 0,
            max_attempts: 3,
            next_run_at: nextRunAt,
          },
          { onConflict: 'fb_page_id,message_id', ignoreDuplicates: true },
        )
        .select('id');

      if (insertErr) {
        console.error('[inboxAutoReply] Failed to enqueue:', insertErr.message);
        skippedCount += 1;
        continue;
      }

      if (Array.isArray(insertedRows) && insertedRows.length > 0) {
        enqueuedCount += 1;
        minDelaySeconds =
          minDelaySeconds === null ? delaySec : Math.min(minDelaySeconds, delaySec);
      } else {
        skippedCount += 1;
      }
    } catch (err) {
      console.error(
        '[inboxAutoReply] Enqueue error:',
        err instanceof Error ? err.message : 'Unknown error',
      );
      skippedCount += 1;
    }
  }

  return { enqueuedCount, skippedCount, minDelaySeconds };
}

function buildStepsFromChatBot(bot: ChatBotRow): Array<{
  type: 'text' | 'image' | 'audio' | 'video';
  delaySeconds: number;
  text: string;
  dataUrl: string;
  url: string;
  name: string;
}> {
  const rawSteps = Array.isArray(bot.steps) ? bot.steps : [];
  const normalized: Array<{
    type: 'text' | 'image' | 'audio' | 'video';
    delaySeconds: number;
    text: string;
    dataUrl: string;
    url: string;
    name: string;
  }> = [];

  for (const s of rawSteps.slice(0, 12)) {
    const t = s?.type;
    if (t === 'text' && s.text?.trim()) {
      normalized.push({
        type: 'text',
        delaySeconds: Math.max(0, Math.min(5, Number(s.delaySeconds) || 0)),
        text: s.text.trim().slice(0, 2000),
        dataUrl: '',
        url: '',
        name: '',
      });
    } else if (t === 'image' || t === 'audio' || t === 'video') {
      const urlVal = (s.url || '').trim();
      const dataUrlVal = (s.dataUrl || '').trim();
      if (!urlVal && !dataUrlVal) continue;
      normalized.push({
        type: t,
        delaySeconds: Math.max(0, Math.min(5, Number(s.delaySeconds) || 0)),
        text: (s.text || '').trim().slice(0, 500),
        dataUrl: dataUrlVal.startsWith('data:') ? dataUrlVal : '',
        url: urlVal || (!dataUrlVal.startsWith('data:') ? dataUrlVal : ''),
        name: (s.name || '').trim().slice(0, 120),
      });
    }
  }

  if (normalized.length > 0) return normalized;

  // Fallback for legacy Chat Bot rows stored without `steps`
  if (bot.text?.trim()) {
    normalized.push({
      type: 'text',
      delaySeconds: 0,
      text: bot.text.trim().slice(0, 2000),
      dataUrl: '',
      url: '',
      name: '',
    });
  }
  const imgUrl = (bot.image_url || '').trim();
  const imgData = (bot.image_data_url || '').trim();
  if (imgUrl || imgData) {
    normalized.push({
      type: 'image',
      delaySeconds: 0,
      text: '',
      dataUrl: imgData.startsWith('data:') ? imgData : '',
      url: imgUrl || (!imgData.startsWith('data:') ? imgData : ''),
      name: 'image',
    });
  }
  const audUrl = (bot.audio_url || '').trim();
  const audData = (bot.audio_data_url || '').trim();
  if (audUrl || audData) {
    normalized.push({
      type: 'audio',
      delaySeconds: 0,
      text: '',
      dataUrl: audData.startsWith('data:') ? audData : '',
      url: audUrl || (!audData.startsWith('data:') ? audData : ''),
      name: bot.audio_name || 'voice',
    });
  }
  const vidUrl = (bot.video_url || '').trim();
  if (vidUrl) {
    normalized.push({
      type: 'video',
      delaySeconds: 0,
      text: '',
      dataUrl: '',
      url: vidUrl,
      name: bot.video_name || 'video',
    });
  }

  return normalized;
}

async function incrementRuleTriggeredCount(
  admin: SupabaseClient,
  ruleId: string,
): Promise<void> {
  if (!ruleId || !SAFE_ID_REGEX.test(ruleId)) return;
  try {
    const { data } = await admin
      .from('inbox_auto_reply_rules')
      .select('triggered_count')
      .eq('id', ruleId)
      .maybeSingle();
    if (!data) return;
    await admin
      .from('inbox_auto_reply_rules')
      .update({ triggered_count: Number(data['triggered_count'] ?? 0) + 1 })
      .eq('id', ruleId);
  } catch {
    // Non-fatal counter update
  }
}

async function executeInboxJob(
  admin: SupabaseClient,
  job: InboxQueueRow,
): Promise<'sent' | 'partial' | 'failed' | 'retried' | 'skipped'> {
  const quota = await checkUserAutoReplyQuota(admin, job.owner_id);
  if (!quota.allowed) {
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'skipped',
        error_message: sanitizeErrorMessage(
          quota.message || 'បានប្រើអស់កម្រិតសារស្វ័យប្រវត្តិប្រចាំខែហើយ។',
        ),
      })
      .eq('id', job.id);
    return 'skipped';
  }

  const { data: tokenData, error: tokenErr } = await admin
    .from('page_tokens')
    .select('fb_page_id, owner_id, page_id, page_name, encrypted_token, token_iv, token_tag')
    .eq('fb_page_id', job.fb_page_id)
    .maybeSingle();

  if (tokenErr || !tokenData) {
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'failed',
        error_message: 'រកមិនឃើញ Page Access Token ទេ។ សូម Sync សិទ្ធិ Page ក្នុង Auto Comment។',
      })
      .eq('id', job.id);
    return 'failed';
  }

  let pageAccessToken: string;
  let pageName = job.page_name || 'Facebook Page';
  try {
    const tRow = tokenData as PageTokenRow;
    pageAccessToken = decryptToken(tRow.encrypted_token, tRow.token_iv, tRow.token_tag);
    pageName = tRow.page_name || pageName;
  } catch {
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'failed',
        error_message: 'មិនអាច decrypt Page Access Token បានទេ។ សូម Sync សិទ្ធិម្ដងទៀត។',
      })
      .eq('id', job.id);
    return 'failed';
  }

  let sentAny = false;
  const errors: string[] = [];

  try {
    if (job.chat_bot_id) {
      const { data: botData } = await admin
        .from('chat_bots')
        .select('*')
        .eq('id', job.chat_bot_id)
        .eq('owner_id', job.owner_id)
        .maybeSingle();

      if (botData) {
        const steps = buildStepsFromChatBot(botData as ChatBotRow);
        for (let i = 0; i < steps.length; i += 1) {
          const step = steps[i];
          if (i > 0) {
            const waitMs = Math.min(STEP_PACING_MAX_MS, Math.max(400, step.delaySeconds * 1000));
            await delay(waitMs);
          }
          const attachments: ReplyAttachmentInput[] =
            step.type !== 'text' && (step.url || step.dataUrl)
              ? [
                  {
                    type: step.type,
                    url: step.url || undefined,
                    dataUrl: step.dataUrl || undefined,
                    name: step.name,
                  },
                ]
              : [];
          const stepMsg = applyTemplateVariables(step.text, pageName, 2000);
          try {
            const res = await sendInteractionReply({
              fbPageId: job.fb_page_id,
              pageName,
              pageAccessToken,
              interactionType: 'chat',
              externalId: job.message_id,
              recipientId: job.sender_psid,
              message: stepMsg,
              attachments,
            });
            if (res.sentParts.length > 0) sentAny = true;
            if (res.warnings && res.warnings.length > 0) {
              errors.push(...res.warnings);
            }
          } catch (err) {
            errors.push(
              sanitizeErrorMessage(err instanceof Error ? err.message : 'Step send failed'),
            );
          }
        }
      } else if (!job.reply_text.trim()) {
        errors.push('រកមិនឃើញ Chat Bot ដែលបានភ្ជាប់ជាមួយច្បាប់នេះទេ។');
      }
    }

    if (!sentAny && job.reply_text.trim()) {
      const res = await sendInteractionReply({
        fbPageId: job.fb_page_id,
        pageName,
        pageAccessToken,
        interactionType: 'chat',
        externalId: job.message_id,
        recipientId: job.sender_psid,
        message: job.reply_text.trim(),
      });
      if (res.sentParts.length > 0) sentAny = true;
    }
  } catch (err) {
    errors.push(sanitizeErrorMessage(err instanceof Error ? err.message : 'Send failed'));
  }

  if (sentAny && errors.length === 0) {
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'sent',
        error_message: '',
        sent_at: new Date().toISOString(),
      })
      .eq('id', job.id);
    await incrementRuleTriggeredCount(admin, job.rule_id);
    await recordAutoReplyUsage(admin, job.owner_id, 'inbox');
    return 'sent';
  }

  if (sentAny && errors.length > 0) {
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'partial',
        error_message: sanitizeErrorMessage(errors.join(' | ')),
        sent_at: new Date().toISOString(),
      })
      .eq('id', job.id);
    await incrementRuleTriggeredCount(admin, job.rule_id);
    await recordAutoReplyUsage(admin, job.owner_id, 'inbox');
    return 'partial';
  }

  const errMsg = sanitizeErrorMessage(errors.join(' | ') || 'Unknown Meta Send API error');
  if (job.attempts < job.max_attempts) {
    const backoffSeconds = Math.min(300, 30 * Math.pow(2, Math.max(0, job.attempts - 1)));
    await admin
      .from('inbox_reply_queue')
      .update({
        status: 'pending',
        error_message: errMsg,
        next_run_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
      })
      .eq('id', job.id);
    return 'retried';
  }

  await admin
    .from('inbox_reply_queue')
    .update({
      status: 'failed',
      error_message: errMsg,
    })
    .eq('id', job.id);
  return 'failed';
}

async function recoverStuckInboxJobs(
  admin: SupabaseClient,
  ownerId?: string,
): Promise<number> {
  const cutoffIso = new Date(Date.now() - STUCK_PROCESSING_MS).toISOString();
  try {
    let query = admin
      .from('inbox_reply_queue')
      .update({ status: 'pending' })
      .eq('status', 'processing')
      .lt('updated_at', cutoffIso);
    if (ownerId) query = query.eq('owner_id', ownerId);
    const { data } = await query.select('id');
    return Array.isArray(data) ? data.length : 0;
  } catch {
    return 0;
  }
}

export async function processDueInboxReplyQueueJobs(options?: {
  ownerId?: string;
  limit?: number;
  ignoreSchedule?: boolean;
}): Promise<{
  processed: number;
  sent: number;
  partial: number;
  retried: number;
  failed: number;
  lastError: string | null;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      processed: 0,
      sent: 0,
      partial: 0,
      retried: 0,
      failed: 0,
      lastError: 'មិនទាន់បានកំណត់ SUPABASE_SERVICE_ROLE_KEY នៅលើ Server ទេ។',
    };
  }

  await recoverStuckInboxJobs(admin, options?.ownerId);
  const limit = Math.max(1, Math.min(20, options?.limit ?? 8));
  const nowIso = new Date().toISOString();

  let query = admin
    .from('inbox_reply_queue')
    .select('*')
    .eq('status', 'pending')
    .order('next_run_at', { ascending: true })
    .limit(limit);

  if (!options?.ignoreSchedule) {
    query = query.lte('next_run_at', nowIso);
  }
  if (options?.ownerId) {
    query = query.eq('owner_id', options.ownerId);
  }

  const { data: dueRows, error } = await query;
  if (error || !dueRows || dueRows.length === 0) {
    return {
      processed: 0,
      sent: 0,
      partial: 0,
      retried: 0,
      failed: 0,
      lastError: error ? error.message : null,
    };
  }

  let processed = 0;
  let sent = 0;
  let partial = 0;
  let retried = 0;
  let failed = 0;
  let lastError: string | null = null;

  for (const row of dueRows as InboxQueueRow[]) {
    const { data: claimed } = await admin
      .from('inbox_reply_queue')
      .update({
        status: 'processing',
        attempts: row.attempts + 1,
      })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('*')
      .maybeSingle();
    if (!claimed) continue;

    if (processed > 0) await delay(JOB_PACING_MS);

    const outcome = await executeInboxJob(admin, claimed as InboxQueueRow);
    processed += 1;
    if (outcome === 'sent') sent += 1;
    else if (outcome === 'partial') partial += 1;
    else if (outcome === 'retried') retried += 1;
    else if (outcome === 'failed') failed += 1;

    if (outcome !== 'sent') {
      const { data: refreshed } = await admin
        .from('inbox_reply_queue')
        .select('error_message')
        .eq('id', row.id)
        .maybeSingle();
      const msg = typeof refreshed?.['error_message'] === 'string' ? refreshed['error_message'] : '';
      if (msg) lastError = msg;
    }
  }

  return { processed, sent, partial, retried, failed, lastError };
}

export async function retryInboxReplyJob(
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

  const { data: claimed } = await admin
    .from('inbox_reply_queue')
    .update({
      status: 'processing',
      attempts: 1,
      error_message: '',
      next_run_at: new Date().toISOString(),
    })
    .eq('id', queueId)
    .eq('owner_id', ownerId)
    .in('status', ['failed', 'partial', 'pending', 'processing'])
    .select('*')
    .maybeSingle();

  if (!claimed) {
    return { ok: false, error: 'រកមិនឃើញកំណត់ត្រា Queue នេះទេ។' };
  }

  const outcome = await executeInboxJob(admin, claimed as InboxQueueRow);
  return { ok: true, status: outcome };
}
