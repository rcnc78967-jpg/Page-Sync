import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight3D,
  Link3D,
  LivePulse3D,
  Pages3D,
  Sync3D,
  Users3D,
} from './Icons3D';
import { type MediaPreviewRequest } from './InteractionContentCell';
import { PageInteractionsModal } from './PageInteractionsModal';
import {
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  getTodayDateString,
  type DateRangeKey,
} from '../lib/dateUtils';
import type { DailyReport, FacebookPage, PageInteraction } from '../types/report';

interface PageSummaryViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  interactions: PageInteraction[];
  loading: boolean;
  fbConnected: boolean;
  syncing: boolean;
  liveSyncEnabled: boolean;
  liveSyncing: boolean;
  lastLiveSyncAt: string | null;
  syncMessage: string | null;
  onSyncNow: (days: number) => Promise<void>;
  onSyncPage: (page: FacebookPage, days: number) => Promise<void>;
  onToggleLiveSync: () => void;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onNavigatePages: () => void;
  onNavigateReports: () => void;
  onRequestDeleteInteraction: (interaction: PageInteraction) => void;
  onRequestDeleteAllInteractions: (items: PageInteraction[], label: string) => void;
  onInspectConversation: (interaction: PageInteraction) => void;
  onPreviewMedia: (media: MediaPreviewRequest) => void;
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

export function PageSummaryView({
  pages,
  reports,
  interactions,
  loading,
  fbConnected,
  syncing,
  liveSyncEnabled,
  liveSyncing,
  lastLiveSyncAt,
  syncMessage,
  onSyncNow,
  onSyncPage,
  onToggleLiveSync,
  onAutoSyncRange,
  onNavigatePages,
  onNavigateReports,
  onRequestDeleteInteraction,
  onRequestDeleteAllInteractions,
  onInspectConversation,
  onPreviewMedia,
}: PageSummaryViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('1d');
  const [selectedInteractionModal, setSelectedInteractionModal] = useState<{
    page: FacebookPage;
    focusDate?: string;
  } | null>(null);

  const today = getTodayDateString();
  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const hasLinkedFbPages = useMemo(
    () => pages.some((p) => p.isActive && Boolean(p.fbPageId)),
    [pages],
  );
  const syncDays = dateRange === '1d' ? 2 : getDaysCountForRange(dateRange);
  const activeRangeLabel = RANGE_OPTIONS.find((r) => r.key === dateRange)?.label ?? '';

  useEffect(() => {
    if (!fbConnected || !hasLinkedFbPages) return;
    onAutoSyncRange(syncDays, selectedPageId !== 'all' ? selectedPageId : undefined);
  }, [fbConnected, hasLinkedFbPages, syncDays, selectedPageId, onAutoSyncRange]);

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (r.date < start || r.date > end) return false;
      if (selectedPageId !== 'all' && r.pageId !== selectedPageId) return false;
      return true;
    });
  }, [reports, start, end, selectedPageId]);

  const scopedPages = useMemo(() => {
    if (selectedPageId === 'all') return pages;
    return pages.filter((p) => p.id === selectedPageId);
  }, [pages, selectedPageId]);

  const pageSummaries = useMemo(() => {
    return scopedPages.map((page) => {
      const pageReports = filteredReports.filter((r) => r.pageId === page.id);
      const totalChats = pageReports.reduce((sum, r) => sum + r.chatCount, 0);
      const totalComments = pageReports.reduce((sum, r) => sum + r.commentCount, 0);
      const loggedDays = pageReports.length;
      const avgChats = loggedDays > 0 ? Math.round(totalChats / loggedDays) : 0;
      const todayReport = reports.find((r) => r.pageId === page.id && r.date === today);
      const interactionCount = interactions.filter(
        (item) => item.pageId === page.id && item.date >= start && item.date <= end,
      ).length;

      return {
        page,
        totalChats,
        totalComments,
        avgChats,
        todayReport,
        interactionCount,
      };
    });
  }, [scopedPages, filteredReports, reports, interactions, today, start, end]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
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

          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDateRange(opt.key)}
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
                <span>{liveSyncEnabled ? 'Live Sync: បើក (Real-time)' : 'Live Sync: បិទ'}</span>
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

      {/* Page Performance Breakdown */}
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              សង្ខេបតាម Page Facebook នីមួយៗ
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ទិន្នន័យថ្ងៃនេះ និងផលបូកក្នុងចន្លោះពេលដែលបានជ្រើសរើស ({activeRangeLabel})
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateReports}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            <span>មើលតារាងប្រចាំថ្ងៃ</span>
            <ArrowUpRight3D className="w-4 h-4" />
          </button>
        </div>

        {pageSummaries.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="flex justify-center">
              <Pages3D className="w-11 h-11 icon-3d-float" />
            </div>
            <p className="text-sm font-medium text-slate-800">
              មិនទាន់មាន Page Facebook ត្រូវតាមដានទេ
            </p>
            <button
              type="button"
              onClick={onNavigatePages}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
            >
              ទៅកាន់ទំព័រគ្រប់គ្រង Page
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4 text-right">Chat ថ្ងៃនេះ</th>
                  <th className="py-2.5 px-4 text-right">Comment ថ្ងៃនេះ</th>
                  <th className="py-2.5 px-4 text-right">សរុប Chat</th>
                  <th className="py-2.5 px-4 text-right">សរុប Comment</th>
                  <th className="py-2.5 px-4 text-right">មធ្យម Chat/ថ្ងៃ</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pageSummaries.map(
                  ({ page, totalChats, totalComments, avgChats, todayReport, interactionCount }, idx) => {
                    const targetMet = page.dailyChatTarget > 0 && avgChats >= page.dailyChatTarget;
                    return (
                      <tr
                        key={page.id}
                        className="animate-row-in list-row-animated"
                        style={{ ['--stagger' as string]: idx }}
                      >
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900">{page.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                            <span>{page.category}</span>
                            {page.fbPageId && page.autoSyncEnabled && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-blue-600">Auto-Sync</span>
                              </>
                            )}
                            {!page.isActive && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-700">ផ្អាកតាមដាន</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {todayReport ? (
                            <span className="font-semibold text-blue-700">
                              {formatNumber(todayReport.chatCount)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          {todayReport ? (
                            <span className="font-semibold text-teal-700">
                              {formatNumber(todayReport.commentCount)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {formatNumber(totalChats)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                          {formatNumber(totalComments)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <span className={targetMet ? 'text-emerald-700 font-medium' : 'text-slate-700'}>
                            {formatNumber(avgChats)}
                          </span>
                          {page.dailyChatTarget > 0 && (
                            <span className="text-xs text-slate-400">
                              {' '}
                              / {formatNumber(page.dailyChatTarget)}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedInteractionModal({ page })}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0"
                            >
                              <Users3D className="w-4 h-4" />
                              <span>ឈ្មោះអ្នក Comment / Chat</span>
                              <span className="font-mono tabular-nums">
                                ({formatNumber(interactionCount)})
                              </span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedInteractionModal && (
        <PageInteractionsModal
          page={selectedInteractionModal.page}
          interactions={interactions}
          initialRange={dateRange}
          focusDate={selectedInteractionModal.focusDate}
          fbConnected={fbConnected}
          syncing={syncing}
          onSyncPage={onSyncPage}
          onAutoSyncPageRange={(page, days) => onAutoSyncRange(days, page.id)}
          onRequestDeleteInteraction={onRequestDeleteInteraction}
          onRequestDeleteAllInteractions={onRequestDeleteAllInteractions}
          onInspectConversation={onInspectConversation}
          onPreviewMedia={onPreviewMedia}
          onClose={() => setSelectedInteractionModal(null)}
        />
      )}
    </div>
  );
}
