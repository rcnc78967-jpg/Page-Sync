import { useMemo, useState, type CSSProperties } from 'react';
import {
  Check3D,
  Copy3D,
  ExternalLink3D,
  Key3D,
  Pause3D,
  Search3D,
  Shield3D,
  Telegram3D,
} from './Icons3D';
import {
  DAY_MS,
  FREE_TRIAL_DAYS,
  MASTER_DEVELOPER_EMAIL,
  PLAN_PRESETS,
  evaluateLicenseAccess,
  formatLicenseDate,
  formatLicenseDateInputValue,
  getCurrentMonthKey,
  saveDeveloperConfig,
  updateUserLicenseByDeveloper,
  type DeveloperContactConfig,
  type MonthlyUsage,
  type PlanTier,
  type UserLicense,
} from '../lib/licenseService';
import { DeveloperOrdersSection } from './DeveloperOrdersSection';

interface DeveloperKeyViewProps {
  developerUid: string;
  licenses: UserLicense[];
  loading: boolean;
  error: Error | null;
  developerConfig: DeveloperContactConfig | null;
  usageByOwner?: Record<string, MonthlyUsage>;
}

const ASSIGNABLE_TIERS: PlanTier[] = ['trial', 'starter', 'pro', 'business'];

type StatusFilter = 'all' | 'active' | 'trial' | 'expired' | 'disabled';

const QUICK_EXTEND_OPTIONS: { label: string; days: number }[] = [
  { label: '+7 ថ្ងៃ', days: 7 },
  { label: '+15 ថ្ងៃ', days: 15 },
  { label: '+30 ថ្ងៃ', days: 30 },
  { label: '+90 ថ្ងៃ', days: 90 },
  { label: '+1 ឆ្នាំ', days: 365 },
];

export function DeveloperKeyView({
  developerUid,
  licenses,
  loading,
  error,
  developerConfig,
  usageByOwner = {},
}: DeveloperKeyViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [customDates, setCustomDates] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [draftQuotas, setDraftQuotas] = useState<
    Record<string, { planTier: PlanTier; maxPages: number; monthlyMessageLimit: number }>
  >({});
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const currentMonthKey = getCurrentMonthKey();

  // Telegram config form state
  const [telegramDraft, setTelegramDraft] = useState<string | null>(null);
  const [supportNoteDraft, setSupportNoteDraft] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [pendingOrdersCount, setPendingOrdersCount] = useState(0);

  const effectiveTelegramInput = telegramDraft ?? developerConfig?.telegramUrl ?? '';
  const effectiveSupportNote = supportNoteDraft ?? developerConfig?.supportNote ?? '';

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setActionToast({ kind, text });
    window.setTimeout(() => {
      setActionToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  };

  const nowMs = Date.now();

  const stats = useMemo(() => {
    let total = 0;
    let activePaid = 0;
    let trial = 0;
    let expired = 0;
    let disabled = 0;

    for (const lic of licenses) {
      total += 1;
      const isDev = lic.email === MASTER_DEVELOPER_EMAIL;
      const ev = evaluateLicenseAccess(lic, isDev, nowMs);
      if (isDev || ev.reason === 'active') activePaid += 1;
      else if (ev.reason === 'trial') trial += 1;
      else if (ev.reason === 'disabled') disabled += 1;
      else expired += 1;
    }

    return { total, activePaid, trial, expired, disabled };
  }, [licenses, nowMs]);

  const filteredLicenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return licenses.filter((lic) => {
      const isDev = lic.email === MASTER_DEVELOPER_EMAIL;
      const ev = evaluateLicenseAccess(lic, isDev, nowMs);

      if (statusFilter === 'active' && !(isDev || ev.reason === 'active')) return false;
      if (statusFilter === 'trial' && ev.reason !== 'trial') return false;
      if (statusFilter === 'expired' && ev.reason !== 'expired') return false;
      if (statusFilter === 'disabled' && ev.reason !== 'disabled') return false;

      if (!q) return true;
      return (
        lic.email.toLowerCase().includes(q) ||
        lic.displayName.toLowerCase().includes(q) ||
        lic.note.toLowerCase().includes(q)
      );
    });
  }, [licenses, searchQuery, statusFilter, nowMs]);

  const handleSaveTelegramConfig = async () => {
    setSavingConfig(true);
    try {
      const saved = await saveDeveloperConfig(developerUid, {
        telegramInput: effectiveTelegramInput,
        supportNote: effectiveSupportNote,
      });
      setTelegramDraft(saved.telegramUrl);
      setSupportNoteDraft(saved.supportNote);
      showToast('ok', 'បានរក្សាទុកតំណ Telegram Developer រួចរាល់!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'មិនអាចរក្សាទុកតំណ Telegram បានទេ។');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleStatus = async (lic: UserLicense) => {
    const nextStatus = lic.status === 'active' ? 'disabled' : 'active';
    setBusyUserId(lic.userId);
    try {
      await updateUserLicenseByDeveloper(lic.userId, { status: nextStatus });
      showToast(
        'ok',
        nextStatus === 'active'
          ? `បានបើកសិទ្ធិឱ្យ ${lic.email} ប្រើប្រាស់ឡើងវិញ។`
          : `បានបិទសិទ្ធិប្រើប្រាស់របស់ ${lic.email}។`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'មិនអាចកែប្រែស្ថានភាពបានទេ។');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleExtendDays = async (lic: UserLicense, days: number) => {
    const baseMs = Math.max(lic.expiresAtMs, Date.now());
    const nextExpiresMs = baseMs + days * DAY_MS;
    setBusyUserId(lic.userId);
    try {
      await updateUserLicenseByDeveloper(lic.userId, {
        status: 'active',
        plan: 'paid',
        expiresAtMs: nextExpiresMs,
      });
      setCustomDates((prev) => ({
        ...prev,
        [lic.userId]: formatLicenseDateInputValue(nextExpiresMs),
      }));
      showToast(
        'ok',
        `បានបន្តសុពលភាព ${days} ថ្ងៃ ឱ្យ ${lic.email} (ផុតកំណត់ ${formatLicenseDate(nextExpiresMs)})។`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'មិនអាចបន្តសុពលភាពបានទេ។');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSetExactDate = async (lic: UserLicense) => {
    const rawDate = customDates[lic.userId] ?? formatLicenseDateInputValue(lic.expiresAtMs);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      showToast('err', 'សូមជ្រើសរើសថ្ងៃផុតសុពលភាពឱ្យត្រឹមត្រូវ។');
      return;
    }
    const [y, m, d] = rawDate.split('-').map(Number);
    const endOfDayMs = new Date(y, (m ?? 1) - 1, d ?? 1, 23, 59, 59, 999).getTime();
    setBusyUserId(lic.userId);
    try {
      await updateUserLicenseByDeveloper(lic.userId, {
        status: 'active',
        plan: 'paid',
        expiresAtMs: endOfDayMs,
      });
      showToast(
        'ok',
        `បានកំណត់ថ្ងៃផុតសុពលភាព ${formatLicenseDate(endOfDayMs)} សម្រាប់ ${lic.email}។`,
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'មិនអាចកំណត់ថ្ងៃផុតសុពលភាពបានទេ។');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSaveNote = async (lic: UserLicense) => {
    const noteValue = draftNotes[lic.userId] ?? lic.note;
    setBusyUserId(lic.userId);
    try {
      await updateUserLicenseByDeveloper(lic.userId, { note: noteValue });
      showToast('ok', `បានរក្សាទុកកំណត់ចំណាំសម្រាប់ ${lic.email}។`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'មិនអាចរក្សាទុកកំណត់ចំណាំបានទេ។');
    } finally {
      setBusyUserId(null);
    }
  };

  const getQuotaDraft = (lic: UserLicense) =>
    draftQuotas[lic.userId] ?? {
      planTier: lic.planTier,
      maxPages: lic.maxPages,
      monthlyMessageLimit: lic.monthlyMessageLimit,
    };

  const handleSelectTierPreset = (lic: UserLicense, tier: PlanTier) => {
    const preset = PLAN_PRESETS[tier];
    setDraftQuotas((prev) => ({
      ...prev,
      [lic.userId]: {
        planTier: tier,
        maxPages: preset.maxPages,
        monthlyMessageLimit: preset.monthlyMessageLimit,
      },
    }));
  };

  const handleSavePlanQuota = async (lic: UserLicense) => {
    const q = getQuotaDraft(lic);
    const nextPlan = q.planTier === 'trial' ? 'trial' : 'paid';
    setBusyUserId(lic.userId);
    try {
      await updateUserLicenseByDeveloper(lic.userId, {
        plan: nextPlan,
        planTier: q.planTier,
        maxPages: q.maxPages,
        monthlyMessageLimit: q.monthlyMessageLimit,
      });
      const limitLabel =
        q.monthlyMessageLimit === 0 ? 'គ្មានដែនកំណត់' : `${q.monthlyMessageLimit.toLocaleString()} សារ/ខែ`;
      showToast(
        'ok',
        `បានអាប់ដេតកញ្ចប់ ${PLAN_PRESETS[q.planTier].label} (${q.maxPages} Pages · ${limitLabel}) ឱ្យ ${lic.email}។`,
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error
          ? err.message
          : 'មិនអាចរក្សាទុកកញ្ចប់បានទេ — សូមពិនិត្យថាអ្នកបាន Run updated supabase/schema.sql។',
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const handleCopyEmail = async (email: string) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      window.setTimeout(() => setCopiedEmail(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="space-y-6">
      {/* Master Admin Banner */}
      <section
        className="animate-card-in rounded-2xl bg-gradient-to-r from-amber-50 via-white to-blue-50/70 border border-amber-200/80 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-xs"
        style={{ '--stagger': 0 } as CSSProperties}
      >
        <div className="flex items-start gap-3.5 min-w-0">
          <Key3D className="w-11 h-11 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">Key Developer</h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                <Shield3D className="w-3.5 h-3.5" />
                Master Admin Only
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              គ្រប់គ្រងសិទ្ធិប្រើប្រាស់ Web App បើក/បិទគណនី បន្តសុពលភាពតាម <strong>Gmail</strong> (សាកល្បង Free {FREE_TRIAL_DAYS} ថ្ងៃសម្រាប់អ្នកប្រើថ្មី) និងកំណត់តំណ Telegram Developer។
            </p>
            <div className="text-[11px] text-slate-500 mt-1.5 font-mono">
              Developer Gmail: {MASTER_DEVELOPER_EMAIL}
            </div>
          </div>
        </div>
      </section>

      {actionToast && (
        <div
          className={`animate-card-in rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border flex items-center gap-2 ${
            actionToast.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          <span>{actionToast.text}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div
        className="animate-card-in grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
        style={{ '--stagger': 1 } as CSSProperties}
      >
        {[
          { label: 'សំណើទិញរង់ចាំ', value: pendingOrdersCount, tone: pendingOrdersCount > 0 ? 'text-teal-700' : 'text-slate-700' },
          { label: 'អ្នកប្រើសរុប', value: stats.total, tone: 'text-slate-900' },
          { label: 'សកម្ម (Paid)', value: stats.activePaid, tone: 'text-emerald-700' },
          { label: `សាកល្បង (${FREE_TRIAL_DAYS} ថ្ងៃ)`, value: stats.trial, tone: 'text-blue-700' },
          { label: 'ផុតសុពលភាព', value: stats.expired, tone: 'text-amber-700' },
          { label: 'ត្រូវបានបិទ', value: stats.disabled, tone: 'text-red-700' },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white border border-slate-200 rounded-xl px-4 py-3"
          >
            <div className="text-[11px] font-medium text-slate-500">{item.label}</div>
            <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${item.tone}`}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Incoming Package Purchase Orders Queue */}
      <DeveloperOrdersSection
        onToast={showToast}
        onPendingCountChange={setPendingOrdersCount}
      />

      {/* Telegram Contact Config Card */}
      <section
        className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
        style={{ '--stagger': 2 } as CSSProperties}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-start gap-3">
            <Telegram3D className="w-9 h-9 shrink-0" />
            <div>
              <h3 className="text-sm sm:text-base font-semibold text-slate-900">
                កំណត់តំណ Link Telegram Developer
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                តំណនេះនឹងបង្ហាញលើផ្ទាំង App Expire និងនៅក្នុងទំព័រ «ការកំណត់» ដើម្បីឱ្យអ្នកប្រើប្រាស់ទំនាក់ទំនងបន្តសុពលភាព។
              </p>
            </div>
          </div>
          {developerConfig?.telegramUrl && (
            <a
              href={developerConfig.telegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-xs font-medium text-sky-800 whitespace-nowrap self-start sm:self-auto"
            >
              <ExternalLink3D className="w-3.5 h-3.5" />
              <span>សាកល្បងបើក Telegram</span>
            </a>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="dev-telegram-url" className="block text-xs font-medium text-slate-700">
              តំណ Telegram Link ឬ @username
            </label>
            <input
              id="dev-telegram-url"
              type="text"
              value={effectiveTelegramInput}
              onChange={(e) => setTelegramDraft(e.target.value)}
              placeholder="ឧ. https://t.me/username ឬ @username"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-sky-400 focus:outline-none text-sm text-slate-900"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="dev-support-note" className="block text-xs font-medium text-slate-700">
              សារណែនាំខ្លី (បង្ហាញពេលផុតសុពលភាព - ស្រេចចិត្ត)
            </label>
            <input
              id="dev-support-note"
              type="text"
              value={effectiveSupportNote}
              onChange={(e) => setSupportNoteDraft(e.target.value)}
              maxLength={300}
              placeholder="ឧ. សូមផ្ញើ Gmail មក Telegram ដើម្បីបន្តសុពលភាពប្រើប្រាស់"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-sky-400 focus:outline-none text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[11px] text-slate-500">
            {developerConfig?.telegramUrl ? (
              <>
                តំណបច្ចុប្បន្ន:{' '}
                <span className="font-mono font-medium text-sky-700">
                  {developerConfig.telegramUrl}
                </span>
              </>
            ) : (
              'មិនទាន់បានកំណត់តំណ Telegram នៅឡើយទេ'
            )}
          </div>
          <button
            type="button"
            onClick={() => void handleSaveTelegramConfig()}
            disabled={savingConfig}
            className="btn-animated inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 shadow-xs cursor-pointer"
          >
            <Check3D className="w-4 h-4" />
            <span>{savingConfig ? 'កំពុងរក្សាទុក...' : 'រក្សាទុកតំណ Telegram'}</span>
          </button>
        </div>
      </section>

      {/* Users License Management Card */}
      <section
        className="animate-card-in bg-white border border-slate-200 rounded-2xl overflow-hidden"
        style={{ '--stagger': 3 } as CSSProperties}
      >
        <div className="p-5 border-b border-slate-200 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                បញ្ជីអ្នកប្រើប្រាស់ & បន្តសុពលភាពតាម Gmail ({filteredLicenses.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ស្វែងរកតាម Gmail ដើម្បីបើក/បិទសិទ្ធិប្រើប្រាស់ ឬបន្ថែមថ្ងៃសុពលភាពភ្លាមៗ។
              </p>
            </div>
            <div className="relative w-full sm:w-80">
              <Search3D className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ស្វែងរកតាម Gmail ឬឈ្មោះ..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-400 focus:outline-none text-xs sm:text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `ទាំងអស់ (${stats.total})` },
                { id: 'active', label: `សកម្ម (${stats.activePaid})` },
                { id: 'trial', label: `សាកល្បង (${stats.trial})` },
                { id: 'expired', label: `ផុតសុពលភាព (${stats.expired})` },
                { id: 'disabled', label: `បានបិទ (${stats.disabled})` },
              ] as { id: StatusFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border-b border-red-200 text-xs text-red-700">
            មិនអាចទាញបញ្ជីអ្នកប្រើប្រាស់បានទេ៖ {error.message}
          </div>
        )}

        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 bg-slate-100 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : filteredLicenses.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            រកមិនឃើញគណនី Gmail ដែលត្រូវនឹងការស្វែងរកទេ។
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLicenses.map((lic) => {
              const isDev = lic.email === MASTER_DEVELOPER_EMAIL;
              const ev = evaluateLicenseAccess(lic, isDev, nowMs);
              const isExpanded = selectedUserId === lic.userId;
              const isBusy = busyUserId === lic.userId;
              const dateVal = customDates[lic.userId] ?? formatLicenseDateInputValue(lic.expiresAtMs);
              const noteVal = draftNotes[lic.userId] ?? lic.note;
              const quotaDraft = getQuotaDraft(lic);
              const presetMeta = PLAN_PRESETS[lic.planTier] ?? PLAN_PRESETS.trial;
              const userUsage = usageByOwner[lic.userId];
              const usedReplies = userUsage?.totalRepliesSent ?? 0;
              const usagePct =
                lic.monthlyMessageLimit > 0
                  ? Math.min(100, Math.round((usedReplies / lic.monthlyMessageLimit) * 100))
                  : 0;

              const badge = isDev
                ? { text: 'Master Developer', cls: 'bg-amber-100 text-amber-800 border-amber-200' }
                : ev.reason === 'disabled'
                  ? { text: 'ត្រូវបានបិទ', cls: 'bg-red-50 text-red-700 border-red-200' }
                  : ev.reason === 'expired'
                    ? { text: 'ផុតសុពលភាព', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
                    : ev.reason === 'trial'
                      ? {
                          text: `សាកល្បង (${ev.remainingDays} ថ្ងៃទៀត)`,
                          cls: 'bg-blue-50 text-blue-700 border-blue-200',
                        }
                      : {
                          text: `សកម្ម (${ev.remainingDays} ថ្ងៃទៀត)`,
                          cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                        };

              return (
                <div key={lic.userId} className="p-4 sm:p-5 hover:bg-slate-50/60 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {lic.photoURL ? (
                        <img
                          src={lic.photoURL}
                          alt={lic.displayName || lic.email}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-slate-200 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center shrink-0">
                          {(lic.displayName || lic.email).charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {lic.displayName || 'អ្នកប្រើប្រាស់'}
                          </span>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                          {!isDev && (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${presetMeta.badgeClass}`}
                            >
                              {presetMeta.shortLabel}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-xs font-mono font-medium text-blue-700 break-all select-all">
                            {lic.email}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyEmail(lic.email)}
                            className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-700 cursor-pointer"
                            title="ចម្លង Gmail"
                          >
                            <Copy3D className="w-3 h-3" />
                            <span>{copiedEmail === lic.email ? 'បានចម្លង' : 'ចម្លង'}</span>
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-500">
                          <span>ចូលដំបូង: {formatLicenseDate(lic.trialStartedAtMs)}</span>
                          <span>
                            ផុតសុពលភាព:{' '}
                            <strong className="font-mono text-slate-700">
                              {isDev ? 'គ្មានថ្ងៃផុតកំណត់' : formatLicenseDate(lic.expiresAtMs)}
                            </strong>
                          </span>
                          {!isDev && (
                            <span>
                              កម្រិត Page:{' '}
                              <strong className="font-mono text-slate-700 tabular-nums">
                                {lic.maxPages}
                              </strong>
                            </span>
                          )}
                          {!isDev && (
                            <span>
                              សារខែនេះ ({currentMonthKey}):{' '}
                              <strong
                                className={`font-mono tabular-nums ${
                                  usagePct >= 100
                                    ? 'text-rose-600'
                                    : usagePct >= 80
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                }`}
                              >
                                {usedReplies.toLocaleString()} /{' '}
                                {lic.monthlyMessageLimit === 0
                                  ? '∞'
                                  : lic.monthlyMessageLimit.toLocaleString()}
                              </strong>
                            </span>
                          )}
                          {lic.note && !isExpanded && (
                            <span className="text-slate-600 italic truncate max-w-[260px]">
                              · {lic.note}
                            </span>
                          )}
                        </div>
                        {!isDev && lic.monthlyMessageLimit > 0 && (
                          <div className="mt-1.5 w-full max-w-[240px] h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                usagePct >= 100
                                  ? 'bg-rose-500'
                                  : usagePct >= 80
                                    ? 'bg-amber-500'
                                    : 'bg-blue-500'
                              }`}
                              style={{ width: `${usagePct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {!isDev && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSelectedUserId(isExpanded ? null : lic.userId)}
                          className={`btn-animated px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            isExpanded
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                          }`}
                        >
                          {isExpanded ? 'បិទផ្ទាំងបន្តសុពលភាព' : 'បន្តសុពលភាព'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(lic)}
                          disabled={isBusy}
                          className={`btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-60 cursor-pointer ${
                            lic.status === 'active'
                              ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          {lic.status === 'active' ? (
                            <>
                              <Pause3D className="w-3.5 h-3.5" />
                              <span>បិទសិទ្ធិ</span>
                            </>
                          ) : (
                            <>
                              <Check3D className="w-3.5 h-3.5" />
                              <span>បើកសិទ្ធិ</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {!isDev && isExpanded && (
                    <div className="mt-4 pt-4 border-t border-slate-200/80 bg-slate-50/70 rounded-xl p-4 space-y-4">
                      {/* Plan Tier & Quotas */}
                      <div className="space-y-2.5 pb-3 border-b border-slate-200/70">
                        <div className="text-[11px] font-semibold text-slate-700">
                          ផែនការសមាជិក & កម្រិត Page / សារប្រចាំខែ
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ASSIGNABLE_TIERS.map((tier) => {
                            const meta = PLAN_PRESETS[tier];
                            const active = quotaDraft.planTier === tier;
                            return (
                              <button
                                key={tier}
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSelectTierPreset(lic, tier)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 ${
                                  active
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {meta.shortLabel} ({meta.maxPages}p ·{' '}
                                {meta.monthlyMessageLimit === 0
                                  ? '∞'
                                  : meta.monthlyMessageLimit.toLocaleString()}
                                )
                              </button>
                            );
                          })}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-slate-600">
                              ចំនួន Page អតិបរមា (1–500)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={500}
                              value={quotaDraft.maxPages}
                              onChange={(e) =>
                                setDraftQuotas((prev) => ({
                                  ...prev,
                                  [lic.userId]: {
                                    ...quotaDraft,
                                    maxPages: Math.max(1, Math.min(500, Number(e.target.value) || 1)),
                                  },
                                }))
                              }
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 tabular-nums"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-slate-600">
                              កម្រិតសារ Auto/ខែ (0 = គ្មានដែនកំណត់)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={10000000}
                              step={100}
                              value={quotaDraft.monthlyMessageLimit}
                              onChange={(e) =>
                                setDraftQuotas((prev) => ({
                                  ...prev,
                                  [lic.userId]: {
                                    ...quotaDraft,
                                    monthlyMessageLimit: Math.max(
                                      0,
                                      Math.min(10000000, Number(e.target.value) || 0),
                                    ),
                                  },
                                }))
                              }
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 tabular-nums"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSavePlanQuota(lic)}
                            className="btn-animated px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
                          >
                            រក្សាទុកកញ្ចប់ & កម្រិត
                          </button>
                        </div>
                        {userUsage && (
                          <div className="text-[11px] text-slate-500">
                            ប្រើប្រាស់ខែ {currentMonthKey}: Auto Comment{' '}
                            <strong className="text-slate-700 tabular-nums">
                              {userUsage.commentRepliesSent.toLocaleString()}
                            </strong>{' '}
                            · Auto Inbox{' '}
                            <strong className="text-slate-700 tabular-nums">
                              {userUsage.inboxRepliesSent.toLocaleString()}
                            </strong>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-600">
                          បន្តសុពលភាពរហ័សសម្រាប់ <span className="font-mono text-blue-700">{lic.email}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {QUICK_EXTEND_OPTIONS.map((opt) => (
                            <button
                              key={opt.days}
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleExtendDays(lic, opt.days)}
                              className="btn-animated px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-slate-800 hover:text-emerald-800 disabled:opacity-60 cursor-pointer"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="flex items-end gap-2">
                          <div className="flex-1 space-y-1">
                            <label className="block text-[11px] font-medium text-slate-600">
                              កំណត់ថ្ងៃផុតសុពលភាពផ្ទាល់
                            </label>
                            <input
                              type="date"
                              value={dateVal}
                              onChange={(e) =>
                                setCustomDates((prev) => ({
                                  ...prev,
                                  [lic.userId]: e.target.value,
                                }))
                              }
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSetExactDate(lic)}
                            className="btn-animated px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
                          >
                            កំណត់ថ្ងៃ
                          </button>
                        </div>

                        <div className="flex items-end gap-2">
                          <div className="flex-1 space-y-1">
                            <label className="block text-[11px] font-medium text-slate-600">
                              កំណត់ចំណាំ (Developer Note)
                            </label>
                            <input
                              type="text"
                              value={noteVal}
                              maxLength={300}
                              onChange={(e) =>
                                setDraftNotes((prev) => ({
                                  ...prev,
                                  [lic.userId]: e.target.value,
                                }))
                              }
                              placeholder="ឧ. បានបង់ប្រចាំខែ..."
                              className="w-full px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveNote(lic)}
                            className="btn-animated px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold whitespace-nowrap disabled:opacity-60 cursor-pointer"
                          >
                            រក្សាទុក
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
