import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight3D,
  Chat3D,
  Clock3D,
  Comment3D,
  Download3D,
  ExternalLink3D,
  Eye3D,
  Link3D,
  LivePulse3D,
  Search3D,
  Sync3D,
  Trash3D,
} from './Icons3D';
import {
  InteractionContentCell,
  type MediaPreviewRequest,
} from './InteractionContentCell';
import { ResponseSpeedCell } from './ResponseSpeedCell';
import { exportInteractionsToCsv } from '../lib/csvExport';
import {
  formatDisplayDate,
  formatNumber,
  getDateRangeBounds,
  getDaysCountForRange,
  type DateRangeKey,
} from '../lib/dateUtils';
import {
  computeResponseOverviewStats,
  evaluateResponse,
  formatDurationKhmer,
  formatExactDateTime,
  summarizeResponders,
} from '../lib/responseTime';
import type { FacebookPage, PageInteraction } from '../types/report';

interface AutoResponderReportViewProps {
  pages: FacebookPage[];
  interactions: PageInteraction[];
  loading: boolean;
  fbConnected: boolean;
  syncing: boolean;
  liveSyncEnabled: boolean;
  liveSyncing: boolean;
  lastLiveSyncAt: string | null;
  syncMessage: string | null;
  onSyncNow: (days: number) => Promise<void>;
  onToggleLiveSync: () => void;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onNavigatePages: () => void;
  onNavigateInteractions: () => void;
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

type TypeFilter = 'all' | 'comment' | 'chat' | 'replied' | 'fast' | 'slow' | 'missed';
type ViewMode = 'timeline' | 'responders' | 'people';

function formatTimeOnly(isoStr: string | null): string {
  if (!isoStr) return '';
  const ms = Date.parse(isoStr);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

function cleanRealName(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === 'អ្នកប្រើប្រាស់ (A)' || trimmed === 'អ្នកប្រើប្រាស់ (B)') {
    return fallback;
  }
  return trimmed;
}

export function AutoResponderReportView({
  pages,
  interactions,
  loading,
  fbConnected,
  syncing,
  liveSyncEnabled,
  liveSyncing,
  lastLiveSyncAt,
  syncMessage,
  onSyncNow,
  onToggleLiveSync,
  onAutoSyncRange,
  onNavigatePages,
  onNavigateInteractions,
  onRequestDeleteAllInteractions,
  onInspectConversation,
  onPreviewMedia,
}: AutoResponderReportViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('1d');
  const [searchQuery, setSearchQuery] = useState('');
  const [interactionTypeFilter, setInteractionTypeFilter] = useState<TypeFilter>('all');
  const [interactionViewMode, setInteractionViewMode] = useState<ViewMode>('timeline');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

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

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    pages.forEach((p) => map.set(p.id, p));
    return map;
  }, [pages]);

  const filteredInteractions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return interactions.filter((item) => {
      if (item.date < start || item.date > end) return false;
      if (selectedPageId !== 'all' && item.pageId !== selectedPageId) return false;
      if (q) {
        const displayPage = pagesById.get(item.pageId)?.name ?? item.pageName;
        const hay =
          `${item.actorName} ${item.responderName} ${item.replyToName} ${item.message} ${item.replyMessage} ${displayPage} ${item.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [interactions, start, end, selectedPageId, searchQuery, pagesById]);

  const responseStats = useMemo(
    () => computeResponseOverviewStats(filteredInteractions, nowMs),
    [filteredInteractions, nowMs],
  );

  const interactionTypeCounts = useMemo(() => {
    let comment = 0;
    let chat = 0;
    let replied = 0;
    for (const item of filteredInteractions) {
      if (item.interactionType === 'chat') chat += 1;
      else comment += 1;
      if (item.responderName || item.replyToName) replied += 1;
    }
    return {
      total: filteredInteractions.length,
      comment,
      chat,
      replied,
      fast: responseStats.fastCount,
      slow: responseStats.slowCount,
      missed: responseStats.missedCount,
    };
  }, [filteredInteractions, responseStats]);

  const scopedInteractions = useMemo(() => {
    if (interactionTypeFilter === 'all') return filteredInteractions;
    if (interactionTypeFilter === 'replied') {
      return filteredInteractions.filter((item) => Boolean(item.responderName || item.replyToName));
    }
    if (
      interactionTypeFilter === 'fast' ||
      interactionTypeFilter === 'slow' ||
      interactionTypeFilter === 'missed'
    ) {
      return filteredInteractions.filter((item) => {
        const ev = evaluateResponse(item, nowMs);
        return ev.isIncomingInquiry && ev.tier === interactionTypeFilter;
      });
    }
    return filteredInteractions.filter((item) => item.interactionType === interactionTypeFilter);
  }, [filteredInteractions, interactionTypeFilter, nowMs]);

  const responderSummaries = useMemo(
    () => summarizeResponders(scopedInteractions, pagesById, nowMs),
    [scopedInteractions, pagesById, nowMs],
  );

  const unrepliedItems = useMemo(
    () => scopedInteractions.filter((item) => !item.replyToName && !item.responderName),
    [scopedInteractions],
  );

  const personSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        actorName: string;
        pageName: string;
        commentCount: number;
        chatCount: number;
        totalCount: number;
        latestMessage: string;
        latestResponderName: string;
        latestReplyToName: string;
        latestOccurredAt: string;
        latestDate: string;
        latestPermalink: string;
        latestItem: PageInteraction;
      }
    >();
    for (const item of scopedInteractions) {
      const displayPage = pagesById.get(item.pageId)?.name ?? item.pageName;
      const actorReal = cleanRealName(item.actorName, 'អតិថិជន');
      const responderReal = cleanRealName(item.responderName, '');
      const actorKey = `${item.pageId}::${item.actorId || actorReal}`;
      const existing = map.get(actorKey);
      const baseTime = item.occurredAt || item.date;
      const timeVal = item.repliedAt && item.repliedAt > baseTime ? item.repliedAt : baseTime;
      if (!existing) {
        map.set(actorKey, {
          key: actorKey,
          actorName: actorReal,
          pageName: displayPage,
          commentCount: item.interactionType === 'comment' ? 1 : 0,
          chatCount: item.interactionType === 'chat' ? 1 : 0,
          totalCount: 1,
          latestMessage: item.message,
          latestResponderName: responderReal,
          latestReplyToName: item.replyToName || '',
          latestOccurredAt: timeVal,
          latestDate: item.date,
          latestPermalink: item.permalinkUrl,
          latestItem: item,
        });
      } else {
        if (item.interactionType === 'comment') existing.commentCount += 1;
        else existing.chatCount += 1;
        existing.totalCount += 1;
        const existingTimeVal = existing.latestOccurredAt || existing.latestDate;
        if (timeVal > existingTimeVal) {
          existing.latestOccurredAt = timeVal;
          existing.latestDate = item.date;
          existing.latestItem = item;
          if (item.message) existing.latestMessage = item.message;
          if (responderReal) existing.latestResponderName = responderReal;
          if (item.replyToName) existing.latestReplyToName = item.replyToName;
          if (item.permalinkUrl) existing.latestPermalink = item.permalinkUrl;
        } else {
          if (!existing.latestResponderName && responderReal) {
            existing.latestResponderName = responderReal;
          }
          if (!existing.latestReplyToName && item.replyToName) {
            existing.latestReplyToName = item.replyToName;
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      (b.latestOccurredAt || b.latestDate).localeCompare(a.latestOccurredAt || a.latestDate),
    );
  }, [scopedInteractions, pagesById]);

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

            <div className="relative min-w-[200px]">
              <Search3D className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ស្វែងរកតាមឈ្មោះ សារ ឬ Page..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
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
      </div>

      {syncMessage && (
        <div className="animate-card-in bg-blue-50 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-blue-800">
          {syncMessage}
        </div>
      )}

      {/* Automatic Commenter, Chatter & Responder Tracking Report */}
      <div className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex flex-col gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                របាយការណ៍ឈ្មោះ «ឈ្មោះអ្នក Comment, អ្នក Chat និង អ្នកឆ្លើយតប» (ស្វ័យប្រវត្តិ)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ទាញឈ្មោះអ្នក Comment (
                <span className="font-mono tabular-nums font-medium text-teal-700">
                  {formatNumber(interactionTypeCounts.comment)}
                </span>
                ), អ្នក Chat (
                <span className="font-mono tabular-nums font-medium text-blue-700">
                  {formatNumber(interactionTypeCounts.chat)}
                </span>
                ) និង តាមដានល្បឿនអ្នកឆ្លើយតប (Reply) ដោយស្វ័យប្រវត្តិ ({activeRangeLabel})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  exportInteractionsToCsv(
                    selectedPageId === 'all'
                      ? 'គ្រប់ Page ទាំងអស់'
                      : pagesById.get(selectedPageId)?.name ?? 'Page Facebook',
                    scopedInteractions,
                  )
                }
                disabled={scopedInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download3D className="w-4 h-4" />
                <span>ទាញយក CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onRequestDeleteAllInteractions(
                    scopedInteractions,
                    `${
                      selectedPageId === 'all'
                        ? 'គ្រប់ Page ទាំងអស់'
                        : pagesById.get(selectedPageId)?.name ?? 'Page Facebook'
                    } (${activeRangeLabel})`,
                  )
                }
                disabled={scopedInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Trash3D className="w-4 h-4" />
                <span>លុបសកម្មភាពទាំងអស់</span>
              </button>
              <button
                type="button"
                onClick={onNavigateInteractions}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0"
              >
                <span>មើលរបាយការណ៍ឈ្មោះទាំងអស់</span>
                <ArrowUpRight3D className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Responder Speed SLA Summary Strip */}
          {responseStats.totalInquiries > 0 && (
            <div className="bg-slate-50/80 border border-slate-200/80 rounded-lg px-3.5 py-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-slate-700">
                  <Clock3D className="w-4 h-4" />
                  <span>តាមដានល្បឿនឆ្លើយតប (Reply) ជាមួយអតិថិជន (រាប់ល្បឿន ១ វិនាទី)៖</span>
                </div>
                <div className="text-[11px] text-slate-500">
                  រាប់បន្ត ១វិនាទី, ២វិនាទី, ៣វិនាទី... រហូតដល់ Reply រួចត្រឡប់រាប់ 0 · ≥ ១៥ នាទី កត់ចូលអាល់ប៊ុម
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'fast' ? 'all' : 'fast'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 ${
                    interactionTypeFilter === 'fast'
                      ? 'bg-emerald-50 border-emerald-300'
                      : 'bg-white border-slate-200 hover:border-emerald-300'
                  }`}
                >
                  <div className="text-[11px] text-emerald-700 font-medium">Reply លឿន (0–5 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.fastCount)}
                  </div>
                </button>
                <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[11px] text-sky-700 font-medium">មធ្យម (5–10 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.moderateCount)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'slow' ? 'all' : 'slow'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 ${
                    interactionTypeFilter === 'slow'
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-white border-slate-200 hover:border-amber-300'
                  }`}
                >
                  <div className="text-[11px] text-amber-700 font-medium">Reply យឺត (10–15 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatNumber(responseStats.slowCount)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setInteractionTypeFilter((prev) => (prev === 'missed' ? 'all' : 'missed'))
                  }
                  className={`text-left rounded-md border px-2.5 py-1.5 ${
                    interactionTypeFilter === 'missed'
                      ? 'bg-red-50 border-red-300'
                      : 'bg-white border-slate-200 hover:border-red-300'
                  }`}
                >
                  <div className="text-[11px] text-red-700 font-medium">មិន Reply (≥ 15 នាទី)</div>
                  <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">
                    {formatNumber(responseStats.missedCount)}
                    {responseStats.unrepliedMissedCount > 0 && (
                      <span className="text-[10px] font-normal text-red-600 ml-1">
                        ({formatNumber(responseStats.unrepliedMissedCount)} ទុកចោល)
                      </span>
                    )}
                  </div>
                </button>
                <div className="col-span-2 sm:col-span-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5">
                  <div className="text-[11px] text-slate-500 font-medium">ពេល Reply មធ្យម</div>
                  <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5 truncate">
                    {responseStats.avgResponseMs !== null
                      ? formatDurationKhmer(responseStats.avgResponseMs)
                      : '—'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { key: 'all', label: `ទាំងអស់ (${formatNumber(interactionTypeCounts.total)})` },
                  { key: 'comment', label: `អ្នក Comment (${formatNumber(interactionTypeCounts.comment)})` },
                  { key: 'chat', label: `អ្នក Chat (${formatNumber(interactionTypeCounts.chat)})` },
                  { key: 'replied', label: `មានអ្នកឆ្លើយតប (${formatNumber(interactionTypeCounts.replied)})` },
                  { key: 'fast', label: `Reply លឿន (${formatNumber(interactionTypeCounts.fast)})` },
                  { key: 'slow', label: `Reply យឺត (${formatNumber(interactionTypeCounts.slow)})` },
                  { key: 'missed', label: `មិន Reply (${formatNumber(interactionTypeCounts.missed)})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setInteractionTypeFilter(t.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    interactionTypeFilter === t.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setInteractionViewMode('timeline')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'timeline'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                បញ្ជីលម្អិត
              </button>
              <button
                type="button"
                onClick={() => setInteractionViewMode('responders')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'responders'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                តាមដានអ្នកឆ្លើយតប (Reply)
              </button>
              <button
                type="button"
                onClick={() => setInteractionViewMode('people')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  interactionViewMode === 'people'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                សង្ខេបតាមឈ្មោះ
              </button>
            </div>
          </div>
        </div>

        {scopedInteractions.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              {syncing
                ? 'កំពុងទាញឈ្មោះអ្នក Comment / Chat ពី Facebook ដោយស្វ័យប្រវត្តិ...'
                : 'មិនទាន់មានទិន្នន័យឈ្មោះអ្នក Comment ឬ Chat ក្នុងចន្លោះពេលនេះទេ'}
            </p>
            <p className="text-xs text-slate-500">
              {fbConnected && hasLinkedFbPages
                ? 'ប្រព័ន្ធនឹងទាញទិន្នន័យឈ្មោះដោយស្វ័យប្រវត្តិ ឬអ្នកអាចចុច «ទាញទិន្នន័យ FB» ខាងលើ។'
                : 'សូមភ្ជាប់គណនី Facebook ក្នុងទំព័រ «គ្រប់គ្រង Page» ដើម្បីទាញឈ្មោះអ្នក Comment / Chat ដោយស្វ័យប្រវត្តិ។'}
            </p>
          </div>
        ) : interactionViewMode === 'responders' ? (
          <div className="divide-y divide-slate-200">
            <div>
              <div className="px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  សង្ខេបល្បឿនឆ្លើយតបតាមអ្នកឆ្លើយតប (Responder)
                </span>
                <span className="text-[11px] text-slate-500">
                  សរុបអ្នកឆ្លើយតប {formatNumber(responderSummaries.length)} នាក់/Page
                </span>
              </div>
              {responderSummaries.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  មិនទាន់មានអ្នកឆ្លើយតប (Reply) ក្នុងចន្លោះពេលនេះទេ។
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-5">ឈ្មោះអ្នកឆ្លើយតប</th>
                        <th className="py-2.5 px-4">Page</th>
                        <th className="py-2.5 px-4 text-right">Reply សរុប</th>
                        <th className="py-2.5 px-4 text-right text-emerald-700">លឿន (≤5m)</th>
                        <th className="py-2.5 px-4 text-right text-sky-700">មធ្យម (5–10m)</th>
                        <th className="py-2.5 px-4 text-right text-amber-700">យឺត (10–15m)</th>
                        <th className="py-2.5 px-4 text-right text-red-700">មិន Reply (≥15m)</th>
                        <th className="py-2.5 px-4">ពេលវេលាឆ្លើយតបមធ្យម</th>
                        <th className="py-2.5 px-5">ស្ថានភាព</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {responderSummaries.map((resp, idx) => {
                        const avgMin =
                          resp.avgDurationMs !== null ? resp.avgDurationMs / 60000 : null;
                        let verdict = 'មិនមានម៉ោងវាស់';
                        let verdictClass = 'text-slate-500';
                        if (avgMin !== null) {
                          if (avgMin <= 5) {
                            verdict = 'Reply លឿន';
                            verdictClass = 'text-emerald-700 font-medium';
                          } else if (avgMin < 10) {
                            verdict = 'Reply មធ្យម';
                            verdictClass = 'text-sky-700 font-medium';
                          } else if (avgMin < 15) {
                            verdict = 'Reply យឺត';
                            verdictClass = 'text-amber-700 font-medium';
                          } else {
                            verdict = 'ហួស ≥ ១៥ នាទី (មិន Reply)';
                            verdictClass = 'text-red-700 font-medium';
                          }
                        }
                        return (
                          <tr
                            key={resp.key}
                            className="animate-row-in list-row-animated"
                            style={{ ['--stagger' as string]: idx }}
                          >
                            <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                              {cleanRealName(
                                resp.responderName,
                                resp.pageNames[0] || 'អ្នកឆ្លើយតប Page',
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-600 max-w-[180px] truncate">
                              {resp.pageNames.join(', ')}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-xs">
                              <span className="font-semibold text-slate-900">
                                {formatNumber(resp.totalReplies)}
                              </span>
                              <span className="text-[11px] text-slate-400 ml-1">
                                ({resp.chatReplies}C / {resp.commentReplies}B)
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                              {formatNumber(resp.fastCount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-700">
                              {formatNumber(resp.moderateCount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                              {formatNumber(resp.slowCount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-red-700">
                              {formatNumber(resp.missedSlaCount)}
                            </td>
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                              <div className="font-mono tabular-nums font-medium text-slate-900">
                                {resp.avgDurationMs !== null
                                  ? formatDurationKhmer(resp.avgDurationMs)
                                  : '—'}
                              </div>
                              {resp.minDurationMs !== null && resp.maxDurationMs !== null && (
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  លឿនបំផុត {formatDurationKhmer(resp.minDurationMs)} · យឺតបំផុត{' '}
                                  {formatDurationKhmer(resp.maxDurationMs)}
                                </div>
                              )}
                            </td>
                            <td className={`py-2.5 px-5 text-xs whitespace-nowrap ${verdictClass}`}>
                              {verdict}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {unrepliedItems.length > 0 && (
              <div>
                <div className="px-5 py-2.5 bg-red-50/60 border-b border-red-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-red-800">
                    អតិថិជនដែលមិនទាន់មានអ្នកឆ្លើយតប (រាប់ពេលវេលា Live ១ វិនាទីរហូតដល់មាន Reply)
                  </span>
                  <span className="text-[11px] text-red-700 font-mono tabular-nums">
                    {formatNumber(responseStats.unrepliedCount)} នាក់មិនទាន់ Reply (ទុកចោល ≥ ១៥ នាទី៖{' '}
                    {formatNumber(responseStats.unrepliedMissedCount)})
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/40 text-xs font-medium text-slate-500">
                        <th className="py-2 px-5">ម៉ោងអតិថិជនផ្ញើ</th>
                        <th className="py-2 px-4">ឈ្មោះ Page</th>
                        <th className="py-2 px-4">ប្រភេទ</th>
                        <th className="py-2 px-4">មើលលម្អិត</th>
                        <th className="py-2 px-4">ឈ្មោះអតិថិជន</th>
                        <th className="py-2 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                        <th className="py-2 px-5">សារ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {unrepliedItems.map((item, idx) => {
                        const ev = evaluateResponse(item, nowMs);
                        return (
                          <tr
                            key={item.id}
                            className="animate-row-in list-row-animated"
                            style={{ ['--stagger' as string]: idx }}
                          >
                            <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                              {ev.customerTimeFull}
                            </td>
                            <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                              {pagesById.get(item.pageId)?.name ?? item.pageName}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap text-xs font-medium">
                              {item.interactionType === 'chat' ? (
                                <span className="inline-flex items-center gap-1 text-blue-700">
                                  <Chat3D className="w-4 h-4" />
                                  Chat
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-teal-700">
                                  <Comment3D className="w-4 h-4" />
                                  Comment
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onInspectConversation(item)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                              >
                                <Eye3D className="w-4 h-4" />
                                <span>មើលលម្អិត</span>
                              </button>
                            </td>
                            <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                              {cleanRealName(item.actorName, 'អតិថិជន')}
                            </td>
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                              <ResponseSpeedCell evaluation={ev} />
                            </td>
                            <td className="py-2.5 px-5 text-xs text-slate-600 max-w-xs">
                              <InteractionContentCell
                                item={item}
                                onPreviewMedia={onPreviewMedia}
                                fbConnected={fbConnected}
                                maxWidthClass="max-w-xs"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : interactionViewMode === 'people' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះអតិថិជន</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4 text-right">Comment</th>
                  <th className="py-2.5 px-4 text-right">Chat</th>
                  <th className="py-2.5 px-4 text-right">សរុប</th>
                  <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                  <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                  <th className="py-2.5 px-4">សារចុងក្រោយ</th>
                  <th className="py-2.5 px-4">ពេលវេលាចុងក្រោយ</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {personSummaries.map((person, idx) => {
                  const ev = evaluateResponse(person.latestItem, nowMs);
                  const responderDisplay = cleanRealName(
                    person.latestResponderName,
                    person.pageName,
                  );
                  return (
                    <tr
                      key={person.key}
                      className="animate-row-in list-row-animated"
                      style={{ ['--stagger' as string]: idx }}
                    >
                      <td className="py-2.5 px-5 font-medium text-slate-900 whitespace-nowrap">
                        {person.actorName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {person.pageName}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-teal-700">
                        {formatNumber(person.commentCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                        {formatNumber(person.chatCount)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatNumber(person.totalCount)}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {person.latestResponderName ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-emerald-700">{responderDisplay}</div>
                            {ev.replyTimeFull && (
                              <div className="font-mono tabular-nums text-[11px] text-slate-600">
                                ម៉ោង Reply: {ev.replyTimeFull}
                              </div>
                            )}
                          </div>
                        ) : person.latestReplyToName ? (
                          <span className="text-indigo-700">
                            ឆ្លើយតបទៅ {person.latestReplyToName}
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-red-700">មិនទាន់ឆ្លើយតប</div>
                            {ev.customerClock && (
                              <div className="text-[11px] font-mono tabular-nums text-slate-500">
                                ផ្ញើម៉ោង: {ev.customerClock}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <ResponseSpeedCell evaluation={ev} />
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs">
                        <InteractionContentCell
                          item={person.latestItem}
                          onPreviewMedia={onPreviewMedia}
                          fbConnected={fbConnected}
                          maxWidthClass="max-w-xs"
                        />
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                        {formatExactDateTime(person.latestOccurredAt, person.latestDate)}
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => onInspectConversation(person.latestItem)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                          >
                            <Eye3D className="w-4 h-4" />
                            <span>មើលលម្អិត</span>
                          </button>
                          {person.latestPermalink && (
                            <a
                              href={person.latestPermalink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                            >
                              <span>មើល Post</span>
                              <ExternalLink3D className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ថ្ងៃ និងម៉ោងផ្ញើ</th>
                  <th className="py-2.5 px-4">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4">ប្រភេទ</th>
                  <th className="py-2.5 px-4">មើលលម្អិត</th>
                  <th className="py-2.5 px-4">ឈ្មោះអតិថិជន</th>
                  <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                  <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                  <th className="py-2.5 px-4">ខ្លឹមសារ Comment / Chat</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scopedInteractions.map((item, idx) => {
                  const ev = evaluateResponse(item, nowMs);
                  const displayPageName = pagesById.get(item.pageId)?.name ?? item.pageName;
                  const responderDisplay = cleanRealName(item.responderName, displayPageName);
                  return (
                    <tr
                      key={item.id}
                      className="animate-row-in list-row-animated"
                      style={{ ['--stagger' as string]: idx }}
                    >
                      <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                        {ev.customerTimeFull}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {displayPageName}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {item.interactionType === 'chat' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700">
                            <Chat3D className="w-4 h-4" />
                            Chat
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
                            <Comment3D className="w-4 h-4" />
                            Comment
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onInspectConversation(item)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                        >
                          <Eye3D className="w-4 h-4" />
                          <span>មើលលម្អិត</span>
                        </button>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">
                          {cleanRealName(item.actorName, 'អតិថិជន')}
                        </div>
                        {item.replyToName && (
                          <div className="text-[11px] text-indigo-700 mt-0.5">
                            ↳ ឆ្លើយតបទៅ៖ {item.replyToName}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs max-w-[220px]">
                        {item.responderName ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-emerald-700 truncate">
                              {responderDisplay}
                            </div>
                            {ev.replyTimeFull && (
                              <div className="font-mono tabular-nums text-[11px] text-slate-600">
                                ម៉ោង Reply: {ev.replyTimeFull}
                              </div>
                            )}
                            {item.replyMessage && (
                              <div
                                className="text-[11px] text-slate-500 truncate"
                                title={item.replyMessage}
                              >
                                {item.replyMessage}
                              </div>
                            )}
                          </div>
                        ) : item.replyToName ? (
                          <span className="text-indigo-700">សកម្មភាពឆ្លើយតប</span>
                        ) : (
                          <div className="space-y-0.5">
                            <div className="text-red-700 font-semibold">មិនទាន់ឆ្លើយតប</div>
                            {ev.customerClock && (
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                ផ្ញើម៉ោង: {ev.customerClock}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        <ResponseSpeedCell evaluation={ev} />
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 max-w-sm">
                        <InteractionContentCell
                          item={item}
                          onPreviewMedia={onPreviewMedia}
                          fbConnected={fbConnected}
                          maxWidthClass="max-w-sm"
                        />
                      </td>
                      <td className="py-2.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          {item.permalinkUrl ? (
                            <a
                              href={item.permalinkUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                            >
                              <span>មើល Post</span>
                              <ExternalLink3D className="w-3.5 h-3.5" />
                            </a>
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
    </div>
  );
}
