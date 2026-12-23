import { useState, type CSSProperties } from 'react';
import { Download, PlusSquare, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallCard({ stagger = 2 }: { stagger?: number }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  // Hide completely when already opened as a standalone Home Screen app
  if (isInstalled) {
    return null;
  }

  return (
    <>
      <div
        className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        style={{ '--stagger': stagger } as CSSProperties}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border bg-blue-50 border-blue-200 text-blue-600">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900">
              ដំឡើងជា App ពេញអេក្រង់ (Add to Home Screen)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {isIOS
                ? 'នៅលើ iPhone/iPad សូមបន្ថែម PagePulse ទៅ Home Screen ដើម្បីបើកពេញអេក្រង់ដូច App ពិតប្រាកដ (គ្មានរបារ Safari)។'
                : 'ដំឡើង PagePulse លើទូរសព្ទ ឬកុំព្យូទ័រ ដើម្បីបើកពេញអេក្រង់ដូច App ពិតប្រាកដ។'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            if (isInstallable) {
              void install();
            } else {
              setShowGuide(true);
            }
          }}
          className="btn-animated inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-[#0084FF] hover:bg-[#0073E6] text-white shadow-xs whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{isInstallable ? 'ដំឡើង App ឥឡូវនេះ' : 'វិធីដំឡើងលើទូរសព្ទ'}</span>
        </button>
      </div>

      {showGuide && <PWAInstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

export function PWAInstallSidebarButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (isInstallable) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="w-full mb-2.5 flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 transition-colors cursor-pointer"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">
          {isInstallable ? 'ដំឡើង App ពេញអេក្រង់' : 'Add to Home Screen'}
        </span>
      </button>

      {showGuide && <PWAInstallGuideModal isIOS={isIOS} onClose={() => setShowGuide(false)} />}
    </>
  );
}

function PWAInstallGuideModal({
  isIOS,
  onClose,
}: {
  isIOS: boolean;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 filter-backdrop-in"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-5 shadow-2xl modal-pop-in space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/apple-touch-icon.png"
              alt="PagePulse App Icon"
              className="w-11 h-11 rounded-xl shadow-xs shrink-0"
            />
            <div className="min-w-0">
              <h3
                id="pwa-guide-title"
                className="text-base font-bold text-slate-900 leading-tight"
              >
                ដំឡើង PagePulse ជា App
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {isIOS ? 'សម្រាប់ iPhone / iPad (Safari)' : 'សម្រាប់ទូរសព្ទ / Android'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 shrink-0 cursor-pointer"
            aria-label="បិទ"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
            <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="w-6 h-6 rounded-full bg-[#0084FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <span className="flex-1">
                ចុចប៊ូតុង <strong className="inline-flex items-center gap-1 text-slate-900"><Share className="w-3.5 h-3.5 text-[#0084FF]" /> Share</strong> នៅលើរបារ Safari (ផ្នែកខាងលើ ឬខាងក្រោម)។
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="w-6 h-6 rounded-full bg-[#0084FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <span className="flex-1">
                រំកិលចុះក្រោម រួចជ្រើស <strong className="inline-flex items-center gap-1 text-slate-900"><PlusSquare className="w-3.5 h-3.5 text-[#0084FF]" /> Add to Home Screen</strong>។
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="w-6 h-6 rounded-full bg-[#0084FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <span className="flex-1">
                ចុច <strong className="text-slate-900">Add</strong> រួចបើកពីអេក្រង់ដើម វានឹងបង្ហាញពេញអេក្រង់ដូច App!
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
            <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="w-6 h-6 rounded-full bg-[#0084FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <span className="flex-1">
                ចុចម៉ឺនុយ <strong className="text-slate-900">⋮ (More)</strong> នៅជ្រុងខាងស្ដាំលើ Chrome។
              </span>
            </li>
            <li className="flex items-start gap-2.5 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
              <span className="w-6 h-6 rounded-full bg-[#0084FF] text-white text-xs font-bold flex items-center justify-center shrink-0">
                2
              </span>
              <span className="flex-1">
                ជ្រើស <strong className="text-slate-900">Add to Home screen</strong> ឬ <strong className="text-slate-900">Install app</strong> ដើម្បីបើកពេញអេក្រង់ដូច App។
              </span>
            </li>
          </ol>
        )}

        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed">
          ចំណាំ៖ ប្រសិនបើអ្នកបាន Add ពីមុនមក សូមលុប icon ចាស់ចេញពី Home Screen សិន រួច Refresh ទំព័រ និង Add ម្ដងទៀត ទើបវាបើកពេញអេក្រង់ថ្មី។
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-semibold text-slate-800 transition-colors cursor-pointer"
        >
          យល់ព្រម
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[80] flex items-center gap-2 rounded-full bg-amber-500 px-4 py-2 text-xs font-semibold text-white shadow-lg whitespace-nowrap"
      role="status"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>គ្មានអ៊ីនធឺណិត — កំពុងបង្ហាញទិន្នន័យដែលបានរក្សាទុក</span>
    </div>
  );
}
