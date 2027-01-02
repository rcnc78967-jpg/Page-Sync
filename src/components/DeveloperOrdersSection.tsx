import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  deleteAdminPackageOrder,
  fetchAdminPackageOrders,
  reviewAdminPackageOrder,
  subscribePackageOrdersRealtime,
  type OrderStatus,
  type PackageOrder,
} from '../lib/ordersService';

interface DeveloperOrdersSectionProps {
  onToast: (kind: 'ok' | 'err', text: string) => void;
  onPendingCountChange?: (count: number) => void;
  onLicenseUpdated?: () => void;
}

type OrderFilter = 'all' | OrderStatus;

const USD_TO_KHR = 4100;

const PACKAGE_ORDERS_SQL = `create table if not exists public.package_orders (
  id text primary key check (id ~ '^[a-zA-Z0-9_-]{4,64}$'),
  order_code text unique not null check (order_code ~ '^PP-[A-Z0-9]{6,12}$'),
  owner_id uuid references auth.users(id) on delete set null,
  customer_name text not null check (char_length(customer_name) between 1 and 120),
  customer_email text not null default '' check (char_length(customer_email) <= 160),
  customer_contact text not null check (char_length(customer_contact) between 1 and 120),
  note text not null default '' check (char_length(note) <= 500),
  package_id text check (package_id is null or package_id in ('trial', 'starter', 'pro', 'business', 'agency')),
  package_name text not null default '' check (char_length(package_name) <= 80),
  plan_tier text not null default 'trial' check (plan_tier in ('trial', 'starter', 'pro', 'business', 'developer')),
  billing_cycle text not null check (billing_cycle in ('1m', '3m', '6m', '12m')),
  paid_months integer not null default 1 check (paid_months between 1 and 12),
  bonus_months integer not null default 0 check (bonus_months between 0 and 6),
  months_granted integer not null default 1 check (months_granted between 0 and 24),
  discount_pct integer not null default 0 check (discount_pct between 0 and 50),
  extra_pages integer not null default 0 check (extra_pages between 0 and 200),
  extra_messages integer not null default 0 check (extra_messages between 0 and 500000),
  addons jsonb not null default '[]'::jsonb check (jsonb_typeof(addons) = 'array' and jsonb_array_length(addons) <= 20),
  subtotal_usd numeric(10, 2) not null default 0 check (subtotal_usd >= 0 and subtotal_usd <= 100000),
  discount_usd numeric(10, 2) not null default 0 check (discount_usd >= 0 and discount_usd <= 100000),
  total_usd numeric(10, 2) not null default 0 check (total_usd >= 0 and total_usd <= 100000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  license_applied boolean not null default false,
  reviewed_by text not null default '' check (char_length(reviewed_by) <= 160),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_package_orders_status_created on public.package_orders(status, created_at desc);
create index if not exists idx_package_orders_email on public.package_orders(lower(customer_email)) where customer_email <> '';
drop trigger if exists trg_package_orders_updated_at on public.package_orders;
create trigger trg_package_orders_updated_at before update on public.package_orders for each row execute function public.set_updated_at();
alter table public.package_orders enable row level security;
drop policy if exists "package_orders_select_dev" on public.package_orders;
create policy "package_orders_select_dev" on public.package_orders for select using (public.is_master_developer());
drop policy if exists "package_orders_update_dev" on public.package_orders;
create policy "package_orders_update_dev" on public.package_orders for update using (public.is_master_developer()) with check (public.is_master_developer());
drop policy if exists "package_orders_delete_dev" on public.package_orders;
create policy "package_orders_delete_dev" on public.package_orders for delete using (public.is_master_developer());
revoke all on table public.package_orders from anon;
revoke insert on table public.package_orders from authenticated;
grant select, update, delete on table public.package_orders to authenticated;
grant select, insert, update, delete on table public.package_orders to service_role;
do $$ begin execute 'alter publication supabase_realtime add table public.package_orders'; exception when duplicate_object then null; when undefined_object then null; end $$;`;

function formatUsd(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function formatKhr(usd: number): string {
  const khr = Math.round((usd * USD_TO_KHR) / 100) * 100;
  return `${khr.toLocaleString()} ៛`;
}

function formatOrderDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('km-KH', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getTelegramContactUrl(rawContact: string): string | null {
  const trimmed = rawContact.trim();
  if (!trimmed) return null;
  if (/^https?:\/\/(t\.me|telegram\.me)\/[a-zA-Z0-9_]{3,64}$/i.test(trimmed)) {
    return trimmed;
  }
  const atMatch = trimmed.match(/^@([a-zA-Z0-9_]{3,64})$/);
  if (atMatch?.[1]) {
    return `https://t.me/${atMatch[1]}`;
  }
  return null;
}

export function DeveloperOrdersSection({
  onToast,
  onPendingCountChange,
  onLicenseUpdated,
}: DeveloperOrdersSectionProps) {
  const [orders, setOrders] = useState<PackageOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrderFilter>('all');
  const [query, setQuery] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadOrders = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (opts?.silent) setRefreshing(true);
      else setLoading(true);
      try {
        const res = await fetchAdminPackageOrders();
        if (!res.ok) {
          setTableMissing(Boolean(res.tableMissing));
          setLoadError(res.error || 'មិនអាចទាញបញ្ជីការបញ្ជាទិញបានទេ។');
          if (res.tableMissing) setOrders([]);
          return;
        }
        setTableMissing(false);
        setLoadError(null);
        setOrders(res.orders);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadOrders();
    const unsub = subscribePackageOrdersRealtime(() => {
      void loadOrders({ silent: true });
    });
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadOrders({ silent: true });
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOrders({ silent: true });
      }
    }, 15_000);
    return () => {
      unsub();
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [loadOrders]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    let approvedRevenueUsd = 0;
    for (const o of orders) {
      if (o.status === 'pending') pending += 1;
      else if (o.status === 'approved') {
        approved += 1;
        approvedRevenueUsd += o.totalUsd;
      } else rejected += 1;
    }
    return { total: orders.length, pending, approved, rejected, approvedRevenueUsd };
  }, [orders]);

  useEffect(() => {
    onPendingCountChange?.(counts.pending);
  }, [counts.pending, onPendingCountChange]);

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter !== 'all' && o.status !== filter) return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.customerContact.toLowerCase().includes(q) ||
        o.packageName.toLowerCase().includes(q)
      );
    });
  }, [orders, filter, query]);

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(PACKAGE_ORDERS_SQL);
      setCopiedSql(true);
      onToast('ok', 'បានចម្លង SQL សម្រាប់ package_orders — សូម Paste & Run ក្នុង Supabase SQL Editor។');
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      onToast('err', 'មិនអាចចម្លង SQL បានទេ។');
    }
  };

  const handleReview = async (order: PackageOrder, action: 'approve' | 'reject' | 'pending') => {
    setBusyOrderId(order.id);
    setConfirmDeleteId(null);
    try {
      const res = await reviewAdminPackageOrder(order.id, action);
      if (!res.ok || !res.order) {
        onToast('err', res.error || 'មិនអាចកែប្រែស្ថានភាពសំណើបានទេ។');
        return;
      }
      setOrders((prev) => prev.map((item) => (item.id === order.id ? res.order! : item)));
      if (action === 'approve') {
        onToast(
          'ok',
          res.licenseMessage ||
            `បានអនុម័តការបញ្ជាទិញ ${order.orderCode} រួចរាល់!`,
        );
        if (res.licenseUpdated) {
          onLicenseUpdated?.();
        }
      } else if (action === 'reject') {
        onToast('ok', `បានបដិសេធការបញ្ជាទិញ ${order.orderCode}។`);
      } else {
        onToast('ok', `បានប្ដូរ ${order.orderCode} ត្រឡប់ទៅស្ថានភាព «រង់ចាំ»។`);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDelete = async (order: PackageOrder) => {
    if (confirmDeleteId !== order.id) {
      setConfirmDeleteId(order.id);
      return;
    }
    setBusyOrderId(order.id);
    try {
      const res = await deleteAdminPackageOrder(order.id);
      if (!res.ok) {
        onToast('err', res.error || 'មិនអាចលុបការបញ្ជាទិញបានទេ។');
        return;
      }
      setOrders((prev) => prev.filter((item) => item.id !== order.id));
      setConfirmDeleteId(null);
      onToast('ok', `បានលុបការបញ្ជាទិញ ${order.orderCode}។`);
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <section
      className="animate-card-in bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
      style={{ '--stagger': 2 } as CSSProperties}
    >
      {/* Header */}
      <div className="p-5 border-b border-slate-200 bg-gradient-to-r from-teal-50/60 via-white to-sky-50/50 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shadow-sm shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900">
                  សំណើទិញកញ្ចប់សេវាកម្ម
                </h3>
                {counts.pending > 0 && (
                  <span className="pp-cart-bump inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200 font-mono tabular-nums">
                    <Clock className="w-3 h-3" />
                    {counts.pending} រង់ចាំ
                  </span>
                )}
                {counts.approvedRevenueUsd > 0 && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono tabular-nums">
                    ចំណូលអនុម័ត: {formatUsd(counts.approvedRevenueUsd)}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                រាល់ការបញ្ជាទិញពីទំព័រ «ទិញកញ្ចប់» នឹងលោតចូលទីនេះភ្លាមៗ — ចុច «អនុម័ត & បើកកញ្ចប់» ដើម្បីដំឡើង Quota ស្វ័យប្រវត្តិ។
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadOrders({ silent: true })}
              disabled={refreshing}
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>ផ្ទុកឡើងវិញ</span>
            </button>
          </div>
        </div>

        {/* Search & Status Filters */}
        {!tableMissing && (
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `ទាំងអស់ (${counts.total})` },
                  { id: 'pending', label: `រង់ចាំ (${counts.pending})` },
                  { id: 'approved', label: `បានអនុម័ត (${counts.approved})` },
                  { id: 'rejected', label: `បានបដិសេធ (${counts.rejected})` },
                ] as { id: OrderFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`btn-animated px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    filter === tab.id
                      ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ស្វែងរកកូដ PP-..., ឈ្មោះ ឬ Gmail..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white focus:border-teal-400 focus:outline-none text-xs text-slate-900"
              />
            </div>
          </div>
        )}
      </div>

      {/* Body */}
      {tableMissing ? (
        <div className="p-6 bg-amber-50/70 space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Database className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-sm font-bold text-amber-900">
                ត្រូវបង្កើតតារាង package_orders ក្នុង Supabase ជាមុនសិន
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                ចុចប៊ូតុង «ចម្លង SQL» ខាងក្រោម ហើយយកទៅ Paste &amp; Run ក្នុង <strong>Supabase Dashboard → SQL Editor</strong> (ឬ Run Section 12 ក្នុងឯកសារ <span className="font-mono">supabase/schema.sql</span>) រួចចុច «ផ្ទុកឡើងវិញ»។
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopySql()}
                  className="btn-animated inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                >
                  {copiedSql ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedSql ? 'បានចម្លង SQL រួចរាល់!' : 'ចម្លង SQL package_orders'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : loadError ? (
        <div className="p-4 bg-red-50 text-xs text-red-700 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : loading ? (
        <div className="p-5 space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="p-10 text-center space-y-1.5">
          <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto" />
          <div className="text-sm font-medium text-slate-600">
            មិនទាន់មានសំណើទិញកញ្ចប់ក្នុងប្រភេទនេះទេ
          </div>
          <p className="text-xs text-slate-400">
            ពេលមានអតិថិជនដាក់ស្នើទិញពីទំព័រ «ទិញកញ្ចប់» វានឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100">
          {filteredOrders.map((order, idx) => {
            const isBusy = busyOrderId === order.id;
            const isConfirmingDelete = confirmDeleteId === order.id;
            const telegramLink = getTelegramContactUrl(order.customerContact);
            const statusMeta =
              order.status === 'approved'
                ? { label: 'បានអនុម័ត', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                : order.status === 'rejected'
                  ? { label: 'បានបដិសេធ', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
                  : { label: 'រង់ចាំពិនិត្យ', cls: 'bg-amber-50 text-amber-800 border-amber-200' };

            return (
              <div
                key={order.id}
                style={{ '--stagger': Math.min(idx, 6) } as CSSProperties}
                className="pp-cart-item-in p-4 sm:p-5 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex flex-col xl:flex-row xl:items-start xl:justify-between gap-4">
                  {/* Left: Customer + Package Info */}
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-900 text-teal-300 tabular-nums">
                        {order.orderCode}
                      </span>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusMeta.cls}`}
                      >
                        {statusMeta.label}
                      </span>
                      {order.licenseApplied && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">
                          <CheckCircle2 className="w-3 h-3" />
                          បានបើកកញ្ចប់ស្វ័យប្រវត្តិ
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400">
                        {formatOrderDateTime(order.createdAt)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm">
                      <span className="font-bold text-slate-900">{order.customerName}</span>
                      {order.customerEmail ? (
                        <button
                          type="button"
                          onClick={() => void handleCopy(`em_${order.id}`, order.customerEmail)}
                          className="inline-flex items-center gap-1 font-mono text-xs text-blue-700 hover:underline cursor-pointer"
                          title="ចុចដើម្បីចម្លង Gmail"
                        >
                          <span>{order.customerEmail}</span>
                          <Copy className="w-3 h-3 text-slate-400" />
                          {copiedKey === `em_${order.id}` && (
                            <span className="text-[10px] text-emerald-600 font-sans">បានចម្លង</span>
                          )}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400 italic">គ្មាន Gmail</span>
                      )}
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                        <span className="font-medium">{order.customerContact}</span>
                        {telegramLink && (
                          <a
                            href={telegramLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-sky-600 hover:text-sky-700 font-semibold"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Telegram</span>
                          </a>
                        )}
                      </span>
                    </div>

                    {/* Package details */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="px-2.5 py-1 rounded-lg bg-teal-50/80 border border-teal-100 font-semibold text-teal-900">
                        {order.packageName} · {order.paidMonths} ខែ
                        {order.bonusMonths > 0 ? ` (+${order.bonusMonths} Free)` : ''}
                        {order.discountPct > 0 ? ` (-${order.discountPct}%)` : ''}
                      </span>
                      {order.extraPages > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-800 font-medium">
                          +{order.extraPages} Pages
                        </span>
                      )}
                      {order.extraMessages > 0 && (
                        <span className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-100 text-blue-800 font-medium">
                          +{order.extraMessages.toLocaleString()} សារ/ខែ
                        </span>
                      )}
                      {order.addons.some((a) => a.id === 'setup_service') && (
                        <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-100 text-amber-800 font-medium">
                          ជំនួយដំឡើង Bot
                        </span>
                      )}
                    </div>

                    {order.note && (
                      <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-1.5 inline-block max-w-full">
                        <span className="font-semibold text-slate-700">ចំណាំ៖ </span>
                        <span className="break-words">{order.note}</span>
                      </div>
                    )}
                  </div>

                  {/* Right: Total + Action buttons */}
                  <div className="flex flex-col sm:flex-row xl:flex-col xl:items-end justify-between gap-3 shrink-0">
                    <div className="xl:text-right">
                      <div className="text-lg font-extrabold text-teal-700 font-mono tabular-nums">
                        {formatUsd(order.totalUsd)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        ប្រហែល {formatKhr(order.totalUsd)}
                        {order.discountUsd > 0 ? ` (បញ្ចុះ ${formatUsd(order.discountUsd)})` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {order.status !== 'approved' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(order, 'approve')}
                          className="btn-animated pp-btn-shine inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>អនុម័ត &amp; បើកកញ្ចប់</span>
                        </button>
                      )}
                      {order.status === 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(order, 'reject')}
                          className="btn-animated inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-semibold disabled:opacity-60 cursor-pointer whitespace-nowrap"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>បដិសេធ</span>
                        </button>
                      )}
                      {order.status !== 'pending' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleReview(order, 'pending')}
                          className="btn-animated inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold disabled:opacity-60 cursor-pointer whitespace-nowrap"
                          title="ត្រឡប់ទៅរង់ចាំ"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>រង់ចាំ</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(order)}
                        className={`btn-animated inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                          isConfirmingDelete
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border-slate-200 hover:border-rose-200'
                        }`}
                        title={isConfirmingDelete ? 'ចុចម្ដងទៀតដើម្បីបញ្ជាក់លុប' : 'លុប'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {isConfirmingDelete && <span>បញ្ជាក់លុប?</span>}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
