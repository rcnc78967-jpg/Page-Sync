import { useEffect, useRef, useState } from 'react';
import { LogOut3D } from './Icons3D';

interface ProfileMenuButtonProps {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  initial: string;
  signingOut: boolean;
  onSignOut: () => Promise<void>;
}

const EXIT_DURATION_MS = 170;

export function ProfileMenuButton({
  displayName,
  email,
  photoURL,
  initial,
  signingOut,
  onSignOut,
}: ProfileMenuButtonProps) {
  const [rendered, setRendered] = useState(false);
  const [closing, setClosing] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const isOpen = rendered && !closing;

  const openMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setClosing(false);
    setRendered(true);
  };

  const closeMenu = () => {
    if (!rendered || closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
      closeTimerRef.current = null;
    }, EXIT_DURATION_MS);
  };

  const toggleMenu = () => {
    if (isOpen) {
      closeMenu();
    } else {
      openMenu();
    }
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!rendered) return;

    const triggerClose = () => {
      if (closeTimerRef.current !== null) return;
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        setRendered(false);
        setClosing(false);
        closeTimerRef.current = null;
      }, EXIT_DURATION_MS);
    };

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        triggerClose();
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        triggerClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [rendered]);

  const resolvedName = displayName || 'អ្នកប្រើប្រាស់';

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={toggleMenu}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label="គណនី Gmail"
        title={email || resolvedName}
        className={`group relative inline-flex items-center justify-center rounded-full p-0.5 transition-all duration-200 cursor-pointer focus:outline-none ${
          isOpen
            ? 'ring-2 ring-blue-500/60 bg-blue-50 scale-105 shadow-sm'
            : 'ring-1 ring-slate-200 hover:ring-blue-300 hover:scale-105 hover:shadow-sm'
        }`}
      >
        {photoURL ? (
          <img
            src={photoURL}
            alt={resolvedName}
            referrerPolicy="no-referrer"
            className="w-9 h-9 rounded-full object-cover block"
          />
        ) : (
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-xs font-semibold flex items-center justify-center">
            {initial}
          </div>
        )}
        <span
          className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
          aria-hidden="true"
        />
      </button>

      {rendered && (
        <div
          role="menu"
          className={`absolute right-0 top-full mt-2.5 w-72 max-w-[calc(100vw-2rem)] rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 overflow-hidden z-50 origin-top-right ${
            closing ? 'profile-menu-out' : 'profile-menu-in'
          }`}
        >
          <div className="p-4 bg-gradient-to-br from-blue-50/80 via-white to-indigo-50/50 border-b border-slate-100">
            <div className="flex items-center gap-3">
              {photoURL ? (
                <img
                  src={photoURL}
                  alt={resolvedName}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-white shadow-sm shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white text-sm font-semibold flex items-center justify-center shadow-sm shrink-0">
                  {initial}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900 truncate">
                  {resolvedName}
                </div>
                <div className="text-[11px] font-medium text-emerald-700 mt-0.5 flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>បានភ្ជាប់ Gmail</span>
                </div>
              </div>
            </div>

            {email && (
              <div className="mt-3 px-3 py-2 rounded-xl bg-white/90 border border-slate-200/80 text-xs text-slate-700 font-medium break-all select-all">
                {email}
              </div>
            )}
          </div>

          <div className="p-2.5 bg-white">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                void onSignOut();
              }}
              disabled={signingOut}
              className="btn-animated w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200/80 rounded-xl transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
            >
              <LogOut3D className="w-4 h-4 shrink-0" />
              <span>{signingOut ? 'កំពុងសម្អាត & ចាកចេញ...' : 'ចាកចេញពីគណនី'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
