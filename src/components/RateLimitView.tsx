import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchFacebookRateLimit,
  type MetaBusinessUseCaseEntry,
  type MetaPageRateLimitEntry,
  type MetaRateLimitHistoryPoint,
  type MetaRateLimitSnapshot,
} from '../lib/facebookApi';
import type { FacebookPage } from '../types/report';
import { Alert3D, LivePulse3D, Shield3D, Sync3D } from './Icons3D';

interface RateLimitViewProps {
  pages: FacebookPage[];
  fbConnected: boolean;
  liveSyncEnabled: boolean;
  syncing: boolean;
  liveSyncing: boolean;
  currentSyncPageLabel: string | null;
  syncPhase?: 'initial-single' | 'live-all';
  webhookActive?: boolean;
  snapshot: MetaRateLimitSnapshot | null;
  onSnapshotChange: (snapshot: MetaRateLimitSnapshot) => void;
  onNavigateSettings: () => void;
}

type BreakdownTab = 'pages' | 'buc';

function getThresholdTone(pct: number): {
  stroke: string;
  barClass: string;
  badgeClass: string;
  textClass: string;
  label: string;
} {
  if (pct >= 80) {
    return {
      stroke: '#dc2626',
      barClass: 'bg-red-500',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      textClass: 'text-red-600',
      label: 'ជិតពេញ Limit (≥80%)',
    };
  }
  if (pct >= 50) {
    return {
      stroke: '#d97706',
      barClass: 'bg-amber-500',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      textClass: 'text-amber-700',
      label: 'ប្រុងប្រយ័ត្ន (50–79%)',
    };
  }
  return {
    stroke: '#059669',
    barClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    textClass: 'text-emerald-600',
    label: 'មានសុវត្ថិភាព (<50%)',
  };
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatPct(val: number): string {
  if (!Number.isFinite(val)) return '0%';
  return Number.isInteger(val) ? `${val}%` : `${val.toFixed(1)}%`;
}

function MetaGaugeCard({
  title,
  subtitle,
  value,
  accentHex,
}: {
  title: string;
  subtitle: string;
  value: number;
  accentHex: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const tone = getThresholdTone(value);
  const strokeColor = value >= 50 ? tone.stroke : accentHex;
  const radius = 58;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs card-hover-lift">
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-lg border ${tone.badgeClass}`}
        >
          {value >= 80 ? 'ខ្ពស់' : value >= 50 ? 'មធ្យម' : 'ទាប'}
        </span>
      </div>

      <div className="flex flex-col items-center pt-1">
        <svg
          viewBox="0 0 156 96"
          className="w-full max-w-[200px] h-auto overflow-visible"
          role="img"
          aria-label={`${title}: ${formatPct(value)}`}
        >
          <path
            d="M 20 80 A 58 58 0 0 1 136 80"
            fill="none"
            stroke="currentColor"
            className="text-slate-200"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d="M 20 80 A 58 58 0 0 1 136 80"
            fill="none"
            stroke={strokeColor}
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 450ms ease, stroke 250ms ease' }}
          />
          <text
            x="78"
            y="72"
            textAnchor="middle"
            className="fill-slate-900 text-[26px] font-bold tabular-nums"
          >
            {formatPct(value)}
          </text>
          <text x="20" y="94" textAnchor="middle" className="fill-slate-400 text-[10px] tabular-nums">
            0%
          </text>
          <text x="136" y="94" textAnchor="middle" className="fill-slate-400 text-[10px] tabular-nums">
            100%
          </text>
        </svg>
      </div>
    </div>
  );
}

function RateLimitTrendChart({ history }: { history: MetaRateLimitHistoryPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 760;
  const height = 250;
  const padLeft = 44;
  const padRight = 20;
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const yMax = useMemo(() => {
    let peak = 100;
    for (const pt of history) {
      peak = Math.max(peak, pt.overallMaxPct, pt.appCallCount, pt.appCpuTime, pt.appTotalTime);
    }
    return peak > 100 ? Math.ceil(peak / 20) * 20 : 100;
  }, [history]);

  const showPeakOverlay = useMemo(
    () => history.some((pt) => pt.overallMaxPct > pt.appMaxPct),
    [history],
  );

  const getX = (index: number) => {
    if (history.length <= 1) return padLeft + plotW / 2;
    return padLeft + (index / (history.length - 1)) * plotW;
  };

  const getY = (val: number) => {
    const ratio = Math.max(0, Math.min(1, val / yMax));
    return padTop + plotH * (1 - ratio);
  };

  const buildPath = (getter: (pt: MetaRateLimitHistoryPoint) => number) =>
    history
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(getter(pt)).toFixed(1)}`)
      .join(' ');

  const gridLevels = yMax > 100 ? [0, 50, 80, 100, yMax] : [0, 25, 50, 80, 100];
  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < history.length ? hoveredIdx : null;
  const hoveredPoint = activeIdx !== null ? history[activeIdx] : null;

  const handlePointerMove = (evt: React.MouseEvent<SVGSVGElement>) => {
    if (history.length === 0) return;
    const rect = evt.currentTarget.getBoundingClientRect();
    const relX = ((evt.clientX - rect.left) / rect.width) * width;
    if (history.length === 1) {
      setHoveredIdx(0);
      return;
    }
    const clampedX = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const ratio = (clampedX - padLeft) / plotW;
    const nearest = Math.round(ratio * (history.length - 1));
    setHoveredIdx(Math.max(0, Math.min(history.length - 1, nearest)));
  };

  const labelIndices = useMemo(() => {
    if (history.length === 0) return [];
    if (history.length === 1) return [0];
    if (history.length <= 5) return history.map((_, i) => i);
    const step = Math.ceil((history.length - 1) / 4);
    const list: number[] = [];
    for (let i = 0; i < history.length; i += step) list.push(i);
    if (list[list.length - 1] !== history.length - 1) list.push(history.length - 1);
    return list;
  }, [history]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            ក្រាហ្វិកនិន្នាការ Rate Limit តាមពេលវេលា (%)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            ដកស្រង់ផ្ទាល់ពី Meta Response Headers (បង្ហាញ {history.length} ចំណុចចុងក្រោយ)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-600" />
            Call Count
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
            CPU Time
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />
            Total Time
          </span>
          {showPeakOverlay && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 border-t-2 border-dashed border-amber-500" />
              Page/BUC Peak
            </span>
          )}
        </div>
      </div>

      {history.length === 0 ? (
        <div className="h-[220px] flex items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
          មិនទាន់មានទិន្នន័យប្រវត្តិក្រាហ្វិកពី Meta នៅឡើយទេ
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto block select-none"
            onMouseMove={handlePointerMove}
            onMouseLeave={() => setHoveredIdx(null)}
            role="img"
            aria-label="Meta Application Rate Limit rolling percentage chart"
          >
            {gridLevels.map((level) => {
              const y = getY(level);
              const isLimit = level === 100;
              const isWarn = level === 80;
              return (
                <g key={level}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke={isLimit ? '#ef4444' : isWarn ? '#f59e0b' : '#cbd5e1'}
                    strokeOpacity={isLimit || isWarn ? 0.75 : 0.45}
                    strokeWidth={isLimit || isWarn ? 1.25 : 1}
                    strokeDasharray={isLimit || isWarn ? '5 4' : undefined}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className={`text-[10px] tabular-nums ${
                      isLimit
                        ? 'fill-red-600 font-semibold'
                        : isWarn
                          ? 'fill-amber-600 font-semibold'
                          : 'fill-slate-400'
                    }`}
                  >
                    {level}%
                  </text>
                  {isLimit && (
                    <text
                      x={width - padRight - 2}
                      y={y - 5}
                      textAnchor="end"
                      className="fill-red-600 text-[9px] font-semibold"
                    >
                      Limit 100%
                    </text>
                  )}
                  {isWarn && (
                    <text
                      x={width - padRight - 2}
                      y={y - 5}
                      textAnchor="end"
                      className="fill-amber-600 text-[9px] font-medium"
                    >
                      Warning 80%
                    </text>
                  )}
                </g>
              );
            })}

            {history.length > 1 && (
              <>
                <path
                  d={buildPath((pt) => pt.appCallCount)}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={buildPath((pt) => pt.appCpuTime)}
                  fill="none"
                  stroke="#059669"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={buildPath((pt) => pt.appTotalTime)}
                  fill="none"
                  stroke="#7c3aed"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {showPeakOverlay && (
                  <path
                    d={buildPath((pt) => pt.overallMaxPct)}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2"
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </>
            )}

            {history.length === 1 && (
              <>
                <circle
                  cx={getX(0)}
                  cy={getY(history[0].appCallCount)}
                  r="5"
                  fill="#2563eb"
                />
                <circle
                  cx={getX(0)}
                  cy={getY(history[0].appCpuTime)}
                  r="5"
                  fill="#059669"
                />
                <circle
                  cx={getX(0)}
                  cy={getY(history[0].appTotalTime)}
                  r="5"
                  fill="#7c3aed"
                />
              </>
            )}

            {activeIdx !== null && hoveredPoint && (
              <g>
                <line
                  x1={getX(activeIdx)}
                  y1={padTop}
                  x2={getX(activeIdx)}
                  y2={padTop + plotH}
                  stroke="#64748b"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                  strokeOpacity="0.6"
                />
                <circle
                  cx={getX(activeIdx)}
                  cy={getY(hoveredPoint.appCallCount)}
                  r="4.5"
                  fill="#2563eb"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <circle
                  cx={getX(activeIdx)}
                  cy={getY(hoveredPoint.appCpuTime)}
                  r="4.5"
                  fill="#059669"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <circle
                  cx={getX(activeIdx)}
                  cy={getY(hoveredPoint.appTotalTime)}
                  r="4.5"
                  fill="#7c3aed"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                {showPeakOverlay && (
                  <circle
                    cx={getX(activeIdx)}
                    cy={getY(hoveredPoint.overallMaxPct)}
                    r="4"
                    fill="#f59e0b"
                    stroke="#ffffff"
                    strokeWidth="2"
                  />
                )}
              </g>
            )}

            {labelIndices.map((idx) => (
              <text
                key={`${history[idx].timestamp}_${idx}`}
                x={getX(idx)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-400 text-[10px] tabular-nums"
              >
                {formatTimeShort(history[idx].timestamp)}
              </text>
            ))}
          </svg>

          {hoveredPoint && activeIdx !== null && (
            <div
              className="pointer-events-none absolute top-2 z-10 min-w-[180px] rounded-xl border border-slate-200 bg-white/95 p-3 shadow-lg text-xs"
              style={{
                left: activeIdx > history.length / 2 ? '16px' : undefined,
                right: activeIdx <= history.length / 2 ? '16px' : undefined,
              }}
            >
              <div className="font-semibold text-slate-900 mb-1.5 tabular-nums">
                {formatTimeShort(hoveredPoint.timestamp)}
              </div>
              <div className="space-y-1 tabular-nums">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-600" />
                    Call Count
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatPct(hoveredPoint.appCallCount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-600" />
                    CPU Time
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatPct(hoveredPoint.appCpuTime)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-violet-600" />
                    Total Time
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatPct(hoveredPoint.appTotalTime)}
                  </span>
                </div>
                {showPeakOverlay && (
                  <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
                    <span className="text-amber-700">Page/BUC Peak</span>
                    <span className="font-semibold text-amber-700">
                      {formatPct(hoveredPoint.overallMaxPct)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BreakdownRow({
  label,
  subLabel,
  entry,
}: {
  label: string;
  subLabel: string;
  entry: MetaPageRateLimitEntry | MetaBusinessUseCaseEntry;
}) {
  const tone = getThresholdTone(entry.maxPct);
  const widthPct = Math.max(entry.maxPct > 0 ? 2 : 0, Math.min(100, entry.maxPct));

  return (
    <div className="p-3.5 rounded-xl border border-slate-200/80 bg-slate-50/60">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 truncate">{label}</div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{subLabel}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {entry.estimatedRegainMinutes > 0 && (
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-lg bg-red-50 text-red-700 border border-red-200 tabular-nums">
              រង់ចាំ {entry.estimatedRegainMinutes} នាទី
            </span>
          )}
          <span className={`text-sm font-bold tabular-nums ${tone.textClass}`}>
            {formatPct(entry.maxPct)}
          </span>
        </div>
      </div>

      <div className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${tone.barClass}`}
          style={{ width: `${widthPct}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mt-2 text-[11px] text-slate-500 tabular-nums">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span>Call: {formatPct(entry.callCount)}</span>
          <span>CPU: {formatPct(entry.totalCpuTime)}</span>
          <span>Time: {formatPct(entry.totalTime)}</span>
        </div>
        <span>អាប់ដេត: {formatTimeShort(entry.updatedAt)}</span>
      </div>
    </div>
  );
}

export function RateLimitView({
  pages,
  fbConnected,
  liveSyncEnabled,
  syncing,
  liveSyncing,
  currentSyncPageLabel,
  syncPhase = 'initial-single',
  webhookActive = false,
  snapshot,
  onSnapshotChange,
  onNavigateSettings,
}: RateLimitViewProps) {
  const [loading, setLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('pages');

  const pageNameByFbId = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pages) {
      if (p.fbPageId) {
        map.set(p.fbPageId, p.name);
      }
    }
    return map;
  }, [pages]);

  const loadSnapshot = useCallback(
    async (probe: boolean) => {
      if (!fbConnected) return;
      if (probe) {
        setProbing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const data = await fetchFacebookRateLimit(probe);
        onSnapshotChange(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'មិនអាចទាញទិន្នន័យ Application Rate Limit ពី Meta បានទេ។',
        );
      } finally {
        setLoading(false);
        setProbing(false);
      }
    },
    [fbConnected, onSnapshotChange],
  );

  // Read cached server snapshot on mount (0 extra Meta API calls)
  useEffect(() => {
    if (!fbConnected) return;
    void loadSnapshot(false);
  }, [fbConnected, loadSnapshot]);

  // Auto-select Business Use Case tab if Page Usage is empty but BUC has data
  useEffect(() => {
    if (!snapshot) return;
    if (snapshot.pageUsages.length === 0 && snapshot.businessUseCases.length > 0) {
      setBreakdownTab('buc');
    }
  }, [snapshot]);

  const overallTone = getThresholdTone(snapshot?.maxUsagePct ?? 0);
  const hasData = Boolean(snapshot?.hasHeaderData);
  const pageCount = snapshot?.pageUsages.length ?? 0;
  const bucCount = snapshot?.businessUseCases.length ?? 0;

  return (
    <div className="space-y-5 animate-card-in">
      {/* Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="shrink-0 w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200/70 flex items-center justify-center">
              <LivePulse3D className="w-7 h-7" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  ក្រាហ្វិក Application Rate Limit (%)
                </h2>
                {fbConnected && hasData ? (
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-lg border ${overallTone.badgeClass}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${overallTone.barClass}`}
                    />
                    {overallTone.label}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-600">
                    {fbConnected ? 'រង់ចាំ Header ពី Meta' : 'មិនទាន់ភ្ជាប់ Facebook'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg border ${
                    webhookActive
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                      : 'bg-slate-50 text-slate-600 border-slate-200/80'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      webhookActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                    }`}
                  />
                  {webhookActive
                    ? 'Webhook-First: សកម្ម (0% API)'
                    : 'Webhook-First: រង់ចាំសារ (Fallback 60s)'}
                </span>

                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80">
                  <Shield3D className="w-3.5 h-3.5" />
                  {syncPhase === 'live-all'
                    ? `Live Reconcile: គ្រប់ Page ${liveSyncEnabled ? '(បើក)' : '(បិទ)'}`
                    : `Auto-Sync ដំបូង: ម្ដង 1 Page ${liveSyncEnabled ? '(បើក)' : '(បិទ)'}`}
                </span>

                {(syncing || liveSyncing) && currentSyncPageLabel && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    កំពុងទាញ៖ {currentSyncPageLabel}
                  </span>
                )}

                {snapshot?.lastUpdatedAt && (
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    អាប់ដេតចុងក្រោយ៖ {formatTimeShort(snapshot.lastUpdatedAt)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {fbConnected ? (
              <button
                type="button"
                onClick={() => void loadSnapshot(true)}
                disabled={probing || loading}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-xs disabled:opacity-60"
              >
                <Sync3D className="w-4.5 h-4.5" spin={probing || loading} />
                <span>{probing ? 'កំពុងពិនិត្យ Meta...' : 'ពិនិត្យឥឡូវ (Check Meta)'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onNavigateSettings}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium shadow-xs"
              >
                ទៅការកំណត់ ដើម្បីភ្ជាប់ Facebook
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 p-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700">
            <Alert3D className="w-4.5 h-4.5 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Empty States (no fake numbers) */}
      {!fbConnected && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center mb-3">
            <Shield3D className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">
            មិនទាន់បានភ្ជាប់គណនី Facebook នៅឡើយទេ
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto mt-1.5">
            សូមចូលទៅកាន់ «ការកំណត់» ដើម្បីភ្ជាប់ Facebook Account ជាមុនសិន ទើបប្រព័ន្ធអាចទាញភាគរយ Application Rate Limit ពិតពី Meta បាន។
          </p>
          <button
            type="button"
            onClick={onNavigateSettings}
            className="mt-4 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            បើកការកំណត់
          </button>
        </div>
      )}

      {fbConnected && !hasData && (
        <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-blue-50 flex items-center justify-center mb-3">
            <LivePulse3D className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">
            {loading ? 'កំពុងអានទិន្នន័យ Rate Limit...' : 'មិនទាន់មាន Meta Usage Header នៅឡើយទេ'}
          </h3>
          <p className="text-sm text-slate-500 max-w-lg mx-auto mt-1.5">
            ម៉ាស៊ីនមេមិនទាន់បានទទួល Header <span className="font-mono">X-App-Usage</span> ពី Meta ចាប់តាំងពីបើកដំណើរការទេ។ ចុច «ពិនិត្យឥឡូវ (Check Meta)» ដើម្បីហៅ API ស្រាល 1 ដង ឬរង់ចាំ Auto-Sync ម្ដង 1 Page។
          </p>
          {!loading && (
            <button
              type="button"
              onClick={() => void loadSnapshot(true)}
              disabled={probing}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-60"
            >
              <Sync3D className="w-4 h-4" spin={probing} />
              {probing ? 'កំពុងពិនិត្យ Meta...' : 'ពិនិត្យឥឡូវ (Check Meta)'}
            </button>
          )}
        </div>
      )}

      {/* Real Meta Rate Limit Dashboards */}
      {fbConnected && hasData && snapshot && (
        <>
          {/* 3 Meta App Usage Gauges */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MetaGaugeCard
              title="Call Count (%)"
              subtitle="ចំនួន API Calls ក្នុងរង្វង់ 1 ម៉ោង (X-App-Usage)"
              value={snapshot.appUsage.callCount}
              accentHex="#2563eb"
            />
            <MetaGaugeCard
              title="Total CPU Time (%)"
              subtitle="ពេលវេលា CPU លើ Meta Server (X-App-Usage)"
              value={snapshot.appUsage.totalCpuTime}
              accentHex="#059669"
            />
            <MetaGaugeCard
              title="Total Time (%)"
              subtitle="ពេលវេលាដំណើរការ API សរុប (X-App-Usage)"
              value={snapshot.appUsage.totalTime}
              accentHex="#7c3aed"
            />
          </div>

          {/* Summary Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-xs text-slate-500">កម្រិតខ្ពស់បំផុត (Peak %)</div>
              <div className={`text-2xl font-bold mt-1 tabular-nums ${overallTone.textClass}`}>
                {formatPct(snapshot.maxUsagePct)}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                រួម App / Page / Business Use Case
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-xs text-slate-500">ពេលរង់ចាំដោះសោ (Regain Time)</div>
              <div
                className={`text-2xl font-bold mt-1 tabular-nums ${
                  snapshot.estimatedRegainMinutes > 0 ? 'text-red-600' : 'text-slate-900'
                }`}
              >
                {snapshot.estimatedRegainMinutes > 0
                  ? `${snapshot.estimatedRegainMinutes} នាទី`
                  : '0 នាទី'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {snapshot.estimatedRegainMinutes > 0
                  ? 'Meta កំពុងផ្អាកបណ្ដោះអាសន្ន'
                  : 'មិនជាប់ Limit ទេ'}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-xs text-slate-500">Graph API Calls សរុប</div>
              <div className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {snapshot.totalTrackedCalls.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                រាប់ចាប់តាំងពី Server បើកដំណើរការ
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
              <div className="text-xs text-slate-500">ចំនួនដងជាប់ Rate Limit</div>
              <div
                className={`text-2xl font-bold mt-1 tabular-nums ${
                  snapshot.rateLimitedEvents > 0 ? 'text-red-600' : 'text-emerald-600'
                }`}
              >
                {snapshot.rateLimitedEvents.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                HTTP 429 / Error #4, #17, #32, #613, #8000x
              </div>
            </div>
          </div>

          {/* Rolling Percentage Line Chart */}
          <RateLimitTrendChart history={snapshot.history} />

          {/* Per-Page / Business Use Case Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  ការប្រើប្រាស់លម្អិតតាម Page & Business Use Case
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  តម្រៀបពីភាគរយខ្ពស់ទៅទាប ដើម្បីងាយស្រួលដឹងថា Page ណាកំពុងប្រើ Quota ច្រើន
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('pages')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    breakdownTab === 'pages'
                      ? 'bg-white text-blue-700 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  តាម Page ({pageCount})
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('buc')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    breakdownTab === 'buc'
                      ? 'bg-white text-blue-700 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Business Use Case ({bucCount})
                </button>
              </div>
            </div>

            {breakdownTab === 'pages' ? (
              snapshot.pageUsages.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  Meta មិនទាន់ផ្ញើ Header <span className="font-mono">X-Page-Usage</span> មកទេ (ភាគច្រើន Meta ផ្ញើ <span className="font-mono">X-App-Usage</span> ឬ <span className="font-mono">X-Business-Use-Case-Usage</span> ពេលទាញ Messenger Chat)។
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {snapshot.pageUsages.map((entry) => (
                    <BreakdownRow
                      key={entry.pageId}
                      label={pageNameByFbId.get(entry.pageId) ?? `Page ${entry.pageId}`}
                      subLabel={`ID: ${entry.pageId}`}
                      entry={entry}
                    />
                  ))}
                </div>
              )
            ) : snapshot.businessUseCases.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                Meta មិនទាន់ផ្ញើ Header <span className="font-mono">X-Business-Use-Case-Usage</span> មកទេ។ វានឹងបង្ហាញស្វ័យប្រវត្តិនៅពេល Auto-Sync ទាញ Page នីមួយៗ។
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {snapshot.businessUseCases.map((entry) => (
                  <BreakdownRow
                    key={`${entry.objectId}:${entry.type}`}
                    label={pageNameByFbId.get(entry.objectId) ?? `Object ${entry.objectId}`}
                    subLabel={`ID: ${entry.objectId} · Type: ${entry.type}`}
                    entry={entry}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
