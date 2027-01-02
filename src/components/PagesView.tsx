import type { CSSProperties } from 'react';
import {
  Check3D,
  Copy3D,
  Edit3D,
  FilePlus3D,
  Key3D,
  Link3D,
  Moon3D,
  Pause3D,
  Sun3D,
  Telegram3D,
  Trash3D,
  Users3D,
  Volume3D,
} from './Icons3D';
import { useEffect, useState } from 'react';
import { useTheme } from '../contexts/ThemeContext';
import { FacebookConnectPanel } from './FacebookConnectPanel';
import { PWAInstallCard } from './PWAInstallUI';
import { WebPushSettingsCard } from './WebPushSettingsCard';
import { APP_CONTACT_EMAIL, APP_NAME } from '../lib/appVersion';
import {
  getAvailableAlertVoiceLanguages,
  playNewChatVoiceAlert,
  playNewCommentVoiceAlert,
  type AlertVoiceLang,
} from '../lib/chatNotification';
import { formatNumber, getTodayDateString } from '../lib/dateUtils';
import {
  FREE_TRIAL_DAYS,
  PLAN_PRESETS,
  formatLicenseDate,
  getCurrentMonthKey,
  type DeveloperContactConfig,
  type LicenseEvaluation,
  type MonthlyUsage,
  type UserLicense,
} from '../lib/licenseService';
import type {
  FacebookAccountInfo,
  FacebookAuthStatus,
  FacebookBusinessPortfolio,
  ManagedFacebookPage,
} from '../lib/facebookApi';
import type { DailyReport, FacebookPage } from '../types/report';

interface PagesViewProps {
  pages: FacebookPage[];
  reports: DailyReport[];
  loading: boolean;
  fbStatus: FacebookAuthStatus | null;
  fbStatusError: string | null;
  fbAccount: FacebookAccountInfo | null;
  fbBusinesses: FacebookBusinessPortfolio[];
  managedFacebookPages: ManagedFacebookPage[];
  syncing: boolean;
  syncMessage: string | null;
  onRefreshFbStatus: () => Promise<void>;
  onDisconnectFb: () => Promise<void>;
  onImportFbPage: (fbPage: ManagedFacebookPage) => Promise<void>;
  onImportSelectedFbPages: (fbPages: ManagedFacebookPage[]) => Promise<void>;
  onImportAllFbPages: () => Promise<void>;
  onSyncNow: (days: number) => Promise<void>;
  onToggleAutoSync: (page: FacebookPage) => Promise<void>;
  soundAlertEnabled: boolean;
  onToggleSoundAlert: () => Promise<void>;
  commentSoundEnabled: boolean;
  onToggleCommentSound: () => Promise<void>;
  userEmail: string;
  isMasterDeveloper: boolean;
  license: UserLicense | null;
  licenseEvaluation: LicenseEvaluation;
  monthlyUsage?: MonthlyUsage | null;
  developerConfig: DeveloperContactConfig | null;
  onOpenPricing?: () => void;
  onOpenDeveloperKey: () => void;
  onEditPage: (page: FacebookPage) => void;
  onToggleActive: (page: FacebookPage) => Promise<void>;
  onRequestDeletePage: (page: FacebookPage) => void;
  onRequestDeleteAllPages: (pages: FacebookPage[]) => void;
  onOpenLogReport: (pageId: string, date: string) => void;
  onInspectPageInteractions: (page: FacebookPage) => void;
}

export function PagesView({
  pages,
  reports,
  loading,
  fbStatus,
  fbStatusError,
  fbAccount,
  fbBusinesses,
  managedFacebookPages,
  syncing,
  syncMessage,
  onRefreshFbStatus,
  onDisconnectFb,
  onImportFbPage,
  onImportSelectedFbPages,
  onImportAllFbPages,
  onSyncNow,
  onToggleAutoSync,
  soundAlertEnabled,
  onToggleSoundAlert,
  commentSoundEnabled,
  onToggleCommentSound,
  userEmail,
  isMasterDeveloper,
  license,
  licenseEvaluation,
  monthlyUsage = null,
  developerConfig,
  onOpenPricing,
  onOpenDeveloperKey,
  onEditPage,
  onToggleActive,
  onRequestDeletePage,
  onRequestDeleteAllPages,
  onOpenLogReport,
  onInspectPageInteractions,
}: PagesViewProps) {
  const today = getTodayDateString();
  const { isDark, toggleTheme } = useTheme();
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [voiceLangs, setVoiceLangs] = useState<Record<AlertVoiceLang, boolean>>(() =>
    getAvailableAlertVoiceLanguages(),
  );

  useEffect(() => {
    const refreshVoices = () => setVoiceLangs(getAvailableAlertVoiceLanguages());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      try {
        synth.addEventListener('voiceschanged', refreshVoices);
        return () => synth.removeEventListener('voiceschanged', refreshVoices);
      } catch {
        return undefined;
      }
    }
    return undefined;
  }, []);

  const supportedVoiceLabels = [
    voiceLangs.km ? 'ខ្មែរ' : null,
    voiceLangs.en ? 'អង់គ្លេស' : null,
    voiceLangs.ko ? 'កូរ៉េ' : null,
  ].filter(Boolean);

  const telegramUrl = developerConfig?.telegramUrl?.trim() ?? '';
  const telegramHandle = developerConfig?.telegramHandle?.trim() ?? '';
  const supportNote = developerConfig?.supportNote?.trim() ?? '';

  const handleCopyUserEmail = async () => {
    try {
      await navigator.clipboard.writeText(userEmail);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 bg-slate-100 rounded animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <FacebookConnectPanel
        status={fbStatus}
        statusError={fbStatusError}
        fbAccount={fbAccount}
        fbBusinesses={fbBusinesses}
        managedPages={managedFacebookPages}
        trackedPages={pages}
        syncing={syncing}
        syncMessage={syncMessage}
        onRefreshStatus={onRefreshFbStatus}
        onDisconnect={onDisconnectFb}
        onImportFacebookPage={onImportFbPage}
        onImportSelectedFacebookPages={onImportSelectedFbPages}
        onImportAllFacebookPages={onImportAllFbPages}
        onSyncNow={onSyncNow}
        onToggleAutoSync={onToggleAutoSync}
        betweenHeaderAndAssets={
          <>
            {/* Dark Mode Toggle Card */}
            <div
              className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
              style={{ '--stagger': 1 } as CSSProperties}
            >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-colors ${
              isDark
                ? 'bg-indigo-50 border-indigo-200'
                : 'bg-amber-50 border-amber-200'
            }`}
          >
            {isDark ? (
              <Moon3D className="w-5 h-5" />
            ) : (
              <Sun3D className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-semibold text-slate-900">
              Dark Mode (របៀបងងឹត)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ប្ដូរពណ៌ផ្ទៃកម្មវិធីទៅជាងងឹតស្រទន់ ងាយស្រួលមើលភ្នែកនៅពេលយប់
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={isDark}
          className={`btn-animated inline-flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border whitespace-nowrap shrink-0 self-start sm:self-auto transition-colors cursor-pointer ${
            isDark
              ? 'bg-indigo-50 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <span
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
              isDark ? 'bg-indigo-600' : 'bg-slate-300'
            }`}
            aria-hidden="true"
          >
            <span
              className={`toggle-knob inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                isDark ? 'translate-x-4.5' : 'translate-x-1'
              }`}
            />
          </span>
          <span>{isDark ? 'Dark Mode: បើក' : 'Dark Mode: បិទ'}</span>
        </button>
      </div>

      <div
        className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        style={{ '--stagger': 2 } as CSSProperties}
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                soundAlertEnabled
                  ? 'bg-purple-50 border-purple-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <Volume3D className={`w-5 h-5 ${soundAlertEnabled ? '' : 'opacity-45'}`} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                សំឡេងជូនដំណឹង Chat ថ្មី
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                សំឡេងខ្ពស់ស្រទន់ + អាន «មានឆាតថ្មីចូលពី...» (ខ្មែរ / អង់គ្លេស / កូរ៉េ)
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                {supportedVoiceLabels.length > 0
                  ? `សំឡេងលើឧបករណ៍នេះ៖ ${supportedVoiceLabels.join(', ')}`
                  : 'ឧបករណ៍នេះមិនទាន់មានសំឡេងអានដំឡើងទេ'}
                {!voiceLangs.km
                  ? ' (មិនទាន់មានសំឡេងខ្មែរ — នឹងប្រើអង់គ្លេសជំនួស)'
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() =>
                void playNewChatVoiceAlert({
                  actorName: 'សុខ ដារ៉ា',
                  pageName: pages[0]?.name || 'PagePulse',
                  forceTest: true,
                })
              }
              className="btn-animated px-3 py-2 text-xs font-semibold rounded-lg border border-purple-200 bg-purple-50/70 hover:bg-purple-100 text-purple-800 whitespace-nowrap cursor-pointer"
            >
              សាកសំឡេង Chat
            </button>
            <button
              type="button"
              onClick={() => void onToggleSoundAlert()}
              aria-pressed={soundAlertEnabled}
              className={`btn-animated inline-flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border whitespace-nowrap transition-colors cursor-pointer ${
                soundAlertEnabled
                  ? 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  soundAlertEnabled ? 'bg-purple-600' : 'bg-slate-300'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`toggle-knob inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    soundAlertEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
              <span>{soundAlertEnabled ? 'Chat: បើក' : 'Chat: បិទ'}</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                commentSoundEnabled
                  ? 'bg-emerald-50 border-emerald-200'
                  : 'bg-slate-50 border-slate-200'
              }`}
            >
              <Volume3D className={`w-5 h-5 ${commentSoundEnabled ? '' : 'opacity-45'}`} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                សំឡេងជូនដំណឹង Comment ថ្មី
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                សំឡេងកណ្ដឹងទាបដាច់ដោយឡែកពី Chat + អាន «មានខមិនថ្មីពី... នៅលើផេក...»
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() =>
                void playNewCommentVoiceAlert({
                  actorName: 'សុខ ដារ៉ា',
                  pageName: pages[0]?.name || 'PagePulse',
                  forceTest: true,
                })
              }
              className="btn-animated px-3 py-2 text-xs font-semibold rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 whitespace-nowrap cursor-pointer"
            >
              សាកសំឡេង Comment
            </button>
            <button
              type="button"
              onClick={() => void onToggleCommentSound()}
              aria-pressed={commentSoundEnabled}
              className={`btn-animated inline-flex items-center gap-2.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border whitespace-nowrap transition-colors cursor-pointer ${
                commentSoundEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  commentSoundEnabled ? 'bg-emerald-600' : 'bg-slate-300'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`toggle-knob inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    commentSoundEnabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
              <span>{commentSoundEnabled ? 'Comment: បើក' : 'Comment: បិទ'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Web Push Notifications (works even when browser is closed) */}
      <WebPushSettingsCard stagger={3} />

      {/* Add to Home Screen / Standalone App Install Card */}
      <PWAInstallCard stagger={4} />

      {/* License Status & Telegram Developer Contact Card */}
      <div
        className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        style={{ '--stagger': 4 } as CSSProperties}
      >
        {(() => {
          const showDeveloperContactButton =
            !isMasterDeveloper &&
            (!licenseEvaluation.allowed || licenseEvaluation.remainingDays <= 7);
          return (
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <Telegram3D className="w-10 h-10 shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                      {showDeveloperContactButton
                        ? 'សុពលភាពគណនី & ទំនាក់ទំនង Developer'
                        : 'សុពលភាពគណនី'}
                    </h2>
                    {isMasterDeveloper ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                        Master Developer
                      </span>
                    ) : licenseEvaluation.reason === 'trial' ? (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                        សាកល្បង Free {FREE_TRIAL_DAYS} ថ្ងៃ ({licenseEvaluation.remainingDays} ថ្ងៃទៀត)
                      </span>
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        សកម្ម ({licenseEvaluation.remainingDays} ថ្ងៃទៀត)
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isMasterDeveloper
                      ? 'អ្នកជា Master Admin អាចគ្រប់គ្រងសិទ្ធិអ្នកប្រើប្រាស់ និងកំណត់តំណ Telegram Developer បានផ្ទាល់។'
                      : showDeveloperContactButton
                        ? 'នៅសល់ ៧ ថ្ងៃចុងក្រោយមុនផុតសុពលភាព — សូមផ្ញើ Gmail របស់អ្នកដើម្បីបន្ត ឬទិញកញ្ចប់សេវាកម្មបន្ថែម។'
                        : 'គណនីរបស់អ្នកកំពុងសកម្មធម្មតា។'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onOpenPricing && (
                  <button
                    type="button"
                    onClick={onOpenPricing}
                    className="btn-animated inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 whitespace-nowrap cursor-pointer"
                  >
                    <span>ទិញ / ដំឡើងកញ្ចប់</span>
                  </button>
                )}
                {isMasterDeveloper && (
                  <button
                    type="button"
                    onClick={onOpenDeveloperKey}
                    className="btn-animated inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 whitespace-nowrap cursor-pointer"
                  >
                    <Key3D className="w-4 h-4 shrink-0" />
                    <span>បើក Key Developer</span>
                  </button>
                )}
                {showDeveloperContactButton &&
                  (telegramUrl ? (
                    <a
                      href={telegramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-animated inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 shadow-xs whitespace-nowrap"
                    >
                      <Telegram3D className="w-4 h-4 shrink-0" />
                      <span>
                        ទំនាក់ទំនង Telegram Developer
                        {telegramHandle ? ` (${telegramHandle})` : ''}
                      </span>
                    </a>
                  ) : (
                    <a
                      href={`mailto:${APP_CONTACT_EMAIL}?subject=${encodeURIComponent(
                        `ស្នើសុំបន្តសុពលភាព ${APP_NAME} - ${userEmail}`,
                      )}`}
                      className="btn-animated inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 whitespace-nowrap"
                    >
                      <Telegram3D className="w-4 h-4 shrink-0" />
                      <span>ទំនាក់ទំនង Developer ({APP_CONTACT_EMAIL})</span>
                    </a>
                  ))}
              </div>
            </div>
          );
        })()}

        {(() => {
          const planMeta = license
            ? PLAN_PRESETS[license.planTier] ?? PLAN_PRESETS.trial
            : PLAN_PRESETS.trial;
          const maxPages = isMasterDeveloper ? 500 : (license?.maxPages ?? planMeta.maxPages);
          const msgLimit = isMasterDeveloper
            ? 0
            : (license?.monthlyMessageLimit ?? planMeta.monthlyMessageLimit);
          const usedReplies = monthlyUsage?.totalRepliesSent ?? 0;
          const pct = msgLimit > 0 ? Math.min(100, Math.round((usedReplies / msgLimit) * 100)) : 0;
          const monthKey = getCurrentMonthKey();
          return (
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">កញ្ចប់សមាជិកបច្ចុប្បន្ន</div>
                <div className="mt-1">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                      isMasterDeveloper ? PLAN_PRESETS.developer.badgeClass : planMeta.badgeClass
                    }`}
                  >
                    {isMasterDeveloper ? 'Master Developer' : planMeta.label}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">កម្រិត Page ដែលបានភ្ជាប់</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 font-mono tabular-nums">
                  {pages.length} / {isMasterDeveloper ? '∞' : maxPages}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">
                  សារ Auto Reply ខែ {monthKey}
                </div>
                <div
                  className={`mt-0.5 text-sm font-bold font-mono tabular-nums ${
                    pct >= 100 ? 'text-rose-600' : pct >= 80 ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {usedReplies.toLocaleString()} /{' '}
                  {msgLimit === 0 ? '∞' : msgLimit.toLocaleString()}
                </div>
                {msgLimit > 0 && (
                  <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-500' : 'bg-blue-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {(() => {
          const showDeveloperContact =
            !isMasterDeveloper &&
            (!licenseEvaluation.allowed || licenseEvaluation.remainingDays <= 7);
          const showExpiryDate = !isMasterDeveloper && Boolean(license);
          if (!showDeveloperContact && !showExpiryDate) return null;
          return (
            <>
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
                {showDeveloperContact && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-500">Gmail គណនីនេះ៖</span>
                    <span className="font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-200 rounded-md px-2 py-0.5 select-all">
                      {userEmail}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyUserEmail()}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-600 cursor-pointer"
                    >
                      <Copy3D className="w-3 h-3" />
                      <span>{copiedEmail ? 'បានចម្លង' : 'ចម្លង'}</span>
                    </button>
                  </div>
                )}
                {showExpiryDate && license && (
                  <div className="text-slate-500">
                    ផុតសុពលភាពថ្ងៃទី:{' '}
                    <strong className="font-mono text-slate-800">
                      {formatLicenseDate(license.expiresAtMs)}
                    </strong>
                  </div>
                )}
              </div>

              {showDeveloperContact && supportNote && (
                <div className="rounded-lg bg-sky-50/70 border border-sky-200/70 px-3.5 py-2.5 text-xs text-sky-900">
                  {supportNote}
                </div>
              )}
              {showDeveloperContact && !telegramUrl && (
                <div className="text-[11px] text-slate-400">
                  តំណ Telegram Developer មិនទាន់បានកំណត់នៅឡើយទេ
                </div>
              )}
            </>
          );
        })()}
      </div>
          </>
        }
      />

      <div
        className="animate-card-in flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
        style={{ '--stagger': 6 } as CSSProperties}
      >
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            បញ្ជី Page Facebook ({pages.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            គ្រប់គ្រងឈ្មោះ Page គោលដៅប្រចាំថ្ងៃ និងការភ្ជាប់ទាញទិន្នន័យស្វ័យប្រវត្តិ
          </p>
        </div>
        {pages.length > 0 && (
          <button
            type="button"
            onClick={() => onRequestDeleteAllPages(pages)}
            className="btn-animated inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            <Trash3D className="w-4 h-4" />
            <span>លុបទាំងអស់ (Delete all)</span>
          </button>
        )}
      </div>

      {pages.length === 0 ? (
        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-10 text-center"
          style={{ '--stagger': 4 } as CSSProperties}
        >
          <p className="text-sm font-medium text-slate-800">មិនទាន់មាន Page Facebook នៅឡើយទេ</p>
          <p className="text-xs text-slate-500 mt-1">
            សូមភ្ជាប់គណនី Facebook ខាងលើ ដើម្បីចាប់ផ្ដើមតាមដាន។
          </p>
        </div>
      ) : (
        <div
          className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl overflow-hidden"
          style={{ '--stagger': 4 } as CSSProperties}
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">ឈ្មោះ Page</th>
                  <th className="py-2.5 px-4">ប្រភេទ · ការភ្ជាប់</th>
                  <th className="py-2.5 px-4 text-right">គោលដៅ Chat/ថ្ងៃ</th>
                  <th className="py-2.5 px-4 text-right">ចំនួនថ្ងៃកត់ត្រា</th>
                  <th className="py-2.5 px-4">ស្ថានភាព</th>
                  <th className="py-2.5 px-5 text-right">សកម្មភាព</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {pages.map((page, idx) => {
                  const pageReports = reports.filter((r) => r.pageId === page.id);
                  return (
                    <tr
                      key={page.id}
                      className="animate-row-in list-row-animated"
                      style={{ '--stagger': idx } as CSSProperties}
                    >
                      <td className="py-3 px-5 font-medium text-slate-900">
                        {page.name}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{page.category}</span>
                          {page.fbPageId && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                <Link3D className="w-3.5 h-3.5" />
                                {page.autoSyncEnabled ? 'Auto-Sync' : 'បានភ្ជាប់ FB'}
                              </span>
                            </>
                          )}
                        </div>
                        {page.lastSyncedAt && (
                          <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                            Sync ចុងក្រោយ: {page.lastSyncedAt.slice(0, 16).replace('T', ' ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700 font-medium">
                        {formatNumber(page.dailyChatTarget)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatNumber(pageReports.length)}
                      </td>
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => void onToggleActive(page)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                            page.isActive
                              ? 'text-emerald-700 hover:text-emerald-800'
                              : 'text-amber-700 hover:text-amber-800'
                          }`}
                          title="ចុចដើម្បីប្ដូរស្ថានភាព"
                        >
                          {page.isActive ? (
                            <>
                              <Check3D className="w-4 h-4" />
                              <span>សកម្ម</span>
                            </>
                          ) : (
                            <>
                              <Pause3D className="w-4 h-4" />
                              <span>ផ្អាក</span>
                            </>
                          )}
                        </button>
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onInspectPageInteractions(page)}
                            className="btn-animated p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                            aria-label={`មើលឈ្មោះអ្នក Chat របស់ ${page.name}`}
                            title="មើលឈ្មោះអ្នក Chat"
                          >
                            <Users3D className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenLogReport(page.id, today)}
                            className="btn-animated p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md transition-colors"
                            aria-label={`កត់ត្រាថ្ងៃនេះសម្រាប់ ${page.name}`}
                            title="កត់ត្រាថ្ងៃនេះ"
                          >
                            <FilePlus3D className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditPage(page)}
                            className="btn-animated p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                            aria-label={`កែសម្រួល ${page.name}`}
                            title="កែសម្រួល"
                          >
                            <Edit3D className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRequestDeletePage(page)}
                            className="btn-animated p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                            aria-label={`លុប ${page.name}`}
                            title="លុប Page"
                          >
                            <Trash3D className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
