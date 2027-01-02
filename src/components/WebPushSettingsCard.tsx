import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  Copy,
  Loader2,
  Send,
  Smartphone,
} from 'lucide-react';
import {
  disableWebPushOnDevice,
  enableWebPushOnDevice,
  fetchWebPushStatus,
  sendTestWebPushNotification,
  updateWebPushPrefsOnDevice,
  type WebPushStatus,
} from '../lib/webPushClient';

const PUSH_SUBSCRIPTIONS_SQL = `create table if not exists public.push_subscriptions (
  id text primary key check (id ~ '^ps_[a-f0-9]{24,64}$'),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) between 20 and 1000 and endpoint ~ '^https://'),
  p256dh text not null check (char_length(p256dh) between 20 and 300),
  auth text not null check (char_length(auth) between 8 and 100),
  notify_chat boolean not null default true,
  notify_comment boolean not null default true,
  device_label text not null default '' check (char_length(device_label) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, endpoint)
);

create index if not exists idx_push_subscriptions_owner on public.push_subscriptions(owner_id);

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

drop policy if exists "push_subscriptions_select_own" on public.push_subscriptions;
create policy "push_subscriptions_select_own" on public.push_subscriptions for select
  using (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_insert_own" on public.push_subscriptions;
create policy "push_subscriptions_insert_own" on public.push_subscriptions for insert
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_update_own" on public.push_subscriptions;
create policy "push_subscriptions_update_own" on public.push_subscriptions for update
  using (public.is_verified_user() and auth.uid() = owner_id)
  with check (public.is_verified_user() and auth.uid() = owner_id);

drop policy if exists "push_subscriptions_delete_own" on public.push_subscriptions;
create policy "push_subscriptions_delete_own" on public.push_subscriptions for delete
  using (public.is_verified_user() and auth.uid() = owner_id);

revoke all on table public.push_subscriptions from anon;
grant select, insert, update, delete on table public.push_subscriptions to authenticated, service_role;`;

export function WebPushSettingsCard({ stagger = 2 }: { stagger?: number }) {
  const [status, setStatus] = useState<WebPushStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const next = await fetchWebPushStatus();
      setStatus(next);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const showFeedback = (kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handleToggleSubscription = async () => {
    if (!status) return;
    setBusy(true);
    setFeedback(null);
    try {
      if (status.subscribed) {
        const res = await disableWebPushOnDevice();
        if (!res.ok) {
          showFeedback('err', res.error || 'មិនអាចបិទ Web Push បានទេ។');
          return;
        }
        setStatus((prev) => (prev ? { ...prev, subscribed: false, endpoint: '' } : prev));
        showFeedback('ok', 'បានបិទ Web Push លើឧបករណ៍នេះរួចរាល់។');
      } else {
        const res = await enableWebPushOnDevice({
          notifyChat: status.notifyChat,
          notifyComment: status.notifyComment,
        });
        if (!res.ok) {
          if (res.tableMissing) {
            setStatus((prev) => (prev ? { ...prev, tableMissing: true } : prev));
          }
          showFeedback('err', res.error || 'មិនអាចបើក Web Push បានទេ។');
          return;
        }
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                subscribed: true,
                permission: 'granted',
                tableMissing: false,
                endpoint: res.endpoint || prev.endpoint,
              }
            : prev,
        );
        showFeedback('ok', 'បានបើក Web Push រួចរាល់! ឥឡូវនេះនឹងលោតដំណឹងទោះបិទ Browser ក៏ដោយ។');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePref = async (field: 'notifyChat' | 'notifyComment') => {
    if (!status || !status.subscribed || !status.endpoint) return;
    const nextVal = !status[field];
    setStatus((prev) => (prev ? { ...prev, [field]: nextVal } : prev));
    const res = await updateWebPushPrefsOnDevice(status.endpoint, { [field]: nextVal });
    if (!res.ok) {
      setStatus((prev) => (prev ? { ...prev, [field]: !nextVal } : prev));
      showFeedback('err', res.error || 'មិនអាចរក្សាទុកជម្រើសបានទេ។');
    }
  };

  const handleTestPush = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await sendTestWebPushNotification();
      if (!res.ok) {
        if (res.tableMissing) {
          setStatus((prev) => (prev ? { ...prev, tableMissing: true } : prev));
        }
        showFeedback('err', res.error || 'មិនអាចផ្ញើសារសាកល្បង Web Push បានទេ។');
        return;
      }
      showFeedback('ok', 'បានផ្ញើសារសាកល្បង Web Push ទៅឧបករណ៍របស់អ្នកហើយ!');
    } finally {
      setTesting(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(PUSH_SUBSCRIPTIONS_SQL);
      setCopiedSql(true);
      showFeedback('ok', 'បានចម្លង SQL រួចរាល់! សូម Run ក្នុង Supabase SQL Editor។');
      window.setTimeout(() => setCopiedSql(false), 2200);
    } catch {
      showFeedback('err', 'មិនអាចចម្លង SQL បានទេ។');
    }
  };

  const isSubscribed = Boolean(status?.subscribed);
  const canToggle = Boolean(
    status && status.supported && (isSubscribed || status.serverConfigured),
  );

  return (
    <div
      className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
      style={{ '--stagger': stagger } as CSSProperties}
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              isSubscribed
                ? 'bg-blue-50 border-blue-200 text-blue-600'
                : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
          >
            {isSubscribed ? <Bell className="w-5 h-5" /> : <BellOff className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Web Push Notification (ទោះបិទ Browser)
              </h2>
              {loading ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  កំពុងពិនិត្យ...
                </span>
              ) : isSubscribed ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  បានបើកលើឧបករណ៍នេះ
                </span>
              ) : !status?.supported ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  មិនគាំទ្រ
                </span>
              ) : !status.serverConfigured ? (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  មិនទាន់កំណត់ VAPID Key
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  មិនទាន់បើក
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              ទទួលសារដំណឹង Chat និង Comment ថ្មីៗផ្ទាល់លើកុំព្យូទ័រ ឬទូរស័ព្ទ ទោះបិទ Browser / Web App ទាំងស្រុងក៏ដោយ។ ចុចលើសារដើម្បីបើក PagePulse ភ្លាម។
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          {isSubscribed && (
            <button
              type="button"
              disabled={testing || busy}
              onClick={() => void handleTestPush()}
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-blue-800 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>សាកល្បងផ្ញើ Push</span>
            </button>
          )}
          <button
            type="button"
            disabled={loading || busy || !canToggle}
            onClick={() => void handleToggleSubscription()}
            className={`btn-animated inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg border whitespace-nowrap cursor-pointer disabled:opacity-55 ${
              isSubscribed
                ? 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200'
                : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
            }`}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isSubscribed ? (
              <BellOff className="w-4 h-4" />
            ) : (
              <Bell className="w-4 h-4" />
            )}
            <span>{isSubscribed ? 'បិទ Web Push' : 'បើក Web Push'}</span>
          </button>
        </div>
      </div>

      {status?.isIOS && !status.isStandalone && (
        <div className="rounded-lg bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900 flex items-start gap-2">
          <Smartphone className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">
            សម្រាប់ iPhone / iPad (iOS 16.4+)៖ សូមចុចប៊ូតុង <strong>Share</strong> ក្នុង Safari → <strong>Add to Home Screen</strong> រួចបើក PagePulse ពី Home Screen ដើម្បីបើក Web Push។
          </span>
        </div>
      )}

      {!loading && status && !status.serverConfigured && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            ដើម្បីឱ្យ Web Push ដំណើរការ សូមបន្ថែម Environment Variables <span className="font-mono font-semibold">VAPID_PUBLIC_KEY</span> និង <span className="font-mono font-semibold">VAPID_PRIVATE_KEY</span> លើ Server (Vercel / Environment Secrets) ហើយ Run SQL តារាង <span className="font-mono font-semibold">push_subscriptions</span> ក្នុង Supabase។
          </div>
        </div>
      )}

      {status?.tableMissing && (
        <div className="rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>មិនទាន់មានតារាង <span className="font-mono font-semibold">push_subscriptions</span> ក្នុង Supabase ទេ។ សូមចម្លង SQL រួច Run ក្នុង Supabase SQL Editor។</span>
          </div>
          <button
            type="button"
            onClick={() => void handleCopySql()}
            className="btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedSql ? 'បានចម្លង' : 'ចម្លង SQL'}</span>
          </button>
        </div>
      )}

      {isSubscribed && (
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleTogglePref('notifyChat')}
            aria-pressed={status?.notifyChat}
            className={`btn-animated inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
              status?.notifyChat
                ? 'bg-purple-50 text-purple-800 border-purple-200'
                : 'bg-white text-slate-500 border-slate-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status?.notifyChat ? 'bg-purple-600' : 'bg-slate-300'
              }`}
            />
            <span>Push Chat ថ្មី: {status?.notifyChat ? 'បើក' : 'បិទ'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePref('notifyComment')}
            aria-pressed={status?.notifyComment}
            className={`btn-animated inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
              status?.notifyComment
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-white text-slate-500 border-slate-200'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status?.notifyComment ? 'bg-emerald-600' : 'bg-slate-300'
              }`}
            />
            <span>Push Comment ថ្មី: {status?.notifyComment ? 'បើក' : 'បិទ'}</span>
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-lg px-3.5 py-2.5 text-xs font-medium border ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}
