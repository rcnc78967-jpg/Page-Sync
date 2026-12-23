import { useMemo, useState } from 'react';
import {
  ArrowUpRight3D,
  Download3D,
  Link3D,
  LivePulse3D,
  Reports3D,
  Search3D,
  Sync3D,
  Users3D,
} from './Icons3D';
import { type MediaPreviewRequest } from './InteractionContentCell';
import { PageInteractionsModal } from './PageInteractionsModal';
import { exportReportsToCsv } from '../lib/csvExport';
import {
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  type DateRangeKey,
} from '../lib/dateUtils';
import type { DailyReport, FacebookPage, PageInteraction } from '../types/report';

interface AutoDailyReportsViewProps {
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

export function AutoDailyReportsView({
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
}: AutoDailyReportsViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('1d');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedInteractionModal, setSelectedInteractionModal] = useState<{
    page: FacebookPage;
    focusDate?: string;
  } | null>(null);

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

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    pages.forEach((p) => map.set(p.id, p));
    return map;
  }, [pages]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (r.date < start || r.date > end) return false;
      if (selectedPageId !== 'all' && r.pageId !== selectedPageId) return false;
      if (q) {
        const hay = `${r.pageName} ${r.date} ${r.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, start, end, selectedPageId, searchQuery]);

  const totals = useMemo(() => {
    return filteredReports.reduce(
      (acc, r) => {
        acc.chats += r.chatCount;
        acc.comments += r.commentCount;
        return acc;
      },
      { chats: 0, comments: 0 },
    );
  }, [filteredReports]);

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
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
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

            <div className="relative min-w-[200px]">
              <Search3D className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ស្វែងរកតាមឈ្មោះ Page ឬថ្ងៃ..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

            <button
              type="button"
              onClick={() => exportReportsToCsv(filteredReports)}
              disabled={filteredReports.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download3D className="w-4 h-4" />
              <span>ទាញយក CSV</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              បង្ហាញ <strong className="font-mono tabular-nums text-slate-900">{filteredReports.length}</strong> របាយការណ៍
            </span>
            <span aria-hidden="true">·</span>
            <span>
              សរុប Chat: <strong className="font-mono tabular-nums text-blue-700">{formatNumber(totals.chats)}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              សរុប Comment: <strong className="font-mono tabular-nums text-teal-700">{formatNumber(totals.comments)}</strong>
            </span>
          </div>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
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

      {/* Automatic Recent Daily Reports */}
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              របាយការណ៍ប្រចាំថ្ងៃថ្មីៗ (ស្វ័យប្រវត្តិ)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              បង្ហាញទិន្នន័យអ្នកចូល Chat និង Comment ប្រចាំថ្ងៃថ្មីៗតាម Page នីមួយៗ ({activeRangeLabel})
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateReports}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
          >
            <span>មើលរបាយការណ៍ទាំងអស់</span>
            <ArrowUpRight3D className="w-4 h-4" />
          </button>
        </div>

        {filteredReports.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="flex justify-center">
              <Reports3D className="w-11 h-11 icon-3d-float" />
            </div>
            <p className="text-sm font-medium text-slate-800">
              មិនទាន់មានរបាយការណ៍ប្រចាំថ្ងៃក្នុងចន្លោះពេលនេះទេ
            </p>
            <p className="text-xs text-slate-500">
              {fbConnected && hasLinkedFbPages
                ? 'សូមចុច «ទាញទិន្នន័យ FB» ខាងលើ ដើម្បីទាញរបាយការណ៍ថ្មីៗដោយស្វ័យប្រវត្តិ។'
                : 'សូមភ្ជាប់ Facebook ឬចុច «កត់ត្រារបាយការណ៍ថ្ងៃនេះ» ដើម្បីបញ្ចូលទិន្នន័យ។'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">កាលបរិច្ឆេទ</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4 text-right">អ្នកចូល Chat</th>
                  <th className="py-2.5 px-4 text-right">Comment</th>
                  <th className="py-2.5 px-4 text-right">សរុប</th>
                  <th className="py-2.5 px-4">ប្រភព</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredReports.map((report, idx) => {
                  const pageObj = pagesById.get(report.pageId);
                  const total = report.chatCount + report.commentCount;
                  return (
                    <tr
                      key={report.id}
                      className="animate-row-in list-row-animated"
                      style={{ ['--stagger' as string]: idx }}
                    >
                      <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-700">
                        {formatDisplayDate(report.date)}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {report.pageName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                        {formatNumber(report.chatCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-teal-700">
                        {formatNumber(report.commentCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-800">
                        {formatNumber(total)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap text-xs">
                        {report.syncSource === 'facebook' ? (
                          <span className="text-blue-700 font-medium">Facebook Auto</span>
                        ) : (
                          <span className="text-slate-600">ដោយដៃ</span>
                        )}
                      </td>
                      <td className="py-2.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {pageObj ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedInteractionModal({ page: pageObj, focusDate: report.date })
                              }
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
                            >
                              <Users3D className="w-4 h-4" />
                              <span>មើលឈ្មោះ</span>
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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
