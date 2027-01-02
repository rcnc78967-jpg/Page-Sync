import crypto from 'node:crypto';
import { getSupabaseAdmin } from './supabaseAdmin.ts';

export type OrderPackageId = 'trial' | 'starter' | 'pro' | 'business' | 'agency';
export type OrderBillingCycle = '1m' | '3m' | '6m' | '12m';
export type OrderAddonId = 'extra_pages' | 'extra_messages' | 'setup_service';
export type OrderPlanTier = 'trial' | 'starter' | 'pro' | 'business' | 'developer';
export type OrderStatus = 'pending' | 'approved' | 'rejected';

export interface PackageOrderAddonItem {
  id: OrderAddonId;
  name: string;
  qty: number;
  unitPriceUsd: number;
  billing: 'monthly' | 'once';
  lineTotalUsd: number;
}

export interface PackageOrderRecord {
  id: string;
  orderCode: string;
  ownerId: string | null;
  customerName: string;
  customerEmail: string;
  customerContact: string;
  note: string;
  packageId: OrderPackageId | null;
  packageName: string;
  planTier: OrderPlanTier;
  billingCycle: OrderBillingCycle;
  paidMonths: number;
  bonusMonths: number;
  monthsGranted: number;
  discountPct: number;
  extraPages: number;
  extraMessages: number;
  addons: PackageOrderAddonItem[];
  subtotalUsd: number;
  discountUsd: number;
  totalUsd: number;
  status: OrderStatus;
  licenseApplied: boolean;
  reviewedBy: string;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const CATALOG_PACKAGES: Record<
  OrderPackageId,
  {
    name: string;
    tier: OrderPlanTier;
    monthlyPriceUsd: number;
    maxPages: number;
    monthlyMessageLimit: number; // 0 = unlimited
    isFree?: boolean;
  }
> = {
  trial: {
    name: 'សាកល្បងឥតគិតថ្លៃ',
    tier: 'trial',
    monthlyPriceUsd: 0,
    maxPages: 3,
    monthlyMessageLimit: 500,
    isFree: true,
  },
  starter: {
    name: 'កញ្ចប់ចាប់ផ្ដើម',
    tier: 'starter',
    monthlyPriceUsd: 10,
    maxPages: 3,
    monthlyMessageLimit: 2000,
  },
  pro: {
    name: 'កញ្ចប់រីកចម្រើន',
    tier: 'pro',
    monthlyPriceUsd: 15,
    maxPages: 10,
    monthlyMessageLimit: 10000,
  },
  business: {
    name: 'កញ្ចប់អាជីវកម្ម',
    tier: 'business',
    monthlyPriceUsd: 25,
    maxPages: 30,
    monthlyMessageLimit: 50000,
  },
  agency: {
    name: 'កញ្ចប់ឈានមុខ',
    tier: 'developer',
    monthlyPriceUsd: 45,
    maxPages: 50,
    monthlyMessageLimit: 0,
  },
};

const CATALOG_CYCLES: Record<
  OrderBillingCycle,
  { paidMonths: number; bonusMonths: number; discountPct: number }
> = {
  '1m': { paidMonths: 1, bonusMonths: 0, discountPct: 0 },
  '3m': { paidMonths: 3, bonusMonths: 1, discountPct: 0 },
  '6m': { paidMonths: 6, bonusMonths: 0, discountPct: 10 },
  '12m': { paidMonths: 12, bonusMonths: 3, discountPct: 0 },
};

const CATALOG_ADDONS: Record<
  OrderAddonId,
  { name: string; priceUsd: number; billing: 'monthly' | 'once'; maxQty: number }
> = {
  extra_pages: {
    name: 'បន្ថែម Facebook Pages (+5 Pages)',
    priceUsd: 5,
    billing: 'monthly',
    maxQty: 20,
  },
  extra_messages: {
    name: 'បន្ថែម Quota សារ (+10,000 សារ/ខែ)',
    priceUsd: 5,
    billing: 'monthly',
    maxQty: 20,
  },
  setup_service: {
    name: 'ជំនួយដំឡើង & កំណត់ Bot (១ ដង)',
    priceUsd: 15,
    billing: 'once',
    maxQty: 5,
  },
};

const ORDER_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const ORDER_RATE_LIMIT_MAX = 6;
const orderIpTimestamps = new Map<string, number[]>();

const DAY_MS = 24 * 60 * 60 * 1000;
const DEVELOPER_MAX_EXPIRES_MS = 4070908800000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ORDER_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

export function isPackageOrderRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const prev = orderIpTimestamps.get(ipKey) ?? [];
  const fresh = prev.filter((ts) => now - ts < ORDER_RATE_LIMIT_WINDOW_MS);
  if (fresh.length >= ORDER_RATE_LIMIT_MAX) {
    orderIpTimestamps.set(ipKey, fresh);
    return true;
  }
  fresh.push(now);
  orderIpTimestamps.set(ipKey, fresh);
  if (orderIpTimestamps.size > 2000) {
    for (const [k, list] of orderIpTimestamps.entries()) {
      if (list.every((ts) => now - ts >= ORDER_RATE_LIMIT_WINDOW_MS)) {
        orderIpTimestamps.delete(k);
      }
    }
  }
  return false;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

function isMissingOrdersTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('package_orders') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

function mapOrderRow(row: Record<string, unknown>): PackageOrderRecord {
  const rawAddons = Array.isArray(row['addons']) ? row['addons'] : [];
  const addons: PackageOrderAddonItem[] = rawAddons
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const id = String(obj['id'] || '') as OrderAddonId;
      if (!(id in CATALOG_ADDONS)) return null;
      const qty = Math.max(0, Math.min(20, Math.round(Number(obj['qty'] ?? 0))));
      if (qty <= 0) return null;
      return {
        id,
        name: cleanText(obj['name'] || CATALOG_ADDONS[id].name, 120),
        qty,
        unitPriceUsd: Number(obj['unitPriceUsd'] ?? CATALOG_ADDONS[id].priceUsd),
        billing: obj['billing'] === 'once' ? 'once' : 'monthly',
        lineTotalUsd: Number(obj['lineTotalUsd'] ?? 0),
      };
    })
    .filter((x): x is PackageOrderAddonItem => x !== null);

  const rawPkg = row['package_id'];
  const packageId: OrderPackageId | null =
    typeof rawPkg === 'string' && rawPkg in CATALOG_PACKAGES
      ? (rawPkg as OrderPackageId)
      : null;

  const rawCycle = String(row['billing_cycle'] || '1m');
  const billingCycle: OrderBillingCycle =
    rawCycle in CATALOG_CYCLES ? (rawCycle as OrderBillingCycle) : '1m';

  const rawTier = String(row['plan_tier'] || 'trial');
  const planTier: OrderPlanTier =
    rawTier === 'starter' ||
    rawTier === 'pro' ||
    rawTier === 'business' ||
    rawTier === 'developer'
      ? rawTier
      : 'trial';

  const rawStatus = String(row['status'] || 'pending');
  const status: OrderStatus =
    rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';

  return {
    id: String(row['id'] ?? ''),
    orderCode: String(row['order_code'] ?? ''),
    ownerId: typeof row['owner_id'] === 'string' ? row['owner_id'] : null,
    customerName: String(row['customer_name'] ?? ''),
    customerEmail: String(row['customer_email'] ?? ''),
    customerContact: String(row['customer_contact'] ?? ''),
    note: String(row['note'] ?? ''),
    packageId,
    packageName: String(row['package_name'] ?? ''),
    planTier,
    billingCycle,
    paidMonths: Number(row['paid_months'] ?? 1),
    bonusMonths: Number(row['bonus_months'] ?? 0),
    monthsGranted: Number(row['months_granted'] ?? 1),
    discountPct: Number(row['discount_pct'] ?? 0),
    extraPages: Number(row['extra_pages'] ?? 0),
    extraMessages: Number(row['extra_messages'] ?? 0),
    addons,
    subtotalUsd: Number(row['subtotal_usd'] ?? 0),
    discountUsd: Number(row['discount_usd'] ?? 0),
    totalUsd: Number(row['total_usd'] ?? 0),
    status,
    licenseApplied: Boolean(row['license_applied']),
    reviewedBy: String(row['reviewed_by'] ?? ''),
    reviewedAt: row['reviewed_at'] ? String(row['reviewed_at']) : null,
    createdAt: String(row['created_at'] ?? new Date().toISOString()),
    updatedAt: String(row['updated_at'] ?? new Date().toISOString()),
  };
}

export interface CreateOrderInput {
  ownerId: string | null;
  customerName: unknown;
  customerEmail: unknown;
  customerContact: unknown;
  note: unknown;
  packageId: unknown;
  billingCycle: unknown;
  addons: unknown;
}

export async function createPackageOrderRecord(
  input: CreateOrderInput,
): Promise<{
  ok: boolean;
  status: number;
  order?: PackageOrderRecord;
  error?: string;
  tableMissing?: boolean;
  requireAuth?: boolean;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'ប្រព័ន្ធទិន្នន័យមិនទាន់រួចរាល់។' };
  }

  const ownerId = cleanText(input.ownerId, 128);
  const customerName = cleanText(input.customerName, 120);
  const customerEmail = cleanText(input.customerEmail, 160).toLowerCase();
  const customerContact = cleanText(input.customerContact, 120);
  const note = cleanText(input.note, 500);

  if (!ownerId || !customerEmail || !EMAIL_RE.test(customerEmail)) {
    return {
      ok: false,
      status: 401,
      requireAuth: true,
      error: 'សូមភ្ជាប់គណនី Google ជាមុនសិន ទើបអាចដាក់ស្នើទិញកញ្ចប់បាន។',
    };
  }
  if (!customerName || customerName.length < 2) {
    return { ok: false, status: 400, error: 'សូមបញ្ចូលឈ្មោះទំនាក់ទំនងឱ្យបានត្រឹមត្រូវ។' };
  }
  if (!customerContact || customerContact.length < 3) {
    return { ok: false, status: 400, error: 'សូមបញ្ចូលលេខទូរស័ព្ទ ឬ Telegram Username ។' };
  }

  const rawPkgId = input.packageId;
  const packageId: OrderPackageId | null =
    typeof rawPkgId === 'string' && rawPkgId in CATALOG_PACKAGES
      ? (rawPkgId as OrderPackageId)
      : null;

  const rawCycle = typeof input.billingCycle === 'string' ? input.billingCycle : '1m';
  const billingCycle: OrderBillingCycle =
    rawCycle in CATALOG_CYCLES ? (rawCycle as OrderBillingCycle) : '1m';
  const cycleCfg = CATALOG_CYCLES[billingCycle];

  const addonCounts: Record<OrderAddonId, number> = {
    extra_pages: 0,
    extra_messages: 0,
    setup_service: 0,
  };
  if (input.addons && typeof input.addons === 'object') {
    const obj = input.addons as Record<string, unknown>;
    for (const id of Object.keys(CATALOG_ADDONS) as OrderAddonId[]) {
      const n = Math.round(Number(obj[id] ?? 0));
      if (Number.isFinite(n) && n > 0) {
        addonCounts[id] = Math.min(CATALOG_ADDONS[id].maxQty, n);
      }
    }
  }

  const addonItems: PackageOrderAddonItem[] = [];
  let monthlyAddonsTotal = 0;
  let onceAddonsTotal = 0;
  for (const id of Object.keys(CATALOG_ADDONS) as OrderAddonId[]) {
    const qty = addonCounts[id];
    if (qty <= 0) continue;
    const def = CATALOG_ADDONS[id];
    const lineTotal =
      def.billing === 'monthly'
        ? def.priceUsd * qty * cycleCfg.paidMonths
        : def.priceUsd * qty;
    if (def.billing === 'monthly') monthlyAddonsTotal += lineTotal;
    else onceAddonsTotal += lineTotal;
    addonItems.push({
      id,
      name: def.name,
      qty,
      unitPriceUsd: def.priceUsd,
      billing: def.billing,
      lineTotalUsd: Number(lineTotal.toFixed(2)),
    });
  }

  if (!packageId && addonItems.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'សូមជ្រើសរើសកញ្ចប់ ឬមុខងារបន្ថែមយ៉ាងតិច ១ ជាមុនសិន។',
    };
  }

  const pkgDef = packageId ? CATALOG_PACKAGES[packageId] : null;
  const pkgBase = pkgDef ? pkgDef.monthlyPriceUsd * cycleCfg.paidMonths : 0;
  const discountUsd =
    pkgDef && cycleCfg.discountPct > 0
      ? Number(((pkgBase * cycleCfg.discountPct) / 100).toFixed(2))
      : 0;
  const subtotalUsd = Number((pkgBase + monthlyAddonsTotal + onceAddonsTotal).toFixed(2));
  const totalUsd = Number(Math.max(0, subtotalUsd - discountUsd).toFixed(2));
  const monthsGranted = pkgDef
    ? pkgDef.isFree
      ? 0
      : cycleCfg.paidMonths + cycleCfg.bonusMonths
    : cycleCfg.paidMonths;

  const extraPages = addonCounts.extra_pages * 5;
  const extraMessages = addonCounts.extra_messages * 10000;

  const randHex = crypto.randomBytes(4).toString('hex').toUpperCase();
  const id = `ord_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const orderCode = `PP-${randHex}`;

  const { data, error } = await admin
    .from('package_orders')
    .insert({
      id,
      order_code: orderCode,
      owner_id: input.ownerId,
      customer_name: customerName,
      customer_email: customerEmail,
      customer_contact: customerContact,
      note,
      package_id: packageId,
      package_name: pkgDef ? pkgDef.name : 'Add-ons បន្ថែម',
      plan_tier: pkgDef ? pkgDef.tier : 'starter',
      billing_cycle: billingCycle,
      paid_months: cycleCfg.paidMonths,
      bonus_months: cycleCfg.bonusMonths,
      months_granted: monthsGranted,
      discount_pct: cycleCfg.discountPct,
      extra_pages: extraPages,
      extra_messages: extraMessages,
      addons: addonItems,
      subtotal_usd: subtotalUsd,
      discount_usd: discountUsd,
      total_usd: totalUsd,
      status: 'pending',
      license_applied: false,
      reviewed_by: '',
    })
    .select('*')
    .single();

  if (error) {
    if (isMissingOrdersTableError(error)) {
      return {
        ok: false,
        status: 503,
        tableMissing: true,
        error: 'តារាង package_orders មិនទាន់បានបង្កើតក្នុង Supabase ទេ — សូម Run supabase/schema.sql។',
      };
    }
    console.error('package_orders insert error:', error.code || 'unknown', error.message || '');
    return {
      ok: false,
      status: 500,
      error: `មិនអាចរក្សាទុកការបញ្ជាទិញបានទេ (${error.code || 'DB_ERROR'})។`,
    };
  }

  return { ok: true, status: 201, order: mapOrderRow(data as Record<string, unknown>) };
}

export async function listPackageOrdersAdmin(): Promise<{
  ok: boolean;
  orders: PackageOrderRecord[];
  tableMissing?: boolean;
  error?: string;
}> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, orders: [], error: 'Supabase Admin មិនទាន់កំណត់រួចរាល់។' };
  }
  const { data, error } = await admin
    .from('package_orders')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingOrdersTableError(error)) {
      return {
        ok: false,
        orders: [],
        tableMissing: true,
        error: 'មិនទាន់មានតារាង package_orders ក្នុង Supabase ទេ។',
      };
    }
    return { ok: false, orders: [], error: error.message };
  }

  return {
    ok: true,
    orders: ((data || []) as Array<Record<string, unknown>>).map(mapOrderRow),
  };
}

export async function reviewPackageOrderAdmin(
  orderId: string,
  action: 'approve' | 'reject' | 'pending',
  reviewerEmail: string,
): Promise<{
  ok: boolean;
  status: number;
  order?: PackageOrderRecord;
  licenseUpdated?: boolean;
  licenseMessage?: string;
  error?: string;
}> {
  if (!ORDER_ID_RE.test(orderId)) {
    return { ok: false, status: 400, error: 'លេខសម្គាល់ការបញ្ជាទិញមិនត្រឹមត្រូវ។' };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'Supabase Admin មិនទាន់កំណត់រួចរាល់។' };
  }

  const { data: existingData, error: findErr } = await admin
    .from('package_orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (findErr) return { ok: false, status: 500, error: findErr.message };
  if (!existingData) return { ok: false, status: 404, error: 'រកមិនឃើញការបញ្ជាទិញនេះទេ។' };

  const existing = mapOrderRow(existingData as Record<string, unknown>);
  let licenseUpdated = false;
  let licenseMessage = '';
  let nextLicenseApplied = existing.licenseApplied;

  if (action === 'approve' && !existing.licenseApplied && existing.customerEmail) {
    const { data: licRow } = await admin
      .from('user_licenses')
      .select('*')
      .eq('email', existing.customerEmail.toLowerCase())
      .maybeSingle();

    if (licRow) {
      const lic = licRow as Record<string, unknown>;
      const pkgDef = existing.packageId ? CATALOG_PACKAGES[existing.packageId] : null;
      const nowMs = Date.now();
      const currentExpires = Number(lic['expires_at_ms'] ?? nowMs);
      const baseMs = Math.max(nowMs, Number.isFinite(currentExpires) ? currentExpires : nowMs);

      const addDays =
        pkgDef?.isFree ? 7 : Math.max(30, Math.round(existing.monthsGranted * 30));
      const nextExpiresMs = Math.min(DEVELOPER_MAX_EXPIRES_MS, baseMs + addDays * DAY_MS);

      const currentMaxPages = Math.max(1, Number(lic['max_pages'] ?? 3));
      const currentMsgLimit = Math.max(0, Number(lic['monthly_message_limit'] ?? 500));

      const targetMaxPages = pkgDef
        ? Math.min(500, pkgDef.maxPages + existing.extraPages)
        : Math.min(500, currentMaxPages + existing.extraPages);

      const targetMsgLimit = pkgDef
        ? pkgDef.monthlyMessageLimit === 0
          ? 0
          : Math.min(10_000_000, pkgDef.monthlyMessageLimit + existing.extraMessages)
        : currentMsgLimit === 0
          ? 0
          : Math.min(10_000_000, currentMsgLimit + existing.extraMessages);

      const targetPlanTier: OrderPlanTier = pkgDef
        ? pkgDef.tier === 'developer'
          ? 'business'
          : pkgDef.tier
        : ((String(lic['plan_tier'] || 'starter') as OrderPlanTier));

      const { error: licUpdErr } = await admin
        .from('user_licenses')
        .update({
          status: 'active',
          plan: pkgDef?.isFree ? 'trial' : 'paid',
          plan_tier: targetPlanTier,
          max_pages: targetMaxPages,
          monthly_message_limit: targetMsgLimit,
          expires_at_ms: nextExpiresMs,
          note: `Order ${existing.orderCode} (${existing.packageName})`,
        })
        .eq('user_id', String(lic['user_id']));

      if (!licUpdErr) {
        licenseUpdated = true;
        nextLicenseApplied = true;
        licenseMessage = `បានបើកកញ្ចប់ និងបន្តសុពលភាព ${addDays} ថ្ងៃ ឱ្យ ${existing.customerEmail} ដោយស្វ័យប្រវត្តិ។`;
      }
    } else {
      licenseMessage = `បានអនុម័តការបញ្ជាទិញ។ មិនទាន់ឃើញគណនី Gmail (${existing.customerEmail}) ធ្លាប់ចូលប្រើទេ — សូមបើកជូនពេលអតិថិជនចូលលើកដំបូង។`;
    }
  }

  const nextStatus: OrderStatus =
    action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending';

  const { data: updated, error: updErr } = await admin
    .from('package_orders')
    .update({
      status: nextStatus,
      license_applied: nextLicenseApplied,
      reviewed_by: reviewerEmail,
      reviewed_at: action === 'pending' ? null : new Date().toISOString(),
    })
    .eq('id', orderId)
    .select('*')
    .single();

  if (updErr) return { ok: false, status: 500, error: updErr.message };

  return {
    ok: true,
    status: 200,
    order: mapOrderRow(updated as Record<string, unknown>),
    licenseUpdated,
    licenseMessage,
  };
}

export async function deletePackageOrderAdmin(
  orderId: string,
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (!ORDER_ID_RE.test(orderId)) {
    return { ok: false, status: 400, error: 'លេខសម្គាល់ការបញ្ជាទិញមិនត្រឹមត្រូវ។' };
  }
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 503, error: 'Supabase Admin មិនទាន់កំណត់រួចរាល់។' };
  }
  const { error } = await admin.from('package_orders').delete().eq('id', orderId);
  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, status: 200 };
}
