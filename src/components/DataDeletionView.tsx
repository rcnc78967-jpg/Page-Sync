import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check3D,
  Clock3D,
  Link3D,
  Search3D,
  Shield3D,
  Trash3D,
} from './Icons3D';
import {
  APP_CONTACT_EMAIL,
  APP_CREATOR,
  APP_NAME,
  APP_RELEASE_DATE,
} from '../lib/appVersion';

interface DataDeletionViewProps {
  onBack?: () => void;
  backLabel?: string;
  onNavigatePrivacy?: () => void;
  onNavigateTerms?: () => void;
}

interface DeletionStatusResponse {
  confirmationCode: string;
  status: 'completed' | 'pending_manual';
  deletedInteractions: number;
  deletedAlerts: number;
  requestedAt: string;
  completedAt: string | null;
}

const DELETION_STEPS = [
  {
    number: '1',
    title: 'Option A: Automatic Deletion via Facebook Business Integrations',
    khTitle: 'វិធីទី ១៖ លុបដោយស្វ័យប្រវត្តិតាមការកំណត់ Facebook',
    steps: [
      'Open your Facebook account and go to Settings & Privacy → Settings → Security and login → Business Integrations.',
      `Locate "${APP_NAME}" in the Active Business Integrations list and click "Remove".`,
      'Facebook automatically notifies our Data Deletion Callback endpoint (/api/facebook/data-deletion), which removes matching interaction records and returns a confirmation code and status tracking link.',
      'Facebook នឹងបញ្ជូនសំណើទៅកាន់ប្រព័ន្ធរបស់យើងដោយស្វ័យប្រវត្តិ ដើម្បីលុបទិន្នន័យពាក់ព័ន្ធ និងបង្កើតលេខកូដបញ្ជាក់ជូនអ្នក។',
    ],
  },
  {
    number: '2',
    title: 'Option B: Delete Directly Inside PagePulse',
    khTitle: 'វិធីទី ២៖ លុបផ្ទាល់នៅក្នុងកម្មវិធី PagePulse',
    steps: [
      `Sign in to ${APP_NAME} and open the "ការកំណត់" (Settings) tab.`,
      'Click "ផ្ដាច់ Facebook" (Disconnect Facebook) to immediately revoke your active OAuth session cookie.',
      'Use the Delete buttons on any Facebook Page, Daily Report, Conversation record, Missed SLA Alert, or Chat Bot template to permanently erase your data from our PostgreSQL database.',
    ],
  },
  {
    number: '3',
    title: 'Option C: Email Request for Full Account Erasure',
    khTitle: 'វិធីទី ៣៖ ផ្ញើអ៊ីមែលស្នើសុំលុបគណនីទាំងស្រុង',
    steps: [
      `Send an email to ${APP_CONTACT_EMAIL} with the subject "Data Deletion Request — ${APP_NAME}".`,
      'Include the Gmail address you used to sign in and/or the Facebook Page ID you want erased.',
      'We will permanently remove your account records, connected Page reports, and associated interaction logs within 30 days and reply with confirmation.',
    ],
  },
];

function formatIsoReadable(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Date(ms).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function DataDeletionView({
  onBack,
  backLabel,
  onNavigatePrivacy,
  onNavigateTerms,
}: DataDeletionViewProps) {
  const [codeInput, setCodeInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('code')?.trim() ?? '';
  });
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [statusResult, setStatusResult] = useState<DeletionStatusResponse | null>(null);

  const checkStatus = useCallback(async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) {
      setLookupError('Please enter a confirmation code (e.g. ppdel_...).');
      setStatusResult(null);
      return;
    }
    setChecking(true);
    setLookupError(null);
    setStatusResult(null);
    try {
      const resp = await fetch(
        `/api/facebook/data-deletion/status?code=${encodeURIComponent(code)}`,
        { cache: 'no-store' },
      );
      const data = (await resp.json().catch(() => ({}))) as Partial<DeletionStatusResponse> & {
        error?: string;
      };
      if (!resp.ok) {
        setLookupError(
          data.error || 'Confirmation code not found. Please check the code and try again.',
        );
        return;
      }
      setStatusResult(data as DeletionStatusResponse);
    } catch {
      setLookupError('Unable to check deletion status right now. Please try again shortly.');
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const urlCode =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('code')?.trim() ?? ''
        : '';
    if (urlCode) {
      setCodeInput(urlCode);
      void checkStatus(urlCode);
    }
  }, [checkStatus]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void checkStatus(codeInput);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="p-2.5 rounded-2xl bg-rose-50 border border-rose-200/70 shrink-0">
              <Trash3D className="w-8 h-8" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
                User Data Deletion — គោលការណ៍លុបទិន្នន័យ
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                Step-by-step instructions to permanently delete your Facebook & account data from{' '}
                <strong className="text-slate-900">{APP_NAME}</strong>, in full compliance with Meta Platform requirements.
              </p>
            </div>
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="btn-animated self-start px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
            >
              {backLabel || '← ត្រឡប់ក្រោយ'}
            </button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-slate-500 border-t border-slate-100 pt-4">
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Clock3D className="w-4 h-4" />
            <span>Updated: {APP_RELEASE_DATE}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Link3D className="w-4 h-4" />
            <span className="text-blue-700 font-medium">{APP_CONTACT_EMAIL}</span>
          </span>
          {onNavigatePrivacy && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onNavigatePrivacy}
                className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-medium"
              >
                <Shield3D className="w-3.5 h-3.5" />
                <span>Privacy Policy</span>
              </button>
            </>
          )}
          {onNavigateTerms && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onNavigateTerms}
                className="text-blue-700 hover:underline font-medium"
              >
                Terms of Service
              </button>
            </>
          )}
        </div>
      </div>

      {/* Confirmation Code Status Lookup (for Meta's redirected status URL) */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Check Deletion Request Status (ពិនិត្យស្ថានភាពសំណើលុបទិន្នន័យ)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Enter the confirmation code returned by Meta after removing {APP_NAME} from Facebook Business Integrations.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search3D className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="ppdel_xxxxxxxxxxxxxxxxxxxxxxxx"
              className="w-full pl-9 pr-3 py-2.5 text-sm font-mono bg-white border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={checking}
            className="px-5 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0 transition-colors"
          >
            {checking ? 'Checking...' : 'Check Status'}
          </button>
        </form>

        {lookupError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-800">
            {lookupError}
          </div>
        )}

        {statusResult && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3.5 text-xs sm:text-sm text-emerald-900 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">
                Status:{' '}
                {statusResult.status === 'completed'
                  ? 'Completed (ទិន្នន័យត្រូវបានលុបរួចរាល់)'
                  : 'Received — Pending Manual Review'}
              </span>
              <span className="font-mono text-xs text-emerald-700">
                {statusResult.confirmationCode}
              </span>
            </div>
            <div className="text-xs text-emerald-800 tabular-nums space-y-0.5">
              <div>Requested at: {formatIsoReadable(statusResult.requestedAt)}</div>
              <div>Completed at: {formatIsoReadable(statusResult.completedAt)}</div>
              <div>
                Records erased: {statusResult.deletedInteractions} interactions ·{' '}
                {statusResult.deletedAlerts} SLA alerts
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Instructions */}
      <div className="grid grid-cols-1 gap-4">
        {DELETION_STEPS.map((group) => (
          <section
            key={group.number}
            className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-2.5"
          >
            <div className="flex items-start gap-2.5">
              <span className="w-7 h-7 rounded-lg bg-rose-50 text-rose-700 border border-rose-200/70 font-mono text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                {group.number}
              </span>
              <div>
                <h2 className="text-base font-bold text-slate-900">{group.title}</h2>
                <p className="text-xs text-slate-500 mt-0.5">{group.khTitle}</p>
              </div>
            </div>
            <ul className="space-y-2 pl-9">
              {group.steps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2 text-sm text-slate-700 leading-relaxed">
                  <Check3D className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Callback Endpoint Reference for App Admin */}
      <section className="bg-slate-900 text-slate-100 rounded-2xl p-5 sm:p-6 space-y-2">
        <div className="text-sm font-semibold">
          Meta Data Deletion Request Callback Reference ({APP_CREATOR})
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Automated Meta deletion requests should target the signed POST endpoint{' '}
          <span className="font-mono text-blue-300">/api/facebook/data-deletion</span>{' '}
          (verified with HMAC-SHA256 using <span className="font-mono">FACEBOOK_APP_SECRET</span>).
          Users are redirected to{' '}
          <span className="font-mono text-emerald-300">/data-deletion?code=...</span> to verify completion status.
        </p>
      </section>
    </div>
  );
}
