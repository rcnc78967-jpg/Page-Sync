import { supabase } from './supabase';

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

export interface PackageOrder {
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

const VALID_PACKAGES: Record<OrderPackageId, { maxPages: number; monthlyMessageLimit: number; tier: OrderPlanTier; isFree?: boolean }> = {
  trial: { maxPages: 3, monthlyMessageLimit: 500, tier: 'trial', isFree: true },
  starter: { maxPages: 3, monthlyMessageLimit: 2000, tier: 'starter' },
  pro: { maxPages: 10, monthlyMessageLimit: 10000, tier: 'pro' },
  business: { maxPages: 30, monthlyMessageLimit: 50000, tier: 'business' },
  agency: { maxPages: 50, monthlyMessageLimit: 0, tier: 'business' },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const DEVELOPER_MAX_EXPIRES_MS = 4070908800000;

function isMissingOrdersTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('package_orders') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function mapOrderRowClient(row: Record<string, unknown>): PackageOrder {
  const rawAddons = Array.isArray(row['addons']) ? row['addons'] : [];
  const addons: PackageOrderAddonItem[] = rawAddons
    .map((entry) => {
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const id = String(obj['id'] || '') as OrderAddonId;
      if (id !== 'extra_pages' && id !== 'extra_messages' && id !== 'setup_service') return null;
      const qty = Math.max(0, Math.min(20, Math.round(Number(obj['qty'] ?? 0))));
      if (qty <= 0) return null;
      return {
        id,
        name: String(obj['name'] ?? ''),
        qty,
        unitPriceUsd: Number(obj['unitPriceUsd'] ?? 0),
        billing: obj['billing'] === 'once' ? 'once' : 'monthly',
        lineTotalUsd: Number(obj['lineTotalUsd'] ?? 0),
      };
    })
    .filter((x): x is PackageOrderAddonItem => x !== null);

  const rawPkg = row['package_id'];
  const packageId: OrderPackageId | null =
    typeof rawPkg === 'string' && rawPkg in VALID_PACKAGES
      ? (rawPkg as OrderPackageId)
      : null;

  const rawCycle = String(row['billing_cycle'] || '1m');
  const billingCycle: OrderBillingCycle =
    rawCycle === '3m' || rawCycle === '6m' || rawCycle === '12m' ? rawCycle : '1m';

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

async function getBearerHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

export const RETURN_TO_PRICING_STORAGE_KEY = 'pagepulse_return_to_pricing_v1';

export async function submitPackageOrder(payload: {
  customerName: string;
  customerEmail: string;
  customerContact: string;
  note: string;
  packageId: OrderPackageId | null;
  billingCycle: OrderBillingCycle;
  addons: Record<OrderAddonId, number>;
}): Promise<{
  ok: boolean;
  order?: PackageOrder;
  error?: string;
  tableMissing?: boolean;
  requireAuth?: boolean;
}> {
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/orders', {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      order?: PackageOrder;
      error?: string;
      tableMissing?: boolean;
      requireAuth?: boolean;
    };
    if (!res.ok || !data.order) {
      return {
        ok: false,
        error: data.error || `មិនអាចផ្ញើការបញ្ជាទិញបានទេ (HTTP ${res.status})។`,
        tableMissing: Boolean(data.tableMissing),
        requireAuth: Boolean(data.requireAuth) || res.status === 401,
      };
    }
    return { ok: true, order: data.order };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
}

async function fetchOrdersDirectViaRls(): Promise<{
  ok: boolean;
  orders: PackageOrder[];
  tableMissing?: boolean;
  error?: string;
}> {
  if (!supabase) {
    return { ok: false, orders: [], error: 'Supabase មិនទាន់កំណត់រួចរាល់។' };
  }
  const { data, error } = await supabase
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
    orders: ((data || []) as Array<Record<string, unknown>>).map(mapOrderRowClient),
  };
}

export async function fetchAdminPackageOrders(): Promise<{
  ok: boolean;
  orders: PackageOrder[];
  tableMissing?: boolean;
  error?: string;
}> {
  // Primary path: direct RLS query for signed-in Master Developer (matches user_licenses behavior)
  // Fallback path: server admin API (in case session token needs server verification)
  const rlsResult = await fetchOrdersDirectViaRls();
  if (rlsResult.ok || rlsResult.tableMissing) {
    return rlsResult;
  }

  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/admin/orders', {
      method: 'GET',
      headers: { ...authHeaders },
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      orders?: PackageOrder[];
      tableMissing?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        orders: [],
        tableMissing: Boolean(data.tableMissing),
        error: data.error || rlsResult.error || 'មិនអាចទាញបញ្ជីការបញ្ជាទិញបានទេ។',
      };
    }
    return { ok: true, orders: Array.isArray(data.orders) ? data.orders : [] };
  } catch {
    return { ok: false, orders: [], error: rlsResult.error || 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
}

async function reviewOrderDirectViaRls(
  orderId: string,
  action: 'approve' | 'reject' | 'pending',
): Promise<{
  ok: boolean;
  order?: PackageOrder;
  licenseUpdated?: boolean;
  licenseMessage?: string;
  error?: string;
}> {
  if (!supabase) return { ok: false, error: 'Supabase មិនទាន់កំណត់រួចរាល់។' };
  const { data: sessionData } = await supabase.auth.getSession();
  const reviewerEmail = (sessionData.session?.user?.email || '').toLowerCase();

  const { data: existingData, error: findErr } = await supabase
    .from('package_orders')
    .select('*')
    .eq('id', orderId)
    .maybeSingle();

  if (findErr) return { ok: false, error: findErr.message };
  if (!existingData) return { ok: false, error: 'រកមិនឃើញការបញ្ជាទិញនេះទេ។' };

  const existing = mapOrderRowClient(existingData as Record<string, unknown>);
  let licenseUpdated = false;
  let licenseMessage = '';
  let nextLicenseApplied = existing.licenseApplied;

  if (action === 'approve' && !existing.licenseApplied && existing.customerEmail) {
    const { data: licRow } = await supabase
      .from('user_licenses')
      .select('*')
      .eq('email', existing.customerEmail.toLowerCase())
      .maybeSingle();

    if (licRow) {
      const lic = licRow as Record<string, unknown>;
      const pkgDef = existing.packageId ? VALID_PACKAGES[existing.packageId] : null;
      const nowMs = Date.now();
      const currentExpires = Number(lic['expires_at_ms'] ?? nowMs);
      const baseMs = Math.max(nowMs, Number.isFinite(currentExpires) ? currentExpires : nowMs);
      const addDays = pkgDef?.isFree ? 7 : Math.max(30, Math.round(existing.monthsGranted * 30));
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
        ? pkgDef.tier
        : (String(lic['plan_tier'] || 'starter') as OrderPlanTier);

      const { error: licUpdErr } = await supabase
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

  const { data: updated, error: updErr } = await supabase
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

  if (updErr || !updated) {
    return { ok: false, error: updErr?.message || 'មិនអាចកែប្រែស្ថានភាពបានទេ។' };
  }

  return {
    ok: true,
    order: mapOrderRowClient(updated as Record<string, unknown>),
    licenseUpdated,
    licenseMessage,
  };
}

export async function reviewAdminPackageOrder(
  orderId: string,
  action: 'approve' | 'reject' | 'pending',
): Promise<{
  ok: boolean;
  order?: PackageOrder;
  licenseUpdated?: boolean;
  licenseMessage?: string;
  error?: string;
}> {
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({ action }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      order?: PackageOrder;
      licenseUpdated?: boolean;
      licenseMessage?: string;
      error?: string;
    };
    if (res.ok && data.order) {
      return {
        ok: true,
        order: data.order,
        licenseUpdated: Boolean(data.licenseUpdated),
        licenseMessage: data.licenseMessage,
      };
    }
  } catch {
    // Fall back to direct RLS update below
  }

  return reviewOrderDirectViaRls(orderId, action);
}

export async function deleteAdminPackageOrder(
  orderId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE',
      headers: { ...authHeaders },
    });
    if (res.ok) {
      return { ok: true };
    }
  } catch {
    // Fall back to direct RLS delete below
  }

  if (!supabase) return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  const { error } = await supabase.from('package_orders').delete().eq('id', orderId);
  if (error) return { ok: false, error: error.message || 'មិនអាចលុបការបញ្ជាទិញបានទេ។' };
  return { ok: true };
}

export function subscribePackageOrdersRealtime(onChange: () => void): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel = client
    .channel('dev_package_orders')
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'package_orders',
      },
      () => {
        onChange();
      },
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}
