import type { AppUser } from '../contexts/AuthContext';
import { requireSupabase, supabase } from './supabase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export const MASTER_DEVELOPER_EMAIL = 'darahouthr@gmail.com';
export const FREE_TRIAL_DAYS = 15;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const FREE_TRIAL_MS = FREE_TRIAL_DAYS * DAY_MS;
const DEVELOPER_MAX_EXPIRES_MS = 4070908800000; // 2099-01-01 UTC

const USER_LICENSES_TABLE = 'user_licenses';
const APP_CONFIG_TABLE = 'app_config';
const DEVELOPER_CONFIG_ID = 'developer';

export type LicenseStatus = 'active' | 'disabled';
export type LicensePlan = 'trial' | 'paid' | 'developer';
export type PlanTier = 'trial' | 'starter' | 'pro' | 'business' | 'developer';
export type Unsubscribe = () => void;

export interface PlanPreset {
  id: PlanTier;
  label: string;
  shortLabel: string;
  maxPages: number;
  monthlyMessageLimit: number; // 0 = unlimited
  badgeClass: string;
}

export const PLAN_PRESETS: Record<PlanTier, PlanPreset> = {
  trial: {
    id: 'trial',
    label: 'សាកល្បង Free',
    shortLabel: 'Trial',
    maxPages: 3,
    monthlyMessageLimit: 500,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  starter: {
    id: 'starter',
    label: 'Starter',
    shortLabel: 'Starter',
    maxPages: 3,
    monthlyMessageLimit: 2000,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    shortLabel: 'Pro',
    maxPages: 10,
    monthlyMessageLimit: 10000,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  business: {
    id: 'business',
    label: 'Business',
    shortLabel: 'Business',
    maxPages: 30,
    monthlyMessageLimit: 50000,
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  developer: {
    id: 'developer',
    label: 'Master Developer',
    shortLabel: 'Unlimited',
    maxPages: 500,
    monthlyMessageLimit: 0,
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
};

export interface MonthlyUsage {
  ownerId: string;
  monthKey: string;
  commentRepliesSent: number;
  inboxRepliesSent: number;
  totalRepliesSent: number;
  updatedAt: string | null;
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export interface UserLicense {
  userId: string;
  email: string;
  displayName: string;
  photoURL: string;
  status: LicenseStatus;
  plan: LicensePlan;
  planTier: PlanTier;
  maxPages: number;
  monthlyMessageLimit: number;
  trialStartedAtMs: number;
  expiresAtMs: number;
  note: string;
  lastLoginAtMs: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DeveloperContactConfig {
  telegramUrl: string;
  telegramHandle: string;
  supportNote: string;
  updatedBy: string;
  updatedAt: unknown;
}

export interface LicenseEvaluation {
  allowed: boolean;
  reason: 'developer' | 'active' | 'trial' | 'expired' | 'disabled';
  remainingMs: number;
  remainingDays: number;
  expiresAtMs: number;
}

export function isMasterDeveloperEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase() === MASTER_DEVELOPER_EMAIL);
}

export function isMasterDeveloperUser(user: AppUser | null | undefined): boolean {
  if (!user) return false;
  return Boolean(user.emailVerified && isMasterDeveloperEmail(user.email));
}

function sanitizeSafeHttpsUrl(value: string | null | undefined, maxLen: number): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, maxLen);
}

function sanitizeShortText(value: string | null | undefined, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function normalizeTelegramInput(rawInput: string): {
  url: string;
  handle: string;
  error?: string;
} {
  const raw = rawInput.trim();
  if (!raw) {
    return { url: '', handle: '' };
  }

  let candidate = raw;
  if (candidate.startsWith('@')) {
    const username = candidate.slice(1).trim();
    if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) {
      return {
        url: '',
        handle: '',
        error: 'សូមបញ្ចូល Telegram username ឱ្យត្រឹមត្រូវ (ឧ. @username ឬ https://t.me/username)។',
      };
    }
    return {
      url: `https://t.me/${username}`,
      handle: `@${username}`,
    };
  }

  if (/^(t\.me|telegram\.me)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (/^http:\/\/(t\.me|telegram\.me)\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  } else if (!/^https:\/\//i.test(candidate) && /^[A-Za-z0-9_]{3,64}$/.test(candidate)) {
    return {
      url: `https://t.me/${candidate}`,
      handle: `@${candidate}`,
    };
  }

  if (!/^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_/+\-?=&.%]+$/.test(candidate)) {
    return {
      url: '',
      handle: '',
      error: 'តំណ Telegram ត្រូវតែចាប់ផ្ដើមដោយ https://t.me/ ឬ @username (ឧ. https://t.me/yourname)។',
    };
  }

  if (candidate.length > 300) {
    return {
      url: '',
      handle: '',
      error: 'តំណ Telegram វែងពេក (អតិបរមា 300 តួអក្សរ)។',
    };
  }

  const pathPart = candidate.replace(/^https:\/\/(t\.me|telegram\.me)\//i, '').split(/[?#/]/)[0] ?? '';
  const handle =
    pathPart && !pathPart.startsWith('+') && /^[A-Za-z0-9_]{3,64}$/.test(pathPart)
      ? `@${pathPart}`
      : '';

  return { url: candidate, handle };
}

function mapLicenseRow(d: Record<string, unknown>): UserLicense {
  const status: LicenseStatus = d['status'] === 'disabled' ? 'disabled' : 'active';
  const planRaw = d['plan'];
  const plan: LicensePlan =
    planRaw === 'developer' ? 'developer' : planRaw === 'paid' ? 'paid' : 'trial';

  const rawTier = d['plan_tier'];
  const fallbackTier: PlanTier =
    plan === 'developer' ? 'developer' : plan === 'paid' ? 'pro' : 'trial';
  const planTier: PlanTier =
    rawTier === 'starter' ||
    rawTier === 'pro' ||
    rawTier === 'business' ||
    rawTier === 'developer' ||
    rawTier === 'trial'
      ? rawTier
      : fallbackTier;

  const preset = PLAN_PRESETS[planTier];
  const rawMaxPages = Number(d['max_pages']);
  const maxPages =
    Number.isFinite(rawMaxPages) && rawMaxPages >= 1
      ? Math.min(500, Math.round(rawMaxPages))
      : preset.maxPages;

  const rawMonthlyLimit = d['monthly_message_limit'];
  const parsedLimit = Number(rawMonthlyLimit);
  const monthlyMessageLimit =
    rawMonthlyLimit !== undefined &&
    rawMonthlyLimit !== null &&
    Number.isFinite(parsedLimit) &&
    parsedLimit >= 0
      ? Math.min(10_000_000, Math.round(parsedLimit))
      : preset.monthlyMessageLimit;

  return {
    userId: String(d['user_id'] ?? d['userId'] ?? ''),
    email: String(d['email'] ?? '').toLowerCase(),
    displayName: String(d['display_name'] ?? d['displayName'] ?? ''),
    photoURL: String(d['photo_url'] ?? d['photoURL'] ?? ''),
    status,
    plan,
    planTier,
    maxPages,
    monthlyMessageLimit,
    trialStartedAtMs: Number(d['trial_started_at_ms'] ?? d['trialStartedAtMs'] ?? Date.now()),
    expiresAtMs: Number(d['expires_at_ms'] ?? d['expiresAtMs'] ?? Date.now()),
    note: String(d['note'] ?? ''),
    lastLoginAtMs: Number(d['last_login_at_ms'] ?? d['lastLoginAtMs'] ?? Date.now()),
    createdAt: d['created_at'] ?? null,
    updatedAt: d['updated_at'] ?? null,
  };
}

export function evaluateLicenseAccess(
  license: UserLicense | null,
  isMasterDev: boolean,
  nowMs: number = Date.now(),
): LicenseEvaluation {
  if (isMasterDev) {
    return {
      allowed: true,
      reason: 'developer',
      remainingMs: Number.MAX_SAFE_INTEGER,
      remainingDays: 9999,
      expiresAtMs: DEVELOPER_MAX_EXPIRES_MS,
    };
  }

  if (!license) {
    return {
      allowed: false,
      reason: 'expired',
      remainingMs: 0,
      remainingDays: 0,
      expiresAtMs: 0,
    };
  }

  if (license.status === 'disabled') {
    return {
      allowed: false,
      reason: 'disabled',
      remainingMs: Math.max(0, license.expiresAtMs - nowMs),
      remainingDays: Math.max(0, Math.ceil((license.expiresAtMs - nowMs) / DAY_MS)),
      expiresAtMs: license.expiresAtMs,
    };
  }

  const remainingMs = license.expiresAtMs - nowMs;
  if (remainingMs <= 0) {
    return {
      allowed: false,
      reason: 'expired',
      remainingMs: 0,
      remainingDays: 0,
      expiresAtMs: license.expiresAtMs,
    };
  }

  return {
    allowed: true,
    reason: license.plan === 'trial' ? 'trial' : 'active',
    remainingMs,
    remainingDays: Math.max(1, Math.ceil(remainingMs / DAY_MS)),
    expiresAtMs: license.expiresAtMs,
  };
}

export function formatLicenseDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatLicenseDateInputValue(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : Date.now();
  const d = new Date(safeMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

async function fetchServerNowMs(): Promise<number> {
  try {
    const res = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
    const headerDate = res.headers.get('date');
    if (headerDate) {
      const parsed = Date.parse(headerDate);
      if (Number.isFinite(parsed) && parsed > 1700000000000) {
        return parsed;
      }
    }
  } catch {
    // Fallback to client clock when offline/unreachable
  }
  return Date.now();
}

export async function ensureUserLicense(user: AppUser): Promise<UserLicense> {
  const sb = requireSupabase();
  const email = (user.email ?? '').trim().toLowerCase();
  if (!email) {
    throw new Error('គណនី Google នេះមិនមានអាសយដ្ឋាន Gmail ទេ។');
  }

  const isDev = isMasterDeveloperUser(user);
  const nowMs = Math.floor(await fetchServerNowMs());
  const safeName = sanitizeShortText(user.displayName, 120);
  const safePhoto = sanitizeSafeHttpsUrl(user.photoURL, 500);

  const { data: existing, error: selectErr } = await sb
    .from(USER_LICENSES_TABLE)
    .select('*')
    .eq('user_id', user.uid)
    .maybeSingle();

  if (selectErr) {
    handleFirestoreError(selectErr, OperationType.GET, `${USER_LICENSES_TABLE}/${user.uid}`);
  }

  if (!existing) {
    const expiresAtMs = isDev ? DEVELOPER_MAX_EXPIRES_MS : nowMs + FREE_TRIAL_MS;
    const insertPayload = {
      user_id: user.uid,
      email,
      display_name: safeName,
      photo_url: safePhoto,
      status: 'active' as LicenseStatus,
      plan: (isDev ? 'developer' : 'trial') as LicensePlan,
      trial_started_at_ms: nowMs,
      expires_at_ms: expiresAtMs,
      note: isDev ? 'Master Developer Account' : '',
      last_login_at_ms: nowMs,
    };
    const { data: inserted, error: insertErr } = await sb
      .from(USER_LICENSES_TABLE)
      .insert(insertPayload)
      .select('*')
      .single();

    if (insertErr) {
      handleFirestoreError(insertErr, OperationType.CREATE, `${USER_LICENSES_TABLE}/${user.uid}`);
    }
    return mapLicenseRow(inserted as Record<string, unknown>);
  }

  const { data: updated, error: updateErr } = await sb
    .from(USER_LICENSES_TABLE)
    .update({
      display_name: safeName,
      photo_url: safePhoto,
      last_login_at_ms: nowMs,
    })
    .eq('user_id', user.uid)
    .select('*')
    .maybeSingle();

  if (updateErr) {
    console.warn('Could not refresh last_login_at_ms on user_licenses:', updateErr.message);
    return mapLicenseRow(existing as Record<string, unknown>);
  }

  return mapLicenseRow((updated ?? existing) as Record<string, unknown>);
}

export function subscribeMyLicense(
  uid: string,
  onData: (license: UserLicense | null) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData(null);
    return () => {};
  }

  let active = true;
  const fetchMine = async () => {
    const { data, error } = await supabase!
      .from(USER_LICENSES_TABLE)
      .select('*')
      .eq('user_id', uid)
      .maybeSingle();
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.GET, `${USER_LICENSES_TABLE}/${uid}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    onData(data ? mapLicenseRow(data as Record<string, unknown>) : null);
  };

  void fetchMine();

  const channel = supabase
    .channel(`my_license_${uid}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: USER_LICENSES_TABLE,
        filter: `user_id=eq.${uid}`,
      },
      () => {
        void fetchMine();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void supabase!.removeChannel(channel);
  };
}

export function subscribeAllUserLicenses(
  onData: (licenses: UserLicense[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData([]);
    return () => {};
  }

  let active = true;
  const fetchAll = async () => {
    const { data, error } = await supabase!
      .from(USER_LICENSES_TABLE)
      .select('*')
      .limit(500);
    if (!active) return;
    if (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, USER_LICENSES_TABLE);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
      return;
    }
    const items = ((data || []) as Array<Record<string, unknown>>).map(mapLicenseRow);
    items.sort((a, b) => {
      if (a.plan === 'developer' && b.plan !== 'developer') return -1;
      if (b.plan === 'developer' && a.plan !== 'developer') return 1;
      return b.lastLoginAtMs - a.lastLoginAtMs;
    });
    onData(items);
  };

  void fetchAll();

  const channel = supabase
    .channel('all_user_licenses')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: USER_LICENSES_TABLE,
      },
      () => {
        void fetchAll();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void supabase!.removeChannel(channel);
  };
}

export async function updateUserLicenseByDeveloper(
  targetUserId: string,
  patch: {
    status?: LicenseStatus;
    plan?: LicensePlan;
    planTier?: PlanTier;
    maxPages?: number;
    monthlyMessageLimit?: number;
    expiresAtMs?: number;
    note?: string;
  },
): Promise<void> {
  const sb = requireSupabase();
  const updatePayload: Record<string, unknown> = {};
  if (patch.status !== undefined) updatePayload['status'] = patch.status;
  if (patch.plan !== undefined) updatePayload['plan'] = patch.plan;
  if (patch.planTier !== undefined) updatePayload['plan_tier'] = patch.planTier;
  if (patch.maxPages !== undefined) {
    updatePayload['max_pages'] = Math.max(1, Math.min(500, Math.round(patch.maxPages)));
  }
  if (patch.monthlyMessageLimit !== undefined) {
    updatePayload['monthly_message_limit'] = Math.max(
      0,
      Math.min(10_000_000, Math.round(patch.monthlyMessageLimit)),
    );
  }
  if (patch.expiresAtMs !== undefined) {
    updatePayload['expires_at_ms'] = Math.min(
      DEVELOPER_MAX_EXPIRES_MS,
      Math.max(1700000000000, Math.floor(patch.expiresAtMs)),
    );
  }
  if (patch.note !== undefined) updatePayload['note'] = sanitizeShortText(patch.note, 300);

  const { error } = await sb
    .from(USER_LICENSES_TABLE)
    .update(updatePayload)
    .eq('user_id', targetUserId);

  if (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${USER_LICENSES_TABLE}/${targetUserId}`);
  }
}

const USAGE_MONTHLY_TABLE = 'usage_monthly';

function mapUsageRow(row: Record<string, unknown>): MonthlyUsage {
  const commentRepliesSent = Math.max(0, Number(row['comment_replies_sent'] ?? 0));
  const inboxRepliesSent = Math.max(0, Number(row['inbox_replies_sent'] ?? 0));
  return {
    ownerId: String(row['owner_id'] ?? ''),
    monthKey: String(row['month_key'] ?? getCurrentMonthKey()),
    commentRepliesSent,
    inboxRepliesSent,
    totalRepliesSent:
      typeof row['total_replies_sent'] === 'number'
        ? Math.max(0, row['total_replies_sent'])
        : commentRepliesSent + inboxRepliesSent,
    updatedAt: row['updated_at'] ? String(row['updated_at']) : null,
  };
}

export function subscribeMyMonthlyUsage(
  uid: string,
  onData: (usage: MonthlyUsage | null) => void,
): Unsubscribe {
  if (!supabase) {
    onData(null);
    return () => {};
  }
  const client = supabase;
  const monthKey = getCurrentMonthKey();
  let active = true;

  const fetchMine = async () => {
    const { data, error } = await client
      .from(USAGE_MONTHLY_TABLE)
      .select('*')
      .eq('owner_id', uid)
      .eq('month_key', monthKey)
      .maybeSingle();
    if (!active || error) {
      if (active && error) onData(null);
      return;
    }
    onData(data ? mapUsageRow(data as Record<string, unknown>) : null);
  };

  void fetchMine();

  const channel = client
    .channel(`usage_monthly_me_${uid}_${monthKey}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: USAGE_MONTHLY_TABLE,
        filter: `owner_id=eq.${uid}`,
      },
      () => {
        void fetchMine();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export function subscribeAllMonthlyUsage(
  onData: (usageByOwner: Record<string, MonthlyUsage>) => void,
): Unsubscribe {
  if (!supabase) {
    onData({});
    return () => {};
  }
  const client = supabase;
  const monthKey = getCurrentMonthKey();
  let active = true;

  const fetchAll = async () => {
    const { data, error } = await client
      .from(USAGE_MONTHLY_TABLE)
      .select('*')
      .eq('month_key', monthKey)
      .limit(1000);
    if (!active || error) {
      if (active && error) onData({});
      return;
    }
    const map: Record<string, MonthlyUsage> = {};
    for (const raw of (data || []) as Array<Record<string, unknown>>) {
      const mapped = mapUsageRow(raw);
      if (mapped.ownerId) map[mapped.ownerId] = mapped;
    }
    onData(map);
  };

  void fetchAll();

  const channel = client
    .channel(`usage_monthly_all_${monthKey}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: USAGE_MONTHLY_TABLE,
      },
      () => {
        void fetchAll();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void client.removeChannel(channel);
  };
}

export function subscribeDeveloperConfig(
  onData: (config: DeveloperContactConfig | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!supabase) {
    onData(null);
    return () => {};
  }

  let active = true;
  const fetchConfig = async () => {
    const { data, error } = await supabase!
      .from(APP_CONFIG_TABLE)
      .select('*')
      .eq('id', DEVELOPER_CONFIG_ID)
      .maybeSingle();
    if (!active) return;
    if (error) {
      if (onError) {
        try {
          handleFirestoreError(error, OperationType.GET, `${APP_CONFIG_TABLE}/${DEVELOPER_CONFIG_ID}`);
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
      return;
    }
    if (!data) {
      onData(null);
      return;
    }
    const d = data as Record<string, unknown>;
    onData({
      telegramUrl: String(d['telegram_url'] ?? ''),
      telegramHandle: String(d['telegram_handle'] ?? ''),
      supportNote: String(d['support_note'] ?? ''),
      updatedBy: String(d['updated_by'] ?? ''),
      updatedAt: d['updated_at'] ?? null,
    });
  };

  void fetchConfig();

  const channel = supabase
    .channel('app_config_developer')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: APP_CONFIG_TABLE,
        filter: `id=eq.${DEVELOPER_CONFIG_ID}`,
      },
      () => {
        void fetchConfig();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void supabase!.removeChannel(channel);
  };
}

export async function saveDeveloperConfig(
  developerUid: string,
  input: { telegramInput: string; supportNote: string },
): Promise<DeveloperContactConfig> {
  const sb = requireSupabase();
  const normalized = normalizeTelegramInput(input.telegramInput);
  if (normalized.error) {
    throw new Error(normalized.error);
  }
  const supportNote = sanitizeShortText(input.supportNote, 300);

  const { error } = await sb.from(APP_CONFIG_TABLE).upsert(
    {
      id: DEVELOPER_CONFIG_ID,
      telegram_url: normalized.url,
      telegram_handle: normalized.handle,
      support_note: supportNote,
      updated_by: developerUid,
    },
    { onConflict: 'id' },
  );

  if (error) {
    handleFirestoreError(error, OperationType.WRITE, `${APP_CONFIG_TABLE}/${DEVELOPER_CONFIG_ID}`);
  }

  return {
    telegramUrl: normalized.url,
    telegramHandle: normalized.handle,
    supportNote,
    updatedBy: developerUid,
    updatedAt: new Date().toISOString(),
  };
}
