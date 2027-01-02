import { useState } from 'react';

interface PageAvatarProps {
  name: string;
  src?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PageAvatarProps['size']>, string> = {
  xs: 'w-4 h-4 text-[9px]',
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-sm',
  lg: 'w-11 h-11 text-base',
};

const FALLBACK_PALETTES = [
  'bg-blue-100 text-blue-700 border-blue-200',
  'bg-emerald-100 text-emerald-700 border-emerald-200',
  'bg-indigo-100 text-indigo-700 border-indigo-200',
  'bg-amber-100 text-amber-800 border-amber-200',
  'bg-rose-100 text-rose-700 border-rose-200',
  'bg-cyan-100 text-cyan-800 border-cyan-200',
] as const;

function getSafeImageUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.length > 500) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

function getPaletteClass(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTES[Math.abs(hash) % FALLBACK_PALETTES.length];
}

export function PageAvatar({
  name,
  src,
  size = 'sm',
  className = '',
}: PageAvatarProps) {
  const safeSrc = getSafeImageUrl(src);
  const [failedSrc, setFailedSrc] = useState<string>('');
  const showImage = Boolean(safeSrc) && failedSrc !== safeSrc;
  const initial = (name || 'P').trim().charAt(0).toUpperCase() || 'P';
  const sizeClass = SIZE_CLASSES[size];

  if (showImage) {
    return (
      <img
        src={safeSrc}
        alt={name || 'Facebook Page'}
        referrerPolicy="no-referrer"
        loading="lazy"
        decoding="async"
        onError={() => setFailedSrc(safeSrc)}
        className={`${sizeClass} rounded-full object-cover shrink-0 border border-slate-200 bg-slate-100 ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full inline-flex items-center justify-center font-bold shrink-0 border select-none ${getPaletteClass(name || 'Page')} ${className}`}
    >
      {initial}
    </span>
  );
}
