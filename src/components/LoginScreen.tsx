import type { CSSProperties } from 'react';
import { Bot3D, Chat3D, Check3D, Google3D, Shield3D } from './Icons3D';
import { useAuth } from '../contexts/AuthContext';
import { APP_CREATOR, APP_VERSION } from '../lib/appVersion';

interface LoginScreenProps {
  onOpenPrivacy?: () => void;
}

export function LoginScreen({ onOpenPrivacy }: LoginScreenProps) {
  const { signInWithGoogle, signingIn, authError } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div
        className="animate-card-in card-hover-lift max-w-4xl w-full mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-2 shadow-sm"
        style={{ '--stagger': 0 } as CSSProperties}
      >
        {/* Left: Product value & features */}
        <div className="p-8 sm:p-10 bg-slate-900 text-white flex flex-col justify-between">
          <div>
            <div className="inline-flex items-center gap-3">
              <img
                src="/assets/aistudio/Facebook_Page_Analytics_Report1_feec98c9.png"
                alt="Facebook Page Report Logo"
                referrerPolicy="no-referrer"
                className="icon-3d-float w-12 h-12 rounded-xl object-cover shrink-0 shadow-md"
              />
              <div>
                <span className="text-lg font-bold tracking-tight whitespace-nowrap block leading-tight">
                  PagePulse
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  {APP_VERSION} · by {APP_CREATOR}
                </span>
              </div>
            </div>

            <h1 className="mt-8 text-2xl sm:text-3xl font-bold leading-snug tracking-tight" style={{ textWrap: 'balance' }}>
              គ្រប់គ្រងរបាយការណ៍ Page Facebook ប្រចាំថ្ងៃ
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              ប្រមូលផ្ដុំ និងតាមដានលទ្ធផលប្រចាំថ្ងៃរបស់គ្រប់ Page អាជីវកម្មអ្នកឱ្យមានរបៀបរៀបរយ និងត្រឹមត្រូវ។
            </p>
          </div>

          <ul className="mt-8 space-y-3 text-sm text-slate-200 border-t border-slate-800 pt-6">
            <li
              className="animate-row-in flex items-center gap-2.5"
              style={{ '--stagger': 1 } as CSSProperties}
            >
              <Chat3D className="w-5 h-5 shrink-0" />
              <span>កត់ត្រាចំនួនអ្នកចូល Chat ប្រចាំថ្ងៃតាម Page នីមួយៗ</span>
            </li>
            <li
              className="animate-row-in flex items-center gap-2.5"
              style={{ '--stagger': 2 } as CSSProperties}
            >
              <Bot3D className="w-5 h-5 shrink-0" />
              <span>ឆ្លើយតប Messenger Live Chat, ផ្ញើ Voice និងប្រើ Chat Bot ជំនួយ</span>
            </li>
            <li
              className="animate-row-in flex items-center gap-2.5"
              style={{ '--stagger': 3 } as CSSProperties}
            >
              <Check3D className="w-5 h-5 shrink-0" />
              <span>មើលក្រាហ្វិកនិន្នាការប្រចាំខែ និងទាញយករបាយការណ៍ជាឯកសារ CSV</span>
            </li>
          </ul>
        </div>

        {/* Right: Sign in action */}
        <div className="p-8 sm:p-10 flex flex-col justify-center">
          <h2 className="text-lg font-semibold text-slate-900">
            ចូលប្រើប្រាស់ប្រព័ន្ធ
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            សូមភ្ជាប់ជាមួយគណនី Google របស់អ្នក ដើម្បីរក្សាទុកទិន្នន័យ Page និងរបាយការណ៍ប្រចាំថ្ងៃដោយសុវត្ថិភាព។
          </p>

          {authError && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="btn-animated mt-6 w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shadow-sm"
          >
            <Google3D className="w-5 h-5 shrink-0" />
            {signingIn ? 'កំពុងភ្ជាប់គណនី...' : 'ចូលប្រើដោយគណនី Google'}
          </button>

          <p className="mt-6 text-xs text-slate-400 leading-relaxed">
            ទិន្នន័យរបស់អ្នកត្រូវបានការពារជាឯកជនសម្រាប់តែគណនីរបស់អ្នកប៉ុណ្ណោះ។
          </p>

          <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-3">
              {onOpenPrivacy ? (
                <button
                  type="button"
                  onClick={onOpenPrivacy}
                  className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap"
                >
                  <Shield3D className="w-3.5 h-3.5 shrink-0" />
                  <span>Privacy</span>
                </button>
              ) : (
                <a
                  href="/privacy"
                  className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800 hover:underline whitespace-nowrap"
                >
                  <Shield3D className="w-3.5 h-3.5 shrink-0" />
                  <span>Privacy</span>
                </a>
              )}
              <a
                href="/terms"
                className="font-medium text-blue-700 hover:text-blue-800 hover:underline whitespace-nowrap"
              >
                Terms
              </a>
              <a
                href="/data-deletion"
                className="font-medium text-rose-700 hover:text-rose-800 hover:underline whitespace-nowrap"
              >
                Data Deletion
              </a>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              {APP_VERSION} · {APP_CREATOR}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
