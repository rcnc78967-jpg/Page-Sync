import { useMemo, useState } from 'react';
import {
  Album3D,
  Alert3D,
  Chat3D,
  Check3D,
  Clock3D,
  Comment3D,
  ExternalLink3D,
  Eye3D,
  Trash3D,
} from './Icons3D';
import { formatNumber } from '../lib/dateUtils';
import { formatDurationKhmer, formatExactDateTime, formatReplyTimeSmart } from '../lib/responseTime';
import type { FacebookPage, MissedSlaAlert, PageInteraction } from '../types/report';

interface MissedSlaAlbumCardProps {
  alerts: MissedSlaAlert[];
  pagesById: Map<string, FacebookPage>;
  interactionsById: Map<string, PageInteraction>;
  selectedPageId: string;
  nowMs: number;
  searchQuery?: string;
  onInspectAlert: (interaction: PageInteraction) => void;
  onRequestDeleteAlert: (alert: MissedSlaAlert) => void;
  onRequestClearAlerts: (alerts: MissedSlaAlert[], label: string) => void;
}

type AlbumStatusFilter = 'all' | 'unreplied' | 'replied_late';

function buildFallbackInteractionFromAlert(
  alert: MissedSlaAlert,
  displayPageName: string,
): PageInteraction {
  return {
    id: alert.interactionId,
    ownerId: alert.ownerId,
    pageId: alert.pageId,
    fbPageId: alert.fbPageId,
    pageName: displayPageName,
    interactionType: alert.interactionType,
    externalId: alert.externalId,
    actorId: alert.actorId,
    actorName: alert.actorName,
    message: alert.message,
    date: alert.date,
    occurredAt: alert.occurredAt,
    permalinkUrl: alert.permalinkUrl,
    responderId: alert.responderId,
    responderName: alert.responderName,
    replyMessage: alert.replyMessage,
    repliedAt: alert.repliedAt,
    replyToName: '',
    latestSenderRole: alert.repliedAt ? 'responder' : 'customer',
    latestSenderName: alert.repliedAt
      ? alert.responderName || displayPageName
      : alert.actorName,
    createdAt: alert.createdAt,
    updatedAt: alert.updatedAt,
  };
}

export function MissedSlaAlbumCard({
  alerts,
  pagesById,
  interactionsById,
  selectedPageId,
  nowMs,
  searchQuery = '',
  onInspectAlert,
  onRequestDeleteAlert,
  onRequestClearAlerts,
}: MissedSlaAlbumCardProps) {
  const [statusFilter, setStatusFilter] = useState<AlbumStatusFilter>('all');
  const [albumPageFilter, setAlbumPageFilter] = useState<string>('all');
  const [expanded, setExpanded] = useState(true);

  const pageScopedAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return alerts.filter((alert) => {
      if (selectedPageId !== 'all' && alert.pageId !== selectedPageId) return false;
      if (q) {
        const displayPage = pagesById.get(alert.pageId)?.name ?? alert.pageName;
        const hay =
          `${alert.actorName} ${alert.responderName} ${alert.message} ${alert.replyMessage} ${displayPage} ${alert.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [alerts, selectedPageId, searchQuery, pagesById]);

  // Compute chronological 1-based occurrence numbers (1 ដង, 2 ដង...) per Page and across scoped alerts
  const { pageBreakdown, occurrenceMetaById } = useMemo(() => {
    const ascending = [...pageScopedAlerts].sort((a, b) => {
      const aTime = a.occurredAt || a.detectedOverdueAt || a.date;
      const bTime = b.occurredAt || b.detectedOverdueAt || b.date;
      const cmp = aTime.localeCompare(bTime);
      if (cmp !== 0) return cmp;
      return a.id.localeCompare(b.id);
    });

    const pageCounters = new Map<string, number>();
    const metaMap = new Map<string, { pageOccurrenceNo: number; globalOccurrenceNo: number }>();

    ascending.forEach((alert, idx) => {
      const nextPageCount = (pageCounters.get(alert.pageId) ?? 0) + 1;
      pageCounters.set(alert.pageId, nextPageCount);
      metaMap.set(alert.id, {
        pageOccurrenceNo: nextPageCount,
        globalOccurrenceNo: idx + 1,
      });
    });

    const breakdownMap = new Map<
      string,
      { pageId: string; pageName: string; count: number; unrepliedCount: number }
    >();
    for (const alert of pageScopedAlerts) {
      const displayPage = pagesById.get(alert.pageId)?.name ?? alert.pageName;
      const existing = breakdownMap.get(alert.pageId);
      if (!existing) {
        breakdownMap.set(alert.pageId, {
          pageId: alert.pageId,
          pageName: displayPage,
          count: 1,
          unrepliedCount: alert.status === 'unreplied' ? 1 : 0,
        });
      } else {
        existing.count += 1;
        if (alert.status === 'unreplied') existing.unrepliedCount += 1;
      }
    }

    const breakdown = Array.from(breakdownMap.values()).sort((a, b) => b.count - a.count);
    return { pageBreakdown: breakdown, occurrenceMetaById: metaMap };
  }, [pageScopedAlerts, pagesById]);

  const effectivePageFilter =
    selectedPageId !== 'all'
      ? 'all'
      : pageBreakdown.some((p) => p.pageId === albumPageFilter)
        ? albumPageFilter
        : 'all';

  const counts = useMemo(() => {
    let unreplied = 0;
    let repliedLate = 0;
    const filteredForCounts =
      effectivePageFilter === 'all'
        ? pageScopedAlerts
        : pageScopedAlerts.filter((a) => a.pageId === effectivePageFilter);
    for (const a of filteredForCounts) {
      if (a.status === 'replied_late') repliedLate += 1;
      else unreplied += 1;
    }
    return {
      totalAll: pageScopedAlerts.length,
      total: filteredForCounts.length,
      unreplied,
      repliedLate,
    };
  }, [pageScopedAlerts, effectivePageFilter]);

  const visibleAlerts = useMemo(() => {
    return pageScopedAlerts.filter((a) => {
      if (effectivePageFilter !== 'all' && a.pageId !== effectivePageFilter) return false;
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      return true;
    });
  }, [pageScopedAlerts, effectivePageFilter, statusFilter]);

  const scopeLabel =
    selectedPageId !== 'all'
      ? pagesById.get(selectedPageId)?.name ?? 'Page Facebook'
      : effectivePageFilter !== 'all'
        ? pagesById.get(effectivePageFilter)?.name ?? 'Page Facebook'
        : 'គ្រប់ Page ទាំងអស់';

  return (
    <section
      aria-label="អាល់ប៊ុមកំណត់ត្រាមិន Reply ឬ ទុកចោល (≥ ១៥ នាទី)"
      className="animate-card-in card-hover-lift bg-gradient-to-br from-rose-50/75 via-white to-amber-50/40 border border-rose-200/90 rounded-2xl overflow-hidden shadow-xs"
      style={{ ['--stagger' as string]: 1 }}
    >
      {/* Album Header */}
      <div className="px-5 py-4 border-b border-rose-200/70 bg-white/85 backdrop-blur-xs flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <Album3D className="w-9 h-9 mt-0.5 icon-3d-float" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  អាល់ប៊ុមកំណត់ត្រាមិន Reply / ទុកចោល (≥ ១៥ នាទី)
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 font-mono tabular-nums text-xs font-bold">
                  សរុប {formatNumber(counts.totalAll)} ដង
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                កត់ត្រាទុកដោយស្វ័យប្រវត្តិគ្រប់លើកដែលអ្នកឆ្លើយតបទុកចោល ឬ Reply យឺត ≥ ១៥ នាទី (១ ដង, ២ ដង...) ជាមួយម៉ោងច្បាស់ៗតាម Page ({scopeLabel})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {counts.totalAll > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setExpanded((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  <span>{expanded ? 'បង្រួមអាល់ប៊ុម' : `បើកមើល (${counts.totalAll})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRequestClearAlerts(visibleAlerts, scopeLabel)}
                  disabled={visibleAlerts.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Trash3D className="w-4 h-4" />
                  <span>សម្អាតអាល់ប៊ុម</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Per-Page Missed Count Breakdown (1 ដង, 2 ដង per Page) */}
        {counts.totalAll > 0 && selectedPageId === 'all' && pageBreakdown.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-[11px] font-medium text-slate-500 mr-1">តាម Page៖</span>
            <button
              type="button"
              onClick={() => setAlbumPageFilter('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                effectivePageFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              គ្រប់ Page ({formatNumber(counts.totalAll)} ដង)
            </button>
            {pageBreakdown.map((entry) => (
              <button
                key={entry.pageId}
                type="button"
                onClick={() =>
                  setAlbumPageFilter((prev) => (prev === entry.pageId ? 'all' : entry.pageId))
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
                  effectivePageFilter === entry.pageId
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50/70 text-rose-900 border-rose-200 hover:bg-rose-100/80'
                }`}
              >
                <span className="max-w-[140px] truncate">{entry.pageName}</span>
                <span className="font-mono tabular-nums font-bold">
                  {formatNumber(entry.count)} ដង
                </span>
              </button>
            ))}
          </div>
        )}

        {counts.totalAll > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-rose-100/60 rounded-lg">
              {(
                [
                  { key: 'all', label: `ទាំងអស់ (${formatNumber(counts.total)} ដង)` },
                  { key: 'unreplied', label: `ទុកចោលមិន Reply (${formatNumber(counts.unreplied)})` },
                  { key: 'replied_late', label: `Reply យឺត ≥១៥ នាទី (${formatNumber(counts.repliedLate)})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    statusFilter === tab.key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="inline-flex items-center gap-1.5 text-[11px] text-rose-700 font-medium">
              <Clock3D className="w-4 h-4" />
              <span>កំពុងតាមដាន Live ១ វិនាទី</span>
            </div>
          </div>
        )}
      </div>

      {/* Album Content */}
      {counts.totalAll === 0 ? (
        <div className="px-5 py-4 flex items-center gap-3 text-xs text-slate-600 bg-white/60">
          <Check3D className="w-6 h-6 shrink-0" />
          <span>
            មិនទាន់មានកំណត់ត្រាទុកចោល ឬ Reply យឺត (≥ ១៥ នាទី) ក្នុងអាល់ប៊ុមសម្រាប់ «{scopeLabel}» ទេ។
          </span>
        </div>
      ) : expanded ? (
        visibleAlerts.length === 0 ? (
          <div className="px-5 py-6 text-center text-xs text-slate-500 bg-white/60">
            មិនមានកំណត់ត្រាក្នុងតម្រងនេះទេ។
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto">
            {visibleAlerts.map((alert, idx) => {
              const displayPageName = pagesById.get(alert.pageId)?.name ?? alert.pageName;
              const matchedInteraction =
                interactionsById.get(alert.interactionId) ??
                buildFallbackInteractionFromAlert(alert, displayPageName);
              const isUnreplied = alert.status === 'unreplied';
              const startMs = alert.occurredAt ? Date.parse(alert.occurredAt) : Number.NaN;
              const liveElapsedMs =
                isUnreplied && !Number.isNaN(startMs)
                  ? Math.max(alert.durationMs, nowMs - startMs)
                  : alert.durationMs;
              const replyTimeLabel = alert.repliedAt
                ? formatReplyTimeSmart(alert.occurredAt, alert.repliedAt)
                : '';
              const occ = occurrenceMetaById.get(alert.id) ?? {
                pageOccurrenceNo: 1,
                globalOccurrenceNo: idx + 1,
              };

              return (
                <article
                  key={alert.id}
                  className={`animate-row-in card-hover-lift rounded-xl border p-3.5 bg-white flex flex-col justify-between gap-2.5 ${
                    isUnreplied
                      ? 'border-red-200/90 shadow-2xs'
                      : 'border-amber-200/90 shadow-2xs'
                  }`}
                  style={{ ['--stagger' as string]: idx }}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {alert.interactionType === 'chat' ? (
                          <Chat3D className="w-6 h-6 shrink-0" />
                        ) : (
                          <Comment3D className="w-6 h-6 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-slate-900 truncate">
                              {alert.actorName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 font-mono tabular-nums text-[10px] font-bold shrink-0">
                              {formatNumber(occ.pageOccurrenceNo)} ដង
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            Page៖ <strong className="text-slate-700">{displayPageName}</strong> ·{' '}
                            {alert.interactionType === 'chat' ? 'Chat' : 'Comment'}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRequestDeleteAlert(alert)}
                        className="p-1 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                        title="លុបចេញពីអាល់ប៊ុម"
                        aria-label={`លុបកំណត់ត្រារបស់ ${alert.actorName}`}
                      >
                        <Trash3D className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Status & Live Elapsed */}
                    <div
                      className={`rounded-lg px-2.5 py-1.5 border text-xs flex items-center justify-between gap-2 ${
                        isUnreplied
                          ? 'bg-red-50/80 border-red-200 text-red-800'
                          : 'bg-amber-50/80 border-amber-200 text-amber-800'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                        {isUnreplied ? (
                          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
                        ) : (
                          <Alert3D className="w-4 h-4 shrink-0" />
                        )}
                        <span className="truncate">
                          {isUnreplied
                            ? `មិន Reply / ទុកចោល (លើកទី ${formatNumber(occ.pageOccurrenceNo)})`
                            : `Reply យឺត ≥ ១៥ នាទី (លើកទី ${formatNumber(occ.pageOccurrenceNo)})`}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums font-bold shrink-0">
                        {formatDurationKhmer(liveElapsedMs)}
                      </span>
                    </div>

                    {/* Customer Message Snippet */}
                    <div className="text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded-lg px-2.5 py-2 line-clamp-2">
                      {alert.message || '(មិនមានខ្លឹមសារអក្សរ)'}
                    </div>

                    {/* Explicit Per-Page Timestamps */}
                    <div className="text-[11px] space-y-0.5 pt-0.5 bg-slate-50/60 rounded-lg px-2.5 py-1.5 border border-slate-100">
                      <div className="text-slate-600 font-mono tabular-nums">
                        ម៉ោងអតិថិជនផ្ញើ៖ {formatExactDateTime(alert.occurredAt, alert.date)}
                      </div>
                      <div className="text-rose-700 font-mono tabular-nums">
                        ម៉ោងចូល ≥ ១៥ នាទី៖{' '}
                        {formatExactDateTime(alert.detectedOverdueAt || alert.occurredAt, alert.date)}
                      </div>
                      {alert.responderName ? (
                        <div className="pt-0.5 border-t border-slate-200/70 mt-1">
                          <div className="font-semibold text-emerald-700 truncate">
                            អ្នកឆ្លើយតប៖ {alert.responderName}
                          </div>
                          {replyTimeLabel && (
                            <div className="font-mono tabular-nums text-slate-600">
                              ម៉ោង Reply៖ {replyTimeLabel}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="font-semibold text-red-700 pt-0.5 border-t border-slate-200/70 mt-1">
                          អ្នកឆ្លើយតប៖ មិនទាន់ឆ្លើយតប (កំពុងទុកចោល)
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Card Footer Actions */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => onInspectAlert(matchedInteraction)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md whitespace-nowrap"
                    >
                      <Eye3D className="w-4 h-4" />
                      <span>មើលលម្អិត</span>
                    </button>

                    {alert.permalinkUrl ? (
                      <a
                        href={alert.permalinkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
                      >
                        <span>មើល Post</span>
                        <ExternalLink3D className="w-3.5 h-3.5" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-slate-400">
                        កំណត់ត្រា #{formatNumber(occ.globalOccurrenceNo)}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}
    </section>
  );
}
