import { useEffect, useId, useRef, useState } from 'react';
import { Check3D, Close3D, ExternalLink3D, Mic3D, Pause3D, Play3D, Rotate3D } from './Icons3D';
import {
  downloadAndCacheVoice,
  getCachedVoiceSync,
  notifyVoicePlayerStarted,
  registerVoicePlayer,
  restoreCachedVoiceFromStorage,
  type CachedVoiceEntry,
} from '../lib/voiceCache';

interface VoiceMessagePlayerProps {
  cacheKey: string;
  audioUrl?: string;
  resolveFreshUrl?: () => Promise<string>;
  variant?: 'compact' | 'card';
  label?: string;
  caption?: string;
}

function formatAudioSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceMessagePlayer({
  cacheKey,
  audioUrl,
  resolveFreshUrl,
  variant = 'compact',
  label = 'សារសំឡេង (Voice)',
  caption,
}: VoiceMessagePlayerProps) {
  const instanceId = useId();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const pendingAutoPlayRef = useRef(false);

  const [cachedEntry, setCachedEntry] = useState<CachedVoiceEntry | null>(() =>
    getCachedVoiceSync(cacheKey),
  );
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<number>(() =>
    getCachedVoiceSync(cacheKey) ? 100 : 0,
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Sync with browser-local memory / CacheStorage on cacheKey change (ZERO network calls)
  useEffect(() => {
    let active = true;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    pendingAutoPlayRef.current = false;
    setDownloading(false);
    setErrorMsg(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);

    const mem = getCachedVoiceSync(cacheKey);
    if (mem) {
      setCachedEntry(mem);
      setProgress(100);
      return;
    }

    setCachedEntry(null);
    setProgress(0);

    void restoreCachedVoiceFromStorage(cacheKey).then((stored) => {
      if (!active || !stored) return;
      setCachedEntry(stored);
      setProgress(100);
    });

    return () => {
      active = false;
    };
  }, [cacheKey]);

  // Register pause listener so playing another Voice automatically pauses this one
  useEffect(() => {
    return registerVoicePlayer(instanceId, () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        audio.pause();
      }
      setIsPlaying(false);
    });
  }, [instanceId]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Auto-play immediately once cachedEntry is ready from a user click
  useEffect(() => {
    const audio = audioRef.current;
    if (!cachedEntry || !audio || !pendingAutoPlayRef.current) return;
    pendingAutoPlayRef.current = false;
    notifyVoicePlayerStarted(instanceId);
    void audio.play().then(
      () => setIsPlaying(true),
      () => setIsPlaying(false),
    );
  }, [cachedEntry, instanceId]);

  const handleTogglePlay = async () => {
    if (downloading) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      pendingAutoPlayRef.current = false;
      setDownloading(false);
      setProgress(0);
      return;
    }

    if (cachedEntry) {
      const audio = audioRef.current;
      if (!audio) return;
      if (audio.paused) {
        notifyVoicePlayerStarted(instanceId);
        try {
          await audio.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        }
      } else {
        audio.pause();
        setIsPlaying(false);
      }
      return;
    }

    // Lazy on-demand download only when user clicks Play
    setErrorMsg(null);
    setDownloading(true);
    setProgress(0);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const entry = await downloadAndCacheVoice({
        cacheKey,
        initialUrl: audioUrl,
        resolveFreshUrl,
        signal: controller.signal,
        onProgress: (pct) => {
          setProgress(pct);
        },
      });
      if (controller.signal.aborted) return;
      setProgress(100);
      pendingAutoPlayRef.current = true;
      setCachedEntry(entry);
    } catch (err) {
      if (controller.signal.aborted) return;
      setErrorMsg(err instanceof Error ? err.message : 'មិនអាចទាញសារសំឡេងបានទេ។');
      setProgress(0);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setDownloading(false);
    }
  };

  const handleSeek = (nextTime: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const isCompact = variant === 'compact';
  const ringSize = isCompact ? 34 : 38;
  const ringRadius = isCompact ? 13 : 15;
  const ringStroke = 3;
  const circumference = 2 * Math.PI * ringRadius;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(100, progress)) / 100);
  const playbackPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className={
        isCompact
          ? 'inline-flex flex-col gap-1 min-w-[215px] max-w-[255px]'
          : 'mt-2 rounded-xl border border-slate-200 bg-white/95 p-2.5 space-y-1.5 min-w-[250px] max-w-[330px]'
      }
    >
      {!isCompact && (
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700">
          <span className="inline-flex items-center gap-1.5">
            <Mic3D className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </span>
          {audioUrl && (
            <a
              href={audioUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-animated inline-flex items-center gap-1 text-[11px] font-normal text-blue-600 hover:text-blue-700 shrink-0 rounded px-1.5 py-0.5 hover:bg-blue-50"
            >
              <span>ទាញយក</span>
              <ExternalLink3D className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      )}

      <div
        className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 transition-colors ${
          downloading
            ? 'bg-blue-50/60 border-blue-200'
            : cachedEntry
              ? 'bg-slate-50/90 border-slate-200'
              : 'bg-slate-50/70 border-slate-200 hover:border-blue-300'
        }`}
      >
        {/* Left Action: Circular Progress Ring (0%-100%) during download OR Play/Pause button */}
        {downloading ? (
          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            title="កំពុងទាញសំឡេង — ចុចដើម្បីបោះបង់"
            className="relative flex items-center justify-center shrink-0 group cursor-pointer"
            style={{ width: ringSize, height: ringSize }}
          >
            <svg
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              className="-rotate-90"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="#dbeafe"
                strokeWidth={ringStroke}
              />
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={ringRadius}
                fill="none"
                stroke="#2563eb"
                strokeWidth={ringStroke}
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-[stroke-dashoffset] duration-150 ease-out"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center font-mono tabular-nums text-[9px] font-bold text-blue-700 group-hover:hidden">
              {progress}%
            </span>
            <span className="absolute inset-0 hidden group-hover:flex items-center justify-center">
              <Close3D className="w-4 h-4" />
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            className="btn-animated flex items-center justify-center rounded-xl shrink-0 transition-transform cursor-pointer"
            style={{ width: ringSize, height: ringSize }}
            aria-label={
              errorMsg
                ? 'ព្យាយាមទាញសំឡេងម្ដងទៀត'
                : isPlaying
                  ? 'ផ្អាកសារសំឡេង'
                  : 'ស្ដាប់សារសំឡេង'
            }
            title={
              errorMsg
                ? 'ព្យាយាមម្ដងទៀត'
                : cachedEntry
                  ? isPlaying
                    ? 'ផ្អាក'
                    : 'ស្ដាប់សារសំឡេង'
                  : 'ចុចដើម្បីទាញ និងស្ដាប់សារសំឡេង'
            }
          >
            {errorMsg ? (
              <Rotate3D className="w-7 h-7" />
            ) : isPlaying ? (
              <Pause3D className="w-7 h-7" />
            ) : (
              <Play3D className="w-7 h-7" />
            )}
          </button>
        )}

        {/* Right Info / Scrubber */}
        <div className="flex-1 min-w-0">
          {downloading ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-blue-700 truncate">កំពុងទាញសំឡេង...</span>
                <span className="font-mono tabular-nums font-semibold text-blue-700 shrink-0">
                  {progress}%
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-blue-100 overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-[width] duration-150 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          ) : cachedEntry ? (
            <div className="space-y-1">
              <div className="relative flex items-center h-3.5">
                <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full"
                    style={{ width: `${playbackPct}%` }}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration || 0}
                  step={0.1}
                  value={currentTime}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  aria-label="រំកិលពេលវេលាសារសំឡេង"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-500">
                <span>
                  {formatAudioSeconds(currentTime)} / {formatAudioSeconds(duration)}
                </span>
                <span
                  className="inline-flex items-center gap-1 text-emerald-700 font-sans font-medium"
                  title="បានទាញទិន្នន័យសំឡេង 100% រួចរាល់"
                >
                  <Check3D className="w-3.5 h-3.5 shrink-0" />
                  <span>100%</span>
                </span>
              </div>
            </div>
          ) : errorMsg ? (
            <div className="space-y-0.5">
              <div className="text-[11px] font-medium text-red-600 truncate" title={errorMsg}>
                {errorMsg}
              </div>
              <div className="text-[10px] text-slate-500">ចុចដើម្បីព្យាយាមម្ដងទៀត</div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleTogglePlay()}
              className="w-full text-left space-y-0.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 font-medium text-slate-700 truncate">
                  <Mic3D className="w-3.5 h-3.5 shrink-0" />
                  <span>Voice</span>
                </span>
                <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                  0%
                </span>
              </div>
              <div className="text-[10px] text-slate-500 truncate">ចុចស្ដាប់ដើម្បីទាញសំឡេង</div>
            </button>
          )}
        </div>
      </div>

      {/* Audio element is ONLY mounted AFTER full 100% local blob download (zero preloading) */}
      {cachedEntry && (
        <audio
          ref={audioRef}
          src={cachedEntry.blobUrl}
          preload="auto"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d)) setDuration(d);
          }}
          onTimeUpdate={(e) => {
            setCurrentTime(e.currentTarget.currentTime);
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => {
            setIsPlaying(false);
            setCurrentTime(0);
          }}
          className="hidden"
        />
      )}

      {caption && (
        <span className="block text-xs text-slate-600 truncate max-w-xs" title={caption}>
          {caption}
        </span>
      )}
    </div>
  );
}
