import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Bot3D,
  Briefcase3D,
  Chat3D,
  Clock3D,
  Close3D,
  Comment3D,
  Dashboard3D,
  Key3D,
  LivePulse3D,
  Menu3D,
  Reports3D,
  Settings3D,
  Shield3D,
  Users3D,
  Zap3D,
  type Icon3DProps,
} from './components/Icons3D';
import { AutoCommentView } from './components/AutoCommentView';
import { InboxAutoReplyView } from './components/InboxAutoReplyView';
import { AutoDailyReportsView } from './components/AutoDailyReportsView';
import { AutoResponderReportView } from './components/AutoResponderReportView';
import { ChatBotsView } from './components/ChatBotsView';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { ConversationDetailModal } from './components/ConversationDetailModal';
import { DailyReportsView } from './components/DailyReportsView';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  MediaPreviewModal,
  type MediaPreviewRequest,
} from './components/InteractionContentCell';
import { InteractionsView } from './components/InteractionsView';
import { LiveChatView } from './components/LiveChatView';
import { LiveCommentsView } from './components/LiveCommentsView';
import { LoginScreen } from './components/LoginScreen';
import { OverviewView } from './components/OverviewView';
import { PageFormModal } from './components/PageFormModal';
import { PageInteractionsModal } from './components/PageInteractionsModal';
import { PageSummaryView } from './components/PageSummaryView';
import { PagesView } from './components/PagesView';
import { PricingView } from './components/PricingView';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { TermsOfServiceView } from './components/TermsOfServiceView';
import { DataDeletionView } from './components/DataDeletionView';
import { RateLimitView } from './components/RateLimitView';
import { ReportFormModal } from './components/ReportFormModal';
import { ProfileMenuButton } from './components/ProfileMenuButton';
import { AccessExpiredScreen } from './components/AccessExpiredScreen';
import { DeveloperKeyView } from './components/DeveloperKeyView';
import { OfflineIndicator, PWAInstallSidebarButton } from './components/PWAInstallUI';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { APP_CREATOR, APP_VERSION } from './lib/appVersion';
import { RETURN_TO_PRICING_STORAGE_KEY } from './lib/ordersService';
import {
  ensureUserLicense,
  evaluateLicenseAccess,
  isMasterDeveloperUser,
  subscribeAllMonthlyUsage,
  subscribeAllUserLicenses,
  subscribeDeveloperConfig,
  subscribeMyLicense,
  subscribeMyMonthlyUsage,
  type DeveloperContactConfig,
  type MonthlyUsage,
  type UserLicense,
} from './lib/licenseService';
import {
  attachAudioUnlockListeners,
  isCommentSoundAlertEnabled,
  isSoundAlertEnabled,
  playNewChatVoiceAlert,
  playNewCommentVoiceAlert,
  setCommentSoundAlertEnabled,
  setSoundAlertEnabled,
  unlockAudioNotifications,
} from './lib/chatNotification';
import { setCachedProfilePics } from './lib/profilePicCache';
import {
  enumerateDatesBetween,
  getDateDaysAgo,
  getLocalDateStringFromIso,
  getTodayDateString,
} from './lib/dateUtils';
import {
  disconnectFacebook,
  fetchManagedFacebookAssets,
  getFacebookAuthStatus,
  subscribeFacebookWebhooks,
  syncFacebookPages,
  type FacebookAccountInfo,
  type FacebookAuthStatus,
  type FacebookBusinessPortfolio,
  type ManagedFacebookPage,
  type MetaRateLimitSnapshot,
  type SyncedPageInteraction,
} from './lib/facebookApi';
import {
  applySyncedInteractionsToFirestore,
  applySyncedMetricsToFirestore,
  buildMissedSlaAlertId,
  clearAllUserReportsData,
  createChatBot,
  createPage,
  deleteChatBot,
  deleteDailyReport,
  deleteDailyReportsBatch,
  deleteMissedSlaAlert,
  deleteMissedSlaAlertsBatch,
  deleteAllPagesAndData,
  deletePageAndReports,
  deletePageInteraction,
  deletePageInteractionsBatch,
  seedSampleData,
  subscribeChatBots,
  subscribeDailyReports,
  subscribeMissedSlaAlerts,
  subscribePageInteractions,
  subscribePages,
  syncMissedSlaAlertsBatch,
  toggleChatBotActive,
  togglePageActive,
  togglePageAutoSync,
  updateChatBot,
  updatePage,
  updatePageAvatarUrl,
  upsertDailyReport,
  type MissedSlaAlertCandidate,
} from './lib/reportService';
import { evaluateResponse } from './lib/responseTime';
import {
  createEmptySyncSourceStats,
  loadSyncSourceStats,
  saveSyncSourceStats,
} from './lib/syncStats';
import { clearVoiceCache } from './lib/voiceCache';
import type {
  ActiveSyncProgress,
  ChatBot,
  DailyReport,
  DailyReportInput,
  FacebookPage,
  FacebookPageInput,
  MissedSlaAlert,
  PageInteraction,
  SyncSourceStats,
} from './types/report';

type ActiveTab =
  | 'overview'
  | 'live-chat'
  | 'live-comments'
  | 'page-summary'
  | 'auto-reports'
  | 'responder-report'
  | 'chatbots'
  | 'auto-comment'
  | 'inbox-auto-reply'
  | 'reports'
  | 'interactions'
  | 'rate-limit'
  | 'pricing'
  | 'pages'
  | 'privacy'
  | 'terms'
  | 'data-deletion'
  | 'developer';

const AUTO_SYNC_TTL_MS = 15 * 60 * 1000;
const LIVE_SYNC_INTERVAL_MS = 60_000;
const WEBHOOK_RECONCILE_INTERVAL_MS = 180_000;
const NAME_ENRICH_RETRY_COOLDOWN_MS = 15 * 60 * 1000;
const LIVE_SYNC_STORAGE_KEY = 'pagepulse_live_sync_enabled';
const NEW_CHAT_ALERT_WINDOW_MS = 15 * 60 * 1000;

function getPageLastSyncedMs(page: FacebookPage): number {
  if (!page.lastSyncedAt) return NaN;
  return Date.parse(page.lastSyncedAt);
}

function isPageAlreadySyncedToday(page: FacebookPage, todayStr: string): boolean {
  if (!page.lastSyncedAt) return false;
  return getLocalDateStringFromIso(page.lastSyncedAt, '') === todayStr;
}

function isPageRecentlySyncedByAnyDevice(
  page: FacebookPage,
  cooldownMs: number,
  nowMs = Date.now(),
): boolean {
  const lastSyncMs = getPageLastSyncedMs(page);
  if (Number.isNaN(lastSyncMs)) return false;
  return nowMs - lastSyncMs < cooldownMs;
}

function isPlaceholderActorName(name?: string): boolean {
  const trimmed = (name || '').trim();
  return (
    !trimmed ||
    trimmed === 'អតិថិជន Messenger' ||
    trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
    trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
    trimmed === 'អតិថិជនថ្មី'
  );
}

function getDeletedInteractionsStorageKey(uid: string): string {
  return `pagepulse_deleted_interactions_${uid}`;
}

function loadDeletedInteractionIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(getDeletedInteractionsStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string').slice(-2000));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveDeletedInteractionIds(uid: string, ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-2000);
    window.localStorage.setItem(getDeletedInteractionsStorageKey(uid), JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

function getDismissedAlertsStorageKey(uid: string): string {
  return `pagepulse_dismissed_missed_alerts_${uid}`;
}

function loadDismissedAlertIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(getDismissedAlertsStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((x): x is string => typeof x === 'string').slice(-2000));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveDismissedAlertIds(uid: string, ids: Set<string>): void {
  try {
    const arr = Array.from(ids).slice(-2000);
    window.localStorage.setItem(getDismissedAlertsStorageKey(uid), JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: (props: Icon3DProps) => ReactNode }[] = [
  { id: 'overview', label: 'ទិដ្ឋភាពទូទៅ', icon: Dashboard3D },
  { id: 'live-chat', label: 'Live Chat', icon: Chat3D },
  { id: 'live-comments', label: 'Comment ផ្ទាល់', icon: Comment3D },
  { id: 'page-summary', label: 'សង្ខេបតាម Page', icon: Briefcase3D },
  { id: 'auto-reports', label: 'របាយការណ៍ថ្ងៃថ្មី', icon: Zap3D },
  { id: 'responder-report', label: 'តាមដានអ្នកឆ្លើយតប', icon: Clock3D },
  { id: 'chatbots', label: 'Chat Bot', icon: Bot3D },
  { id: 'auto-comment', label: 'Auto Comment', icon: Comment3D },
  { id: 'inbox-auto-reply', label: 'Auto Inbox', icon: Zap3D },
  { id: 'reports', label: 'របាយការណ៍ប្រចាំថ្ងៃ', icon: Reports3D },
  { id: 'interactions', label: 'កំណត់ត្រាមិន Reply', icon: Users3D },
  { id: 'rate-limit', label: 'Rate Limit', icon: LivePulse3D },
  { id: 'pricing', label: 'ទិញកញ្ចប់', icon: Zap3D },
  { id: 'pages', label: 'ការកំណត់', icon: Settings3D },
  { id: 'privacy', label: 'Privacy Policy', icon: Shield3D },
];

function WorkspaceShell() {
  const { user, authReady, signingIn, signInWithGoogle, signOutUser } = useAuth();
  const uid = user?.uid;

  const [activeTab, setActiveTab] = useState<ActiveTab>('responder-report');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const openTarget = urlParams.get('open');
      if (openTarget === 'live-chat' || openTarget === 'live-comments') {
        setActiveTab(openTarget);
        urlParams.delete('open');
        const nextSearch = urlParams.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
        window.history.replaceState({}, '', nextUrl);
        return;
      }

      const raw = window.localStorage.getItem(RETURN_TO_PRICING_STORAGE_KEY);
      if (!raw) return;
      window.localStorage.removeItem(RETURN_TO_PRICING_STORAGE_KEY);
      const ts = Number(raw);
      if (Number.isFinite(ts) && Date.now() - ts < 15 * 60 * 1000) {
        setActiveTab('pricing');
        window.setTimeout(() => {
          document
            .getElementById('pp-form-cart')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 350);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [interactions, setInteractions] = useState<PageInteraction[]>([]);
  const [liveComments, setLiveComments] = useState<PageInteraction[]>([]);
  const [missedAlerts, setMissedAlerts] = useState<MissedSlaAlert[]>([]);
  const [chatBots, setChatBots] = useState<ChatBot[]>([]);
  const [pagesLoaded, setPagesLoaded] = useState(false);
  const [reportsLoaded, setReportsLoaded] = useState(false);
  const [interactionsLoaded, setInteractionsLoaded] = useState(false);
  const [missedAlertsLoaded, setMissedAlertsLoaded] = useState(false);
  const [chatBotsLoaded, setChatBotsLoaded] = useState(false);
  const [loadedRangeDays, setLoadedRangeDays] = useState<number>(1);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [seeding, setSeeding] = useState(false);

  // License / 15-day free trial & Master Developer state
  const isMasterDeveloper = isMasterDeveloperUser(user);
  const [myLicense, setMyLicense] = useState<UserLicense | null>(null);
  const [licenseLoading, setLicenseLoading] = useState(true);
  const [licenseError, setLicenseError] = useState<Error | null>(null);
  const [licenseRefreshing, setLicenseRefreshing] = useState(false);
  const [licenseNowMs, setLicenseNowMs] = useState(() => Date.now());
  const [developerConfig, setDeveloperConfig] = useState<DeveloperContactConfig | null>(null);
  const [allLicenses, setAllLicenses] = useState<UserLicense[]>([]);
  const [allLicensesLoading, setAllLicensesLoading] = useState(false);
  const [allLicensesError, setAllLicensesError] = useState<Error | null>(null);
  const [myMonthlyUsage, setMyMonthlyUsage] = useState<MonthlyUsage | null>(null);
  const [allUsageByOwner, setAllUsageByOwner] = useState<Record<string, MonthlyUsage>>({});

  const licenseEvaluation = evaluateLicenseAccess(myLicense, isMasterDeveloper, licenseNowMs);
  const hasWorkspaceAccess = isMasterDeveloper || (!licenseLoading && licenseEvaluation.allowed);

  // Facebook OAuth & Sync state
  const [fbStatus, setFbStatus] = useState<FacebookAuthStatus | null>(null);
  const [fbStatusError, setFbStatusError] = useState<string | null>(null);
  const [fbAccount, setFbAccount] = useState<FacebookAccountInfo | null>(null);
  const [fbBusinesses, setFbBusinesses] = useState<FacebookBusinessPortfolio[]>([]);
  const [managedFacebookPages, setManagedFacebookPages] = useState<ManagedFacebookPage[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [liveSyncing, setLiveSyncing] = useState(false);
  const [liveSyncEnabled, setLiveSyncEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LIVE_SYNC_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [lastLiveSyncAt, setLastLiveSyncAt] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [liveRateLimit, setLiveRateLimit] = useState<MetaRateLimitSnapshot | null>(null);
  const [currentSyncPageLabel, setCurrentSyncPageLabel] = useState<string | null>(null);
  const [activeSyncProgress, setActiveSyncProgress] = useState<ActiveSyncProgress | null>(null);
  const [syncSourceStats, setSyncSourceStats] = useState<SyncSourceStats>(() =>
    createEmptySyncSourceStats(),
  );
  const [syncPhase, setSyncPhase] = useState<'initial-single' | 'live-all'>('initial-single');
  const [soundAlertEnabled, setSoundAlertEnabledState] = useState<boolean>(() =>
    isSoundAlertEnabled(),
  );
  const [commentSoundEnabled, setCommentSoundEnabledState] = useState<boolean>(() =>
    isCommentSoundAlertEnabled(),
  );
  const [signingOut, setSigningOut] = useState(false);
  const [newChatAlertBanner, setNewChatAlertBanner] = useState<{
    interaction: PageInteraction;
    actorName: string;
    pageName: string;
  } | null>(null);
  const [newCommentAlertBanner, setNewCommentAlertBanner] = useState<{
    actorName: string;
    pageName: string;
    message: string;
  } | null>(null);
  const autoSyncedKeysRef = useRef<Set<string>>(new Set());
  const maxSyncedWindowRef = useRef<Map<string, { days: number; syncedAtMs: number }>>(new Map());
  const deletedInteractionIdsRef = useRef<Set<string>>(new Set());
  const dismissedMissedAlertIdsRef = useRef<Set<string>>(new Set());
  const missedAlertSigRef = useRef<Map<string, string>>(new Map());
  const missedAlertSyncingRef = useRef<boolean>(false);
  const importingFbIdsRef = useRef<Set<string>>(new Set());
  const savedAvatarByPageIdRef = useRef<Map<string, string>>(new Map());
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const pagesRef = useRef<FacebookPage[]>(pages);
  const reportsRef = useRef<DailyReport[]>(reports);
  const interactionsRef = useRef<PageInteraction[]>(interactions);
  const missedAlertsRef = useRef<MissedSlaAlert[]>(missedAlerts);
  const lastLiveSyncMsRef = useRef<number>(0);
  const liveTickInFlightRef = useRef<boolean>(false);
  const liveRecommendedIntervalMsRef = useRef<number>(LIVE_SYNC_INTERVAL_MS);
  const webhookActiveRef = useRef<boolean>(false);
  const autoSubscribedFbKeyRef = useRef<string>('');
  const initialAutoSyncCompleteRef = useRef<boolean>(false);
  const initialAutoSyncInFlightRef = useRef<boolean>(false);
  const pendingInitialPageIdsRef = useRef<Set<string>>(new Set());
  const nameEnrichAttemptedAtRef = useRef<Map<string, number>>(new Map());
  const fallbackCursorRef = useRef<number>(0);
  const knownInteractionIdsRef = useRef<Map<string, string>>(new Map());
  const interactionsBaselineReadyRef = useRef<boolean>(false);
  const knownCommentIdsRef = useRef<Set<string>>(new Set());
  const commentsBaselineReadyRef = useRef<boolean>(false);
  const soundAlertEnabledRef = useRef<boolean>(soundAlertEnabled);
  const commentSoundEnabledRef = useRef<boolean>(commentSoundEnabled);
  const lastSoundAlertByKeyRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    soundAlertEnabledRef.current = soundAlertEnabled;
  }, [soundAlertEnabled]);

  useEffect(() => {
    commentSoundEnabledRef.current = commentSoundEnabled;
  }, [commentSoundEnabled]);

  useEffect(() => {
    setSyncSourceStats(loadSyncSourceStats(uid ?? ''));
  }, [uid]);

  const updateSyncSourceStats = useCallback(
    (updater: (prev: SyncSourceStats) => SyncSourceStats) => {
      setSyncSourceStats((prev) => {
        const today = getTodayDateString();
        const base = prev.date === today ? prev : createEmptySyncSourceStats(today);
        const next = updater(base);
        saveSyncSourceStats(uid ?? '', next);
        return next;
      });
    },
    [uid],
  );

  const handleResetSyncStats = useCallback(() => {
    const empty = createEmptySyncSourceStats(getTodayDateString());
    saveSyncSourceStats(uid ?? '', empty);
    setSyncSourceStats(empty);
  }, [uid]);

  useEffect(() => {
    webhookActiveRef.current = Boolean(fbStatus?.webhookActive);
    if (fbStatus?.webhookActive) {
      liveRecommendedIntervalMsRef.current = Math.max(
        liveRecommendedIntervalMsRef.current,
        WEBHOOK_RECONCILE_INTERVAL_MS,
      );
    }
  }, [fbStatus?.webhookActive]);

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    reportsRef.current = reports;
  }, [reports]);

  useEffect(() => {
    interactionsRef.current = interactions;
  }, [interactions]);

  useEffect(() => {
    missedAlertsRef.current = missedAlerts;
  }, [missedAlerts]);

  useEffect(() => {
    return attachAudioUnlockListeners();
  }, []);

  // Modal states
  const [reportModalState, setReportModalState] = useState<{
    isOpen: boolean;
    pageId?: string;
    date?: string;
  }>({ isOpen: false });

  const [pageModalState, setPageModalState] = useState<{
    isOpen: boolean;
    editingPage: FacebookPage | null;
  }>({ isOpen: false, editingPage: null });

  const [inspectInteractionsModal, setInspectInteractionsModal] = useState<{
    page: FacebookPage;
    focusDate?: string;
  } | null>(null);

  const [conversationDetailItem, setConversationDetailItem] = useState<PageInteraction | null>(
    null,
  );
  const [liveChatInitialItem, setLiveChatInitialItem] = useState<PageInteraction | null>(null);
  const [mobileChatThreadOpen, setMobileChatThreadOpen] = useState(false);
  const [mediaPreview, setMediaPreview] = useState<MediaPreviewRequest | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: 'report'; report: DailyReport }
    | { kind: 'reports-bulk'; reports: DailyReport[] }
    | { kind: 'page'; page: FacebookPage }
    | { kind: 'pages-bulk'; pages: FacebookPage[] }
    | { kind: 'interaction'; interaction: PageInteraction }
    | { kind: 'interactions-bulk'; interactions: PageInteraction[]; label: string }
    | { kind: 'missed-alert'; alert: MissedSlaAlert }
    | { kind: 'missed-alerts-bulk'; alerts: MissedSlaAlert[]; label: string }
    | { kind: 'chat-bot'; bot: ChatBot }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  if (firestoreError) {
    throw firestoreError;
  }

  // Periodically tick license clock so an open tab locks automatically when trial expires
  useEffect(() => {
    const id = window.setInterval(() => setLicenseNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Ensure license record exists and subscribe in real-time to own license & Telegram config
  useEffect(() => {
    if (!authReady || !user || !uid) {
      setMyLicense(null);
      setLicenseLoading(false);
      setLicenseError(null);
      setDeveloperConfig(null);
      setAllLicenses([]);
      setAllLicensesLoading(false);
      setAllLicensesError(null);
      return;
    }

    let cancelled = false;
    setLicenseLoading(true);
    setLicenseError(null);

    void ensureUserLicense(user)
      .then((lic) => {
        if (cancelled) return;
        setMyLicense(lic);
        setLicenseLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setLicenseError(err instanceof Error ? err : new Error(String(err)));
        setLicenseLoading(false);
      });

    const unsubMyLicense = subscribeMyLicense(
      uid,
      (lic) => {
        if (lic) {
          setMyLicense(lic);
          setLicenseLoading(false);
        }
      },
      (err) => {
        setLicenseError(err);
        setLicenseLoading(false);
      },
    );

    const unsubDevConfig = subscribeDeveloperConfig(
      (cfg) => setDeveloperConfig(cfg),
      () => undefined,
    );

    return () => {
      cancelled = true;
      unsubMyLicense();
      unsubDevConfig();
    };
  }, [authReady, user, uid]);

  // Monthly usage (own) & Master Developer ONLY: live list of all user licenses + usage
  useEffect(() => {
    if (!authReady || !uid) {
      setMyMonthlyUsage(null);
      setAllLicenses([]);
      setAllUsageByOwner({});
      setAllLicensesLoading(false);
      setAllLicensesError(null);
      return;
    }

    const unsubMyUsage = subscribeMyMonthlyUsage(uid, (u) => setMyMonthlyUsage(u));

    if (!isMasterDeveloper) {
      setAllLicenses([]);
      setAllUsageByOwner({});
      setAllLicensesLoading(false);
      setAllLicensesError(null);
      return () => {
        unsubMyUsage();
      };
    }

    setAllLicensesLoading(true);
    setAllLicensesError(null);
    const unsubAll = subscribeAllUserLicenses(
      (items) => {
        setAllLicenses(items);
        setAllLicensesLoading(false);
      },
      (err) => {
        setAllLicensesError(err);
        setAllLicensesLoading(false);
      },
    );
    const unsubAllUsage = subscribeAllMonthlyUsage((map) => setAllUsageByOwner(map));
    return () => {
      unsubMyUsage();
      unsubAll();
      unsubAllUsage();
    };
  }, [authReady, uid, isMasterDeveloper]);

  // Guard developer tab if signed-in user is not Master Developer
  useEffect(() => {
    if (activeTab === 'developer' && !isMasterDeveloper) {
      setActiveTab('responder-report');
    }
  }, [activeTab, isMasterDeveloper]);

  useEffect(() => {
    if (!authReady || !uid || !hasWorkspaceAccess) {
      setPages([]);
      setReports([]);
      setInteractions([]);
      setLiveComments([]);
      setMissedAlerts([]);
      setChatBots([]);
      setPagesLoaded(false);
      setReportsLoaded(false);
      setInteractionsLoaded(false);
      setMissedAlertsLoaded(false);
      setChatBotsLoaded(false);
      setLoadedRangeDays(1);
      setLastLiveSyncAt(null);
      lastLiveSyncMsRef.current = 0;
      deletedInteractionIdsRef.current = new Set();
      dismissedMissedAlertIdsRef.current = new Set();
      missedAlertSigRef.current.clear();
      maxSyncedWindowRef.current.clear();
      knownInteractionIdsRef.current.clear();
      knownCommentIdsRef.current.clear();
      lastSoundAlertByKeyRef.current.clear();
      interactionsBaselineReadyRef.current = false;
      commentsBaselineReadyRef.current = false;
      setNewChatAlertBanner(null);
      setNewCommentAlertBanner(null);
      return;
    }

    deletedInteractionIdsRef.current = loadDeletedInteractionIds(uid);
    dismissedMissedAlertIdsRef.current = loadDismissedAlertIds(uid);
    knownInteractionIdsRef.current.clear();
    knownCommentIdsRef.current.clear();
    lastSoundAlertByKeyRef.current.clear();
    interactionsBaselineReadyRef.current = false;
    commentsBaselineReadyRef.current = false;

    const unsubPages = subscribePages(
      uid,
      (nextPages) => {
        setPages(nextPages);
        setPagesLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    const unsubChatBots = subscribeChatBots(
      uid,
      (nextBots) => {
        setChatBots(nextBots);
        setChatBotsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    return () => {
      unsubPages();
      unsubChatBots();
    };
  }, [authReady, uid, hasWorkspaceAccess]);

  // Separate dynamic-window listeners for dailyReports, pageInteractions & missedSlaAlerts (strictly default 1 day)
  // so opening/refreshing only reads the last 1 day, and expanding to 7d/14d/30d/month never re-reads pages or chatBots.
  useEffect(() => {
    if (!authReady || !uid || !hasWorkspaceAccess) {
      return;
    }

    const effectiveDays = Math.max(1, Math.min(31, loadedRangeDays));
    const minDate = getDateDaysAgo(effectiveDays - 1);
    const windowOptions = { minDate, rangeDays: effectiveDays };

    const unsubReports = subscribeDailyReports(
      uid,
      windowOptions,
      (nextReports) => {
        setReports(nextReports);
        setReportsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    const unsubInteractions = subscribePageInteractions(
      uid,
      windowOptions,
      (nextInteractions) => {
        setInteractions(nextInteractions.filter((i) => i.interactionType === 'chat'));
        setLiveComments(nextInteractions.filter((i) => i.interactionType === 'comment'));
        setInteractionsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    const unsubMissedAlerts = subscribeMissedSlaAlerts(
      uid,
      windowOptions,
      (nextAlerts) => {
        setMissedAlerts(nextAlerts.filter((a) => a.interactionType === 'chat'));
        setMissedAlertsLoaded(true);
      },
      (err) => setFirestoreError(err),
    );

    return () => {
      unsubReports();
      unsubInteractions();
      unsubMissedAlerts();
    };
  }, [authReady, uid, hasWorkspaceAccess, loadedRangeDays]);

  // Instant voice/chime notification strictly when an incoming customer Chat arrives (first or follow-up)
  useEffect(() => {
    if (!uid || !interactionsLoaded) return;

    const buildSig = (item: PageInteraction): string =>
      `${item.occurredAt || item.date}|${item.latestSenderRole || ''}|${(item.message || '').slice(0, 60)}`;

    const prevMap = knownInteractionIdsRef.current;
    if (!interactionsBaselineReadyRef.current) {
      for (const item of interactions) {
        prevMap.set(item.id, buildSig(item));
      }
      interactionsBaselineReadyRef.current = true;
      return;
    }

    const nowMs = Date.now();
    const todayStr = getTodayDateString();
    let newestIncomingChat: PageInteraction | null = null;

    // Prune stale dedup entries so the map stays tiny
    for (const [k, ts] of lastSoundAlertByKeyRef.current.entries()) {
      if (nowMs - ts > 60_000) {
        lastSoundAlertByKeyRef.current.delete(k);
      }
    }

    for (const item of interactions) {
      const stateSig = buildSig(item);
      const prevSig = prevMap.get(item.id);
      prevMap.set(item.id, stateSig);

      if (prevSig === stateSig) continue;

      const isCustomerMessage =
        item.interactionType === 'chat' &&
        (item.latestSenderRole === 'customer' ||
          (!item.latestSenderRole && !item.responderName && !item.replyToName));

      if (!isCustomerMessage) continue;

      // Ignore metadata-only updates where only the customer name or avatar changed without a new message
      if (prevSig !== undefined) {
        const [prevTime = '', prevRole = '', prevMsg = ''] = prevSig.split('|');
        const nextTime = item.occurredAt || item.date;
        const nextRole = item.latestSenderRole || '';
        const nextMsg = (item.message || '').slice(0, 60);
        const messageChanged = nextTime !== prevTime || nextMsg !== prevMsg;
        const flippedToCustomer = prevRole === 'responder' && nextRole === 'customer';
        if (!messageChanged && !flippedToCustomer) continue;
      }

      const occurredMs = item.occurredAt ? Date.parse(item.occurredAt) : Number.NaN;
      const isFresh = Number.isNaN(occurredMs)
        ? item.date === todayStr
        : nowMs - occurredMs <= NEW_CHAT_ALERT_WINDOW_MS;

      if (!isFresh) continue;

      if (
        !newestIncomingChat ||
        (item.occurredAt || item.date) > (newestIncomingChat.occurredAt || newestIncomingChat.date)
      ) {
        newestIncomingChat = item;
      }
    }

    if (newestIncomingChat) {
      const displayPage =
        pagesRef.current.find((p) => p.id === newestIncomingChat.pageId)?.name ??
        newestIncomingChat.pageName;
      const actorName =
        newestIncomingChat.actorName && newestIncomingChat.actorName !== 'អ្នកប្រើប្រាស់ (A)'
          ? newestIncomingChat.actorName
          : 'អតិថិជនថ្មី';

      setNewChatAlertBanner({
        interaction: newestIncomingChat,
        actorName,
        pageName: displayPage,
      });

      const dedupKey = `${newestIncomingChat.pageId}_${newestIncomingChat.externalId}_${newestIncomingChat.occurredAt || newestIncomingChat.date}`;
      const lastPlayedAt = lastSoundAlertByKeyRef.current.get(dedupKey) ?? 0;
      if (soundAlertEnabled && nowMs - lastPlayedAt >= 10_000) {
        lastSoundAlertByKeyRef.current.set(dedupKey, nowMs);
        void playNewChatVoiceAlert({
          actorName,
          pageName: displayPage,
        });
      }
    }
  }, [uid, interactionsLoaded, interactions, soundAlertEnabled, commentSoundEnabled]);

  // Instant voice/chime notification when a brand-new feed Comment arrives via Supabase Realtime
  useEffect(() => {
    if (!uid || !interactionsLoaded) return;

    const knownSet = knownCommentIdsRef.current;
    if (!commentsBaselineReadyRef.current) {
      for (const cmt of liveComments) {
        knownSet.add(cmt.id);
      }
      commentsBaselineReadyRef.current = true;
      return;
    }

    const nowMs = Date.now();
    const todayStr = getTodayDateString();
    for (const item of liveComments) {
      if (knownSet.has(item.id)) continue;
      knownSet.add(item.id);
      if (item.repliedAt) continue;

      const cmtOccurredMs = item.occurredAt ? Date.parse(item.occurredAt) : Number.NaN;
      const cmtIsFresh = Number.isNaN(cmtOccurredMs)
        ? item.date === todayStr
        : nowMs - cmtOccurredMs <= NEW_CHAT_ALERT_WINDOW_MS;
      if (!cmtIsFresh) continue;

      const displayPage =
        pagesRef.current.find((p) => p.id === item.pageId)?.name ?? item.pageName;
      const actorName = item.actorName || 'អតិថិជន Facebook';
      setNewCommentAlertBanner({
        actorName,
        pageName: displayPage,
        message: item.message || '',
      });
      const cmtDedupKey = `cmt_${item.pageId}_${item.externalId}`;
      const lastCmtPlayedAt = lastSoundAlertByKeyRef.current.get(cmtDedupKey) ?? 0;
      if (commentSoundEnabled && nowMs - lastCmtPlayedAt >= 10_000) {
        lastSoundAlertByKeyRef.current.set(cmtDedupKey, nowMs);
        void playNewCommentVoiceAlert({
          actorName,
          pageName: displayPage,
        });
      }
    }
  }, [uid, interactionsLoaded, liveComments, commentSoundEnabled]);

  // Monitor interactions and automatically archive >=15m unreplied or replied-late incidents to the Missed SLA Album
  useEffect(() => {
    if (!uid || !pagesLoaded || !interactionsLoaded || !missedAlertsLoaded) return;

    const checkAndSyncMissedAlerts = async () => {
      if (missedAlertSyncingRef.current) return;
      const nowMs = Date.now();
      const pagesById = new Map(pagesRef.current.map((p) => [p.id, p]));
      const existingById = new Map(missedAlertsRef.current.map((a) => [a.id, a]));
      const candidates: MissedSlaAlertCandidate[] = [];

      for (const item of interactionsRef.current) {
        if (!pagesById.has(item.pageId)) continue;
        const ev = evaluateResponse(item, nowMs);
        if (!ev.isIncomingInquiry || ev.tier !== 'missed' || ev.durationMs === null) continue;

        const alertId = buildMissedSlaAlertId(item.id, item.occurredAt, item.date);
        if (dismissedMissedAlertIdsRef.current.has(alertId)) continue;

        const status = ev.isReplied ? 'replied_late' : 'unreplied';
        const pageName = pagesById.get(item.pageId)?.name ?? item.pageName;
        const cleanResponder =
          item.responderName && item.responderName !== 'អ្នកប្រើប្រាស់ (B)'
            ? item.responderName
            : status === 'replied_late'
              ? pageName
              : '';
        const cleanActor =
          item.actorName && item.actorName !== 'អ្នកប្រើប្រាស់ (A)'
            ? item.actorName
            : 'អតិថិជន';
        const sig = `${status}|${cleanResponder}|${item.repliedAt || ''}|${pageName}|${cleanActor}`;

        if (missedAlertSigRef.current.get(alertId) === sig) continue;

        const existing = existingById.get(alertId);
        if (
          existing &&
          existing.status === status &&
          existing.responderName === cleanResponder &&
          existing.repliedAt === (item.repliedAt || '') &&
          existing.pageName === pageName &&
          existing.actorName === cleanActor
        ) {
          missedAlertSigRef.current.set(alertId, sig);
          continue;
        }

        missedAlertSigRef.current.set(alertId, sig);
        candidates.push({
          alertId,
          interaction: {
            ...item,
            actorName: cleanActor,
            responderName: cleanResponder,
          },
          pageName,
          status,
          durationMs: ev.durationMs,
        });
      }

      if (candidates.length === 0) return;
      missedAlertSyncingRef.current = true;
      try {
        await syncMissedSlaAlertsBatch(uid, candidates, existingById);
      } catch (err) {
        console.error('Failed to sync missed SLA album:', err);
        // Avoid retrying failing alert IDs every second until data changes
        for (const c of candidates) {
          missedAlertSigRef.current.delete(c.alertId);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 30_000));
      } finally {
        missedAlertSyncingRef.current = false;
      }
    };

    void checkAndSyncMissedAlerts();
    const timer = window.setInterval(() => {
      void checkAndSyncMissedAlerts();
    }, 1000);

    return () => window.clearInterval(timer);
  }, [uid, pagesLoaded, interactionsLoaded, missedAlertsLoaded, interactions, pages]);

  const refreshFacebookStatus = useCallback(async () => {
    setFbStatusError(null);
    try {
      const nextStatus = await getFacebookAuthStatus();
      setFbStatus(nextStatus);
      if (nextStatus.connected) {
        const assets = await fetchManagedFacebookAssets();
        setFbAccount(assets.account);
        setFbBusinesses(assets.businesses);
        setManagedFacebookPages(assets.pages);
      } else {
        setFbAccount(null);
        setFbBusinesses([]);
        setManagedFacebookPages([]);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'មិនអាចពិនិត្យការភ្ជាប់ Facebook បានទេ។';
      setFbStatusError(msg);
      console.error('Failed to load Facebook status:', err);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !uid) return;
    void refreshFacebookStatus();
  }, [authReady, uid, refreshFacebookStatus]);

  // Cache Page profile picture URLs returned by /api/facebook/pages into Supabase once (0 extra Meta API calls)
  useEffect(() => {
    if (!authReady || !uid || !pagesLoaded || managedFacebookPages.length === 0 || pages.length === 0) {
      return;
    }
    const pictureByFbId = new Map<string, string>();
    for (const mp of managedFacebookPages) {
      if (mp.id && mp.pictureUrl) {
        pictureByFbId.set(mp.id, mp.pictureUrl);
      }
    }
    if (pictureByFbId.size === 0) return;

    const toSave: Array<{ pageId: string; url: string }> = [];
    for (const page of pages) {
      if (!page.fbPageId) continue;
      const freshUrl = pictureByFbId.get(page.fbPageId);
      if (!freshUrl) continue;
      const existingUrl = page.avatarUrl || '';
      const lastAttempted = savedAvatarByPageIdRef.current.get(page.id);
      if (existingUrl === freshUrl || lastAttempted === freshUrl) continue;
      savedAvatarByPageIdRef.current.set(page.id, freshUrl);
      toSave.push({ pageId: page.id, url: freshUrl });
    }
    if (toSave.length === 0) return;

    for (const item of toSave) {
      void updatePageAvatarUrl(item.pageId, item.url);
    }
  }, [authReady, uid, pagesLoaded, managedFacebookPages, pages]);

  // Automatically subscribe Webhook (messages + feed) & sync encrypted page_tokens
  // whenever Facebook is connected and active pages load/change — zero manual clicks needed.
  useEffect(() => {
    if (!authReady || !uid || !fbStatus?.connected || !pagesLoaded) {
      if (!fbStatus?.connected) autoSubscribedFbKeyRef.current = '';
      return;
    }
    const activeFbIds = pages
      .filter((p) => p.isActive && Boolean(p.fbPageId))
      .map((p) => p.fbPageId)
      .sort();
    if (activeFbIds.length === 0) return;
    const key = `${uid}:${activeFbIds.join(',')}`;
    if (autoSubscribedFbKeyRef.current === key) return;
    autoSubscribedFbKeyRef.current = key;
    void subscribeFacebookWebhooks(activeFbIds)
      .then((res) => {
        if (res.subscribedCount > 0) {
          setFbStatus((prev) =>
            prev
              ? {
                  ...prev,
                  webhookActive: true,
                  webhookActivePages: Math.max(prev.webhookActivePages ?? 0, res.subscribedCount),
                }
              : prev,
          );
        }
      })
      .catch(() => {
        // Allow retry on next reload if network failed transiently
        autoSubscribedFbKeyRef.current = '';
      });
  }, [authReady, uid, fbStatus?.connected, pagesLoaded, pages]);

  const runSyncForPages = useCallback(
    async (
      targetPages: FacebookPage[],
      days: number,
      isAuto: boolean,
      isLiveTick = false,
      options?: { sequentialSinglePage?: boolean },
    ): Promise<{ stoppedEarlyForRateLimit: boolean }> => {
      if (!uid || targetPages.length === 0) return { stoppedEarlyForRateLimit: false };
      const fbIds = targetPages.map((p) => p.fbPageId).filter(Boolean);
      if (fbIds.length === 0) return { stoppedEarlyForRateLimit: false };

      let stoppedEarlyForRateLimit = false;
      const useSinglePage =
        Boolean(options?.sequentialSinglePage) ||
        !isLiveTick ||
        !initialAutoSyncCompleteRef.current;

      const task = syncQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const end = getTodayDateString();
          const start = getDateDaysAgo(Math.max(0, days - 1));
          const dates = enumerateDatesBetween(start, end);

          if (!isAuto) {
            const pagePrefixes = targetPages.map((p) => `${p.id}_`);
            let changed = false;
            for (const existingDeletedId of Array.from(deletedInteractionIdsRef.current)) {
              if (pagePrefixes.some((prefix) => existingDeletedId.startsWith(prefix))) {
                deletedInteractionIdsRef.current.delete(existingDeletedId);
                changed = true;
              }
            }
            if (changed) {
              saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
            }
          }

          if (isLiveTick) {
            setLiveSyncing(true);
          } else {
            setSyncing(true);
            if (!isAuto) setSyncMessage(null);
          }

          try {
            // Initial open / manual sync runs strictly 1 page at a time; live sync after initial completion runs normal batches of 3
            const CHUNK_SIZE = useSinglePage ? 1 : 3;
            let totalResultCount = 0;
            let totalUpdatedCount = 0;
            let totalSavedInteractions = 0;
            let anyChatUnavailable = false;
            let firstChatError: string | undefined;
            const allErrors: Array<{ fbPageId: string; message: string }> = [];
            let latestSyncedAt = '';

            for (let i = 0; i < targetPages.length; i += CHUNK_SIZE) {
              const chunkPages = targetPages.slice(i, i + CHUNK_SIZE);
              const chunkFbIds = chunkPages.map((p) => p.fbPageId).filter(Boolean);
              if (chunkFbIds.length === 0) continue;

              const activePage = chunkPages[0];
              const activeMode: 'liveNameEnrich' | 'manualSync' =
                isLiveTick && isAuto ? 'liveNameEnrich' : 'manualSync';
              setActiveSyncProgress({
                mode: activeMode,
                completed: i,
                total: targetPages.length,
                pageName: activePage.name,
                days,
              });
              if (useSinglePage) {
                setCurrentSyncPageLabel(
                  targetPages.length > 1
                    ? `${i + 1}/${targetPages.length} (${activePage.name})`
                    : activePage.name,
                );
                if (!isLiveTick && targetPages.length > 1) {
                  setSyncMessage(
                    `កំពុង Auto-Sync ម្ដង 1 Page: ${i + 1}/${targetPages.length} (${activePage.name})`,
                  );
                }
              } else {
                const endIdx = Math.min(i + chunkPages.length, targetPages.length);
                setCurrentSyncPageLabel(
                  targetPages.length > 1
                    ? `Live Sync ${i + 1}–${endIdx}/${targetPages.length} Page`
                    : activePage.name,
                );
              }

              const resp = await syncFacebookPages(chunkFbIds, dates, !isLiveTick, isLiveTick);
              if (resp.rateLimitSnapshot) {
                setLiveRateLimit(resp.rateLimitSnapshot);
              }
              latestSyncedAt = resp.syncedAt || latestSyncedAt;
              totalResultCount += resp.results.length;
              if (resp.errors.length > 0) {
                allErrors.push(...resp.errors);
              }
              if (resp.results.some((r) => r.chatSynced === false)) {
                anyChatUnavailable = true;
                if (!firstChatError) {
                  firstChatError = resp.results.find(
                    (r) => r.chatSynced === false && r.chatError,
                  )?.chatError;
                }
              }

              const currentPageIds = new Set(pagesRef.current.map((p) => p.id));
              const activeChunkPages = chunkPages.filter((p) => currentPageIds.has(p.id));
              if (activeChunkPages.length > 0) {
                const chunkSavedInteractions = await applySyncedInteractionsToFirestore(
                  uid,
                  activeChunkPages,
                  interactionsRef.current,
                  resp.interactions ?? [],
                  isAuto ? deletedInteractionIdsRef.current : undefined,
                );
                totalSavedInteractions += chunkSavedInteractions;

                // Build accurate lower-bound daily interaction counts for partial live windows
                const knownInteractionCounts = new Map<
                  string,
                  { chat: number; comment: number }
                >();
                const activePageByFbId = new Map(
                  activeChunkPages.map((p) => [p.fbPageId, p.id]),
                );
                const activePageIdSet = new Set(activeChunkPages.map((p) => p.id));
                const seenKeysByReport = new Map<
                  string,
                  { chatIds: Set<string>; commentIds: Set<string> }
                >();
                const ensureBucket = (reportKey: string) => {
                  let bucket = seenKeysByReport.get(reportKey);
                  if (!bucket) {
                    bucket = { chatIds: new Set(), commentIds: new Set() };
                    seenKeysByReport.set(reportKey, bucket);
                  }
                  return bucket;
                };
                for (const item of interactionsRef.current) {
                  if (!activePageIdSet.has(item.pageId)) continue;
                  if (item.interactionType !== 'chat') continue;
                  const bucket = ensureBucket(`${item.pageId}_${item.date}`);
                  bucket.chatIds.add(item.externalId);
                }
                for (const item of resp.interactions ?? []) {
                  if (item.interactionType !== 'chat') continue;
                  const pageId = activePageByFbId.get(item.fbPageId);
                  if (!pageId) continue;
                  const fullId = `${pageId}_${item.externalId}`.slice(0, 128);
                  if (isAuto && deletedInteractionIdsRef.current.has(fullId)) continue;
                  const bucket = ensureBucket(`${pageId}_${item.date}`);
                  bucket.chatIds.add(item.externalId);
                }
                for (const [reportKey, bucket] of seenKeysByReport.entries()) {
                  knownInteractionCounts.set(reportKey, {
                    chat: bucket.chatIds.size,
                    comment: 0,
                  });
                }

                if (
                  typeof resp.recommendedIntervalMs === 'number' &&
                  resp.recommendedIntervalMs >= 3000
                ) {
                  liveRecommendedIntervalMsRef.current = resp.recommendedIntervalMs;
                }
                if (typeof resp.webhookActive === 'boolean') {
                  setFbStatus((prev) =>
                    prev && prev.webhookActive !== resp.webhookActive
                      ? { ...prev, webhookActive: resp.webhookActive }
                      : prev,
                  );
                }

                totalUpdatedCount += await applySyncedMetricsToFirestore(
                  uid,
                  activeChunkPages,
                  reportsRef.current,
                  resp.results,
                  resp.syncedAt,
                  isLiveTick
                    ? {
                        skipHeartbeatWrite: Boolean(resp.cached || resp.rateLimited),
                        forceLastSyncedPageIds:
                          !resp.cached && !resp.rateLimited
                            ? new Set(activeChunkPages.map((p) => p.id))
                            : undefined,
                        knownInteractionCounts,
                      }
                    : { knownInteractionCounts },
                );

                const chunkNowIso = new Date().toISOString();
                if (activeMode === 'liveNameEnrich') {
                  updateSyncSourceStats((prev) => ({
                    ...prev,
                    liveNameEnrichPulls: prev.liveNameEnrichPulls + chunkPages.length,
                    liveNameEnrichRecords: prev.liveNameEnrichRecords + chunkSavedInteractions,
                    lastLiveEnrichAt: chunkNowIso,
                  }));
                } else {
                  updateSyncSourceStats((prev) => ({
                    ...prev,
                    manualSyncPulls: prev.manualSyncPulls + chunkPages.length,
                    manualSyncRecords: prev.manualSyncRecords + chunkSavedInteractions,
                    lastManualSyncAt: chunkNowIso,
                    lastManualDays: days,
                  }));
                }
              }

              const currentUsagePct = Math.max(
                typeof resp.usagePct === 'number' ? resp.usagePct : 0,
                resp.rateLimitSnapshot?.maxUsagePct ?? 0,
              );
              if (isAuto && (resp.rateLimited || currentUsagePct >= 85)) {
                stoppedEarlyForRateLimit = true;
                break;
              }

              if (useSinglePage) {
                for (const p of chunkPages) {
                  pendingInitialPageIdsRef.current.delete(p.id);
                }
              }

              if (useSinglePage && i + CHUNK_SIZE < targetPages.length) {
                const pauseMs =
                  currentUsagePct >= 60 ? 6000 : currentUsagePct >= 40 ? 3000 : 1200;
                await new Promise<void>((resolve) => {
                  window.setTimeout(resolve, pauseMs);
                });
              }
            }

            const nowMs = Date.now();
            lastLiveSyncMsRef.current = nowMs;
            setLastLiveSyncAt(new Date(nowMs).toISOString());
            for (const p of targetPages) {
              const prev = maxSyncedWindowRef.current.get(p.id);
              const nextDays =
                prev && nowMs - prev.syncedAtMs < AUTO_SYNC_TTL_MS
                  ? Math.max(prev.days, days)
                  : days;
              maxSyncedWindowRef.current.set(p.id, { days: nextDays, syncedAtMs: nowMs });
            }
            if (!isAuto || (!isLiveTick && (totalUpdatedCount > 0 || totalSavedInteractions > 0))) {
              if (totalResultCount === 0 && allErrors.length > 0) {
                setSyncMessage(allErrors[0].message);
              } else if (allErrors.length > 0) {
                setSyncMessage(
                  `បានទាញទិន្នន័យជោគជ័យ (${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount} · ឈ្មោះអ្នកប្រើប្រាស់ថ្មី ${totalSavedInteractions}) ប៉ុន្តែមាន ${allErrors.length} Page មានបញ្ហា៖ ${allErrors[0].message}`,
                );
              } else if (anyChatUnavailable) {
                setSyncMessage(
                  `មិនទាន់អាចទាញទិន្នន័យ Chat (pages_messaging) បានទេ${firstChatError ? ` [${firstChatError}]` : ''} — សូមចុច «ផ្ដាច់ Facebook» រួចភ្ជាប់ម្ដងទៀត ដើម្បីផ្ដល់សិទ្ធិ pages_messaging។`,
                );
              } else if (stoppedEarlyForRateLimit) {
                setSyncMessage(
                  `បានផ្អាក Auto-Sync បណ្ដោះអាសន្នដើម្បីការពារ Meta Rate Limit (បានទាញ ${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount})`,
                );
              } else {
                setSyncMessage(
                  `បានទាញទិន្នន័យ Chat ពី Facebook ជោគជ័យ (${totalResultCount} ថ្ងៃ · របាយការណ៍ថ្មី ${totalUpdatedCount} · អតិថិជនថ្មី ${totalSavedInteractions})`,
                );
              }
            }
          } catch (err) {
            if (!isAuto) {
              setSyncMessage(
                err instanceof Error ? err.message : 'មិនអាចទាញទិន្នន័យពី Facebook បានទេ។',
              );
            } else {
              console.error('Auto-sync failed:', err);
            }
          } finally {
            setCurrentSyncPageLabel(null);
            setActiveSyncProgress(null);
            if (isLiveTick) {
              setLiveSyncing(false);
            } else {
              setSyncing(false);
            }
          }
        });

      syncQueueRef.current = task;
      await task;
      return { stoppedEarlyForRateLimit };
    },
    [uid, updateSyncSourceStats],
  );

  const expandLoadedRange = useCallback((days: number) => {
    if (days <= 1) return;
    const clamped = Math.max(1, Math.min(31, Math.round(days)));
    setLoadedRangeDays((prev) => (clamped > prev ? clamped : prev));
  }, []);

  const ensureRangeSynced = useCallback(
    (days: number, pageId?: string) => {
      if (days <= 1) return;
      expandLoadedRange(days);
      if (!uid || !fbStatus?.connected || !pagesLoaded || !reportsLoaded || !interactionsLoaded) {
        return;
      }

      const nowMs = Date.now();
      const candidates = pageId
        ? pagesRef.current.filter((p) => p.id === pageId && p.isActive && Boolean(p.fbPageId))
        : pagesRef.current.filter(
            (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
          );

      const stalePages = candidates.filter((p) => {
        if (importingFbIdsRef.current.has(p.fbPageId)) return false;
        const mem = maxSyncedWindowRef.current.get(p.id);
        if (mem && nowMs - mem.syncedAtMs < AUTO_SYNC_TTL_MS && mem.days >= days) {
          return false;
        }
        return true;
      });

      if (stalePages.length === 0) return;

      for (const p of stalePages) {
        maxSyncedWindowRef.current.set(p.id, { days, syncedAtMs: nowMs });
      }
      void runSyncForPages(stalePages, days, true);
    },
    [
      expandLoadedRange,
      uid,
      fbStatus?.connected,
      pagesLoaded,
      reportsLoaded,
      interactionsLoaded,
      runSyncForPages,
    ],
  );

  const autoSyncPagesKey = pages
    .filter((p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled)
    .map((p) => `${p.id}:${p.fbPageId}`)
    .sort()
    .join(',');

  // Real-time Webhook-First SSE Push Stream (writes Webhook events directly to Firestore with 0 Meta API calls)
  useEffect(() => {
    if (
      !uid ||
      !fbStatus?.connected ||
      !liveSyncEnabled ||
      !pagesLoaded ||
      !reportsLoaded ||
      !interactionsLoaded ||
      !autoSyncPagesKey
    ) {
      return;
    }

    const pendingFallbackPageIds = new Set<string>();
    let fallbackTimer: number | null = null;
    let closed = false;

    const toLocalDateKey = (iso: string): string => {
      const parsed = new Date(iso);
      const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    const flushFallbackSync = () => {
      fallbackTimer = null;
      if (closed || pendingFallbackPageIds.size === 0) return;
      const fbIds = Array.from(pendingFallbackPageIds);
      pendingFallbackPageIds.clear();
      const targetPages = pagesRef.current.filter(
        (p) => p.isActive && p.autoSyncEnabled && fbIds.includes(p.fbPageId),
      );
      if (targetPages.length > 0) {
        void runSyncForPages(targetPages, 1, true, true, { sequentialSinglePage: true });
      }
    };

    const ingestWebhookEvent = async (
      ev: {
        fbPageId: string;
        interactionType: 'chat' | 'comment';
        externalId: string;
        actorId?: string;
        actorName?: string;
        message?: string;
        occurredAt?: string;
        isReply?: boolean;
        responderId?: string;
        responderName?: string;
        replyMessage?: string;
        repliedAt?: string;
        permalinkUrl?: string;
        mediaType?: '' | 'image' | 'video' | 'audio' | 'sticker' | 'file';
        mediaUrl?: string;
      },
      savedToFirestore = false,
    ) => {
      if (closed) return;

      // Real-time feed Comment from Meta Webhook (<1s, 0% Rate Limit, even without Auto Comment rules)
      if (ev.interactionType === 'comment') {
        const commentPage = pagesRef.current.find(
          (p) => p.isActive && p.fbPageId === ev.fbPageId,
        );
        if (!commentPage) return;

        const cmtOccurredAt = ev.occurredAt || new Date().toISOString();
        const cmtDate = toLocalDateKey(cmtOccurredAt) || getTodayDateString();
        const cmtActorName = (ev.actorName || '').trim() || 'អតិថិជន Facebook';
        const cmtMessage = (ev.message || '').trim();
        const cmtId = `${commentPage.id}_${ev.externalId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

        const nextCommentItem: PageInteraction = {
          id: cmtId,
          ownerId: uid,
          pageId: commentPage.id,
          fbPageId: commentPage.fbPageId,
          pageName: commentPage.name,
          interactionType: 'comment',
          externalId: ev.externalId,
          actorId: ev.actorId || '',
          actorName: cmtActorName,
          message: cmtMessage,
          date: cmtDate,
          occurredAt: cmtOccurredAt,
          permalinkUrl: ev.permalinkUrl || '',
          responderId: '',
          responderName: '',
          replyMessage: '',
          repliedAt: '',
          latestSenderRole: 'customer',
          latestSenderName: cmtActorName,
          replyToName: '',
          createdAt: cmtOccurredAt,
          updatedAt: cmtOccurredAt,
        };

        setLiveComments((prev) => {
          const exists = prev.some((it) => it.id === cmtId);
          if (exists) return prev;
          return [nextCommentItem, ...prev];
        });

        setNewCommentAlertBanner({
          actorName: cmtActorName,
          pageName: commentPage.name,
          message: cmtMessage,
        });

        const nowMs = Date.now();
        const cmtDedupKey = `cmt_${commentPage.id}_${ev.externalId}`;
        const lastCmtPlayedAt = lastSoundAlertByKeyRef.current.get(cmtDedupKey) ?? 0;
        if (nowMs - lastCmtPlayedAt >= 10_000) {
          lastSoundAlertByKeyRef.current.set(cmtDedupKey, nowMs);
          if (commentSoundEnabledRef.current) {
            void playNewCommentVoiceAlert({
              actorName: cmtActorName,
              pageName: commentPage.name,
            });
          }
        }
        return;
      }

      if (ev.interactionType !== 'chat') return;
      const targetPage = pagesRef.current.find(
        (p) => p.isActive && p.autoSyncEnabled && p.fbPageId === ev.fbPageId,
      );
      if (!targetPage) return;

      const occurredAt = ev.occurredAt || new Date().toISOString();
      const matchingExisting = interactionsRef.current.filter(
        (i) =>
          i.pageId === targetPage.id &&
          i.interactionType === 'chat' &&
          ((ev.actorId && i.actorId === ev.actorId) || i.externalId === ev.externalId),
      );
      const existing = matchingExisting.sort((a, b) => {
        const aScore =
          (!isPlaceholderActorName(a.actorName) ? 2 : 0) +
          (!a.externalId.startsWith('chat_psid_') ? 1 : 0);
        const bScore =
          (!isPlaceholderActorName(b.actorName) ? 2 : 0) +
          (!b.externalId.startsWith('chat_psid_') ? 1 : 0);
        if (aScore !== bScore) return bScore - aScore;
        return (b.occurredAt || '').localeCompare(a.occurredAt || '');
      })[0];

      const isGenericName = (name?: string) => {
        const trimmed = (name || '').trim();
        return (
          !trimmed ||
          trimmed === 'អតិថិជន Messenger' ||
          trimmed === 'អតិថិជន' ||
          trimmed === 'អ្នកប្រើប្រាស់ Facebook' ||
          trimmed === 'អ្នកប្រើប្រាស់ (A)' ||
          trimmed === 'អតិថិជនថ្មី'
        );
      };
      const resolvedActorName = !isGenericName(existing?.actorName)
        ? existing!.actorName
        : !isGenericName(ev.actorName)
          ? ev.actorName!.trim()
          : 'អតិថិជន Messenger';

      const isReply = Boolean(ev.isReply);
      const replyText = (ev.replyMessage || ev.message || '').trim();
      const existingIsNewerReply =
        !isReply && Boolean(existing?.repliedAt && existing.repliedAt > occurredAt);

      const syncedItem: SyncedPageInteraction = {
        fbPageId: ev.fbPageId,
        interactionType: 'chat',
        externalId: existing?.externalId || ev.externalId,
        actorId: ev.actorId || existing?.actorId || '',
        actorName: resolvedActorName,
        message: isReply
          ? existing?.message || (ev.message || '').trim()
          : (ev.message || existing?.message || '').trim(),
        date: existing?.date || toLocalDateKey(occurredAt),
        occurredAt: isReply ? existing?.occurredAt || occurredAt : occurredAt,
        permalinkUrl: ev.permalinkUrl || existing?.permalinkUrl || '',
        responderId: isReply
          ? ev.responderId || ev.fbPageId
          : existing?.responderId || '',
        responderName: isReply
          ? ev.responderName || 'Page'
          : existing?.responderName || '',
        replyMessage: isReply
          ? replyText
          : existing?.replyMessage || '',
        repliedAt: isReply
          ? ev.repliedAt || occurredAt
          : existing?.repliedAt || '',
        replyToName: existing?.replyToName || '',
        mediaType: ev.mediaType || existing?.mediaType || '',
        mediaUrl: ev.mediaUrl || existing?.mediaUrl || '',
        latestSenderRole: isReply || existingIsNewerReply ? 'responder' : 'customer',
        latestSenderName: isReply
          ? ev.responderName || 'Page'
          : existingIsNewerReply
            ? existing?.latestSenderName || existing?.responderName || 'Page'
            : resolvedActorName,
      };

      // Immediately upgrade placeholder names in live React state on SSE arrival (zero reload wait)
      if (!isGenericName(resolvedActorName)) {
        const matchesEvent = (it: PageInteraction) =>
          it.pageId === targetPage.id &&
          it.interactionType === 'chat' &&
          ((ev.actorId && it.actorId === ev.actorId) || it.externalId === ev.externalId);
        setInteractions((prev) => {
          let changed = false;
          const next = prev.map((it) => {
            if (!matchesEvent(it)) return it;
            const needActorFix = isGenericName(it.actorName);
            const needLatestFix =
              it.latestSenderRole === 'customer' && isGenericName(it.latestSenderName);
            if (!needActorFix && !needLatestFix) return it;
            changed = true;
            return {
              ...it,
              actorName: needActorFix ? resolvedActorName : it.actorName,
              latestSenderName: needLatestFix ? resolvedActorName : it.latestSenderName,
            };
          });
          return changed ? next : prev;
        });
        setNewChatAlertBanner((prev) => {
          if (!prev || !matchesEvent(prev.interaction)) return prev;
          if (!isGenericName(prev.actorName)) return prev;
          return {
            ...prev,
            actorName: resolvedActorName,
            interaction: {
              ...prev.interaction,
              actorName: resolvedActorName,
              latestSenderName:
                prev.interaction.latestSenderRole === 'customer'
                  ? resolvedActorName
                  : prev.interaction.latestSenderName,
            },
          };
        });
      }

      // Ring voice/chime alert IMMEDIATELY on incoming customer Webhook message (before waiting for Firestore round-trip)
      if (!isReply && !existingIsNewerReply) {
        const nowMs = Date.now();
        const dedupKey = `${targetPage.id}_${syncedItem.externalId}_${occurredAt}`;
        const lastPlayedAt = lastSoundAlertByKeyRef.current.get(dedupKey) ?? 0;
        if (nowMs - lastPlayedAt >= 10_000) {
          lastSoundAlertByKeyRef.current.set(dedupKey, nowMs);
          if (soundAlertEnabledRef.current) {
            void playNewChatVoiceAlert({
              actorName: resolvedActorName,
              pageName: targetPage.name,
            });
          }
        }
      }

      try {
        // When the server already persisted this webhook via Firebase Admin SDK,
        // Firestore onSnapshot delivers the document automatically without duplicate client writes.
        if (!savedToFirestore) {
          await applySyncedInteractionsToFirestore(
            uid,
            [targetPage],
            interactionsRef.current,
            [syncedItem],
            deletedInteractionIdsRef.current,
          );
        }
        // If this Webhook chat still needs a real Facebook name, clear cooldown so the next tick resolves it promptly
        if (isPlaceholderActorName(resolvedActorName)) {
          nameEnrichAttemptedAtRef.current.delete(targetPage.id);
        }
        const nowIso = new Date().toISOString();
        lastLiveSyncMsRef.current = Date.now();
        setLastLiveSyncAt(nowIso);
        updateSyncSourceStats((prev) => ({
          ...prev,
          webhookEvents: prev.webhookEvents + 1,
          lastWebhookAt: nowIso,
        }));
        webhookActiveRef.current = true;
        liveRecommendedIntervalMsRef.current = Math.max(
          liveRecommendedIntervalMsRef.current,
          WEBHOOK_RECONCILE_INTERVAL_MS,
        );
        setFbStatus((prev) =>
          prev && (!prev.webhookActive || prev.lastWebhookEventAt !== nowIso)
            ? { ...prev, webhookActive: true, lastWebhookEventAt: nowIso }
            : prev,
        );
      } catch (err) {
        console.error('Webhook Firestore ingest failed:', err);
      }
    };

    const source = new EventSource('/api/facebook/stream', { withCredentials: true });

    const handleConnected = (evt: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          webhookSummary?: { activePages?: number; lastEventAt?: string | null };
        };
        const activeCount = parsed.webhookSummary?.activePages ?? 0;
        if (activeCount > 0) {
          webhookActiveRef.current = true;
          liveRecommendedIntervalMsRef.current = Math.max(
            liveRecommendedIntervalMsRef.current,
            WEBHOOK_RECONCILE_INTERVAL_MS,
          );
          setFbStatus((prev) =>
            prev
              ? {
                  ...prev,
                  webhookActive: true,
                  webhookActivePages: activeCount,
                  lastWebhookEventAt:
                    parsed.webhookSummary?.lastEventAt ?? prev.lastWebhookEventAt ?? null,
                }
              : prev,
          );
        }
      } catch {
        // Ignore malformed connected payload
      }
    };

    const handlePageUpdate = (evt: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          fbPageId?: string;
          event?: Parameters<typeof ingestWebhookEvent>[0];
          profilePicUrl?: string;
          savedToFirestore?: boolean;
        };
        if (parsed.event && parsed.event.fbPageId && parsed.event.externalId) {
          if (parsed.profilePicUrl && parsed.event.actorId) {
            setCachedProfilePics(parsed.event.fbPageId, {
              [parsed.event.actorId]: parsed.profilePicUrl,
            });
          }
          void ingestWebhookEvent(parsed.event, Boolean(parsed.savedToFirestore));
          return;
        }
        if (!parsed.fbPageId) return;
        pendingFallbackPageIds.add(parsed.fbPageId);
        if (fallbackTimer !== null) {
          window.clearTimeout(fallbackTimer);
        }
        fallbackTimer = window.setTimeout(flushFallbackSync, 1500);
      } catch {
        // Ignore malformed SSE payload
      }
    };

    source.addEventListener('connected', handleConnected as EventListener);
    source.addEventListener('page_update', handlePageUpdate as EventListener);

    return () => {
      closed = true;
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer);
      }
      source.removeEventListener('connected', handleConnected as EventListener);
      source.removeEventListener('page_update', handlePageUpdate as EventListener);
      source.close();
    };
  }, [
    uid,
    fbStatus?.connected,
    liveSyncEnabled,
    pagesLoaded,
    reportsLoaded,
    interactionsLoaded,
    autoSyncPagesKey,
    runSyncForPages,
  ]);

  // Automatic initial sync + Adaptive Rate-Limit-Safe Live Sync while active tab is visible
  useEffect(() => {
    if (!uid || !fbStatus?.connected || !pagesLoaded || !reportsLoaded || !interactionsLoaded) {
      return;
    }

    const runInitialCheck = () => {
      if (initialAutoSyncInFlightRef.current) return;

      const today = getTodayDateString();
      const nowMs = Date.now();
      const missingInteractionsPages: FacebookPage[] = [];
      const dailyRefreshPages: FacebookPage[] = [];

      for (const p of pagesRef.current) {
        if (!p.isActive || !p.fbPageId || !p.autoSyncEnabled) continue;
        if (importingFbIdsRef.current.has(p.fbPageId)) continue;

        const hasInteractions = interactionsRef.current.some((i) => i.pageId === p.id);
        const syncedTodayByAnyDevice = isPageAlreadySyncedToday(p, today);
        const key = `${today}_${p.id}`;

        // Cross-PC Rate Limit Shield: if any PC on this Google account already synced this Page today,
        // display the shared Supabase data immediately at 0% Meta API Rate Limit.
        if (syncedTodayByAnyDevice) {
          autoSyncedKeysRef.current.add(`init_${p.id}`);
          autoSyncedKeysRef.current.add(key);
          continue;
        }

        if (!hasInteractions && !autoSyncedKeysRef.current.has(`init_${p.id}`)) {
          autoSyncedKeysRef.current.add(`init_${p.id}`);
          autoSyncedKeysRef.current.add(key);
          missingInteractionsPages.push(p);
        } else if (!autoSyncedKeysRef.current.has(key)) {
          autoSyncedKeysRef.current.add(key);
          dailyRefreshPages.push(p);
        }
      }

      if (missingInteractionsPages.length === 0 && dailyRefreshPages.length === 0) {
        if (!initialAutoSyncCompleteRef.current && pendingInitialPageIdsRef.current.size === 0) {
          initialAutoSyncCompleteRef.current = true;
          setSyncPhase('live-all');
        }
        return;
      }

      const markCompleteIfReady = () => {
        if (pendingInitialPageIdsRef.current.size === 0) {
          initialAutoSyncCompleteRef.current = true;
          setSyncPhase('live-all');
        }
      };

      if (!initialAutoSyncCompleteRef.current) {
        for (const p of missingInteractionsPages) {
          pendingInitialPageIdsRef.current.add(p.id);
          maxSyncedWindowRef.current.set(p.id, { days: 1, syncedAtMs: nowMs });
        }
        for (const p of dailyRefreshPages) {
          pendingInitialPageIdsRef.current.add(p.id);
          const prev = maxSyncedWindowRef.current.get(p.id);
          maxSyncedWindowRef.current.set(p.id, {
            days: Math.max(1, prev?.days ?? 1),
            syncedAtMs: nowMs,
          });
        }

        initialAutoSyncInFlightRef.current = true;
        void (async () => {
          try {
            let stoppedEarly = false;
            if (missingInteractionsPages.length > 0) {
              const res = await runSyncForPages(missingInteractionsPages, 1, true, false, {
                sequentialSinglePage: true,
              });
              stoppedEarly = res.stoppedEarlyForRateLimit;
            }
            if (!stoppedEarly && dailyRefreshPages.length > 0) {
              const res = await runSyncForPages(dailyRefreshPages, 1, true, true, {
                sequentialSinglePage: true,
              });
              stoppedEarly = res.stoppedEarlyForRateLimit;
            }
            if (!stoppedEarly) {
              pendingInitialPageIdsRef.current.clear();
              markCompleteIfReady();
            }
          } finally {
            initialAutoSyncInFlightRef.current = false;
          }
        })();
        return;
      }

      if (missingInteractionsPages.length > 0) {
        for (const p of missingInteractionsPages) {
          maxSyncedWindowRef.current.set(p.id, { days: 1, syncedAtMs: nowMs });
        }
        void runSyncForPages(missingInteractionsPages, 1, true, false, {
          sequentialSinglePage: true,
        });
      }

      if (dailyRefreshPages.length > 0) {
        for (const p of dailyRefreshPages) {
          const prev = maxSyncedWindowRef.current.get(p.id);
          maxSyncedWindowRef.current.set(p.id, {
            days: Math.max(1, prev?.days ?? 1),
            syncedAtMs: nowMs,
          });
        }
        void runSyncForPages(dailyRefreshPages, 1, true, true, {
          sequentialSinglePage: true,
        });
      }
    };

    runInitialCheck();

    if (!liveSyncEnabled) return;

    let cancelled = false;
    let timerId: number | null = null;

    const clearScheduledTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNextTick = (delayMs: number) => {
      if (cancelled) return;
      clearScheduledTimer();
      // Small jitter prevents two open PCs from hitting Meta API at the exact same second
      const jitterMs = Math.floor(Math.random() * 8_000);
      timerId = window.setTimeout(() => {
        void executeLiveTick();
      }, delayMs + jitterMs);
    };

    const getEffectiveLiveIntervalMs = () =>
      Math.max(
        webhookActiveRef.current ? WEBHOOK_RECONCILE_INTERVAL_MS : LIVE_SYNC_INTERVAL_MS,
        liveRecommendedIntervalMsRef.current,
      );

    const executeLiveTick = async () => {
      if (cancelled) return;
      const targetInterval = getEffectiveLiveIntervalMs();
      if (document.visibilityState !== 'visible') {
        scheduleNextTick(targetInterval);
        return;
      }
      if (liveTickInFlightRef.current || initialAutoSyncInFlightRef.current) {
        scheduleNextTick(targetInterval);
        return;
      }
      const activeAuto = pagesRef.current.filter(
        (p) =>
          p.isActive &&
          p.fbPageId &&
          p.autoSyncEnabled &&
          !importingFbIdsRef.current.has(p.fbPageId),
      );
      if (activeAuto.length === 0) {
        scheduleNextTick(targetInterval);
        return;
      }

      liveTickInFlightRef.current = true;
      const startedAt = Date.now();
      try {
        const nowMs = Date.now();
        if (!initialAutoSyncCompleteRef.current) {
          // Still draining pending initial pages after a rate-limit pause: sync strictly 1 page at a time
          const pendingNext = activeAuto.find((p) => pendingInitialPageIdsRef.current.has(p.id));
          if (pendingNext) {
            // Skip if another PC already finished syncing this Page today or within targetInterval
            if (
              isPageAlreadySyncedToday(pendingNext, getTodayDateString()) ||
              isPageRecentlySyncedByAnyDevice(pendingNext, targetInterval, nowMs)
            ) {
              pendingInitialPageIdsRef.current.delete(pendingNext.id);
              if (pendingInitialPageIdsRef.current.size === 0) {
                initialAutoSyncCompleteRef.current = true;
                setSyncPhase('live-all');
              }
            } else {
              const res = await runSyncForPages([pendingNext], 1, true, true, {
                sequentialSinglePage: true,
              });
              if (!res.stoppedEarlyForRateLimit && pendingInitialPageIdsRef.current.size === 0) {
                initialAutoSyncCompleteRef.current = true;
                setSyncPhase('live-all');
              }
            }
          } else {
            pendingInitialPageIdsRef.current.clear();
            initialAutoSyncCompleteRef.current = true;
            setSyncPhase('live-all');
          }
        } else {
          // Smart low-quota Live Auto-Sync: only enrich Pages that still have placeholder customer names ("អតិថិជន Messenger")
          // AND were not already synced recently by another PC on the same Google account.
          const pagesNeedingRealNames = activeAuto.filter((p) => {
            const lastAttemptMs = nameEnrichAttemptedAtRef.current.get(p.id) ?? 0;
            if (nowMs - lastAttemptMs < NAME_ENRICH_RETRY_COOLDOWN_MS) return false;
            if (isPageRecentlySyncedByAnyDevice(p, targetInterval, nowMs)) return false;
            const pageChats = interactionsRef.current.filter(
              (i) => i.pageId === p.id && i.interactionType === 'chat',
            );
            const realNamedActorIds = new Set(
              pageChats
                .filter((i) => i.actorId && !isPlaceholderActorName(i.actorName))
                .map((i) => i.actorId),
            );
            return pageChats.some(
              (i) =>
                isPlaceholderActorName(i.actorName) &&
                !(i.externalId.startsWith('chat_psid_') && i.actorId && realNamedActorIds.has(i.actorId)),
            );
          });

          if (pagesNeedingRealNames.length > 0) {
            for (const p of pagesNeedingRealNames) {
              nameEnrichAttemptedAtRef.current.set(p.id, nowMs);
            }
            await runSyncForPages(pagesNeedingRealNames, 1, true, true, {
              sequentialSinglePage: true,
            });
          } else if (!webhookActiveRef.current) {
            // Pick only pages that NO PC has synced within targetInterval (oldest synced first)
            const duePages = activeAuto
              .filter((p) => !isPageRecentlySyncedByAnyDevice(p, targetInterval, nowMs))
              .sort((a, b) => {
                const ams = getPageLastSyncedMs(a);
                const bms = getPageLastSyncedMs(b);
                return (Number.isNaN(ams) ? 0 : ams) - (Number.isNaN(bms) ? 0 : bms);
              });
            if (duePages.length > 0) {
              const targetPage = duePages[0];
              await runSyncForPages([targetPage], 1, true, true, {
                sequentialSinglePage: true,
              });
            }
          }
          // If Webhook IS active and every customer already has a real name: 0 Meta API calls!
        }
      } finally {
        liveTickInFlightRef.current = false;
        const elapsed = Date.now() - startedAt;
        const nextInterval = getEffectiveLiveIntervalMs();
        scheduleNextTick(Math.max(1000, nextInterval - elapsed));
      }
    };

    scheduleNextTick(getEffectiveLiveIntervalMs());

    const handleVisibilityChange = () => {
      const nextInterval = getEffectiveLiveIntervalMs();
      const nowMs = Date.now();
      const hasAnyStalePage = pagesRef.current.some(
        (p) =>
          p.isActive &&
          p.fbPageId &&
          p.autoSyncEnabled &&
          !importingFbIdsRef.current.has(p.fbPageId) &&
          !isPageRecentlySyncedByAnyDevice(p, nextInterval, nowMs),
      );
      if (
        document.visibilityState === 'visible' &&
        !liveTickInFlightRef.current &&
        hasAnyStalePage &&
        nowMs - lastLiveSyncMsRef.current >= nextInterval
      ) {
        clearScheduledTimer();
        void executeLiveTick();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      clearScheduledTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [
    uid,
    fbStatus?.connected,
    liveSyncEnabled,
    pagesLoaded,
    reportsLoaded,
    interactionsLoaded,
    autoSyncPagesKey,
    runSyncForPages,
  ]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">កំពុងផ្ទុកប្រព័ន្ធ...</div>
      </div>
    );
  }

  if (!user || !uid) {
    return <LoginScreen />;
  }

  const handleRefreshLicense = async () => {
    setLicenseRefreshing(true);
    setLicenseError(null);
    setLicenseNowMs(Date.now());
    try {
      const lic = await ensureUserLicense(user);
      setMyLicense(lic);
    } catch (err) {
      setLicenseError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      setLicenseRefreshing(false);
    }
  };

  if (!isMasterDeveloper && licenseLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-sm text-slate-600">កំពុងពិនិត្យសុពលភាពគណនី...</div>
      </div>
    );
  }

  if (!isMasterDeveloper && licenseError && !myLicense) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">មិនអាចពិនិត្យសុពលភាពគណនីបានទេ</h2>
          <p className="text-xs text-slate-600 break-words">{licenseError.message}</p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleRefreshLicense()}
              disabled={licenseRefreshing}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
            >
              {licenseRefreshing ? 'កំពុងព្យាយាម...' : 'ព្យាយាមម្ដងទៀត'}
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
            >
              ចាកចេញ
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isMasterDeveloper && !licenseEvaluation.allowed) {
    return (
      <AccessExpiredScreen
        email={user.email ?? ''}
        displayName={user.displayName}
        license={myLicense}
        evaluation={licenseEvaluation}
        developerConfig={developerConfig}
        refreshing={licenseRefreshing}
        signingOut={signingOut}
        onRefresh={handleRefreshLicense}
        onSignOut={async () => {
          setSigningOut(true);
          try {
            await signOutUser();
          } finally {
            setSigningOut(false);
          }
        }}
      />
    );
  }

  const visibleNavItems = isMasterDeveloper
    ? [...NAV_ITEMS, { id: 'developer' as ActiveTab, label: 'Key Developer', icon: Key3D }]
    : NAV_ITEMS;

  const loadingData = !pagesLoaded || !reportsLoaded || !interactionsLoaded;
  const activeNavLabel = visibleNavItems.find((n) => n.id === activeTab)?.label ?? '';

  const handleOpenLogReport = (pageId?: string, date?: string) => {
    if (pages.length === 0) {
      setPageModalState({ isOpen: true, editingPage: null });
      return;
    }
    setReportModalState({
      isOpen: true,
      pageId: pageId ?? pages.find((p) => p.isActive)?.id ?? pages[0]?.id,
      date: date ?? getTodayDateString(),
    });
  };

  const handlePageSubmit = async (input: FacebookPageInput) => {
    if (pageModalState.editingPage) {
      await updatePage(
        uid,
        pageModalState.editingPage.id,
        pageModalState.editingPage.name,
        input,
      );
    } else {
      await createPage(uid, input);
    }
  };

  const handleReportSubmit = async (page: FacebookPage, input: DailyReportInput) => {
    await upsertDailyReport(uid, page, { ...input, syncSource: 'manual' });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteTarget.kind === 'report') {
        await deleteDailyReport(deleteTarget.report.id);
      } else if (deleteTarget.kind === 'reports-bulk') {
        await deleteDailyReportsBatch(deleteTarget.reports.map((r) => r.id));
      } else if (deleteTarget.kind === 'interaction') {
        deletedInteractionIdsRef.current.add(deleteTarget.interaction.id);
        saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
        await deletePageInteraction(deleteTarget.interaction.id);
      } else if (deleteTarget.kind === 'interactions-bulk') {
        for (const item of deleteTarget.interactions) {
          deletedInteractionIdsRef.current.add(item.id);
        }
        saveDeletedInteractionIds(uid, deletedInteractionIdsRef.current);
        await deletePageInteractionsBatch(deleteTarget.interactions.map((i) => i.id));
      } else if (deleteTarget.kind === 'missed-alert') {
        dismissedMissedAlertIdsRef.current.add(deleteTarget.alert.id);
        saveDismissedAlertIds(uid, dismissedMissedAlertIdsRef.current);
        await deleteMissedSlaAlert(deleteTarget.alert.id);
      } else if (deleteTarget.kind === 'missed-alerts-bulk') {
        for (const alert of deleteTarget.alerts) {
          dismissedMissedAlertIdsRef.current.add(alert.id);
        }
        saveDismissedAlertIds(uid, dismissedMissedAlertIdsRef.current);
        await deleteMissedSlaAlertsBatch(deleteTarget.alerts.map((a) => a.id));
      } else if (deleteTarget.kind === 'chat-bot') {
        await deleteChatBot(deleteTarget.bot.id);
      } else if (deleteTarget.kind === 'pages-bulk') {
        await deleteAllPagesAndData(
          uid,
          deleteTarget.pages.map((p) => p.id),
        );
      } else {
        await deletePageAndReports(uid, deleteTarget.page.id);
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleSeedSample = async () => {
    if (pages.length > 0 || seeding) return;
    setSeeding(true);
    try {
      await seedSampleData(uid);
    } finally {
      setSeeding(false);
    }
  };

  const handleDisconnectFb = async () => {
    await disconnectFacebook();
    setFbAccount(null);
    setFbBusinesses([]);
    setManagedFacebookPages([]);
    setLiveRateLimit(null);
    setCurrentSyncPageLabel(null);
    initialAutoSyncCompleteRef.current = false;
    initialAutoSyncInFlightRef.current = false;
    pendingInitialPageIdsRef.current.clear();
    setSyncPhase('initial-single');
    setSyncMessage(null);
    await refreshFacebookStatus();
  };

  const importOrLinkSingleFbPage = async (fbPage: ManagedFacebookPage): Promise<FacebookPage | null> => {
    if (pagesRef.current.some((p) => p.fbPageId === fbPage.id)) return null;
    if (importingFbIdsRef.current.has(fbPage.id)) return null;

    importingFbIdsRef.current.add(fbPage.id);
    const normalizedName = fbPage.name.trim().toLowerCase();
    const unlinkedSameName = pagesRef.current.find(
      (p) => !p.fbPageId && p.name.trim().toLowerCase() === normalizedName,
    );

    if (unlinkedSameName) {
      const nextAvatarUrl = fbPage.pictureUrl || unlinkedSameName.avatarUrl || '';
      await updatePage(uid, unlinkedSameName.id, unlinkedSameName.name, {
        name: fbPage.name,
        category: unlinkedSameName.category || fbPage.category || 'អាជីវកម្មទូទៅ',
        pageHandle: unlinkedSameName.pageHandle || fbPage.link || '',
        fbPageId: fbPage.id,
        avatarUrl: nextAvatarUrl,
        autoSyncEnabled: true,
        dailyChatTarget: unlinkedSameName.dailyChatTarget,
        dailyCommentTarget: unlinkedSameName.dailyCommentTarget,
        isActive: true,
      });
      autoSyncedKeysRef.current.add(`${getTodayDateString()}_${unlinkedSameName.id}`);
      return {
        ...unlinkedSameName,
        name: fbPage.name,
        fbPageId: fbPage.id,
        avatarUrl: nextAvatarUrl,
        autoSyncEnabled: true,
        isActive: true,
      };
    }

    const avatarUrl = fbPage.pictureUrl || '';
    const newPageId = await createPage(uid, {
      name: fbPage.name,
      category: fbPage.category || 'អាជីវកម្មទូទៅ',
      pageHandle: fbPage.link || '',
      fbPageId: fbPage.id,
      avatarUrl,
      autoSyncEnabled: true,
      dailyChatTarget: 30,
      dailyCommentTarget: 20,
      isActive: true,
    });

    autoSyncedKeysRef.current.add(`${getTodayDateString()}_${newPageId}`);

    return {
      id: newPageId,
      ownerId: uid,
      name: fbPage.name,
      category: fbPage.category || 'អាជីវកម្មទូទៅ',
      pageHandle: fbPage.link || '',
      fbPageId: fbPage.id,
      avatarUrl,
      autoSyncEnabled: true,
      lastSyncedAt: '',
      dailyChatTarget: 30,
      dailyCommentTarget: 20,
      isActive: true,
      createdAt: null,
      updatedAt: null,
    };
  };

  const handleImportFbPage = async (fbPage: ManagedFacebookPage) => {
    try {
      const imported = await importOrLinkSingleFbPage(fbPage);
      if (imported) {
        void subscribeFacebookWebhooks([imported.fbPageId]).catch(() => undefined);
        await runSyncForPages([imported], 1, false);
      }
    } finally {
      importingFbIdsRef.current.delete(fbPage.id);
    }
  };

  const handleImportSelectedFbPages = async (selectedPages: ManagedFacebookPage[]) => {
    const linkedIds = new Set(pagesRef.current.map((p) => p.fbPageId).filter(Boolean));
    const toImport = selectedPages.filter((p) => !linkedIds.has(p.id));
    if (toImport.length === 0) return;

    const importedPages: FacebookPage[] = [];
    try {
      for (const fbPage of toImport) {
        const imported = await importOrLinkSingleFbPage(fbPage);
        if (imported) {
          importedPages.push(imported);
        }
      }
      if (importedPages.length > 0) {
        const fbIds = importedPages.map((p) => p.fbPageId).filter(Boolean);
        if (fbIds.length > 0) {
          void subscribeFacebookWebhooks(fbIds).catch(() => undefined);
        }
        await runSyncForPages(importedPages, 1, false);
      }
    } finally {
      for (const fbPage of toImport) {
        importingFbIdsRef.current.delete(fbPage.id);
      }
    }
  };

  const handleImportAllFbPages = async () => {
    await handleImportSelectedFbPages(managedFacebookPages);
  };

  const handleSyncNow = async (days: number) => {
    expandLoadedRange(days);
    const linked = pages.filter((p) => p.isActive && Boolean(p.fbPageId));
    await runSyncForPages(linked, days, false, false);
  };

  const handleSyncSinglePage = async (page: FacebookPage, days: number) => {
    expandLoadedRange(days);
    if (!page.fbPageId) return;
    await runSyncForPages([page], days, false, false);
  };

  const handleToggleLiveSync = () => {
    const next = !liveSyncEnabled;
    setLiveSyncEnabled(next);
    try {
      window.localStorage.setItem(LIVE_SYNC_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage error
    }
    if (next && fbStatus?.connected) {
      const activeAuto = pagesRef.current.filter(
        (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
      );
      if (activeAuto.length > 0) {
        void runSyncForPages(activeAuto, 1, true, true);
      }
    }
  };

  const handleToggleSoundAlert = async () => {
    const next = !soundAlertEnabled;
    setSoundAlertEnabledState(next);
    setSoundAlertEnabled(next);
    if (next) {
      await unlockAudioNotifications();
      void playNewChatVoiceAlert({
        actorName: 'សាកល្បង',
        pageName: 'PagePulse',
      });
    }
  };

  const handleToggleCommentSoundAlert = async () => {
    const next = !commentSoundEnabled;
    setCommentSoundEnabledState(next);
    setCommentSoundAlertEnabled(next);
    if (next) {
      await unlockAudioNotifications();
      void playNewCommentVoiceAlert({
        actorName: 'សាកល្បង',
        pageName: 'PagePulse',
      });
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      // 1. Delete all reports, interactions, and missed SLA records from Firestore while still authenticated
      if (uid) {
        try {
          await clearAllUserReportsData(uid);
        } catch (err) {
          console.error('Failed to clear Firestore reports during sign out:', err);
        }
      }

      // 2. Best-effort disconnect Facebook session cookie
      await disconnectFacebook().catch(() => undefined);

      // 3. Clear cached voice audio files & local storage report caches
      await clearVoiceCache().catch(() => undefined);
      try {
        for (const key of Object.keys(window.localStorage)) {
          if (key.startsWith('pagepulse_')) {
            window.localStorage.removeItem(key);
          }
        }
        for (const key of Object.keys(window.sessionStorage)) {
          if (key.startsWith('pagepulse_')) {
            window.sessionStorage.removeItem(key);
          }
        }
      } catch {
        // Ignore storage errors
      }

      // 4. Clear in-memory refs and React workspace states immediately
      deletedInteractionIdsRef.current.clear();
      dismissedMissedAlertIdsRef.current.clear();
      missedAlertSigRef.current.clear();
      autoSyncedKeysRef.current.clear();
      maxSyncedWindowRef.current.clear();
      knownInteractionIdsRef.current.clear();
      lastSoundAlertByKeyRef.current.clear();
      interactionsBaselineReadyRef.current = false;

      setReports([]);
      setInteractions([]);
      setMissedAlerts([]);
      setSyncMessage(null);
      setLastLiveSyncAt(null);
      setNewChatAlertBanner(null);
      setFbStatus(null);
      setFbAccount(null);
      setFbBusinesses([]);
      setManagedFacebookPages([]);
      setConversationDetailItem(null);
      setInspectInteractionsModal(null);
      setReportModalState({ isOpen: false });
      setDeleteTarget(null);

      // 5. Complete Firebase Auth sign-out
      await signOutUser();
    } finally {
      setSigningOut(false);
    }
  };

  const hasAutoSyncPages = pages.some(
    (p) => p.isActive && Boolean(p.fbPageId) && p.autoSyncEnabled,
  );

  const userInitial = (user.displayName || user.email || 'U').charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Fixed / Sticky Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[268px] h-[100dvh] bg-white border-r border-slate-200 flex flex-col overflow-hidden transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="min-h-[4rem] pt-[env(safe-area-inset-top)] lg:pt-0 lg:h-16 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/assets/aistudio/Facebook_Page_Analytics_Report1_feec98c9.png"
              alt="Facebook Page Report Logo"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover shrink-0"
            />
            <div className="min-w-0">
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate block leading-tight">
                PagePulse
              </span>
              <span className="text-[11px] font-mono text-slate-400 truncate block">
                {APP_VERSION} · {APP_CREATOR}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="p-1 text-slate-400 hover:text-slate-700 lg:hidden"
            aria-label="បិទម៉ឺនុយ"
          >
            <Close3D className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1" aria-label="ការរុករកចម្បង">
          {visibleNavItems.map((item, idx) => {
            const Icon3D = item.icon;
            const isActive = activeTab === item.id;
            const isDevItem = item.id === 'developer';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                style={{ ['--stagger' as string]: idx }}
                className={`animate-row-in w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium rounded-xl text-left ${
                  isDevItem
                    ? isActive
                      ? 'bg-amber-50 text-amber-900 shadow-2xs border border-amber-300'
                      : 'text-amber-800 bg-amber-50/50 hover:bg-amber-50 border border-amber-200/70 mt-2'
                    : isActive
                      ? 'bg-blue-50 text-blue-700 shadow-2xs border border-blue-200/70'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon3D className="w-5 h-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Pinned Sidebar Footer */}
        <div className="px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:pb-3 border-t border-slate-200 bg-white shrink-0 space-y-1.5">
          <PWAInstallSidebarButton />
          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
            <button
              type="button"
              onClick={() => {
                setActiveTab('privacy');
                setMobileNavOpen(false);
              }}
              className="hover:text-emerald-700 hover:underline truncate"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('terms');
                setMobileNavOpen(false);
              }}
              className="hover:text-blue-700 hover:underline truncate"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('data-deletion');
                setMobileNavOpen(false);
              }}
              className="hover:text-rose-700 hover:underline truncate"
            >
              Deletion
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('privacy');
                setMobileNavOpen(false);
              }}
              className="font-mono hover:text-blue-600 shrink-0"
              title="មើលប្រវត្តិកំណែកម្មវិធី"
            >
              {APP_VERSION}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract (hidden on mobile when a Live Chat conversation is full-screen) */}
        <header
          className={`h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] lg:h-16 lg:pt-0 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 items-center justify-between gap-4 sticky top-0 z-30 ${
            activeTab === 'live-chat' && mobileChatThreadOpen ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="p-1.5 -ml-2 text-slate-600 hover:text-slate-900 lg:hidden"
              aria-label="បើកម៉ឺនុយ"
            >
              <Menu3D className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">
                ទំព័រដើម
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate">{activeNavLabel}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {fbStatus?.connected && hasAutoSyncPages && (
              <button
                type="button"
                onClick={handleToggleLiveSync}
                className={`hidden sm:inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                  liveSyncEnabled
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {liveSyncEnabled ? (
                  <span className="inline-flex items-center gap-1.5">
                    <LivePulse3D className="w-4 h-4" />
                    <span
                      className={`w-2 h-2 rounded-full bg-emerald-500 ${
                        liveSyncing ? 'animate-ping' : 'animate-pulse'
                      }`}
                    />
                  </span>
                ) : (
                  <LivePulse3D className="w-4 h-4 opacity-50" />
                )}
                <span>
                  {liveSyncEnabled ? 'Live Sync: Real-time' : 'Live Sync: បិទ'}
                </span>
              </button>
            )}
            <ProfileMenuButton
              displayName={user.displayName}
              email={user.email}
              photoURL={user.photoURL}
              initial={userInitial}
              signingOut={signingOut}
              onSignOut={handleSignOut}
            />
          </div>
        </header>

        <main
          className={
            activeTab === 'live-chat'
              ? 'flex-1 p-0 lg:p-4 max-w-none w-full mx-auto min-h-0'
              : 'flex-1 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-6 lg:p-8 max-w-[1280px] w-full mx-auto'
          }
        >
          {newChatAlertBanner && activeTab !== 'live-chat' && (
            <div className="mb-5 animate-card-in rounded-xl border border-blue-300 bg-gradient-to-r from-blue-50 via-white to-purple-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <Chat3D className="w-8 h-8" />
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-blue-900">
                    មាន Chat ថ្មីដំបូងចូល!
                  </div>
                  <div className="text-xs text-slate-700 truncate">
                    ពី <strong className="text-slate-900">{newChatAlertBanner.actorName}</strong> នៅលើ{' '}
                    <strong className="text-blue-700">{newChatAlertBanner.pageName}</strong>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setLiveChatInitialItem(newChatAlertBanner.interaction);
                    setActiveTab('live-chat');
                    setNewChatAlertBanner(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap"
                >
                  មើល & ឆ្លើយតបឥឡូវ
                </button>
                <button
                  type="button"
                  onClick={() => setNewChatAlertBanner(null)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg"
                >
                  បិទ
                </button>
              </div>
            </div>
          )}

          {newCommentAlertBanner && activeTab !== 'live-comments' && (
            <div className="mb-4 animate-card-in rounded-xl border border-emerald-300 bg-gradient-to-r from-emerald-50 via-white to-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <Comment3D className="w-8 h-8" />
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 animate-ping" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-emerald-900">
                    មាន Comment ថ្មីចូល! (0% Rate Limit)
                  </div>
                  <div className="text-xs text-slate-700 truncate">
                    ពី <strong className="text-slate-900">{newCommentAlertBanner.actorName}</strong> នៅលើ{' '}
                    <strong className="text-emerald-700">{newCommentAlertBanner.pageName}</strong>
                    {newCommentAlertBanner.message ? ` — "${newCommentAlertBanner.message}"` : ''}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('live-comments');
                    setNewCommentAlertBanner(null);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  មើល Comment ឥឡូវ
                </button>
                <button
                  type="button"
                  onClick={() => setNewCommentAlertBanner(null)}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg cursor-pointer"
                >
                  បិទ
                </button>
              </div>
            </div>
          )}

          {activeTab === 'live-comments' && (
            <LiveCommentsView
              pages={pages}
              interactions={liveComments}
              loading={loadingData}
              responderName={user.displayName || user.email || 'អ្នកឆ្លើយតប Page'}
              commentSoundEnabled={commentSoundEnabled}
              onToggleCommentSound={handleToggleCommentSoundAlert}
              onOpenAutoComment={() => setActiveTab('auto-comment')}
            />
          )}

          {activeTab === 'live-chat' && (
            <LiveChatView
              pages={pages}
              interactions={interactions}
              chatBots={chatBots}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              vaultPageIds={fbStatus?.vaultPageIds ?? []}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              initialInteraction={liveChatInitialItem}
              onClearInitialInteraction={() => setLiveChatInitialItem(null)}
              onSyncNow={handleSyncNow}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onNavigateChatBots={() => setActiveTab('chatbots')}
              onPreviewMedia={setMediaPreview}
              onMobileThreadOpenChange={setMobileChatThreadOpen}
            />
          )}

          {activeTab === 'overview' && (
            <OverviewView
              pages={pages}
              reports={reports}
              interactions={interactions}
              missedAlerts={missedAlerts}
              loading={loadingData}
              seeding={seeding}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onSeedSample={handleSeedSample}
              onOpenNewPage={() => setPageModalState({ isOpen: true, editingPage: null })}
              onNavigatePages={() => setActiveTab('pages')}
              onNavigateChatBots={() => setActiveTab('chatbots')}
              onNavigatePageSummary={() => setActiveTab('page-summary')}
              onNavigateAutoReports={() => setActiveTab('auto-reports')}
              onNavigateResponderReport={() => setActiveTab('responder-report')}
              onInspectConversation={setConversationDetailItem}
              onRequestDeleteMissedAlert={(alert) =>
                setDeleteTarget({ kind: 'missed-alert', alert })
              }
              onRequestClearMissedAlerts={(alerts, label) =>
                setDeleteTarget({ kind: 'missed-alerts-bulk', alerts, label })
              }
            />
          )}

          {activeTab === 'page-summary' && (
            <PageSummaryView
              pages={pages}
              reports={reports}
              interactions={interactions}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onSyncPage={handleSyncSinglePage}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onNavigateReports={() => setActiveTab('reports')}
              onRequestDeleteInteraction={(interaction) =>
                setDeleteTarget({ kind: 'interaction', interaction })
              }
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
              onInspectConversation={setConversationDetailItem}
              onPreviewMedia={setMediaPreview}
            />
          )}

          {activeTab === 'auto-reports' && (
            <AutoDailyReportsView
              pages={pages}
              reports={reports}
              interactions={interactions}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onSyncPage={handleSyncSinglePage}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onNavigateReports={() => setActiveTab('reports')}
              onRequestDeleteInteraction={(interaction) =>
                setDeleteTarget({ kind: 'interaction', interaction })
              }
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
              onInspectConversation={setConversationDetailItem}
              onPreviewMedia={setMediaPreview}
            />
          )}

          {activeTab === 'responder-report' && (
            <AutoResponderReportView
              pages={pages}
              interactions={interactions}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onNavigateInteractions={() => setActiveTab('interactions')}
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
              onInspectConversation={setConversationDetailItem}
              onPreviewMedia={setMediaPreview}
              syncSourceStats={syncSourceStats}
              activeSyncProgress={activeSyncProgress}
              webhookActive={Boolean(fbStatus?.webhookActive)}
              syncPhase={syncPhase}
              onResetSyncStats={handleResetSyncStats}
            />
          )}

          {activeTab === 'reports' && (
            <DailyReportsView
              pages={pages}
              reports={reports}
              interactions={interactions}
              loading={loadingData}
              onOpenLogReport={handleOpenLogReport}
              onInspectPageInteractions={(pageId, date) => {
                const targetPage = pages.find((p) => p.id === pageId);
                if (targetPage) {
                  setInspectInteractionsModal({ page: targetPage, focusDate: date });
                }
              }}
              onRequestDeleteReport={(report) => setDeleteTarget({ kind: 'report', report })}
              onRequestDeleteAllReports={(items) =>
                setDeleteTarget({ kind: 'reports-bulk', reports: items })
              }
            />
          )}

          {activeTab === 'interactions' && (
            <InteractionsView
              pages={pages}
              interactions={interactions}
              missedAlerts={missedAlerts}
              loading={loadingData}
              fbConnected={Boolean(fbStatus?.connected)}
              syncing={syncing}
              liveSyncEnabled={liveSyncEnabled}
              liveSyncing={liveSyncing}
              lastLiveSyncAt={lastLiveSyncAt}
              syncMessage={syncMessage}
              onSyncNow={handleSyncNow}
              onToggleLiveSync={handleToggleLiveSync}
              onAutoSyncRange={ensureRangeSynced}
              onNavigatePages={() => setActiveTab('pages')}
              onRequestDeleteInteraction={(interaction) =>
                setDeleteTarget({ kind: 'interaction', interaction })
              }
              onRequestDeleteAllInteractions={(items, label) =>
                setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
              }
              onRequestDeleteMissedAlert={(alert) =>
                setDeleteTarget({ kind: 'missed-alert', alert })
              }
              onRequestClearMissedAlerts={(alerts, label) =>
                setDeleteTarget({ kind: 'missed-alerts-bulk', alerts, label })
              }
              onInspectConversation={setConversationDetailItem}
              onPreviewMedia={setMediaPreview}
            />
          )}

          {activeTab === 'chatbots' && uid && (
            <ChatBotsView
              pages={pages}
              chatBots={chatBots}
              loading={!chatBotsLoaded}
              fbConnected={Boolean(fbStatus?.connected)}
              onNavigatePages={() => setActiveTab('pages')}
              onCreateBot={async (input) => {
                await createChatBot(uid, input);
              }}
              onUpdateBot={async (botId, input) => {
                await updateChatBot(botId, input);
              }}
              onToggleBotActive={async (bot) => {
                await toggleChatBotActive(bot.id, !bot.isActive);
              }}
              onRequestDeleteBot={(bot) => setDeleteTarget({ kind: 'chat-bot', bot })}
            />
          )}

          {activeTab === 'auto-comment' && uid && (
            <AutoCommentView
              uid={uid}
              pages={pages}
              fbConnected={Boolean(fbStatus?.connected)}
              onNavigateSettings={() => setActiveTab('pages')}
            />
          )}

          {activeTab === 'inbox-auto-reply' && uid && (
            <InboxAutoReplyView
              uid={uid}
              pages={pages}
              chatBots={chatBots}
              fbConnected={Boolean(fbStatus?.connected)}
              onNavigateAutoComment={() => setActiveTab('auto-comment')}
              onNavigateChatBots={() => setActiveTab('chatbots')}
              onNavigateSettings={() => setActiveTab('pages')}
            />
          )}

          {activeTab === 'rate-limit' && (
            <RateLimitView
              pages={pages}
              fbConnected={Boolean(fbStatus?.connected)}
              liveSyncEnabled={liveSyncEnabled}
              syncing={syncing}
              liveSyncing={liveSyncing}
              currentSyncPageLabel={currentSyncPageLabel}
              syncPhase={syncPhase}
              webhookActive={Boolean(fbStatus?.webhookActive)}
              snapshot={liveRateLimit}
              onSnapshotChange={setLiveRateLimit}
              onNavigateSettings={() => setActiveTab('pages')}
            />
          )}

          {activeTab === 'pricing' && (
            <PricingView
              userEmail={user.email ?? ''}
              userDisplayName={user.displayName ?? ''}
              license={myLicense}
              isMasterDeveloper={isMasterDeveloper}
              developerConfig={developerConfig}
              onBackToSettings={() => setActiveTab('pages')}
              onSignInGoogle={() => void signInWithGoogle()}
              signingInGoogle={signingIn}
            />
          )}

          {activeTab === 'pages' && (
            <PagesView
              pages={pages}
              reports={reports}
              loading={loadingData}
              fbStatus={fbStatus}
              fbStatusError={fbStatusError}
              fbAccount={fbAccount}
              fbBusinesses={fbBusinesses}
              managedFacebookPages={managedFacebookPages}
              syncing={syncing}
              syncMessage={syncMessage}
              onRefreshFbStatus={refreshFacebookStatus}
              onDisconnectFb={handleDisconnectFb}
              onImportFbPage={handleImportFbPage}
              onImportSelectedFbPages={handleImportSelectedFbPages}
              onImportAllFbPages={handleImportAllFbPages}
              onSyncNow={handleSyncNow}
              onToggleAutoSync={async (page) => {
                const nextEnabled = !page.autoSyncEnabled;
                await togglePageAutoSync(page.id, nextEnabled);
                if (nextEnabled && page.fbPageId && fbStatus?.connected) {
                  void subscribeFacebookWebhooks([page.fbPageId]).catch(() => undefined);
                }
              }}
              soundAlertEnabled={soundAlertEnabled}
              onToggleSoundAlert={handleToggleSoundAlert}
              commentSoundEnabled={commentSoundEnabled}
              onToggleCommentSound={handleToggleCommentSoundAlert}
              userEmail={user.email ?? ''}
              isMasterDeveloper={isMasterDeveloper}
              license={myLicense}
              licenseEvaluation={licenseEvaluation}
              monthlyUsage={myMonthlyUsage}
              developerConfig={developerConfig}
              onOpenPricing={() => setActiveTab('pricing')}
              onOpenDeveloperKey={() => setActiveTab('developer')}
              onEditPage={(page) => setPageModalState({ isOpen: true, editingPage: page })}
              onToggleActive={(page) => togglePageActive(page.id, !page.isActive)}
              onRequestDeletePage={(page) => setDeleteTarget({ kind: 'page', page })}
              onRequestDeleteAllPages={(targetPages) =>
                setDeleteTarget({ kind: 'pages-bulk', pages: targetPages })
              }
              onOpenLogReport={handleOpenLogReport}
              onInspectPageInteractions={(page) => setInspectInteractionsModal({ page })}
            />
          )}

          {activeTab === 'privacy' && (
            <PrivacyPolicyView
              onNavigateTerms={() => setActiveTab('terms')}
              onNavigateDataDeletion={() => setActiveTab('data-deletion')}
            />
          )}

          {activeTab === 'terms' && (
            <TermsOfServiceView
              onNavigatePrivacy={() => setActiveTab('privacy')}
              onNavigateDataDeletion={() => setActiveTab('data-deletion')}
            />
          )}

          {activeTab === 'data-deletion' && (
            <DataDeletionView
              onNavigatePrivacy={() => setActiveTab('privacy')}
              onNavigateTerms={() => setActiveTab('terms')}
            />
          )}

          {activeTab === 'developer' && isMasterDeveloper && (
            <DeveloperKeyView
              developerUid={uid}
              licenses={allLicenses}
              loading={allLicensesLoading}
              error={allLicensesError}
              developerConfig={developerConfig}
              usageByOwner={allUsageByOwner}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      <ReportFormModal
        isOpen={reportModalState.isOpen}
        pages={pages}
        existingReports={reports}
        initialPageId={reportModalState.pageId}
        initialDate={reportModalState.date}
        onClose={() => setReportModalState({ isOpen: false })}
        onSubmit={handleReportSubmit}
      />

      <PageFormModal
        isOpen={pageModalState.isOpen}
        editingPage={pageModalState.editingPage}
        managedFacebookPages={managedFacebookPages}
        onClose={() => setPageModalState({ isOpen: false, editingPage: null })}
        onSubmit={handlePageSubmit}
      />

      {inspectInteractionsModal && (
        <PageInteractionsModal
          page={inspectInteractionsModal.page}
          interactions={interactions}
          initialRange="1d"
          focusDate={inspectInteractionsModal.focusDate}
          fbConnected={Boolean(fbStatus?.connected)}
          syncing={syncing}
          onSyncPage={handleSyncSinglePage}
          onAutoSyncPageRange={(page, days) => ensureRangeSynced(days, page.id)}
          onRequestDeleteInteraction={(interaction) =>
            setDeleteTarget({ kind: 'interaction', interaction })
          }
          onRequestDeleteAllInteractions={(items, label) =>
            setDeleteTarget({ kind: 'interactions-bulk', interactions: items, label })
          }
          onInspectConversation={setConversationDetailItem}
          onPreviewMedia={setMediaPreview}
          onClose={() => setInspectInteractionsModal(null)}
        />
      )}

      <ConversationDetailModal
        interaction={
          conversationDetailItem
            ? interactions.find((i) => i.id === conversationDetailItem.id) ?? conversationDetailItem
            : null
        }
        page={
          conversationDetailItem
            ? pages.find((p) => p.id === conversationDetailItem.pageId)
            : undefined
        }
        allInteractions={interactions}
        chatBots={chatBots}
        fbConnected={Boolean(fbStatus?.connected)}
        vaultPageIds={fbStatus?.vaultPageIds ?? []}
        liveSyncEnabled={liveSyncEnabled}
        onNavigateChatBots={() => setActiveTab('chatbots')}
        onClose={() => setConversationDetailItem(null)}
      />

      <MediaPreviewModal
        media={mediaPreview}
        fbConnected={Boolean(fbStatus?.connected)}
        onClose={() => setMediaPreview(null)}
      />

      <ConfirmDeleteModal
        isOpen={deleteTarget !== null}
        title={
          deleteTarget?.kind === 'page'
            ? `លុប Page «${deleteTarget.page.name}»?`
            : deleteTarget?.kind === 'pages-bulk'
              ? `លុប Page Facebook ទាំងអស់ (${deleteTarget.pages.length})?`
              : deleteTarget?.kind === 'reports-bulk'
              ? `លុបរបាយការណ៍ប្រចាំថ្ងៃទាំងអស់ (${deleteTarget.reports.length})?`
              : deleteTarget?.kind === 'interaction'
                ? `លុបសកម្មភាពរបស់ «${deleteTarget.interaction.actorName}»?`
                : deleteTarget?.kind === 'interactions-bulk'
                  ? `លុបសកម្មភាពទាំងអស់ (${deleteTarget.interactions.length})?`
                  : deleteTarget?.kind === 'missed-alert'
                    ? `លុបកំណត់ត្រាយឺតរបស់ «${deleteTarget.alert.actorName}»?`
                    : deleteTarget?.kind === 'missed-alerts-bulk'
                      ? `សម្អាតអាល់ប៊ុមកំណត់ត្រា (${deleteTarget.alerts.length})?`
                      : deleteTarget?.kind === 'chat-bot'
                        ? `លុប Chat Bot «${deleteTarget.bot.title}»?`
                        : 'លុបរបាយការណ៍ប្រចាំថ្ងៃ?'
        }
        description={
          deleteTarget?.kind === 'page'
            ? 'ការលុប Page នេះនឹងលុបរបាយការណ៍ប្រចាំថ្ងៃ និងសកម្មភាពទាំងអស់ដែលពាក់ព័ន្ធជាមួយវា។ សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។'
            : deleteTarget?.kind === 'pages-bulk'
              ? `តើអ្នកប្រាកដជាចង់លុប Page Facebook ទាំងអស់ចំនួន ${deleteTarget.pages.length} រួមទាំងរបាយការណ៍ប្រចាំថ្ងៃ សកម្មភាព Chat និងអាល់ប៊ុមមិន Reply ទាំងអស់ដែលពាក់ព័ន្ធមែនទេ? វានឹងលុបតែក្នុង PagePulse ប៉ុណ្ណោះ (មិនប៉ះពាល់ដល់ Page លើ Facebook ផ្ទាល់ទេ)។ សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។`
              : deleteTarget?.kind === 'reports-bulk'
              ? `តើអ្នកប្រាកដជាចង់លុបរបាយការណ៍ប្រចាំថ្ងៃចំនួន ${deleteTarget.reports.length} កំណត់ត្រាដែលកំពុងបង្ហាញមែនទេ?`
              : deleteTarget?.kind === 'interaction'
                ? `តើអ្នកប្រាកដជាចង់លុបសកម្មភាព Chat របស់ «${deleteTarget.interaction.actorName}» ថ្ងៃ ${deleteTarget.interaction.date} មែនទេ?`
                : deleteTarget?.kind === 'interactions-bulk'
                  ? `តើអ្នកប្រាកដជាចង់លុបសកម្មភាពទាំងអស់ចំនួន ${deleteTarget.interactions.length} កំណត់ត្រាសម្រាប់ «${deleteTarget.label}» មែនទេ? Live Sync នឹងមិនទាញសកម្មភាពដែលបានលុបទាំងនេះមកវិញដោយស្វ័យប្រវត្តិទេ លើកលែងតែអ្នកចុច «ទាញឈ្មោះពី FB» ដោយដៃ។`
                  : deleteTarget?.kind === 'missed-alert'
                    ? `តើអ្នកប្រាកដជាចង់លុបកំណត់ត្រាមិន Reply / យឺត (≥ ១៥ នាទី) របស់ «${deleteTarget.alert.actorName}» ចេញពីអាល់ប៊ុមមែនទេ?`
                    : deleteTarget?.kind === 'missed-alerts-bulk'
                      ? `តើអ្នកប្រាកដជាចង់សម្អាតកំណត់ត្រាទាំង ${deleteTarget.alerts.length} ករណីសម្រាប់ «${deleteTarget.label}» ចេញពីអាល់ប៊ុមមែនទេ?`
                      : deleteTarget?.kind === 'chat-bot'
                        ? `តើអ្នកប្រាកដជាចង់លុប Chat Bot «${deleteTarget.bot.title}» មែនទេ? សកម្មភាពនេះមិនអាចត្រឡប់វិញបានទេ។`
                        : deleteTarget?.kind === 'report'
                          ? `តើអ្នកប្រាកដជាចង់លុបរបាយការណ៍របស់ «${deleteTarget.report.pageName}» សម្រាប់ថ្ងៃ ${deleteTarget.report.date} មែនទេ?`
                          : ''
        }
        deleting={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

type PublicLegalRoute = 'privacy' | 'terms' | 'data-deletion' | null;

function resolvePublicLegalRoute(): PublicLegalRoute {
  if (typeof window === 'undefined') return null;
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  const h = window.location.hash;
  if (p === '/privacy' || h === '#privacy') return 'privacy';
  if (p === '/terms' || h === '#terms') return 'terms';
  if (p === '/data-deletion' || h === '#data-deletion') return 'data-deletion';
  return null;
}

export default function App() {
  const [publicRoute, setPublicRoute] = useState<PublicLegalRoute>(() => resolvePublicLegalRoute());

  useEffect(() => {
    const syncRoute = () => {
      setPublicRoute(resolvePublicLegalRoute());
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  const navigatePublic = (route: PublicLegalRoute) => {
    const nextPath = route ? `/${route}` : '/';
    window.history.pushState(null, '', nextPath);
    setPublicRoute(route);
  };

  if (publicRoute) {
    return (
      <ErrorBoundary>
        <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6 lg:px-8">
          {publicRoute === 'privacy' && (
            <PrivacyPolicyView
              backLabel="← ត្រឡប់ទៅទំព័រចូលប្រើប្រាស់"
              onBack={() => navigatePublic(null)}
              onNavigateTerms={() => navigatePublic('terms')}
              onNavigateDataDeletion={() => navigatePublic('data-deletion')}
            />
          )}
          {publicRoute === 'terms' && (
            <TermsOfServiceView
              backLabel="← ត្រឡប់ទៅទំព័រចូលប្រើប្រាស់"
              onBack={() => navigatePublic(null)}
              onNavigatePrivacy={() => navigatePublic('privacy')}
              onNavigateDataDeletion={() => navigatePublic('data-deletion')}
            />
          )}
          {publicRoute === 'data-deletion' && (
            <DataDeletionView
              backLabel="← ត្រឡប់ទៅទំព័រចូលប្រើប្រាស់"
              onBack={() => navigatePublic(null)}
              onNavigatePrivacy={() => navigatePublic('privacy')}
              onNavigateTerms={() => navigatePublic('terms')}
            />
          )}
        </div>
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceShell />
        <OfflineIndicator />
      </AuthProvider>
    </ErrorBoundary>
  );
}
