import { useEffect, useMemo, useState } from 'react';
import {
  Album3D,
  ArrowUpRight3D,
  Briefcase3D,
  Chat3D,
  Clock3D,
  Comment3D,
  Dashboard3D,
  Database3D,
  FolderPlus3D,
  Link3D,
  LivePulse3D,
  Reports3D,
  Sync3D,
  Users3D,
  Zap3D,
} from './Icons3D';
import { DailyTrendChart, type DailyChartPoint } from './DailyTrendChart';
import { MissedSlaAlbumCard } from './MissedSlaAlbumCard';
import {
  enumerateDatesBetween,
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  getTodayDateString,
  type DateRangeKey,
} from '../lib/dateUtils';
import type {
  DailyReport,
  FacebookPage,
  MissedSlaAlert,
  PageInteraction,
} from '../types/report';

interface OverviewViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  interactions: PageInteraction[];
  missedAlerts: MissedSlaAlert[];
  loading: boolean;
  seeding: boolean;
  fbConnected: boolean;
  syncing: boolean;
  liveSyncEnabled: boolean;
  liveSyncing: boolean;
  lastLiveSyncAt: string | null;
  syncMessage: string | null;
  onSyncNow: (days: number) => Promise<void>;
  onToggleLiveSync: () => void;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onSeedSample: () => Promise<void>;
  onOpenNewPage: () => void;
  onNavigatePages: () => void;
  onNavigatePageSummary: () => void;
  onNavigateAutoReports: () => void;
  onNavigateResponderReport: () => void;
  onInspectConversation: (interaction: PageInteraction) => void;
  onRequestDeleteMissedAlert: (alert: MissedSlaAlert) => void;
  onRequestClearMissedAlerts: (alerts: MissedSlaAlert[], label: string) => void;
}

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '1d', label: '១ ថ្ងៃ' },
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

function formatTimeOnly(isoStr: string | null): string {
  if (!isoStr) return '';
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function OverviewView({
  pages,
  reports,
  interactions,
  missedAlerts,
  loading,
  seeding,
  fbConnected,
  syncing,
  liveSyncEnabled,
  liveSyncing,
  lastLiveSyncAt,
  syncMessage,
  onSyncNow,
  onToggleLiveSync,
  onAutoSyncRange,
  onSeedSample,
  onOpenNewPage,
  onNavigatePages,
  onNavigatePageSummary,
  onNavigateAutoReports,
  onNavigateResponderReport,
  onInspectConversation,
  onRequestDeleteMissedAlert,
  onRequestClearMissedAlerts,
}: OverviewViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('1d');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const today = getTodayDateString();
  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const hasLinkedFbPages = useMemo(
    () => pages.some((p) => p.isActive && Boolean(p.fbPageId)),
    [pages],
  );
  const syncDays = getDaysCountForRange(dateRange);
  const activeRangeLabel = RANGE_OPTIONS.find((r) => r.key === dateRange)?.label ?? '';

  const handleSelectDateRange = (nextRange: DateRangeKey) => {
    setDateRange(nextRange);
    if (nextRange !== '1d') {
      onAutoSyncRange(
        getDaysCountForRange(nextRange),
        selectedPageId !== 'all' ? selectedPageId : undefined,
      );
    }
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.date < start || r.date > end) return false;
      if (selectedPageId !== 'all' && r.pageId !== selectedPageId) return false;
      return true;
    });
  }, [reports, start, end, selectedPageId]);

  const filteredInteractions = useMemo(() => {
    return interactions.filter((item) => {
      if (item.date < start || item.date > end) return false;
      if (selectedPageId !== 'all' && item.pageId !== selectedPageId) return false;
      return true;
    });
  }, [interactions, start, end, selectedPageId]);

  const scopedMissedAlertsCount = useMemo(() => {
    if (selectedPageId === 'all') return missedAlerts.length;
    return missedAlerts.filter((a) => a.pageId === selectedPageId).length;
  }, [missedAlerts, selectedPageId]);

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    pages.forEach((p) => map.set(p.id, p));
    return map;
  }, [pages]);

  const interactionsById = useMemo(() => {
    const map = new Map<string, PageInteraction>();
    interactions.forEach((it) => map.set(it.id, it));
    return map;
  }, [interactions]);

  const dateBuckets = useMemo(() => enumerateDatesBetween(start, end), [start, end]);

  const chartData: DailyChartPoint[] = useMemo(() => {
    const map = new Map<string, { chatCount: number; commentCount: number }>();
    filteredReports.forEach((r) => {
      const prev = map.get(r.date) || { chatCount: 0, commentCount: 0 };
      map.set(r.date, {
        chatCount: prev.chatCount + r.chatCount,
        commentCount: prev.commentCount + r.commentCount,
      });
    });
    return dateBuckets.map((date) => ({
      date,
      chatCount: map.get(date)?.chatCount ?? 0,
      commentCount: map.get(date)?.commentCount ?? 0,
    }));
  }, [filteredReports, dateBuckets]);

  const kpis = useMemo(() => {
    const totalChats = filteredReports.reduce((sum, r) => sum + r.chatCount, 0);
    const totalComments = filteredReports.reduce((sum, r) => sum + r.commentCount, 0);
    const totalInteractions = totalChats + totalComments;
    const uniqueLoggedDates = new Set(filteredReports.map((r) => r.date)).size;
    const dayDivisor = Math.max(1, uniqueLoggedDates);

    const activePagesCount = pages.filter((p) => p.isActive).length;
    const loggedTodayPageIds = new Set(
      reports.filter((r) => r.date === today).map((r) => r.pageId),
    );
    const todayChatTotal = reports
      .filter((r) => r.date === today && (selectedPageId === 'all' || r.pageId === selectedPageId))
      .reduce((sum, r) => sum + r.chatCount, 0);
    const todayCommentTotal = reports
      .filter((r) => r.date === today && (selectedPageId === 'all' || r.pageId === selectedPageId))
      .reduce((sum, r) => sum + r.commentCount, 0);

    const chatShare = totalInteractions > 0 ? Math.round((totalChats / totalInteractions) * 100) : 0;
    const commentShare = totalInteractions > 0 ? 100 - chatShare : 0;

    return {
      totalChats,
      totalComments,
      totalInteractions,
      avgChatsPerDay: Math.round(totalChats / dayDivisor),
      avgCommentsPerDay: Math.round(totalComments / dayDivisor),
      uniqueLoggedDates,
      activePagesCount,
      loggedTodayCount: loggedTodayPageIds.size,
      todayChatTotal,
      todayCommentTotal,
      chatShare,
      commentShare,
    };
  }, [filteredReports, pages, reports, today, selectedPageId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse" />
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 h-80 animate-pulse" />
      </div>
    );
  }

  if (pages.length === 0) {
    return (
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center max-w-2xl mx-auto mt-6">
        <div className="flex justify-center mb-4">
          <Dashboard3D className="w-14 h-14 icon-3d-float" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">
          ចាប់ផ្ដើមតាមដានរបាយការណ៍ Page Facebook របស់អ្នក
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto leading-relaxed">
          អ្នកអាចភ្ជាប់ Page Facebook ដោយផ្ទាល់ដើម្បីទាញទិន្នន័យ Chat និង Comment រៀងរាល់ថ្ងៃដោយស្វ័យប្រវត្តិ ឬបង្កើត Page ដោយដៃ។
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={onNavigatePages}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            <Link3D className="w-5 h-5" />
            ភ្ជាប់ Page Facebook ផ្ទាល់
          </button>
          <button
            type="button"
            onClick={onOpenNewPage}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FolderPlus3D className="w-5 h-5" />
            បន្ថែម Page ដោយដៃ
          </button>
          <button
            type="button"
            onClick={() => void onSeedSample()}
            disabled={seeding}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Database3D className="w-5 h-5" />
            {seeding ? 'កំពុងបញ្ចូល...' : 'បញ្ចូលទិន្នន័យសាកល្បង'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar */}
      <div
        className="animate-card-in flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        style={{ ['--stagger' as string]: 0 }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="ជ្រើសរើស Page Facebook"
            value={selectedPageId}
            onChange={(e) => setSelectedPageId(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
          >
            <option value="all">គ្រប់ Page ទាំងអស់ ({pages.length})</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => handleSelectDateRange(opt.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  dateRange === opt.key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {fbConnected && hasLinkedFbPages ? (
            <>
              <button
                type="button"
                onClick={onToggleLiveSync}
                className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                  liveSyncEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {liveSyncEnabled ? (
                  <span className="inline-flex items-center gap-1.5">
                    <LivePulse3D className="w-4 h-4" />
                    <span
                      className={`w-2 h-2 rounded-full bg-emerald-500 ${
                        liveSyncing ? 'animate-ping' : 'animate-pulse'
                      }`}
                    />
                  </span>
                ) : (
                  <LivePulse3D className="w-4 h-4 opacity-50" />
                )}
                <span>
                  {liveSyncEnabled ? 'Live Sync: បើក (Real-time)' : 'Live Sync: បិទ'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void onSyncNow(syncDays)}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
              >
                <Sync3D className="w-4 h-4" spin={syncing} />
                <span>
                  {syncing ? 'កំពុងទាញទិន្នន័យ...' : `ទាញទិន្នន័យ FB (${activeRangeLabel})`}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onNavigatePages}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
            >
              <Link3D className="w-4 h-4" />
              <span>ភ្ជាប់ Facebook Auto-Sync</span>
            </button>
          )}
          <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {lastLiveSyncAt ? `Live: ${formatTimeOnly(lastLiveSyncAt)} · ` : ''}
            {formatDisplayDate(start)} – {formatDisplayDate(end)}
          </span>
        </div>
      </div>

      {syncMessage && (
        <div className="animate-card-in bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-800">
          {syncMessage}
        </div>
      )}

      {/* Dedicated Missed-SLA (>=15m) Album placed on OverviewView */}
      <MissedSlaAlbumCard
        alerts={missedAlerts}
        pagesById={pagesById}
        interactionsById={interactionsById}
        selectedPageId={selectedPageId}
        nowMs={nowMs}
        onInspectAlert={onInspectConversation}
        onRequestDeleteAlert={onRequestDeleteMissedAlert}
        onRequestClearAlerts={onRequestClearMissedAlerts}
      />

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-5"
          style={{ ['--stagger' as string]: 1 }}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុបអ្នកចូល Chat</span>
            <Chat3D className="w-7 h-7" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalChats)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>
              មធ្យម{' '}
              <strong className="font-mono tabular-nums text-slate-700">
                {formatNumber(kpis.avgChatsPerDay)}
              </strong>
              /ថ្ងៃ
            </span>
            <span aria-hidden="true">·</span>
            <span>
              ថ្ងៃនេះ{' '}
              <strong className="font-mono tabular-nums text-blue-700">
                {formatNumber(kpis.todayChatTotal)}
              </strong>
            </span>
          </div>
        </div>

        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-5"
          style={{ ['--stagger' as string]: 2 }}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុប Comment</span>
            <Comment3D className="w-7 h-7" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalComments)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>
              មធ្យម{' '}
              <strong className="font-mono tabular-nums text-slate-700">
                {formatNumber(kpis.avgCommentsPerDay)}
              </strong>
              /ថ្ងៃ
            </span>
            <span aria-hidden="true">·</span>
            <span>
              ថ្ងៃនេះ{' '}
              <strong className="font-mono tabular-nums text-teal-700">
                {formatNumber(kpis.todayCommentTotal)}
              </strong>
            </span>
          </div>
        </div>

        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-5"
          style={{ ['--stagger' as string]: 3 }}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>សរុបអន្តរកម្ម (Chat + Comment)</span>
            <Users3D className="w-7 h-7" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {formatNumber(kpis.totalInteractions)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>
              Chat{' '}
              <strong className="font-mono tabular-nums text-slate-700">{kpis.chatShare}%</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Comment{' '}
              <strong className="font-mono tabular-nums text-slate-700">
                {kpis.commentShare}%
              </strong>
            </span>
          </div>
        </div>

        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-5"
          style={{ ['--stagger' as string]: 4 }}
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>ការកត់ត្រាថ្ងៃនេះ</span>
            <Reports3D className="w-7 h-7" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {kpis.loggedTodayCount} / {kpis.activePagesCount}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <span>Page បានកត់ត្រាថ្ងៃនេះ</span>
            <span aria-hidden="true">·</span>
            <span>
              សរុប{' '}
              <strong className="font-mono tabular-nums text-slate-700">
                {kpis.uniqueLoggedDates}
              </strong>{' '}
              ថ្ងៃ
            </span>
          </div>
        </div>
      </div>

      {/* Daily Trend Chart */}
      <DailyTrendChart data={chartData} />

      {/* Split Pages Quick-Access Cards */}
      <section aria-label="ទំព័រវិភាគទិន្នន័យលម្អិត" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-800">
            ទំព័រវិភាគលម្អិតដាច់ដោយឡែក ({activeRangeLabel})
          </h2>
          <span className="text-xs text-slate-500">
            ចុចដើម្បីបើកពិនិត្យទិន្នន័យលម្អិតតាមផ្នែកនីមួយៗ
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={onNavigatePageSummary}
            className="animate-card-in card-hover-lift text-left bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <Briefcase3D className="w-9 h-9 shrink-0" />
              <ArrowUpRight3D className="w-5 h-5 text-blue-600 shrink-0" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                សង្ខេបតាម Page Facebook នីមួយៗ
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                ពិនិត្យចំនួន Chat, Comment ថ្ងៃនេះ និងសរុបសម្រាប់ Page ទាំង {formatNumber(pages.length)}។
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums font-semibold text-blue-700 pt-2 border-t border-slate-100">
              {formatNumber(pages.length)} Page Facebook
            </div>
          </button>

          <button
            type="button"
            onClick={onNavigateAutoReports}
            className="animate-card-in card-hover-lift text-left bg-white border border-slate-200 hover:border-indigo-300 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <Zap3D className="w-9 h-9 shrink-0" />
              <ArrowUpRight3D className="w-5 h-5 text-indigo-600 shrink-0" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                របាយការណ៍ប្រចាំថ្ងៃថ្មីៗ (ស្វ័យប្រវត្តិ)
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                ពិនិត្យទិន្នន័យ Chat និង Comment ប្រចាំថ្ងៃថ្មីៗតាមកាលបរិច្ឆេទនីមួយៗ។
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums font-semibold text-indigo-700 pt-2 border-t border-slate-100">
              {formatNumber(filteredReports.length)} របាយការណ៍ក្នុងចន្លោះពេលនេះ
            </div>
          </button>

          <button
            type="button"
            onClick={onNavigateResponderReport}
            className="animate-card-in card-hover-lift text-left bg-white border border-slate-200 hover:border-rose-300 rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors"
          >
            <div className="flex items-start justify-between gap-3">
              <Clock3D className="w-9 h-9 shrink-0" />
              <ArrowUpRight3D className="w-5 h-5 text-rose-600 shrink-0" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                របាយការណ៍ឈ្មោះ «អ្នក Comment, Chat និង អ្នកឆ្លើយតប» (ស្វ័យប្រវត្តិ)
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                តាមដានល្បឿន Live ១ វិនាទី និងអាល់ប៊ុមកំណត់ត្រាមិន Reply (≥ ១៥ នាទី)។
              </p>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs font-mono tabular-nums">
              <span className="font-semibold text-teal-700">
                {formatNumber(filteredInteractions.length)} សកម្មភាព
              </span>
              {scopedMissedAlertsCount > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-bold">
                  <Album3D className="w-3.5 h-3.5" />
                  {formatNumber(scopedMissedAlertsCount)} ដង (≥១៥នាទី)
                </span>
              )}
            </div>
          </button>
        </div>
      </section>
    </div>
  );
}
