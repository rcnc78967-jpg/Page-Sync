import type { ResponseEvaluation, ResponseTier } from '../lib/responseTime';

function getTierTextClass(tier: ResponseTier): string {
  if (tier === 'fast') return 'text-emerald-700';
  if (tier === 'moderate') return 'text-sky-700';
  if (tier === 'slow') return 'text-amber-700';
  if (tier === 'missed') return 'text-red-700';
  if (tier === 'self_reply') return 'text-indigo-700';
  return 'text-slate-500';
}

export function ResponseSpeedCell({ evaluation }: { evaluation: ResponseEvaluation }) {
  const tierClass = getTierTextClass(evaluation.tier);

  if (evaluation.tier === 'self_reply') {
    return (
      <div className="space-y-0.5">
        <div className={`font-medium ${tierClass}`}>{evaluation.statusLabel}</div>
        <div className="text-[11px] font-mono tabular-nums text-slate-500">
          ត្រឡប់រាប់ 0 វិនាទី
        </div>
      </div>
    );
  }

  if (evaluation.isReplied) {
    return (
      <div className="space-y-1">
        <div className={`font-medium ${tierClass}`}>{evaluation.statusLabel}</div>
        {evaluation.durationLabel && (
          <div className="text-[11px] font-mono tabular-nums text-slate-700">
            ឆ្លើយតបក្នុង {evaluation.durationLabel}
          </div>
        )}
        <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[10px] font-mono tabular-nums">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          <span>ត្រឡប់រាប់ 0 វិនាទី</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className={`font-medium ${tierClass}`}>{evaluation.statusLabel}</div>
      {evaluation.durationLabel && (
        <div
          className={`text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 px-2 py-0.5 rounded border ${
            evaluation.tier === 'missed'
              ? 'bg-red-50 text-red-700 border-red-200 font-semibold'
              : evaluation.tier === 'slow'
                ? 'bg-amber-50 text-amber-800 border-amber-200 font-semibold'
                : 'bg-blue-50/70 text-blue-800 border-blue-200/80 font-medium'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full animate-ping ${
              evaluation.tier === 'missed'
                ? 'bg-red-500'
                : evaluation.tier === 'slow'
                  ? 'bg-amber-500'
                  : 'bg-blue-500'
            }`}
          />
          <span>
            {evaluation.tier === 'missed'
              ? `ទុកចោល៖ ${evaluation.durationLabel}`
              : `រាប់បន្ត (១វិនាទី)៖ ${evaluation.durationLabel}`}
          </span>
        </div>
      )}
    </div>
  );
}
