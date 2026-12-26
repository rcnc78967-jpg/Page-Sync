import type { SupabaseClient } from '@supabase/supabase-js';

const MASTER_DEVELOPER_EMAIL = 'darahouthr@gmail.com';
const DEFAULT_TRIAL_MONTHLY_LIMIT = 500;
const DEFAULT_PAID_MONTHLY_LIMIT = 10000;

export function getCurrentMonthKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: 'ok' | 'unlimited' | 'disabled' | 'expired' | 'quota_exceeded';
  message?: string;
  used: number;
  limit: number;
}

/**
 * Checks whether the user is allowed to send another automated reply
 * (Auto Comment or Auto Inbox) based on license validity and monthly quota.
 * Fails open gracefully only if the new schema columns haven't been migrated yet.
 */
export async function checkUserAutoReplyQuota(
  admin: SupabaseClient,
  ownerId: string,
): Promise<QuotaCheckResult> {
  if (!ownerId) {
    return { allowed: true, reason: 'ok', used: 0, limit: DEFAULT_TRIAL_MONTHLY_LIMIT };
  }

  try {
    const { data: lic, error: licErr } = await admin
      .from('user_licenses')
      .select('email, status, plan, plan_tier, expires_at_ms, monthly_message_limit')
      .eq('user_id', ownerId)
      .maybeSingle();

    if (licErr) {
      // Schema not migrated yet (e.g. missing plan_tier/monthly_message_limit) — allow send safely
      return { allowed: true, reason: 'ok', used: 0, limit: 0 };
    }
    if (!lic) {
      return { allowed: true, reason: 'ok', used: 0, limit: DEFAULT_TRIAL_MONTHLY_LIMIT };
    }

    const email = typeof lic['email'] === 'string' ? lic['email'].trim().toLowerCase() : '';
    const planTier = typeof lic['plan_tier'] === 'string' ? lic['plan_tier'] : '';
    const plan = typeof lic['plan'] === 'string' ? lic['plan'] : 'trial';

    if (email === MASTER_DEVELOPER_EMAIL || plan === 'developer' || planTier === 'developer') {
      return { allowed: true, reason: 'unlimited', used: 0, limit: 0 };
    }

    if (lic['status'] === 'disabled') {
      return {
        allowed: false,
        reason: 'disabled',
        message: 'គណនីនេះត្រូវបានបិទសិទ្ធិប្រើប្រាស់ដោយ Developer។',
        used: 0,
        limit: 0,
      };
    }

    const expiresAtMs = Number(lic['expires_at_ms'] ?? 0);
    if (Number.isFinite(expiresAtMs) && expiresAtMs > 0 && expiresAtMs <= Date.now()) {
      return {
        allowed: false,
        reason: 'expired',
        message: 'សុពលភាពគណនីបានផុតកំណត់ — សូមទាក់ទង Developer ដើម្បីបន្តសុពលភាព។',
        used: 0,
        limit: 0,
      };
    }

    const rawLimit = lic['monthly_message_limit'];
    const limit =
      typeof rawLimit === 'number' && Number.isFinite(rawLimit)
        ? Math.max(0, Math.floor(rawLimit))
        : plan === 'paid'
          ? DEFAULT_PAID_MONTHLY_LIMIT
          : DEFAULT_TRIAL_MONTHLY_LIMIT;

    if (limit === 0) {
      return { allowed: true, reason: 'unlimited', used: 0, limit: 0 };
    }

    const monthKey = getCurrentMonthKey();
    const { data: usage, error: usageErr } = await admin
      .from('usage_monthly')
      .select('comment_replies_sent, inbox_replies_sent')
      .eq('owner_id', ownerId)
      .eq('month_key', monthKey)
      .maybeSingle();

    if (usageErr) {
      return { allowed: true, reason: 'ok', used: 0, limit };
    }

    const used =
      Number(usage?.['comment_replies_sent'] ?? 0) +
      Number(usage?.['inbox_replies_sent'] ?? 0);

    if (used >= limit) {
      return {
        allowed: false,
        reason: 'quota_exceeded',
        message: `បានប្រើអស់កម្រិតសារស្វ័យប្រវត្តិប្រចាំខែ (${used.toLocaleString()}/${limit.toLocaleString()}) — សូមទាក់ទង Developer ដើម្បី Upgrade កញ្ចប់។`,
        used,
        limit,
      };
    }

    return { allowed: true, reason: 'ok', used, limit };
  } catch {
    return { allowed: true, reason: 'ok', used: 0, limit: 0 };
  }
}

/**
 * Atomically increments monthly auto-reply usage after a successful send.
 * Non-fatal if usage_monthly table/RPC is not yet created.
 */
export async function recordAutoReplyUsage(
  admin: SupabaseClient,
  ownerId: string,
  kind: 'comment' | 'inbox',
): Promise<void> {
  if (!ownerId) return;
  const monthKey = getCurrentMonthKey();
  try {
    const { error } = await admin.rpc('increment_monthly_usage', {
      p_owner_id: ownerId,
      p_month_key: monthKey,
      p_kind: kind,
    });
    if (!error) return;

    // Fallback if RPC isn't deployed yet
    const { data: existing } = await admin
      .from('usage_monthly')
      .select('comment_replies_sent, inbox_replies_sent')
      .eq('owner_id', ownerId)
      .eq('month_key', monthKey)
      .maybeSingle();

    const commentCount =
      Number(existing?.['comment_replies_sent'] ?? 0) + (kind === 'comment' ? 1 : 0);
    const inboxCount =
      Number(existing?.['inbox_replies_sent'] ?? 0) + (kind === 'inbox' ? 1 : 0);

    await admin.from('usage_monthly').upsert(
      {
        owner_id: ownerId,
        month_key: monthKey,
        comment_replies_sent: commentCount,
        inbox_replies_sent: inboxCount,
      },
      { onConflict: 'owner_id,month_key' },
    );
  } catch {
    // Non-fatal usage telemetry
  }
}
