import { useMemo, useState } from 'react';
import { Download3D, FilePlus3D, Search3D, Trash3D, Users3D } from './Icons3D';
import { exportReportsToCsv } from '../lib/csvExport';
import { formatDisplayDate, formatNumber } from '../lib/dateUtils';
import type { DailyReport, FacebookPage, PageInteraction } from '../types/report';

interface DailyReportsViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  interactions: PageInteraction[];
  loading: boolean;
  onOpenLogReport: (pageId?: string, date?: string) => void;
  onInspectPageInteractions: (pageId: string, date: string) => void;
  onRequestDeleteReport: (report: DailyReport) => void;
  onRequestDeleteAllReports: (reports: DailyReport[]) => void;
}

export function DailyReportsView({
  pages,
  reports,
  interactions,
  loading,
  onOpenLogReport,
  onInspectPageInteractions,
  onRequestDeleteReport,
  onRequestDeleteAllReports,
}: DailyReportsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pageFilter, setPageFilter] = useState<string>('all');
  const [monthFilter, setMonthFilter] = useState<string>('all');

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    reports.forEach((r) => {
      if (r.date.length >= 7) {
        months.add(r.date.slice(0, 7));
      }
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (pageFilter !== 'all' && r.pageId !== pageFilter) return false;
      if (monthFilter !== 'all' && !r.date.startsWith(monthFilter)) return false;
      if (q) {
        const hay = `${r.pageName} ${r.date} ${r.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, pageFilter, monthFilter, searchQuery]);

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

  const interactionCountByPageDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of interactions) {
      const key = `${item.pageId}_${item.date}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [interactions]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Filter & Export Bar */}
      <div
        className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
        style={{ '--stagger': 0 } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search3D className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ស្វែងរកតាមឈ្មោះ Page ឬកំណត់ចំណាំ..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </div>

          <select
            aria-label="ត្រងតាម Page"
            value={pageFilter}
            onChange={(e) => setPageFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
          >
            <option value="all">គ្រប់ Page ទាំងអស់</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="ត្រងតាមខែ"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
          >
            <option value="all">គ្រប់ខែទាំងអស់</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => exportReportsToCsv(filteredReports)}
            disabled={filteredReports.length === 0}
            className="btn-animated inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download3D className="w-4 h-4" />
            ទាញយក CSV
          </button>
          <button
            type="button"
            onClick={() => onRequestDeleteAllReports(filteredReports)}
            disabled={filteredReports.length === 0}
            className="btn-animated inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash3D className="w-4 h-4" />
            លុបទាំងអស់
          </button>
          <button
            type="button"
            onClick={() => onOpenLogReport(pageFilter !== 'all' ? pageFilter : undefined)}
            disabled={pages.length === 0}
            className="btn-animated inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 shadow-sm"
          >
            <FilePlus3D className="w-4 h-4" />
            កត់ត្រាថ្មី
          </button>
        </div>
      </div>

      {/* Summary line */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 px-1">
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
        <span aria-hidden="true">·</span>
        <span>
          សរុបរួម: <strong className="font-mono tabular-nums text-slate-900">{formatNumber(totals.chats + totals.comments)}</strong>
        </span>
      </div>

      {/* Reports Data Grid */}
      {filteredReports.length === 0 ? (
        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-10 text-center"
          style={{ '--stagger': 1 } as React.CSSProperties}
        >
          <p className="text-sm font-medium text-slate-800">
            មិនមានរបាយការណ៍ប្រចាំថ្ងៃត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ
          </p>
          <p className="text-xs text-slate-500 mt-1">
            សូមផ្លាស់ប្តូរការត្រង ឬចុចប៊ូតុងកត់ត្រាថ្មីដើម្បីបញ្ចូលទិន្នន័យ។
          </p>
        </div>
      ) : (
        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={{ '--stagger': 1 } as React.CSSProperties}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">កាលបរិច្ឆេទ</th>
                  <th className="py-2.5 px-4">Page Facebook</th>
                  <th className="py-2.5 px-4 text-right">អ្នកចូល Chat</th>
                  <th className="py-2.5 px-4 text-right">Comment</th>
                  <th className="py-2.5 px-4 text-right">សរុប</th>
                  <th className="py-2.5 px-4">កំណត់ចំណាំ</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredReports.map((report, idx) => (
                  <tr
                    key={report.id}
                    className="animate-row-in list-row-animated"
                    style={{ '--stagger': idx } as React.CSSProperties}
                  >
                    <td className="py-2.5 px-5 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-xs text-slate-700">
                        {formatDisplayDate(report.date)}
                      </div>
                      {report.syncSource === 'facebook' && (
                        <div className="text-[11px] text-blue-600 mt-0.5">Facebook Auto</div>
                      )}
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
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatNumber(report.chatCount + report.commentCount)}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate" title={report.note}>
                      {report.note || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onInspectPageInteractions(report.pageId, report.date)}
                          className="btn-animated inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors whitespace-nowrap shrink-0"
                          title="មើលឈ្មោះអ្នក Comment / Chat"
                        >
                          <Users3D className="w-4 h-4" />
                          <span>
                            មើលឈ្មោះ
                            {(interactionCountByPageDate.get(`${report.pageId}_${report.date}`) ?? 0) > 0
                              ? ` (${formatNumber(interactionCountByPageDate.get(`${report.pageId}_${report.date}`) ?? 0)})`
                              : ''}
                          </span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
