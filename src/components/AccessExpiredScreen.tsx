import { useState } from 'react';
import {
  Alert3D,
  Check3D,
  Copy3D,
  LogOut3D,
  Rotate3D,
  Telegram3D,
} from './Icons3D';
import { APP_CONTACT_EMAIL, APP_CREATOR, APP_NAME } from '../lib/appVersion';
import {
  FREE_TRIAL_DAYS,
  formatLicenseDate,
  type DeveloperContactConfig,
  type LicenseEvaluation,
  type UserLicense,
} from '../lib/licenseService';

interface AccessExpiredScreenProps {
  email: string;
  displayName: string | null;
  license: UserLicense | null;
  evaluation: LicenseEvaluation;
  developerConfig: DeveloperContactConfig | null;
  refreshing: boolean;
  signingOut: boolean;
  onRefresh: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function AccessExpiredScreen({
  email,
  displayName,
  license,
  evaluation,
  developerConfig,
  refreshing,
  signingOut,
  onRefresh,
  onSignOut,
}: AccessExpiredScreenProps) {
  const [copiedGmail, setCopiedGmail] = useState(false);

  const isDisabled = evaluation.reason === 'disabled';
  const telegramUrl = developerConfig?.telegramUrl?.trim() ?? '';
  const telegramHandle = developerConfig?.telegramHandle?.trim() ?? '';
  const supportNote = developerConfig?.supportNote?.trim() ?? '';

  const handleCopyGmail = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedGmail(true);
      window.setTimeout(() => setCopiedGmail(false), 2000);
    } catch {
      // Fallback if clipboard API blocked
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-blue-50/40 to-indigo-50/40 flex items-center justify-center p-4 sm:p-6">
      <div className="modal-pop-in w-full max-w-lg rounded-2xl bg-white border border-slate-200/90 shadow-xl shadow-slate-900/10 overflow-hidden">
        <div
          className={`px-6 pt-7 pb-6 border-b text-center ${
            isDisabled
              ? 'bg-gradient-to-b from-red-50/90 to-white border-red-100'
              : 'bg-gradient-to-b from-amber-50/90 to-white border-amber-100'
          }`}
        >
          <div className="mx-auto mb-3.5 inline-flex items-center justify-center">
            <Alert3D className="w-14 h-14 icon-3d-float" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-white border border-slate-200 text-slate-600 mb-3">
            <span>{APP_NAME}</span>
            <span aria-hidden="true">·</span>
            <span>{isDisabled ? 'ត្រូវបានផ្អាកសិទ្ធិ' : 'ផុតសុពលភាព'}</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 leading-snug">
            {isDisabled
              ? 'គណនីរបស់អ្នកត្រូវបានបិទសិទ្ធិប្រើប្រាស់'
              : 'សុពលភាពប្រើប្រាស់សាកល្បងបានផុតកំណត់'}
          </h1>
          <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
            {isDisabled
              ? 'Developer បានផ្អាកសិទ្ធិចូលប្រើប្រាស់ Web App សម្រាប់គណនីនេះបណ្ដោះអាសន្ន។ សូមទំនាក់ទំនង Developer ដើម្បីបើកសិទ្ធិឡើងវិញ។'
              : `រយៈពេលសាកល្បង Free ${FREE_TRIAL_DAYS} ថ្ងៃ ឬសុពលភាពប្រើប្រាស់របស់អ្នកបានផុតកំណត់ហើយ។ សូមទំនាក់ទំនង Developer ដោយផ្ញើ Gmail ខាងក្រោម ដើម្បីទិញកញ្ចប់សេវាកម្មបន្ថែម ឬបន្តសុពលភាព។`}
          </p>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
              <span>Gmail សម្រាប់បន្តសុពលភាព</span>
              {displayName && <span className="font-medium text-slate-700 truncate">{displayName}</span>}
            </div>
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs sm:text-sm font-semibold text-slate-900 truncate select-all">
                {email}
              </div>
              <button
                type="button"
                onClick={() => void handleCopyGmail()}
                className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedGmail ? (
                  <>
                    <Check3D className="w-4 h-4" />
                    <span className="text-emerald-700">បានចម្លង</span>
                  </>
                ) : (
                  <>
                    <Copy3D className="w-4 h-4" />
                    <span>ចម្លង Gmail</span>
                  </>
                )}
              </button>
            </div>

            {license && (
              <div className="pt-2 border-t border-slate-200/80 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-slate-400">ថ្ងៃចាប់ផ្ដើមសាកល្បង</div>
                  <div className="font-mono font-semibold text-slate-700 mt-0.5">
                    {formatLicenseDate(license.trialStartedAtMs)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">ថ្ងៃផុតសុពលភាព</div>
                  <div
                    className={`font-mono font-semibold mt-0.5 ${
                      isDisabled ? 'text-red-700' : 'text-amber-700'
                    }`}
                  >
                    {formatLicenseDate(license.expiresAtMs)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {supportNote && (
            <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 px-4 py-3 text-xs text-blue-900 leading-relaxed">
              {supportNote}
            </div>
          )}

          <div className="space-y-2.5">
            {telegramUrl ? (
              <a
                href={telegramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-animated w-full inline-flex items-center justify-center gap-2.5 px-4 py-3 rounded-xl text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 shadow-sm transition-colors"
              >
                <Telegram3D className="w-5 h-5 shrink-0" />
                <span>
                  ទំនាក់ទំនង Developer តាម Telegram
                  {telegramHandle ? ` (${telegramHandle})` : ''}
                </span>
              </a>
            ) : (
              <div className="rounded-xl bg-slate-50 border border-dashed border-slate-300 px-4 py-3 text-center space-y-1.5">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  <Telegram3D className="w-4 h-4" />
                  <span>តំណ Telegram Developer មិនទាន់បានកំណត់នៅឡើយទេ</span>
                </div>
                <p className="text-[11px] text-slate-500">
                  សូមទំនាក់ទំនង Developer ({APP_CREATOR}) តាម Gmail:{' '}
                  <a
                    href={`mailto:${APP_CONTACT_EMAIL}?subject=${encodeURIComponent(
                      `ស្នើសុំបន្តសុពលភាព ${APP_NAME} - ${email}`,
                    )}`}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    {APP_CONTACT_EMAIL}
                  </a>
                </p>
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => void onRefresh()}
                disabled={refreshing}
                className="btn-animated flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Rotate3D className="w-4 h-4 shrink-0" />
                <span>{refreshing ? 'កំពុងពិនិត្យ...' : 'ពិនិត្យស្ថានភាពម្ដងទៀត'}</span>
              </button>
              <button
                type="button"
                onClick={() => void onSignOut()}
                disabled={signingOut}
                className="btn-animated inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-xs font-semibold text-red-700 transition-colors disabled:opacity-60 cursor-pointer"
              >
                <LogOut3D className="w-4 h-4 shrink-0" />
                <span>{signingOut ? 'កំពុងចាកចេញ...' : 'ចាកចេញ'}</span>
              </button>
            </div>
          </div>

          <p className="text-center text-[11px] text-slate-400">
            Developer: {APP_CREATOR} · {APP_CONTACT_EMAIL}
          </p>
        </div>
      </div>
    </div>
  );
}
