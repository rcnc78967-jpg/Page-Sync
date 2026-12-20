import { useEffect, useMemo, useState } from 'react';
import {
  Chat3D,
  Close3D,
  Comment3D,
  Download3D,
  ExternalLink3D,
  Eye3D,
  Search3D,
  Sync3D,
  Trash3D,
  Users3D,
} from './Icons3D';
import {
  InteractionContentCell,
  type MediaPreviewRequest,
} from './InteractionContentCell';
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
  formatExactDateTime,
} from '../lib/responseTime';
import { ResponseSpeedCell } from './ResponseSpeedCell';
import type { FacebookPage, PageInteraction } from '../types/report';

interface PageInteractionsModalProps {
  page: FacebookPage | null;
  interactions: PageInteraction[];
  initialRange: DateRangeKey;
  focusDate?: string;
  fbConnected: boolean;
  syncing: boolean;
  onSyncPage: (page: FacebookPage, days: number) => Promise<void>;
  onAutoSyncPageRange?: (page: FacebookPage, days: number) => void;
  onRequestDeleteInteraction: (interaction: PageInteraction) => void;
  onRequestDeleteAllInteractions: (items: PageInteraction[], label: string) => void;
  onInspectConversation?: (interaction: PageInteraction) => void;
  onPreviewMedia: (media: MediaPreviewRequest) => void;
  onClose: () => void;
}

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '1d', label: '១ ថ្ងៃ' },
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

type TypeFilter = 'all' | 'comment' | 'chat' | 'replied' | 'fast' | 'slow' | 'missed';
type ViewMode = 'timeline' | 'people';

interface PersonSummary {
  key: string;
  actorName: string;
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
  items: PageInteraction[];
}

function cleanRealName(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === 'អ្នកប្រើប្រាស់ (A)' || trimmed === 'អ្នកប្រើប្រាស់ (B)') {
    return fallback;
  }
  return trimmed;
}

export function PageInteractionsModal({
  page,
  interactions,
  initialRange,
  focusDate,
  fbConnected,
  syncing,
  onSyncPage,
  onAutoSyncPageRange,
  onRequestDeleteInteraction: _onRequestDeleteInteraction,
  onRequestDeleteAllInteractions,
  onInspectConversation,
  onPreviewMedia,
  onClose,
}: PageInteractionsModalProps) {
  const [dateRange, setDateRange] = useState<DateRangeKey>(initialRange);
  const [specificDate, setSpecificDate] = useState<string | null>(focusDate ?? null);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('timeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setSpecificDate(focusDate ?? null);
  }, [page?.id, focusDate]);

  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const daysToSync = dateRange === '1d' ? 2 : getDaysCountForRange(dateRange);

  useEffect(() => {
    if (!page || !fbConnected || !page.fbPageId || !onAutoSyncPageRange) return;
    onAutoSyncPageRange(page, daysToSync);
  }, [page, fbConnected, daysToSync, onAutoSyncPageRange]);

  const pageInteractionsInRange = useMemo(() => {
    if (!page) return [];
    return interactions.filter((item) => {
      if (item.pageId !== page.id) return false;
      if (specificDate) return item.date === specificDate;
      return item.date >= start && item.date <= end;
    });
  }, [interactions, page, specificDate, start, end]);

  const responseStats = useMemo(
    () => computeResponseOverviewStats(pageInteractionsInRange, nowMs),
    [pageInteractionsInRange, nowMs],
  );

  const filteredInteractions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pageInteractionsInRange.filter((item) => {
      if (typeFilter === 'replied') {
        if (!item.responderName && !item.replyToName) return false;
      } else if (typeFilter === 'fast' || typeFilter === 'slow' || typeFilter === 'missed') {
        const ev = evaluateResponse(item, nowMs);
        if (!ev.isIncomingInquiry || ev.tier !== typeFilter) return false;
      } else if (typeFilter !== 'all' && item.interactionType !== typeFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${item.actorName} ${item.responderName} ${item.replyToName} ${item.message} ${item.replyMessage} ${item.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [pageInteractionsInRange, typeFilter, searchQuery, nowMs]);

  const stats = useMemo(() => {
    let comments = 0;
    let chats = 0;
    let replied = 0;
    const uniqueActors = new Set<string>();
    for (const item of pageInteractionsInRange) {
      if (item.interactionType === 'chat') {
        chats += 1;
      } else {
        comments += 1;
      }
      if (item.responderName || item.replyToName) {
        replied += 1;
      }
      uniqueActors.add(item.actorId || item.actorName);
    }
    return {
      comments,
      chats,
      replied,
      fast: responseStats.fastCount,
      slow: responseStats.slowCount,
      missed: responseStats.missedCount,
      uniquePeople: uniqueActors.size,
    };
  }, [pageInteractionsInRange, responseStats]);

  const personSummaries = useMemo<PersonSummary[]>(() => {
    const map = new Map<string, PersonSummary>();
    for (const item of filteredInteractions) {
      const actorReal = cleanRealName(item.actorName, 'អតិថិជន');
      const responderReal = cleanRealName(item.responderName, '');
      const actorKey = item.actorId || actorReal;
      const existing = map.get(actorKey);
      const baseTime = item.occurredAt || item.date;
      const timeVal = item.repliedAt && item.repliedAt > baseTime ? item.repliedAt : baseTime;

      if (!existing) {
        map.set(actorKey, {
          key: actorKey,
          actorName: actorReal,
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
          items: [item],
        });
      } else {
        if (item.interactionType === 'comment') existing.commentCount += 1;
        else existing.chatCount += 1;
        existing.totalCount += 1;
        existing.items.push(item);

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

    return Array.from(map.values()).sort((a, b) => {
      const timeCmp = (b.latestOccurredAt || b.latestDate).localeCompare(
        a.latestOccurredAt || a.latestDate,
      );
      if (timeCmp !== 0) return timeCmp;
      return b.totalCount - a.totalCount;
    });
  }, [filteredInteractions]);

  if (!page) return null;

  const activeRangeLabel = RANGE_OPTIONS.find((r) => r.key === dateRange)?.label ?? '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="page-interactions-modal-title"
    >
      <div className="modal-pop-in w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200">
          <div className="flex items-start gap-3 min-w-0">
            <Users3D className="w-8 h-8 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2
                id="page-interactions-modal-title"
                className="text-base font-semibold text-slate-900 truncate"
              >
                ឈ្មោះអ្នក Comment និង Chat — {page.name}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                <span>{page.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {specificDate
                    ? `ថ្ងៃ ${formatDisplayDate(specificDate)}`
                    : `${formatDisplayDate(start)} – ${formatDisplayDate(end)}`}
                </span>
                {specificDate && (
                  <button
                    type="button"
                    onClick={() => setSpecificDate(null)}
                    className="text-blue-600 hover:text-blue-700 font-medium underline whitespace-nowrap"
                  >
                    បង្ហាញគ្រប់ថ្ងៃ ({activeRangeLabel})
                  </button>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 shrink-0"
            aria-label="បិទផ្ទាំងបង្ហាញ"
          >
            <Close3D className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50/50 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setSpecificDate(null);
                    setDateRange(opt.key);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    !specificDate && dateRange === opt.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {fbConnected && page.fbPageId && (
                <button
                  type="button"
                  onClick={() => void onSyncPage(page, daysToSync)}
                  disabled={syncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <Sync3D className="w-4 h-4" spin={syncing} />
                  <span>
                    {syncing ? 'កំពុងទាញទិន្នន័យ...' : `ទាញឈ្មោះពី FB (${activeRangeLabel})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => exportInteractionsToCsv(page.name, filteredInteractions)}
                disabled={filteredInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download3D className="w-4 h-4" />
                <span>ទាញយក CSV</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onRequestDeleteAllInteractions(
                    filteredInteractions,
                    `${page.name} (${activeRangeLabel})`,
                  )
                }
                disabled={filteredInteractions.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Trash3D className="w-4 h-4" />
                <span>លុបសកម្មភាពទាំងអស់</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px]">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none flex items-center">
                  <Search3D className="w-4 h-4" />
                </span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ស្វែងរកតាមឈ្មោះ ឬសារ..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { key: 'all', label: `ទាំងអស់ (${pageInteractionsInRange.length})` },
                    { key: 'comment', label: `អ្នក Comment (${stats.comments})` },
                    { key: 'chat', label: `អ្នក Chat (${stats.chats})` },
                    { key: 'replied', label: `មានអ្នកឆ្លើយតប (${stats.replied})` },
                    { key: 'fast', label: `Reply លឿន (${stats.fast})` },
                    { key: 'slow', label: `Reply យឺត (${stats.slow})` },
                    { key: 'missed', label: `មិន Reply (${stats.missed})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTypeFilter(t.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      typeFilter === t.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('timeline')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    viewMode === 'timeline'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  បញ្ជីលម្អិត
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('people')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                    viewMode === 'people'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  សង្ខេបតាមឈ្មោះ
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span>
                អ្នកចូលរួមសរុប:{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {formatNumber(stats.uniquePeople)}
                </strong>{' '}
                នាក់
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Comment:{' '}
                <strong className="font-mono tabular-nums text-teal-700">
                  {formatNumber(stats.comments)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Chat:{' '}
                <strong className="font-mono tabular-nums text-blue-700">
                  {formatNumber(stats.chats)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {filteredInteractions.length === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <div className="flex justify-center">
                <Users3D className="w-12 h-12 icon-3d-float" />
              </div>
              <p className="text-sm font-medium text-slate-800">
                {syncing
                  ? 'កំពុងទាញបញ្ជីឈ្មោះអ្នក Comment / Chat ពី Facebook...'
                  : 'មិនទាន់មានទិន្នន័យឈ្មោះអ្នក Comment ឬ Chat ក្នុងចន្លោះពេលនេះទេ'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                {fbConnected && page.fbPageId
                  ? 'សូមចុចប៊ូតុង «ទាញឈ្មោះពី FB» ខាងលើ ដើម្បីទាញបញ្ជីឈ្មោះអ្នកចូល Comment ឬ Chat សម្រាប់ចន្លោះពេលនេះ។'
                  : 'Page នេះមិនទាន់បានភ្ជាប់ជាមួយគណនី Facebook ទេ ឬមិនទាន់មានការទាញទិន្នន័យសម្រាប់ចន្លោះពេលនេះ។'}
              </p>
            </div>
          ) : viewMode === 'people' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 sticky top-0">
                    <th className="py-2.5 px-5">ឈ្មោះអតិថិជន</th>
                    <th className="py-2.5 px-4 text-right">Comment</th>
                    <th className="py-2.5 px-4 text-right">Chat</th>
                    <th className="py-2.5 px-4 text-right">សរុប</th>
                    <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                    <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                    <th className="py-2.5 px-4">សារចុងក្រោយ</th>
                    <th className="py-2.5 px-4">ពេលវេលា</th>
                    <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {personSummaries.map((person, idx) => {
                    const ev = evaluateResponse(person.latestItem, nowMs);
                    const responderDisplay = cleanRealName(
                      person.latestResponderName,
                      page.name,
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
                              <div className="font-semibold text-emerald-700">
                                {responderDisplay}
                              </div>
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
                            {onInspectConversation && (
                              <button
                                type="button"
                                onClick={() => onInspectConversation(person.latestItem)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                              >
                                <Eye3D className="w-4 h-4" />
                                <span>មើលលម្អិត</span>
                              </button>
                            )}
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
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500 sticky top-0">
                    <th className="py-2.5 px-5">ថ្ងៃ និងម៉ោងផ្ញើ</th>
                    <th className="py-2.5 px-4">ប្រភេទ</th>
                    {onInspectConversation && <th className="py-2.5 px-4">មើលលម្អិត</th>}
                    <th className="py-2.5 px-4">ឈ្មោះអតិថិជន</th>
                    <th className="py-2.5 px-4">អ្នកឆ្លើយតប & ម៉ោង Reply</th>
                    <th className="py-2.5 px-4">រយៈពេល & ល្បឿនឆ្លើយតប</th>
                    <th className="py-2.5 px-4">ខ្លឹមសារ Comment / Chat</th>
                    <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredInteractions.map((item, idx) => {
                    const ev = evaluateResponse(item, nowMs);
                    const responderDisplay = cleanRealName(item.responderName, page.name);
                    return (
                      <tr
                        key={item.id}
                        className="animate-row-in list-row-animated"
                        style={{ ['--stagger' as string]: idx }}
                      >
                        <td className="py-2.5 px-5 whitespace-nowrap font-mono tabular-nums text-xs text-slate-600">
                          {ev.customerTimeFull}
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
                        {onInspectConversation && (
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
                        )}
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

        {/* Footer note */}
        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4 text-[11px] text-slate-500">
          <span>
            ចំណាំ៖ ឈ្មោះអ្នកប្រើប្រាស់ Facebook អាស្រ័យលើសិទ្ធិ និងការកំណត់ឯកជនភាពរបស់ Meta API។
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
          >
            បិទ
          </button>
        </div>
      </div>
    </div>
  );
}
