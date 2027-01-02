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
}> {
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/orders', {
      method: 'POST',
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
    };
    if (!res.ok || !data.order) {
      return {
        ok: false,
        error: data.error || 'មិនអាចផ្ញើការបញ្ជាទិញបានទេ។',
        tableMissing: Boolean(data.tableMissing),
      };
    }
    return { ok: true, order: data.order };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
}

export async function fetchAdminPackageOrders(): Promise<{
  ok: boolean;
  orders: PackageOrder[];
  tableMissing?: boolean;
  error?: string;
}> {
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
        error: data.error || 'មិនអាចទាញបញ្ជីការបញ្ជាទិញបានទេ។',
      };
    }
    return { ok: true, orders: Array.isArray(data.orders) ? data.orders : [] };
  } catch {
    return { ok: false, orders: [], error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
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
    if (!res.ok || !data.order) {
      return { ok: false, error: data.error || 'មិនអាចកែប្រែស្ថានភាពបានទេ។' };
    }
    return {
      ok: true,
      order: data.order,
      licenseUpdated: Boolean(data.licenseUpdated),
      licenseMessage: data.licenseMessage,
    };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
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
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      return { ok: false, error: data.error || 'មិនអាចលុបការបញ្ជាទិញបានទេ។' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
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
