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
  shortLabel: string;
  label: string;
  value: number;
  percent: number;
  color: string;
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
        shortLabel: 'Webhook',
        label: webhookActive ? 'Webhook-First: សកម្ម' : 'Webhook-First: រង់ចាំសារ',
        value: effectiveWebhookValue,
        color: '#10b981',
        barClass: 'bg-emerald-500',
        textClass: 'text-emerald-700',
        lastAt: stats.lastWebhookAt,
      },
      {
        key: 'liveNameEnrich',
        shortLabel: 'Live',
        label:
          syncPhase === 'live-all'
            ? 'Live: ទាញតែ Page ខ្វះឈ្មោះ'
            : 'Live: Auto-Sync ម្ដង 1 Page',
        value: liveValue,
        color: '#2563eb',
        barClass: 'bg-blue-600',
        textClass: 'text-blue-700',
        lastAt: stats.lastLiveEnrichAt,
      },
      {
        key: 'manualSync',
        shortLabel: 'FB Sync',
        label: manualLabel,
        value: manualValue,
        color: '#d97706',
        barClass: 'bg-amber-500',
        textClass: 'text-amber-700',
        lastAt: stats.lastManualSyncAt,
      },
    ];

    if (totalValue <= 0) {
      return raw.map((item) => ({ ...item, percent: 0 }));
    }

    // Largest-remainder rounding so integer percentages always sum to 100%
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
    syncPhase,
    effectiveWebhookValue,
    liveValue,
    manualValue,
    totalValue,
  ]);

  const radius = 14;
  const strokeWidth = 5;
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

  // Default center readout to hovered segment, otherwise the dominant active segment
  const focusedSegment = useMemo(() => {
    if (hoveredKey) return segments.find((s) => s.key === hoveredKey) ?? null;
    if (totalValue <= 0) return null;
    return [...segments].sort((a, b) => b.value - a.value)[0] ?? null;
  }, [hoveredKey, segments, totalValue]);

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
    <div
      aria-label="សមាមាត្រការទាញទិន្នន័យតាមប្រភេទ (%)"
      className="pt-3 border-t border-slate-100 flex flex-col gap-2"
    >
      <div className="flex flex-col md:flex-row md:items-center gap-3">
        {/* Mini Donut + Stacked Bar */}
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <div
            className="relative w-10 h-10 shrink-0"
            title={
              focusedSegment
                ? `${focusedSegment.label}: ${focusedSegment.percent}% (${formatNumber(focusedSegment.value)})`
                : 'សមាមាត្រការទាញទិន្នន័យ'
            }
          >
            <svg viewBox="0 0 38 38" className="w-full h-full -rotate-90" role="img" aria-label="ក្រាហ្វិករង្វង់ភាគរយ">
              <circle
                cx="19"
                cy="19"
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth={strokeWidth}
              />
              {arcData.map((arc) => (
                <circle
                  key={arc.key}
                  cx="19"
                  cy="19"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hoveredKey === arc.key ? strokeWidth + 1.5 : strokeWidth}
                  strokeDasharray={arc.dashArray}
                  strokeDashoffset={arc.dashOffset}
                  strokeLinecap="butt"
                  className="transition-all duration-300 cursor-pointer"
                  style={{ opacity: hoveredKey && hoveredKey !== arc.key ? 0.35 : 1 }}
                  onMouseEnter={() => setHoveredKey(arc.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                />
              ))}
            </svg>
            <span
              className="absolute inset-0 flex items-center justify-center text-[10px] font-bold font-mono tabular-nums pointer-events-none"
              style={{ color: focusedSegment ? focusedSegment.color : '#64748b' }}
            >
              {focusedSegment ? `${focusedSegment.percent}%` : '0%'}
            </span>
          </div>

          <div className="flex-1 min-w-0 space-y-1.5">
            {/* Compact segmented stacked percentage bar */}
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
              {totalValue > 0 &&
                segments
                  .filter((seg) => seg.percent > 0)
                  .map((seg) => (
                    <div
                      key={seg.key}
                      className={`h-full transition-all duration-500 cursor-pointer ${seg.barClass}`}
                      style={{
                        width: `${seg.percent}%`,
                        opacity: hoveredKey && hoveredKey !== seg.key ? 0.35 : 1,
                      }}
                      title={`${seg.label}: ${seg.percent}% (${formatNumber(seg.value)})`}
                      onMouseEnter={() => setHoveredKey(seg.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    />
                  ))}
            </div>

            {/* Inline compact legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] leading-tight">
              {segments.map((seg) => {
                const isRunningHere = activeSyncProgress?.mode === seg.key;
                const isFocused = hoveredKey === seg.key;
                return (
                  <div
                    key={seg.key}
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    title={
                      seg.lastAt
                        ? `${seg.label} · ចុងក្រោយ ${formatTimeShort(seg.lastAt)}`
                        : seg.label
                    }
                    className={`inline-flex items-center gap-1.5 cursor-default transition-opacity ${
                      hoveredKey && !isFocused ? 'opacity-50' : 'opacity-100'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-[2px] shrink-0"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden="true"
                    />
                    <span className="text-slate-600 whitespace-nowrap">{seg.label}</span>
                    <span className={`font-mono tabular-nums font-semibold ${seg.textClass}`}>
                      {seg.percent}%
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      ({formatNumber(seg.value)})
                    </span>
                    {isRunningHere && (
                      <span className={`font-mono tabular-nums font-medium ${seg.textClass}`}>
                        · {activeSyncProgress.completed + 1}/{activeSyncProgress.total} ({activeProgressPct}%)
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Quiet meta / reset on right */}
        <div className="flex items-center gap-2.5 shrink-0 text-[11px] text-slate-500 pl-12 md:pl-0">
          <span className="font-mono tabular-nums whitespace-nowrap">
            សរុប {formatNumber(totalValue)}
          </span>
          {!liveSyncEnabled && (
            <span className="text-slate-400 whitespace-nowrap">· Live បិទ</span>
          )}
          {totalValue > 0 && (
            <button
              type="button"
              onClick={onResetStats}
              className="text-slate-500 hover:text-slate-800 underline-offset-2 hover:underline whitespace-nowrap transition-colors"
            >
              សម្អាត
            </button>
          )}
        </div>
      </div>

      {/* Slim inline progress bar ONLY while actively pulling */}
      {activeSyncProgress && (
        <div className="flex items-center gap-2.5 pl-12">
          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                activeSyncProgress.mode === 'liveNameEnrich' ? 'bg-blue-600' : 'bg-amber-500'
              }`}
              style={{ width: `${activeProgressPct}%` }}
            />
          </div>
          <span
            className={`text-[11px] font-medium whitespace-nowrap truncate max-w-[260px] ${
              activeSyncProgress.mode === 'liveNameEnrich' ? 'text-blue-700' : 'text-amber-700'
            }`}
          >
            {activeSyncProgress.pageName} · {activeSyncProgress.completed + 1}/{activeSyncProgress.total} ({activeProgressPct}%)
          </span>
        </div>
      )}
    </div>
  );
}
