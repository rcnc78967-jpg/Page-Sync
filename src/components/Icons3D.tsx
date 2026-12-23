import { useId, type ReactNode } from 'react';

export interface Icon3DProps {
  className?: string;
  spin?: boolean;
}

type Palette3D = {
  top: string;
  mid: string;
  bottom: string;
  rim: string;
  shadow: string;
  accent: string;
};

const PALETTES = {
  blue: {
    top: '#60A5FA',
    mid: '#2563EB',
    bottom: '#1D4ED8',
    rim: '#1E3A8A',
    shadow: 'rgba(37, 99, 235, 0.30)',
    accent: '#DBEAFE',
  },
  teal: {
    top: '#2DD4BF',
    mid: '#0D9488',
    bottom: '#0F766E',
    rim: '#115E59',
    shadow: 'rgba(13, 148, 136, 0.28)',
    accent: '#CCFBF1',
  },
  emerald: {
    top: '#34D399',
    mid: '#10B981',
    bottom: '#059669',
    rim: '#065F46',
    shadow: 'rgba(16, 185, 129, 0.28)',
    accent: '#D1FAE5',
  },
  amber: {
    top: '#FBBF24',
    mid: '#F59E0B',
    bottom: '#D97706',
    rim: '#92400E',
    shadow: 'rgba(245, 158, 11, 0.28)',
    accent: '#FEF3C7',
  },
  red: {
    top: '#FB7185',
    mid: '#EF4444',
    bottom: '#DC2626',
    rim: '#991B1B',
    shadow: 'rgba(239, 68, 68, 0.30)',
    accent: '#FEE2E2',
  },
  purple: {
    top: '#C084FC',
    mid: '#9333EA',
    bottom: '#7E22CE',
    rim: '#581C87',
    shadow: 'rgba(147, 51, 234, 0.28)',
    accent: '#F3E8FF',
  },
  indigo: {
    top: '#818CF8',
    mid: '#4F46E5',
    bottom: '#4338CA',
    rim: '#312E81',
    shadow: 'rgba(79, 70, 229, 0.28)',
    accent: '#E0E7FF',
  },
  slate: {
    top: '#94A3B8',
    mid: '#475569',
    bottom: '#334155',
    rim: '#1E293B',
    shadow: 'rgba(51, 65, 85, 0.25)',
    accent: '#F1F5F9',
  },
  sky: {
    top: '#38BDF8',
    mid: '#0284C7',
    bottom: '#0369A1',
    rim: '#0C4A6E',
    shadow: 'rgba(2, 132, 199, 0.28)',
    accent: '#E0F2FE',
  },
} as const satisfies Record<string, Palette3D>;

type PaletteKey = keyof typeof PALETTES;

function BaseTile3D({
  palette,
  className = 'w-5 h-5',
  spin = false,
  children,
}: {
  palette: PaletteKey;
  className?: string;
  spin?: boolean;
  children: (ids: { fgId: string; shineId: string; accentId: string }) => ReactNode;
}) {
  const rawId = useId().replace(/:/g, '');
  const p = PALETTES[palette];
  const baseId = `b_${rawId}`;
  const rimId = `r_${rawId}`;
  const shineId = `s_${rawId}`;
  const fgId = `f_${rawId}`;
  const accentId = `a_${rawId}`;
  const dropId = `d_${rawId}`;

  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 select-none ${spin ? 'animate-spin' : ''} ${className}`}
      style={{ filter: `drop-shadow(0 2px 3px ${p.shadow})` }}
    >
      <defs>
        <linearGradient id={baseId} x1="6" y1="3" x2="34" y2="35" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.top} />
          <stop offset="55%" stopColor={p.mid} />
          <stop offset="100%" stopColor={p.bottom} />
        </linearGradient>
        <linearGradient id={rimId} x1="20" y1="8" x2="20" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.bottom} />
          <stop offset="100%" stopColor={p.rim} />
        </linearGradient>
        <linearGradient id={shineId} x1="8" y1="4" x2="24" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.0" />
        </linearGradient>
        <linearGradient id={fgId} x1="12" y1="10" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor={p.accent} />
        </linearGradient>
        <linearGradient id={accentId} x1="10" y1="10" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={p.accent} />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.7" />
        </linearGradient>
        <filter id={dropId} x="-15%" y="-15%" width="130%" height="140%">
          <feDropShadow dx="0" dy="1.4" stdDeviation="1" floodColor={p.rim} floodOpacity="0.45" />
        </filter>
      </defs>

      {/* 3D Extruded Bottom Rim Layer */}
      <rect x="4" y="7" width="32" height="30" rx="10" fill={`url(#${rimId})`} />
      {/* 3D Elevated Face Layer */}
      <rect x="4" y="4" width="32" height="30" rx="10" fill={`url(#${baseId})`} />
      {/* Top Bevel Specular Highlight */}
      <path
        d="M14 5H26C31 5 35 9 35 14V15.5C27.5 19.5 13 20 5 16V14C5 9 9 5 14 5Z"
        fill={`url(#${shineId})`}
      />
      <rect
        x="4.5"
        y="4.5"
        width="31"
        height="29"
        rx="9.5"
        stroke="#FFFFFF"
        strokeOpacity="0.32"
        strokeWidth="1"
      />
      {/* Sculpted 3D Foreground Symbol */}
      <g filter={`url(#${dropId})`}>{children({ fgId, shineId, accentId })}</g>
    </svg>
  );
}

export function Dashboard3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="11" y="10.5" width="7.5" height="9.5" rx="2.2" fill={`url(#${fgId})`} />
          <rect x="21.5" y="10.5" width="7.5" height="6" rx="2" fill={`url(#${accentId})`} />
          <rect x="21.5" y="19" width="7.5" height="9" rx="2.2" fill={`url(#${fgId})`} />
          <rect x="11" y="22.5" width="7.5" height="5.5" rx="2" fill={`url(#${accentId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function Reports3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="11" y="9.5" width="18" height="20" rx="3" fill={`url(#${fgId})`} />
          <rect x="14" y="14" width="3" height="11" rx="1.2" fill="#4338CA" />
          <rect x="18.5" y="17" width="3" height="8" rx="1.2" fill="#6366F1" />
          <rect x="23" y="12" width="3" height="13" rx="1.2" fill="#312E81" />
          <rect x="14" y="11" width="12" height="1.5" rx="0.75" fill={`url(#${accentId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function Users3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="teal" className={className}>
      {({ fgId, accentId }) => (
        <>
          <circle cx="24.5" cy="14.5" r="3" fill={`url(#${accentId})`} />
          <path
            d="M21 25.5C21 22.8 22.8 21 25.2 21C27.6 21 29.2 22.8 29.2 25.5V26.5H21V25.5Z"
            fill={`url(#${accentId})`}
          />
          <circle cx="16.5" cy="14" r="4" fill={`url(#${fgId})`} />
          <path
            d="M10.5 26.5C10.5 22.7 13.1 20 16.5 20C19.9 20 22.5 22.7 22.5 26.5V27.2H10.5V26.5Z"
            fill={`url(#${fgId})`}
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Pages3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="sky" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="13" y="10" width="15.5" height="15" rx="3" fill={`url(#${accentId})`} />
          <rect x="10.5" y="13" width="15.5" height="15.5" rx="3" fill={`url(#${fgId})`} />
          <rect x="13.5" y="16.5" width="9.5" height="2" rx="1" fill="#0369A1" />
          <rect x="13.5" y="20.5" width="6.5" height="2" rx="1" fill="#0284C7" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Chat3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M20 9.5C14.2 9.5 9.5 13.6 9.5 18.8C9.5 21.6 10.9 24.1 13.2 25.8L12.3 29.3L16.3 27.4C17.5 27.8 18.7 28 20 28C25.8 28 30.5 23.9 30.5 18.8C30.5 13.6 25.8 9.5 20 9.5Z"
            fill={`url(#${fgId})`}
          />
          <path
            d="M15.2 20.6L18.4 17.1L20.8 19.2L24.8 16.5L21.5 20.2L19.1 18.1L15.2 20.6Z"
            fill="#1D4ED8"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Comment3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="teal" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M12.5 10.5H27.5C29.1 10.5 30.5 11.9 30.5 13.5V22.5C30.5 24.1 29.1 25.5 27.5 25.5H17.8L12.5 29.5V25.5C10.9 25.5 9.5 24.1 9.5 22.5V13.5C9.5 11.9 10.9 10.5 12.5 10.5Z"
            fill={`url(#${fgId})`}
          />
          <rect x="14" y="15" width="12" height="2.1" rx="1" fill="#0F766E" />
          <rect x="14" y="19" width="8.5" height="2.1" rx="1" fill="#0D9488" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Clock3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId }) => (
        <>
          <circle cx="20" cy="19" r="9.5" fill={`url(#${fgId})`} />
          <path
            d="M20 13.5V19.3L24 21.8"
            stroke="#B45309"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="19" r="1.5" fill="#92400E" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Alert3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="red" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M20 9.5L30.2 27.2C30.8 28.2 30.1 29.5 28.9 29.5H11.1C9.9 29.5 9.2 28.2 9.8 27.2L20 9.5Z"
            fill={`url(#${fgId})`}
          />
          <rect x="18.7" y="15.5" width="2.6" height="7" rx="1.3" fill="#B91C1C" />
          <circle cx="20" cy="25.2" r="1.5" fill="#B91C1C" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Album3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="red" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="13" y="9.5" width="16" height="14" rx="2.8" fill={`url(#${accentId})`} />
          <rect x="10.5" y="12.5" width="17" height="15.5" rx="3" fill={`url(#${fgId})`} />
          <circle cx="19" cy="18.8" r="3.4" fill="#DC2626" />
          <rect x="17.9" y="16.8" width="2.2" height="2.4" rx="1" fill="#FFFFFF" />
          <circle cx="19" cy="20.7" r="0.9" fill="#FFFFFF" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Sync3D({ className = 'w-5 h-5', spin }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className} spin={spin}>
      {({ fgId }) => (
        <>
          <path
            d="M27.2 15.6C25.7 12.6 22.8 10.8 19.4 10.8C15 10.8 11.4 14 10.8 18.2"
            stroke={`url(#${fgId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path d="M28.8 11.5V16.8H23.5" stroke={`url(#${fgId})`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <path
            d="M12.8 22.4C14.3 25.4 17.2 27.2 20.6 27.2C25 27.2 28.6 24 29.2 19.8"
            stroke={`url(#${fgId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path d="M11.2 26.5V21.2H16.5" stroke={`url(#${fgId})`} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function LivePulse3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="emerald" className={className}>
      {({ fgId, accentId }) => (
        <>
          <circle cx="20" cy="19" r="9" stroke={`url(#${accentId})`} strokeWidth="2" strokeDasharray="3 2" />
          <circle cx="20" cy="19" r="5" fill={`url(#${fgId})`} />
          <circle cx="20" cy="19" r="2.2" fill="#059669" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Eye3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M9.5 19C11.8 14.3 15.6 12 20 12C24.4 12 28.2 14.3 30.5 19C28.2 23.7 24.4 26 20 26C15.6 26 11.8 23.7 9.5 19Z"
            fill={`url(#${fgId})`}
          />
          <circle cx="20" cy="19" r="3.6" fill="#1D4ED8" />
          <circle cx="21.1" cy="17.8" r="1.2" fill="#FFFFFF" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Link3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M17.5 22.5L22.5 17.5"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M19 14.2L21.5 11.7C23.4 9.8 26.5 9.8 28.3 11.7C30.2 13.5 30.2 16.6 28.3 18.5L25.8 21"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path
            d="M21 23.8L18.5 26.3C16.6 28.2 13.5 28.2 11.7 26.3C9.8 24.5 9.8 21.4 11.7 19.5L14.2 17"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Unlink3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="red" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M15 24L12.5 26.5C10.9 28.1 8.4 28.1 6.8 26.5"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
            transform="translate(4 -2)"
          />
          <path
            d="M21 14L23.5 11.5C25.1 9.9 27.6 9.9 29.2 11.5C30.8 13.1 30.8 15.6 29.2 17.2L26.7 19.7"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          <path d="M12 12L28 27" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Send3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <path
          d="M10.5 18.8L29 10.5L23.2 28.8L18.4 21.6L10.5 18.8Z"
          fill={`url(#${fgId})`}
        />
      )}
    </BaseTile3D>
  );
}

export function Mic3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="purple" className={className}>
      {({ fgId }) => (
        <>
          <rect x="16.8" y="9.8" width="6.4" height="11.2" rx="3.2" fill={`url(#${fgId})`} />
          <path
            d="M13.2 18.5C13.2 22.2 16.2 25 20 25C23.8 25 26.8 22.2 26.8 18.5"
            stroke={`url(#${fgId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path d="M20 25V28.5M16.5 28.5H23.5" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Image3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="sky" className={className}>
      {({ fgId }) => (
        <>
          <rect x="10" y="11" width="20" height="16.5" rx="3" fill={`url(#${fgId})`} />
          <circle cx="15" cy="16" r="2" fill="#0284C7" />
          <path d="M12.5 25L17.5 19.5L21 23L24 20L27.5 25H12.5Z" fill="#0369A1" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Video3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="purple" className={className}>
      {({ fgId }) => (
        <>
          <rect x="9.8" y="12.2" width="14.2" height="13.6" rx="2.8" fill={`url(#${fgId})`} />
          <path d="M25.2 16.2L30.2 13.2V24.8L25.2 21.8V16.2Z" fill={`url(#${fgId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function File3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M13 10H22.5L27 14.5V27.5C27 28.6 26.1 29.5 25 29.5H13C11.9 29.5 11 28.6 11 27.5V12C11 10.9 11.9 10 13 10Z"
            fill={`url(#${fgId})`}
          />
          <rect x="14.5" y="17.5" width="9" height="1.8" rx="0.9" fill="#475569" />
          <rect x="14.5" y="21.5" width="7" height="1.8" rx="0.9" fill="#64748B" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Download3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M20 10.5V22M20 22L15.2 17.4M20 22L24.8 17.4"
            stroke={`url(#${fgId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M12 26.5H28" stroke={`url(#${fgId})`} strokeWidth="2.8" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Trash3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="red" className={className}>
      {({ fgId }) => (
        <>
          <path d="M12.5 14H27.5M17 11.5H23" stroke={`url(#${fgId})`} strokeWidth="2.4" strokeLinecap="round" />
          <path
            d="M14.2 16H25.8L24.7 26.8C24.6 27.8 23.8 28.5 22.8 28.5H17.2C16.2 28.5 15.4 27.8 15.3 26.8L14.2 16Z"
            fill={`url(#${fgId})`}
          />
          <rect x="17.3" y="18.5" width="1.8" height="7" rx="0.9" fill="#DC2626" />
          <rect x="20.9" y="18.5" width="1.8" height="7" rx="0.9" fill="#DC2626" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Edit3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId }) => (
        <path
          d="M12.5 24.5L23.8 13.2L26.8 16.2L15.5 27.5H12.5V24.5ZM25 12L26.8 10.2C27.5 9.5 28.6 9.5 29.3 10.2L29.8 10.7C30.5 11.4 30.5 12.5 29.8 13.2L28 15L25 12Z"
          fill={`url(#${fgId})`}
        />
      )}
    </BaseTile3D>
  );
}

export function Check3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="emerald" className={className}>
      {({ fgId }) => (
        <path
          d="M12.5 19.5L17.6 24.6L28 14.2"
          stroke={`url(#${fgId})`}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </BaseTile3D>
  );
}

export function Pause3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId }) => (
        <>
          <rect x="14" y="12" width="4.2" height="14" rx="1.6" fill={`url(#${fgId})`} />
          <rect x="21.8" y="12" width="4.2" height="14" rx="1.6" fill={`url(#${fgId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function Play3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="emerald" className={className}>
      {({ fgId }) => (
        <path d="M15.2 12L27.5 19L15.2 26V12Z" fill={`url(#${fgId})`} />
      )}
    </BaseTile3D>
  );
}

export function FolderPlus3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="sky" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M10.5 13C10.5 11.9 11.4 11 12.5 11H17.5L19.6 13.5H27.5C28.6 13.5 29.5 14.4 29.5 15.5V25.5C29.5 26.6 28.6 27.5 27.5 27.5H12.5C11.4 27.5 10.5 26.6 10.5 25.5V13Z"
            fill={`url(#${fgId})`}
          />
          <path d="M20 17.5V23.5M17 20.5H23" stroke="#0369A1" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Database3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId, accentId }) => (
        <>
          <ellipse cx="20" cy="12.8" rx="8.5" ry="3" fill={`url(#${fgId})`} />
          <path
            d="M11.5 14.8V19C11.5 20.7 15.3 22 20 22C24.7 22 28.5 20.7 28.5 19V14.8C26.5 16.1 23.4 16.7 20 16.7C16.6 16.7 13.5 16.1 11.5 14.8Z"
            fill={`url(#${accentId})`}
          />
          <path
            d="M11.5 21V25.2C11.5 26.9 15.3 28.2 20 28.2C24.7 28.2 28.5 26.9 28.5 25.2V21C26.5 22.3 23.4 22.9 20 22.9C16.6 22.9 13.5 22.3 11.5 21Z"
            fill={`url(#${fgId})`}
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function FilePlus3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M13.5 10H22.2L26.8 14.6V27C26.8 28.1 25.9 29 24.8 29H13.5C12.4 29 11.5 28.1 11.5 27V12C11.5 10.9 12.4 10 13.5 10Z"
            fill={`url(#${fgId})`}
          />
          <path d="M19.2 17.5V23.5M16.2 20.5H22.2" stroke="#1D4ED8" strokeWidth="2.4" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Briefcase3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId }) => (
        <>
          <path d="M16.5 13V11.2C16.5 10.4 17.1 9.8 17.9 9.8H22.1C22.9 9.8 23.5 10.4 23.5 11.2V13" stroke={`url(#${fgId})`} strokeWidth="2.2" />
          <rect x="10.5" y="13.5" width="19" height="14" rx="3" fill={`url(#${fgId})`} />
          <rect x="10.5" y="18.2" width="19" height="2" fill="#4338CA" />
          <rect x="18" y="17.3" width="4" height="3.8" rx="1" fill="#FFFFFF" />
        </>
      )}
    </BaseTile3D>
  );
}

export function LogOut3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M17.5 11.5H13.5C12.4 11.5 11.5 12.4 11.5 13.5V24.5C11.5 25.6 12.4 26.5 13.5 26.5H17.5"
            stroke={`url(#${fgId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path
            d="M17.5 19H28M28 19L24 15M28 19L24 23"
            stroke={`url(#${fgId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Search3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <>
          <circle cx="18.2" cy="17.5" r="5.8" stroke={`url(#${fgId})`} strokeWidth="2.6" />
          <path d="M22.8 22.1L27.8 27.1" stroke={`url(#${fgId})`} strokeWidth="2.8" strokeLinecap="round" />
        </>
      )}
    </BaseTile3D>
  );
}

export function ExternalLink3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M23.5 11.5H28.5V16.5M28.2 11.8L19.2 20.8"
            stroke={`url(#${fgId})`}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M25.5 21V25.5C25.5 26.6 24.6 27.5 23.5 27.5H13.5C12.4 27.5 11.5 26.6 11.5 25.5V15.5C11.5 14.4 12.4 13.5 13.5 13.5H18"
            stroke={`url(#${fgId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function ArrowUpRight3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <path
          d="M14.5 24.5L25.5 13.5M17 13.5H25.5V22"
          stroke={`url(#${fgId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </BaseTile3D>
  );
}

export function UserRound3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <>
          <circle cx="20" cy="14.5" r="4.2" fill={`url(#${fgId})`} />
          <path
            d="M12.5 26.8C12.5 22.8 15.8 20.2 20 20.2C24.2 20.2 27.5 22.8 27.5 26.8V27.5H12.5V26.8Z"
            fill={`url(#${fgId})`}
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function UserCheck3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="emerald" className={className}>
      {({ fgId }) => (
        <>
          <circle cx="17.5" cy="14.5" r="3.8" fill={`url(#${fgId})`} />
          <path
            d="M11 26.8C11 23 13.9 20.5 17.5 20.5C20.2 20.5 22.5 22 23.4 24.5V27.2H11V26.8Z"
            fill={`url(#${fgId})`}
          />
          <path
            d="M23.5 19.5L25.8 21.8L29.8 17.6"
            stroke={`url(#${fgId})`}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Close3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <path
          d="M14.5 13.5L25.5 24.5M25.5 13.5L14.5 24.5"
          stroke={`url(#${fgId})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      )}
    </BaseTile3D>
  );
}

export function Menu3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId }) => (
        <path
          d="M12.5 14H27.5M12.5 19H27.5M12.5 24H27.5"
          stroke={`url(#${fgId})`}
          strokeWidth="2.6"
          strokeLinecap="round"
        />
      )}
    </BaseTile3D>
  );
}

export function Volume3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="purple" className={className}>
      {({ fgId }) => (
        <>
          <path d="M11.5 16.5H15.5L20.5 12V26L15.5 21.5H11.5V16.5Z" fill={`url(#${fgId})`} />
          <path
            d="M23.8 15.5C25.2 17 25.2 21 23.8 22.5M26.8 13C29.4 16 29.4 22 26.8 25"
            stroke={`url(#${fgId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Facebook3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <path
          d="M22.2 28.5V20H25L25.5 16.5H22.2V14.3C22.2 13.3 22.5 12.6 23.9 12.6H25.7V9.5C25.4 9.5 24.3 9.4 23 9.4C20.3 9.4 18.5 11 18.5 14V16.5H15.5V20H18.5V28.5H22.2Z"
          fill={`url(#${fgId})`}
        />
      )}
    </BaseTile3D>
  );
}

export function Zap3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId }) => (
        <path
          d="M21.5 10L12.5 20.5H19.5L18.5 28L27.5 17.5H20.5L21.5 10Z"
          fill={`url(#${fgId})`}
        />
      )}
    </BaseTile3D>
  );
}

export function Plus3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="blue" className={className}>
      {({ fgId }) => (
        <path
          d="M20 12V26M13 19H27"
          stroke={`url(#${fgId})`}
          strokeWidth="3"
          strokeLinecap="round"
        />
      )}
    </BaseTile3D>
  );
}

export function Copy3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="14.5" y="10" width="13.5" height="15" rx="2.6" fill={`url(#${accentId})`} />
          <rect x="11" y="13.5" width="13.5" height="15" rx="2.6" fill={`url(#${fgId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function Rotate3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId }) => (
        <>
          <path
            d="M12.5 17.5C13.7 13.7 17.2 11 21.3 11C26.2 11 30 14.8 30 19.6C30 24.4 26.2 28.2 21.3 28.2C17.6 28.2 14.4 26 13 22.8"
            stroke={`url(#${fgId})`}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path
            d="M10.8 12.2V18.2H16.8"
            stroke={`url(#${fgId})`}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Google3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="sky" className={className}>
      {({ fgId }) => (
        <path
          d="M27.8 18.2H20V21.3H24.6C24.2 23.5 22.3 25 19.9 25C16.9 25 14.6 22.5 14.6 19.5C14.6 16.5 16.9 14 19.9 14C21.3 14 22.6 14.5 23.6 15.4L26 13C24.4 11.6 22.3 10.7 19.9 10.7C15 10.7 11.1 14.6 11.1 19.5C11.1 24.4 15 28.3 19.9 28.3C24.6 28.3 28.1 24.9 28.1 19.7C28.1 19.2 28 18.7 27.8 18.2Z"
          fill={`url(#${fgId})`}
        />
      )}
    </BaseTile3D>
  );
}

export function Bot3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="purple" className={className}>
      {({ fgId, accentId }) => (
        <>
          <rect x="20" y="9" width="2" height="5" rx="1" fill={`url(#${accentId})`} />
          <circle cx="21" cy="8.5" r="2" fill={`url(#${fgId})`} />
          <rect x="11" y="13.5" width="20" height="14.5" rx="5" fill={`url(#${fgId})`} />
          <circle cx="17" cy="20.5" r="2" fill="#6D28D9" />
          <circle cx="25" cy="20.5" r="2" fill="#6D28D9" />
          <rect x="17.5" y="24" width="7" height="1.8" rx="0.9" fill="#6D28D9" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Smile3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId }) => (
        <>
          <circle cx="21" cy="20.5" r="9.5" fill={`url(#${fgId})`} />
          <circle cx="17.8" cy="18.6" r="1.4" fill="#92400E" />
          <circle cx="24.2" cy="18.6" r="1.4" fill="#92400E" />
          <path
            d="M16.8 22.8C18 24.7 19.4 25.5 21 25.5C22.6 25.5 24 24.7 25.2 22.8"
            stroke="#92400E"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Settings3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="slate" className={className}>
      {({ fgId, accentId }) => (
        <>
          <path
            d="M20 9.5C20.9 9.5 21.7 9.6 22.3 9.9L22.9 12.1C23.6 12.4 24.3 12.8 24.9 13.3L27 12.4C27.9 13.2 28.6 14.2 29.1 15.3L27.5 16.9C27.7 17.6 27.8 18.4 27.8 19.2C27.8 20 27.7 20.8 27.5 21.5L29.1 23.1C28.6 24.2 27.9 25.2 27 26L24.9 25.1C24.3 25.6 23.6 26 22.9 26.3L22.3 28.5C21.6 28.8 20.8 28.9 20 28.9C19.2 28.9 18.4 28.8 17.7 28.5L17.1 26.3C16.4 26 15.7 25.6 15.1 25.1L13 26C12.1 25.2 11.4 24.2 10.9 23.1L12.5 21.5C12.3 20.8 12.2 20 12.2 19.2C12.2 18.4 12.3 17.6 12.5 16.9L10.9 15.3C11.4 14.2 12.1 13.2 13 12.4L15.1 13.3C15.7 12.8 16.4 12.4 17.1 12.1L17.7 9.9C18.3 9.6 19.1 9.5 20 9.5Z"
            fill={`url(#${fgId})`}
          />
          <circle cx="20" cy="19.2" r="3.6" fill="#334155" />
          <circle cx="20" cy="19.2" r="1.8" fill={`url(#${accentId})`} />
        </>
      )}
    </BaseTile3D>
  );
}

export function Shield3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="emerald" className={className}>
      {({ fgId, accentId }) => (
        <>
          <path
            d="M20 8.5L29 12.2V18.8C29 24.1 25.2 28.3 20 30.2C14.8 28.3 11 24.1 11 18.8V12.2L20 8.5Z"
            fill={`url(#${fgId})`}
          />
          <path
            d="M20 11.2L26.2 13.7V18.5C26.2 22.3 23.6 25.3 20 26.8V11.2Z"
            fill={`url(#${accentId})`}
            opacity="0.55"
          />
          <path
            d="M16.4 19.2L18.9 21.7L24 16.4"
            stroke="#065F46"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Key3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId, accentId }) => (
        <>
          <circle cx="15.5" cy="20" r="5.6" fill={`url(#${fgId})`} />
          <circle cx="15.5" cy="20" r="2.2" fill="#B45309" />
          <path
            d="M20.2 18.4H30.2C30.8 18.4 31.2 18.8 31.2 19.4V20.6C31.2 21.2 30.8 21.6 30.2 21.6H28.8V24.2C28.8 24.8 28.4 25.2 27.8 25.2H26.4C25.8 25.2 25.4 24.8 25.4 24.2V21.6H24.2V23.4C24.2 24 23.8 24.4 23.2 24.4H22.2C21.6 24.4 21.2 24 21.2 23.4V21.6H20.2V18.4Z"
            fill={`url(#${accentId})`}
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Telegram3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="sky" className={className}>
      {({ fgId, accentId }) => (
        <>
          <path
            d="M29.4 12.1L26.2 27.7C25.9 28.9 25.1 29.2 24 28.6L18.4 24.4L15.7 27C15.4 27.3 15.1 27.6 14.5 27.6L14.9 21.9L25.3 12.5C25.8 12.1 25.2 11.9 24.6 12.3L11.8 20.4L6.3 18.7C5.1 18.3 5.1 17.5 6.6 16.9L27.9 10.6C28.9 10.3 29.7 10.9 29.4 12.1Z"
            fill={`url(#${fgId})`}
            transform="translate(2.5 1) scale(0.88)"
          />
          <path
            d="M15.4 22.1L24.5 13.7L17.9 24.2L15.4 22.1Z"
            fill={`url(#${accentId})`}
            opacity="0.65"
            transform="translate(2.5 1) scale(0.88)"
          />
        </>
      )}
    </BaseTile3D>
  );
}

export function Moon3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="indigo" className={className}>
      {({ fgId, accentId }) => (
        <>
          <path
            d="M23.5 23.6C18.8 23.6 15.1 19.9 15.1 15.2C15.1 13 15.9 11 17.3 9.5C12.9 10.2 9.6 14 9.6 18.6C9.6 23.7 13.7 27.8 18.8 27.8C22.8 27.8 26.2 25.3 27.5 21.8C26.4 22.9 25 23.6 23.5 23.6Z"
            fill={`url(#${fgId})`}
            transform="translate(1 1)"
          />
          <circle cx="26.5" cy="12.5" r="2" fill={`url(#${accentId})`} />
          <circle cx="29.5" cy="16.5" r="1.2" fill={`url(#${accentId})`} opacity="0.85" />
        </>
      )}
    </BaseTile3D>
  );
}

export function Sun3D({ className = 'w-5 h-5' }: Icon3DProps) {
  return (
    <BaseTile3D palette="amber" className={className}>
      {({ fgId, accentId }) => (
        <>
          <circle cx="20" cy="20" r="5.6" fill={`url(#${fgId})`} />
          <circle cx="18.2" cy="18.2" r="2.1" fill={`url(#${accentId})`} opacity="0.55" />
          <path
            d="M20 9.5V12.2M20 27.8V30.5M9.5 20H12.2M27.8 20H30.5M12.6 12.6L14.5 14.5M25.5 25.5L27.4 27.4M27.4 12.6L25.5 14.5M14.5 25.5L12.6 27.4"
            stroke={`url(#${accentId})`}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      )}
    </BaseTile3D>
  );
}
