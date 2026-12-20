import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const WAVE_BARS = [
  32, 52, 74, 46, 86, 60, 40, 92, 68, 48, 82, 56, 70, 38, 88, 62, 44, 78, 50, 34, 66, 42,
];

function formatSec(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

interface MessengerVoiceBubbleProps {
  src: string;
  compact?: boolean;
  label?: string;
}

export function MessengerVoiceBubble({ src, compact = false }: MessengerVoiceBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setLoadError(false);
  }, [src]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      return;
    }
    try {
      setLoadError(false);
      await el.play();
    } catch {
      setLoadError(true);
      setPlaying(false);
    }
  };

  const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  const handleSeek = (barIndex: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(duration) || duration <= 0) return;
    const ratio = (barIndex + 0.5) / WAVE_BARS.length;
    el.currentTime = Math.max(0, Math.min(duration, ratio * duration));
    setCurrentTime(el.currentTime);
  };

  return (
    <div
      className={`rounded-full bg-[#0084FF] text-white shadow-xs flex items-center gap-2.5 select-none ${
        compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const dur = e.currentTarget.duration;
          if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onError={() => {
          setLoadError(true);
          setPlaying(false);
        }}
      />

      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'ផ្អាកសំឡេង' : 'ចាក់សំឡេង Voice'}
        className={`rounded-full bg-white text-[#0084FF] hover:bg-blue-50 flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          compact ? 'w-7 h-7' : 'w-8 h-8'
        }`}
      >
        {playing ? (
          <Pause className={compact ? 'w-3.5 h-3.5 fill-current' : 'w-4 h-4 fill-current'} />
        ) : (
          <Play
            className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} fill-current translate-x-[1px]`}
          />
        )}
      </button>

      {/* Messenger-style waveform bars */}
      <div className="flex-1 flex items-center gap-[3px] h-7 min-w-0">
        {WAVE_BARS.map((heightPct, idx) => {
          const ratio = (idx + 1) / WAVE_BARS.length;
          const active = ratio <= progress;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleSeek(idx)}
              aria-label={`រំកិលទៅ ${Math.round(ratio * 100)}%`}
              className="flex-1 h-full flex items-center justify-center p-0 m-0 bg-transparent border-0 hover:transform-none"
            >
              <span
                className={`block w-full max-w-[3.5px] rounded-full transition-colors ${
                  active ? 'bg-white' : 'bg-white/45'
                }`}
                style={{
                  height: `${Math.max(20, compact ? Math.round(heightPct * 0.78) : heightPct)}%`,
                }}
              />
            </button>
          );
        })}
      </div>

      <span className="font-mono tabular-nums text-[11px] font-semibold bg-white/18 px-2 py-0.5 rounded-full shrink-0">
        {loadError ? '!' : playing || currentTime > 0 ? formatSec(currentTime) : formatSec(duration)}
      </span>
    </div>
  );
}
