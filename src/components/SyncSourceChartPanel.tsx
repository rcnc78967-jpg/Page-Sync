import { useMemo, useState } from 'react';
import { formatNumber } from '../lib/dateUtils';
import type { ActiveSyncProgress, SyncModeKey, SyncSourceStats } from '../types/report';

interface SyncSourceChartPanelProps {
  stats: SyncSourceStats;
  baselineWebhookRowsToday: number;
  activeSyncProgress: ActiveSyncProgress | null;
  webhookActive: boolean;
  liveSyncEnabled: boolean;
  syncPhase: 'initial-single' | 'live-all';
  onResetStats: () => void;
}

interface ChartSegment {
  key: SyncModeKey;
  label: string;
  caption: string;
  value: number;
  percent: number;
  pulls?: number;
  color: string;
  trackClass: string;
  barClass: string;
  textClass: string;
  lastAt: string | null;
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function SyncSourceChartPanel({
  stats,
  baselineWebhookRowsToday,
  activeSyncProgress,
  webhookActive,
  liveSyncEnabled,
  syncPhase,
  onResetStats,
}: SyncSourceChartPanelProps) {
  const [hoveredKey, setHoveredKey] = useState<SyncModeKey | null>(null);

  const effectiveWebhookValue = Math.max(stats.webhookEvents, baselineWebhookRowsToday);
  const liveValue =
    stats.liveNameEnrichRecords > 0 ? stats.liveNameEnrichRecords : stats.liveNameEnrichPulls;
  const manualValue =
    stats.manualSyncRecords > 0 ? stats.manualSyncRecords : stats.manualSyncPulls;

  const totalValue = effectiveWebhookValue + liveValue + manualValue;

  const segments: ChartSegment[] = useMemo(() => {
    const manualLabel =
      stats.lastManualDays > 1
        ? `ទាញទិន្នន័យ FB (${stats.lastManualDays} ថ្ងៃ)`
        : 'ទាញទិន្នន័យ FB (១ ថ្ងៃ)';

    const raw: Omit<ChartSegment, 'percent'>[] = [
      {
        key: 'webhook',
        label: webhookActive ? 'Webhook-First: សកម្ម' : 'Webhook-First: រង់ចាំសារ',
        caption: '0% Meta API · ទទួលសារផ្ទាល់ពេលពិត',
        value: effectiveWebhookValue,
        color: '#10b981',
        trackClass: 'bg-emerald-50',
        barClass: 'bg-emerald-500',
        textClass: 'text-emerald-700',
        lastAt: stats.lastWebhookAt,
      },
      {
        key: 'liveNameEnrich',
        label:
          syncPhase === 'live-all'
            ? `Live: ទាញតែ Page ខ្វះឈ្មោះ`
            : 'Live: Auto-Sync ម្ដង 1 Page',
        caption: liveSyncEnabled
          ? `បើក · បានហៅ ${formatNumber(stats.liveNameEnrichPulls)} ដង (ម្ដង 1 Page)`
          : `បិទ · បានហៅ ${formatNumber(stats.liveNameEnrichPulls)} ដង`,
        value: liveValue,
        pulls: stats.liveNameEnrichPulls,
        color: '#2563eb',
        trackClass: 'bg-blue-50',
        barClass: 'bg-blue-600',
        textClass: 'text-blue-700',
        lastAt: stats.lastLiveEnrichAt,
      },
      {
        key: 'manualSync',
        label: manualLabel,
        caption: `ទាញដោយដៃ / ដំបូង · បានហៅ ${formatNumber(stats.manualSyncPulls)} ដង`,
        value: manualValue,
        pulls: stats.manualSyncPulls,
        color: '#d97706',
        trackClass: 'bg-amber-50',
        barClass: 'bg-amber-500',
        textClass: 'text-amber-700',
        lastAt: stats.lastManualSyncAt,
      },
    ];

    if (totalValue <= 0) {
      return raw.map((item) => ({ ...item, percent: 0 }));
    }

    // Largest-remainder rounding so displayed integer percentages always sum to 100%
    const exactPcts = raw.map((item) => (item.value / totalValue) * 100);
    const floored = exactPcts.map((p) => Math.floor(p));
    let remainder = 100 - floored.reduce((a, b) => a + b, 0);
    const order = exactPcts
      .map((p, idx) => ({ idx, frac: p - floored[idx], val: raw[idx].value }))
      .sort((a, b) => b.frac - a.frac || b.val - a.val);
    for (let i = 0; i < order.length && remainder > 0; i += 1) {
      if (order[i].val > 0) {
        floored[order[i].idx] += 1;
        remainder -= 1;
      }
    }

    return raw.map((item, idx) => ({
      ...item,
      percent: floored[idx],
    }));
  }, [
    stats,
    webhookActive,
    liveSyncEnabled,
    syncPhase,
    effectiveWebhookValue,
    liveValue,
    manualValue,
    totalValue,
  ]);

  const radius = 56;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;

  const arcData = useMemo(() => {
    if (totalValue <= 0) return [];
    let offset = 0;
    return segments
      .filter((seg) => seg.value > 0)
      .map((seg) => {
        const fraction = seg.value / totalValue;
        const length = fraction * circumference;
        const item = {
          ...seg,
          dashArray: `${length} ${circumference - length}`,
          dashOffset: -offset,
        };
        offset += length;
        return item;
      });
  }, [segments, totalValue, circumference]);

  const focusedSegment = hoveredKey
    ? segments.find((s) => s.key === hoveredKey) ?? null
    : segments[0];

  const activeProgressPct = activeSyncProgress
    ? Math.min(
        100,
        Math.max(
          5,
          Math.round(
            ((activeSyncProgress.completed + 0.5) / Math.max(1, activeSyncProgress.total)) * 100,
          ),
        ),
      )
    : 0;

  return (
    <section
      aria-label="ក្រាហ្វិកសមាមាត្រប្រភពទិន្នន័យ Sync"
      className="bg-white border border-slate-200 rounded-xl p-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            សមាមាត្រការទាញទិន្នន័យតាមប្រភេទ (%)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            <span>ប្រចាំថ្ងៃ {stats.date}</span>
            <span aria-hidden="true" className="mx-1.5">
              ·
            </span>
            <span>សរុប {formatNumber(totalValue)} ប្រតិបត្តិការ</span>
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {totalValue > 0 && (
            <button
              type="button"
              onClick={onResetStats}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 whitespace-nowrap transition-colors"
            >
              សម្អាតស្ថិតិ
            </button>
          )}
        </div>
      </div>

      {/* Live in-progress banner (renders ONLY while actively pulling data) */}
      {activeSyncProgress && (
        <div
          className={`mt-4 rounded-lg border px-4 py-3 ${
            activeSyncProgress.mode === 'liveNameEnrich'
              ? 'bg-blue-50/70 border-blue-200/80'
              : 'bg-amber-50/70 border-amber-200/80'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs">
            <span
              className={`font-medium ${
                activeSyncProgress.mode === 'liveNameEnrich'
                  ? 'text-blue-800'
                  : 'text-amber-800'
              }`}
            >
              {activeSyncProgress.mode === 'liveNameEnrich'
                ? `កំពុងទាញ Live: ទាញតែ Page ខ្វះឈ្មោះ`
                : `កំពុងទាញទិន្នន័យ FB (${activeSyncProgress.days} ថ្ងៃ)`}
              <span aria-hidden="true" className="mx-1.5">
                ·
              </span>
              <span className="font-normal">{activeSyncProgress.pageName}</span>
            </span>
            <span
              className={`font-mono tabular-nums font-semibold shrink-0 ${
                activeSyncProgress.mode === 'liveNameEnrich'
                  ? 'text-blue-700'
                  : 'text-amber-700'
              }`}
            >
              {activeSyncProgress.completed + 1}/{activeSyncProgress.total} Page · {activeProgressPct}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full rounded-full bg-white/90 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                activeSyncProgress.mode === 'liveNameEnrich' ? 'bg-blue-600' : 'bg-amber-500'
              }`}
              style={{ width: `${activeProgressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Donut Chart + Horizontal % Breakdown */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Donut SVG */}
        <div className="lg:col-span-4 flex flex-col items-center justify-center">
          <div className="relative w-36 h-36">
            <svg
              viewBox="0 0 144 144"
              className="w-full h-full -rotate-90"
              role="img"
              aria-label="ក្រាហ្វិករង្វង់ភាគរយនៃការទាញទិន្នន័យ"
            >
              <circle
                cx="72"
                cy="72"
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth={strokeWidth}
              />
              {arcData.map((arc) => {
                const isActive = hoveredKey === arc.key;
                const isDimmed = hoveredKey !== null && !isActive;
                return (
                  <circle
                    key={arc.key}
                    cx="72"
                    cy="72"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth={isActive ? strokeWidth + 3 : strokeWidth}
                    strokeDasharray={arc.dashArray}
                    strokeDashoffset={arc.dashOffset}
                    strokeLinecap="butt"
                    className="transition-all duration-300 cursor-pointer"
                    style={{ opacity: isDimmed ? 0.35 : 1 }}
                    onMouseEnter={() => setHoveredKey(arc.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
              <span
                className="text-2xl font-bold font-mono tabular-nums leading-none"
                style={{
                  color: totalValue > 0 && focusedSegment ? focusedSegment.color : '#64748b',
                }}
              >
                {totalValue > 0 && focusedSegment ? `${focusedSegment.percent}%` : '0%'}
              </span>
              <span className="text-[11px] text-slate-500 mt-1 leading-tight truncate max-w-[92px]">
                {totalValue > 0 && focusedSegment
                  ? focusedSegment.key === 'webhook'
                    ? 'Webhook'
                    : focusedSegment.key === 'liveNameEnrich'
                      ? 'Live'
                      : 'FB Sync'
                  : 'គ្មានទិន្នន័យ'}
              </span>
            </div>
          </div>
          {totalValue === 0 && (
            <p className="text-[11px] text-slate-400 mt-2 text-center">
              ភាគរយនឹងបង្ហាញស្វ័យប្រវត្តិពេលមានសារ Webhook ឬទាញទិន្នន័យ FB
            </p>
          )}
        </div>

        {/* Horizontal % Bars */}
        <div className="lg:col-span-8 space-y-4">
          {segments.map((seg) => {
            const isHighlighted = hoveredKey === seg.key;
            const isLiveRunningHere = activeSyncProgress?.mode === seg.key;
            return (
              <div
                key={seg.key}
                onMouseEnter={() => setHoveredKey(seg.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={`rounded-lg px-3 py-2.5 transition-colors ${
                  isHighlighted || isLiveRunningHere ? 'bg-slate-50' : ''
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <span className="text-xs sm:text-sm font-medium text-slate-900 truncate">
                        {seg.label}
                      </span>
                      {isLiveRunningHere && (
                        <span className={`text-[11px] font-medium shrink-0 ${seg.textClass}`}>
                          (កំពុងទាញ...)
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 pl-[18px] tabular-nums">
                      <span>{seg.caption}</span>
                      {seg.lastAt && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">
                            ·
                          </span>
                          <span>ចុងក្រោយ {formatTimeShort(seg.lastAt)}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="text-right shrink-0 tabular-nums font-mono">
                    <span className={`text-sm sm:text-base font-bold ${seg.textClass}`}>
                      {seg.percent}%
                    </span>
                    <span className="block text-[11px] text-slate-500">
                      {formatNumber(seg.value)}
                    </span>
                  </div>
                </div>

                <div className={`mt-2 h-2.5 w-full rounded-full overflow-hidden ${seg.trackClass}`}>
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${seg.barClass}`}
                    style={{ width: `${seg.percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
