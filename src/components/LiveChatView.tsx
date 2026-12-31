import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCheck,
  ChevronRight,
  ExternalLink,
  Image as ImageIcon,
  Mic,
  RefreshCw,
  Search,
  Send,
  Smile,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  Bot3D,
  Chat3D,
  File3D,
  Image3D,
  Link3D,
  Video3D,
} from './Icons3D';
import {
  fetchFacebookCustomerProfiles,
  fetchFacebookThread,
  sendFacebookReply,
  sendMessengerTypingAction,
  type ThreadAttachment,
  type ThreadDetailResult,
  type ThreadMessage,
} from '../lib/facebookApi';
import {
  getAllCachedProfilePicsSnapshot,
  getCachedProfilePic,
  markProfilePicExpired,
  setCachedProfilePics,
} from '../lib/profilePicCache';
import {
  QUICK_EMOJIS,
  botAppliesToPage,
  compressImageToDataUrl,
  formatDelayKhmer,
  getBotSteps,
  getTotalSequenceDelaySeconds,
  readAudioFileToDataUrl,
  stepToReplyPayload,
  stepTypeLabel,
} from '../lib/botMedia';
import {
  fetchCloudinaryStatus,
  uploadMediaToCloudinary,
} from '../lib/cloudinaryApi';
import {
  getDateRangeBounds,
  getDaysCountForRange,
  getInteractionEffectiveDate,
  type DateRangeKey,
} from '../lib/dateUtils';
import { buildVoiceCacheKey } from '../lib/voiceCache';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { MessengerVoiceBubble } from './MessengerVoiceBubble';
import type { MediaPreviewRequest } from './InteractionContentCell';
import { recordInteractionReply } from '../lib/reportService';
import {
  evaluateResponse,
  formatExactDateTime,
} from '../lib/responseTime';
import {
  clearPendingBotRun,
  getPendingBotRun,
  savePendingBotRun,
  setBotRunActive,
  type PendingBotRun,
} from '../lib/pendingBotRun';
import type { ChatBot, FacebookPage, PageInteraction } from '../types/report';

interface LiveChatViewProps {
  pages: FacebookPage[];
  interactions: PageInteraction[];
  chatBots: ChatBot[];
  loading: boolean;
  fbConnected: boolean;
  vaultPageIds?: string[];
  syncing: boolean;
  liveSyncEnabled: boolean;
  initialInteraction?: PageInteraction | null;
  onClearInitialInteraction?: () => void;
  onSyncNow: (days: number) => Promise<void>;
  onAutoSyncRange: (days: number, pageId?: string) => void;
  onNavigatePages: () => void;
  onNavigateChatBots: () => void;
  onPreviewMedia: (media: MediaPreviewRequest) => void;
  onMobileThreadOpenChange?: (isOpen: boolean) => void;
}

interface ChatThreadSummary {
  key: string;
  latest: PageInteraction;
  items: PageInteraction[];
  pageName: string;
  customerName: string;
  isReplied: boolean;
  waitLabel: string;
  snippet: string;
  sortTime: string;
}

interface ActiveBotRun {
  botId: string;
  botTitle: string;
  stepIndex: number;
  totalSteps: number;
  stepLabel: string;
  remainingSec: number;
  sending: boolean;
  sentCount: number;
}

type StatusFilter = 'all' | 'unreplied' | 'replied';

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: '1d', label: '១ ថ្ងៃ' },
  { key: '7d', label: '៧ ថ្ងៃ' },
  { key: '14d', label: '១៤ ថ្ងៃ' },
  { key: '30d', label: '៣០ ថ្ងៃ' },
  { key: 'month', label: 'ខែនេះ' },
];

const AVATAR_GRADIENTS = [
  'from-blue-500 to-indigo-600',
  'from-emerald-500 to-teal-600',
  'from-violet-500 to-purple-600',
  'from-rose-500 to-pink-600',
  'from-amber-500 to-orange-600',
  'from-sky-500 to-cyan-600',
];

function cleanPersonName(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === 'អ្នកប្រើប្រាស់ (A)' || trimmed === 'អ្នកប្រើប្រាស់ (B)') {
    return fallback;
  }
  return trimmed;
}

function getAvatarGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) % AVATAR_GRADIENTS.length;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function getInitials(name: string): string {
  const clean = name.trim();
  if (!clean) return 'C';
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function CustomerAvatar({
  name,
  src,
  sizeClass,
  textClass,
  onError,
}: {
  name: string;
  src?: string | null;
  sizeClass: string;
  textClass: string;
  onError?: () => void;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src && src.startsWith('https://') && failedSrc !== src);

  if (showImage && src) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          setFailedSrc(src);
          onError?.();
        }}
        className={`${sizeClass} rounded-full object-cover bg-slate-200 shadow-xs shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-br ${getAvatarGradient(
        name,
      )} text-white font-semibold ${textClass} flex items-center justify-center shadow-xs shrink-0`}
    >
      {getInitials(name)}
    </div>
  );
}

function formatShortTime(isoOrDate: string, fallbackDate: string): string {
  const ms = isoOrDate ? Date.parse(isoOrDate) : Number.NaN;
  if (Number.isNaN(ms)) return fallbackDate.slice(5);
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatRecSeconds(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function buildFallbackMessages(
  interaction: PageInteraction,
  relatedItems: PageInteraction[],
  fallbackPageName: string,
): ThreadMessage[] {
  const sorted = [...relatedItems].sort((a, b) =>
    (a.occurredAt || a.date).localeCompare(b.occurredAt || b.date),
  );
  const realActorName =
    [interaction, ...sorted]
      .map((it) => cleanPersonName(it.actorName, ''))
      .find((name) => name && name !== 'អតិថិជន Messenger') ||
    cleanPersonName(interaction.actorName, 'អតិថិជន');
  const msgs: ThreadMessage[] = [];
  for (const item of sorted) {
    const fallbackAtts: ThreadAttachment[] =
      item.mediaType && item.mediaUrl
        ? [
            {
              type: item.mediaType,
              url: item.mediaUrl,
              previewUrl: item.mediaPreviewUrl || undefined,
              name: item.mediaName || undefined,
            },
          ]
        : [];
    msgs.push({
      id: `local_a_${item.id}`,
      senderRole: 'customer',
      senderId: item.actorId,
      senderName: realActorName,
      text:
        item.message ||
        (fallbackAtts.length > 0 ? '' : '(មិនមានអក្សរ — អាចជារូបភាព វីដេអូ ឬ Voice)'),
      createdTime: item.occurredAt || item.date,
      attachments: fallbackAtts,
    });
    if (item.responderName || item.replyMessage) {
      msgs.push({
        id: `local_b_${item.id}`,
        senderRole: 'responder',
        senderId: item.responderId,
        senderName: cleanPersonName(item.responderName, fallbackPageName),
        text: item.replyMessage || '(បានឆ្លើយតប)',
        createdTime: item.repliedAt || item.occurredAt || item.date,
        attachments: [],
      });
    }
  }
  if (msgs.length === 0) {
    msgs.push({
      id: `local_a_${interaction.id}`,
      senderRole: 'customer',
      senderId: interaction.actorId,
      senderName: realActorName,
      text: interaction.message || '(មិនមានអក្សរ)',
      createdTime: interaction.occurredAt || interaction.date,
      attachments: [],
    });
  }
  return msgs;
}

function getSnippetForInteraction(item: PageInteraction): string {
  if (item.latestSenderRole === 'responder' && item.replyMessage) {
    return `អ្នក: ${item.replyMessage}`;
  }
  if (item.message) return item.message;
  if (item.mediaType === 'audio') return 'បានផ្ញើសារសំឡេង (Voice)';
  if (item.mediaType === 'image') return 'បានផ្ញើរូបភាព';
  if (item.mediaType === 'video') return 'បានផ្ញើវីដេអូ';
  if (item.mediaType === 'sticker') return 'បានផ្ញើ Sticker';
  if (item.mediaType === 'file') return 'បានផ្ញើឯកសារ';
  return 'សារថ្មី';
}

function ChatBubbleAttachment({
  msgId,
  att,
  interaction,
  isOutgoing,
  onPreviewMedia,
  resolveFreshAudioUrl,
}: {
  msgId: string;
  att: ThreadAttachment;
  interaction: PageInteraction;
  isOutgoing: boolean;
  onPreviewMedia: LiveChatViewProps['onPreviewMedia'];
  resolveFreshAudioUrl?: () => Promise<string>;
}) {
  if (att.type === 'sticker') {
    return (
      <img
        src={att.url}
        alt={att.name || 'Sticker'}
        referrerPolicy="no-referrer"
        className="w-24 h-24 object-contain"
      />
    );
  }

  if (att.type === 'image') {
    return (
      <button
        type="button"
        onClick={() =>
          onPreviewMedia({
            type: 'image',
            url: att.url,
            title: att.name,
            interaction,
          })
        }
        className="block rounded-2xl overflow-hidden border border-black/5 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
      >
        <img
          src={att.url}
          alt={att.name || 'រូបភាព'}
          referrerPolicy="no-referrer"
          className="max-w-[240px] sm:max-w-[280px] max-h-64 object-cover block"
        />
      </button>
    );
  }

  if (att.type === 'video') {
    return (
      <div className="rounded-2xl overflow-hidden border border-black/10 bg-slate-950 max-w-[260px] sm:max-w-[300px]">
        <video
          src={att.url}
          poster={att.previewUrl}
          controls
          playsInline
          preload="metadata"
          className="w-full max-h-64 block"
        />
      </div>
    );
  }

  if (att.type === 'audio') {
    const isDirectPlayable =
      att.url.startsWith('data:') ||
      att.url.startsWith('blob:') ||
      /^https:\/\/res\.cloudinary\.com\//i.test(att.url);
    if (isOutgoing && isDirectPlayable) {
      return (
        <div className="min-w-[220px] max-w-[270px]">
          <MessengerVoiceBubble src={att.url} compact />
        </div>
      );
    }
    const cacheKey = buildVoiceCacheKey(`live_${msgId}`, att.url);
    return (
      <div className="min-w-[220px] max-w-[280px]">
        <VoiceMessagePlayer
          variant="card"
          cacheKey={cacheKey}
          audioUrl={att.url}
          resolveFreshUrl={resolveFreshAudioUrl}
          label={att.name || 'សារសំឡេង (Voice)'}
        />
      </div>
    );
  }

  return (
    <a
      href={att.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-2 px-3 py-2 rounded-2xl text-xs font-medium ${
        isOutgoing
          ? 'bg-[#0084FF] text-white hover:bg-[#0073E6]'
          : 'bg-slate-200/80 dark:bg-slate-700 text-slate-800 dark:text-slate-100'
      }`}
    >
      <File3D className="w-4 h-4 shrink-0" />
      <span className="truncate max-w-[180px]">{att.name || 'ឯកសារភ្ជាប់'}</span>
    </a>
  );
}

export function LiveChatView({
  pages,
  interactions,
  chatBots,
  loading,
  fbConnected,
  vaultPageIds = [],
  syncing,
  liveSyncEnabled,
  initialInteraction,
  onClearInitialInteraction,
  onSyncNow,
  onAutoSyncRange,
  onNavigatePages,
  onNavigateChatBots,
  onPreviewMedia,
  onMobileThreadOpenChange,
}: LiveChatViewProps) {
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [dateRange, setDateRange] = useState<DateRangeKey>('1d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedThreadKey, setSelectedThreadKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Thread state
  const [thread, setThread] = useState<ThreadDetailResult | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [optimisticRepliesMap, setOptimisticRepliesMap] = useState<
    Record<string, ThreadMessage[]>
  >({});

  // Composer state
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [showBotDrawer, setShowBotDrawer] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [cloudinaryReady, setCloudinaryReady] = useState<boolean>(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Voice recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const cancelRecordingRef = useRef(false);

  // Bot sequence runner state
  const [activeBotRun, setActiveBotRun] = useState<ActiveBotRun | null>(null);
  const [pendingBotRun, setPendingBotRun] = useState<PendingBotRun | null>(() =>
    getPendingBotRun(),
  );
  const [autoResumeSec, setAutoResumeSec] = useState<number | null>(null);
  const botRunCancelRef = useRef(false);
  const botExplicitCancelRef = useRef(false);
  const botUnmountingRef = useRef(false);
  const botSkipDelayRef = useRef<(() => void) | null>(null);
  const botDelayTimerRef = useRef<number | null>(null);
  const activeBotRunRef = useRef<ActiveBotRun | null>(null);
  activeBotRunRef.current = activeBotRun;
  const autoResumeTriggeredRef = useRef(false);
  const skipNextThreadAbortRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchCloudinaryStatus().then((ok) => {
      if (active) setCloudinaryReady(ok);
    });
    return () => {
      active = false;
    };
  }, []);

  const stopRecordingStream = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setIsRecording(false);
    setRecordSeconds(0);
  }, []);

  const stopBotLoopSilently = useCallback(() => {
    botRunCancelRef.current = true;
    if (botDelayTimerRef.current !== null) {
      window.clearInterval(botDelayTimerRef.current);
      botDelayTimerRef.current = null;
    }
    if (botSkipDelayRef.current) {
      const resolve = botSkipDelayRef.current;
      botSkipDelayRef.current = null;
      resolve();
    }
  }, []);

  const abortActiveBotRun = useCallback(() => {
    botExplicitCancelRef.current = true;
    clearPendingBotRun();
    setPendingBotRun(null);
    setAutoResumeSec(null);
    stopBotLoopSilently();
  }, [stopBotLoopSilently]);

  // Warn before accidental reload/close and prevent SW updates while a Chat Bot is sending
  useEffect(() => {
    setBotRunActive('live-chat', Boolean(activeBotRun));
    if (!activeBotRun) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [activeBotRun]);

  useEffect(() => {
    botUnmountingRef.current = false;
    return () => {
      botUnmountingRef.current = true;
      setBotRunActive('live-chat', false);
      cancelRecordingRef.current = true;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        recorderRef.current.stop();
      }
      stopRecordingStream();
      // Keep localStorage checkpoint intact on unexpected unmount/reload so the user can resume
      stopBotLoopSilently();
    };
  }, [stopRecordingStream, stopBotLoopSilently]);

  const pagesById = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    for (const p of pages) map.set(p.id, p);
    return map;
  }, [pages]);

  const { start, end } = useMemo(() => getDateRangeBounds(dateRange), [dateRange]);
  const syncDays = getDaysCountForRange(dateRange);

  const handleSelectDateRange = (nextRange: DateRangeKey) => {
    setDateRange(nextRange);
    if (nextRange !== '1d') {
      onAutoSyncRange(
        getDaysCountForRange(nextRange),
        selectedPageId !== 'all' ? selectedPageId : undefined,
      );
    }
  };

  // STRICTLY chat-only conversations grouped by (pageId, actorId || actorName)
  const allChatThreads = useMemo<ChatThreadSummary[]>(() => {
    const grouped = new Map<string, PageInteraction[]>();
    for (const item of interactions) {
      if (item.interactionType !== 'chat') continue;
      const effDate = getInteractionEffectiveDate(item);
      if (effDate < start || effDate > end) continue;
      if (selectedPageId !== 'all' && item.pageId !== selectedPageId) continue;

      const actorKey = item.actorId || item.actorName || item.id;
      const key = `${item.pageId}::${actorKey}`;
      const list = grouped.get(key) ?? [];
      list.push(item);
      grouped.set(key, list);
    }

    const summaries: ChatThreadSummary[] = [];
    for (const [key, items] of grouped.entries()) {
      items.sort((a, b) => {
        const aBase = a.occurredAt || a.date;
        const aLatest = a.repliedAt && a.repliedAt > aBase ? a.repliedAt : aBase;
        const bBase = b.occurredAt || b.date;
        const bLatest = b.repliedAt && b.repliedAt > bBase ? b.repliedAt : bBase;
        return bLatest.localeCompare(aLatest);
      });
      const latest = items[0];
      const pageName = pagesById.get(latest.pageId)?.name || latest.pageName || 'Facebook Page';
      const realNamedItem = items.find((it) => {
        const cleaned = cleanPersonName(it.actorName, '');
        return cleaned && cleaned !== 'អតិថិជន Messenger';
      });
      const customerName = cleanPersonName(
        realNamedItem?.actorName || latest.actorName,
        'អតិថិជន',
      );
      const localReplies = optimisticRepliesMap[key];
      const ev = evaluateResponse(latest, nowMs);
      const isReplied = localReplies && localReplies.length > 0 ? true : ev.isReplied;
      const sortBase = latest.occurredAt || latest.date;
      const sortTime =
        latest.repliedAt && latest.repliedAt > sortBase ? latest.repliedAt : sortBase;

      summaries.push({
        key,
        latest,
        items,
        pageName,
        customerName,
        isReplied,
        waitLabel: isReplied ? '' : ev.durationLabel || '',
        snippet:
          localReplies && localReplies.length > 0
            ? `អ្នក: ${localReplies[localReplies.length - 1].text || '[ឯកសារ]'}`
            : getSnippetForInteraction(latest),
        sortTime,
      });
    }

    summaries.sort((a, b) => b.sortTime.localeCompare(a.sortTime));
    return summaries;
  }, [interactions, start, end, selectedPageId, pagesById, optimisticRepliesMap, nowMs]);

  const counts = useMemo(() => {
    let unreplied = 0;
    let replied = 0;
    for (const t of allChatThreads) {
      if (t.isReplied) replied += 1;
      else unreplied += 1;
    }
    return { all: allChatThreads.length, unreplied, replied };
  }, [allChatThreads]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allChatThreads.filter((t) => {
      if (statusFilter === 'unreplied' && t.isReplied) return false;
      if (statusFilter === 'replied' && !t.isReplied) return false;
      if (q) {
        const hay = `${t.customerName} ${t.pageName} ${t.snippet}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allChatThreads, statusFilter, searchQuery]);

  // Honor deep-link from New Chat Alert banner
  useEffect(() => {
    if (!initialInteraction || initialInteraction.interactionType !== 'chat') return;
    const actorKey = initialInteraction.actorId || initialInteraction.actorName || initialInteraction.id;
    const key = `${initialInteraction.pageId}::${actorKey}`;
    setSelectedThreadKey(key);
    onClearInitialInteraction?.();
  }, [initialInteraction, onClearInitialInteraction]);

  // Auto-select first chat on Desktop only (prefer pending resumable Chat Bot thread after reload)
  useEffect(() => {
    if (selectedThreadKey || filteredThreads.length === 0) return;
    if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
      if (pendingBotRun) {
        const pendingKey = `${pendingBotRun.pageId}::${pendingBotRun.actorId || pendingBotRun.interactionId}`;
        if (allChatThreads.some((t) => t.key === pendingKey)) {
          setSelectedThreadKey(pendingKey);
          return;
        }
      }
      setSelectedThreadKey(filteredThreads[0].key);
    }
  }, [selectedThreadKey, filteredThreads, pendingBotRun, allChatThreads]);

  const selectedThread = useMemo(
    () => allChatThreads.find((t) => t.key === selectedThreadKey) ?? null,
    [allChatThreads, selectedThreadKey],
  );

  const activeInteraction = selectedThread?.latest ?? null;
  const activePage = activeInteraction ? pagesById.get(activeInteraction.pageId) : undefined;
  const fbPageId = activePage?.fbPageId || activeInteraction?.fbPageId || '';
  const displayPageName = activePage?.name || activeInteraction?.pageName || 'Facebook Page';
  const canDirectChatAny = fbConnected || vaultPageIds.length > 0;
  const canAccessPage = fbConnected || (Boolean(fbPageId) && vaultPageIds.includes(fbPageId));

  // Cached customer profile pictures (persistent localStorage + server 6h/24h cache)
  const [avatarMap, setAvatarMap] = useState<Record<string, string | null>>(() =>
    getAllCachedProfilePicsSnapshot(),
  );
  const avatarRequestedRef = useRef<Set<string>>(new Set());
  const avatarRateLimitUntilRef = useRef<number>(0);

  const handleAvatarError = useCallback(
    (targetFbPageId: string, psid: string) => {
      if (!targetFbPageId || !/^\d{5,32}$/.test(psid)) return;
      const canFetch = fbConnected || vaultPageIds.includes(targetFbPageId);
      if (!canFetch) return;
      if (Date.now() < avatarRateLimitUntilRef.current) return;
      const shouldRetry = markProfilePicExpired(targetFbPageId, psid);
      const key = `${targetFbPageId}:${psid}`;
      setAvatarMap((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      if (!shouldRetry) return;
      void fetchFacebookCustomerProfiles({
        fbPageId: targetFbPageId,
        psids: [psid],
        forceRefresh: true,
      })
        .then((res) => {
          if (res.rateLimited) {
            avatarRateLimitUntilRef.current = Date.now() + 5 * 60 * 1000;
          }
          setCachedProfilePics(targetFbPageId, res.profiles);
          setAvatarMap((prev) => {
            const next = { ...prev };
            for (const [id, url] of Object.entries(res.profiles)) {
              next[`${targetFbPageId}:${id}`] = url;
            }
            return next;
          });
        })
        .catch(() => {
          // Keep initials fallback silently
        });
    },
    [fbConnected, vaultPageIds],
  );

  // Lazy batch-load uncached customer avatars for visible threads only (never inside polling loops)
  useEffect(() => {
    if (!canDirectChatAny) return;
    if (Date.now() < avatarRateLimitUntilRef.current) return;
    const candidates = filteredThreads.slice(0, 10);
    if (selectedThread && !candidates.some((t) => t.key === selectedThread.key)) {
      candidates.push(selectedThread);
    }

    const missingByPage = new Map<string, string[]>();
    for (const item of candidates) {
      const targetPage = pagesById.get(item.latest.pageId);
      const targetFbPageId = targetPage?.fbPageId || item.latest.fbPageId || '';
      const psid = (item.latest.actorId || '').trim();
      if (!targetFbPageId || !/^\d{5,32}$/.test(psid)) continue;
      if (!fbConnected && !vaultPageIds.includes(targetFbPageId)) continue;

      const cacheKey = `${targetFbPageId}:${psid}`;
      if (avatarRequestedRef.current.has(cacheKey)) continue;
      const cached = getCachedProfilePic(targetFbPageId, psid);
      if (cached.hit) continue;

      const list = missingByPage.get(targetFbPageId) ?? [];
      if (!list.includes(psid) && list.length < 10) {
        list.push(psid);
        missingByPage.set(targetFbPageId, list);
      }
    }

    if (missingByPage.size === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (Date.now() < avatarRateLimitUntilRef.current) return;
      for (const [targetFbPageId, psids] of missingByPage.entries()) {
        for (const psid of psids) {
          avatarRequestedRef.current.add(`${targetFbPageId}:${psid}`);
        }
        void fetchFacebookCustomerProfiles({
          fbPageId: targetFbPageId,
          psids,
        })
          .then((res) => {
            if (cancelled) return;
            if (res.rateLimited) {
              avatarRateLimitUntilRef.current = Date.now() + 5 * 60 * 1000;
            }
            if (Object.keys(res.profiles).length > 0) {
              setCachedProfilePics(targetFbPageId, res.profiles);
              setAvatarMap((prev) => {
                const next = { ...prev };
                for (const [id, url] of Object.entries(res.profiles)) {
                  next[`${targetFbPageId}:${id}`] = url;
                }
                return next;
              });
            }
          })
          .catch(() => {
            // Silently keep initials fallback
          });
      }
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filteredThreads, selectedThread, pagesById, fbConnected, vaultPageIds, canDirectChatAny]);

  const loadThread = useCallback(
    async (silent = false) => {
      if (!activeInteraction || !canAccessPage || !fbPageId || !activeInteraction.externalId) {
        if (!silent) {
          setThread(null);
          setThreadError(null);
          setLoadingThread(false);
        }
        return;
      }
      if (!silent) {
        setLoadingThread(true);
        setThreadError(null);
      }
      try {
        const detail = await fetchFacebookThread({
          fbPageId,
          interactionType: 'chat',
          externalId: activeInteraction.externalId,
          actorId: activeInteraction.actorId || undefined,
        });
        setThread(detail);
        setThreadError(null);
      } catch (err) {
        if (!silent) {
          setThreadError(
            err instanceof Error ? err.message : 'មិនអាចទាញសារលម្អិតពី Facebook បានទេ។',
          );
        }
      } finally {
        if (!silent) setLoadingThread(false);
      }
    },
    [activeInteraction, canAccessPage, fbPageId],
  );

  useEffect(() => {
    if (skipNextThreadAbortRef.current) {
      skipNextThreadAbortRef.current = false;
    } else if (activeBotRunRef.current) {
      abortActiveBotRun();
      setActiveBotRun(null);
    }
    setThread(null);
    setThreadError(null);
    setReplyError(null);
    setShowEmojiPicker(false);
    setShowBotDrawer(false);
    if (selectedThreadKey && activeInteraction) {
      void loadThread(false);
    }
  }, [selectedThreadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Adaptive live polling for the currently open chat thread
  useEffect(() => {
    if (
      !activeInteraction ||
      !liveSyncEnabled ||
      !canAccessPage ||
      !fbPageId ||
      !activeInteraction.externalId
    ) {
      return;
    }
    let cancelled = false;
    let timerId: number | null = null;
    let intervalMs = 30_000;

    const schedule = (delayMs: number) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => void poll(), delayMs);
    };

    const poll = async () => {
      if (cancelled) return;
      if (document.visibilityState === 'visible' && !activeBotRunRef.current) {
        try {
          const detail = await fetchFacebookThread({
            fbPageId,
            interactionType: 'chat',
            externalId: activeInteraction.externalId,
            actorId: activeInteraction.actorId || undefined,
          });
          if (!cancelled) {
            setThread(detail);
            setThreadError(null);
            intervalMs = 30_000;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/\(#(?:4|17|32|613|80001|80002|80006)\)|rate limit|request limit/i.test(msg)) {
            intervalMs = 90_000;
          }
        }
      }
      schedule(intervalMs);
    };

    schedule(intervalMs);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    selectedThreadKey,
    liveSyncEnabled,
    canAccessPage,
    fbPageId,
    activeInteraction?.externalId,
    activeInteraction?.actorId,
  ]);

  const fallbackMessages = useMemo(() => {
    if (!selectedThread) return [];
    return buildFallbackMessages(
      selectedThread.latest,
      selectedThread.items,
      selectedThread.pageName,
    );
  }, [selectedThread]);

  const optimisticReplies = selectedThreadKey
    ? optimisticRepliesMap[selectedThreadKey] ?? []
    : [];

  const displayMessages = useMemo(() => {
    const base = thread && thread.messages.length > 0 ? thread.messages : fallbackMessages;
    if (optimisticReplies.length === 0) return base;
    const existingIds = new Set(base.map((m) => m.id));
    const extras = optimisticReplies.filter(
      (r) =>
        !existingIds.has(r.id) &&
        !(
          r.text.trim().length > 0 &&
          base.some(
            (b) =>
              b.senderRole === 'responder' &&
              b.text === r.text &&
              Math.abs(Date.parse(b.createdTime) - Date.parse(r.createdTime)) < 15000,
          )
        ),
    );
    return [...base, ...extras];
  }, [thread, fallbackMessages, optimisticReplies]);

  useEffect(() => {
    if (selectedThread && displayMessages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [selectedThreadKey, displayMessages.length]);

  const resolvedRecipientId = thread?.recipientId || activeInteraction?.actorId || '';
  const externalUrl = thread?.permalinkUrl || activeInteraction?.permalinkUrl || '';
  const canReply =
    Boolean(activeInteraction) &&
    canAccessPage &&
    Boolean(fbPageId) &&
    Boolean(activeInteraction?.externalId) &&
    Boolean(resolvedRecipientId) &&
    (thread ? thread.canReply : true);

  const appendOptimisticReply = useCallback(
    (threadKey: string, msg: ThreadMessage) => {
      setOptimisticRepliesMap((prev) => ({
        ...prev,
        [threadKey]: [...(prev[threadKey] ?? []), msg],
      }));
    },
    [],
  );

  const handleSendText = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = replyText.trim();
    if (!text || sendingReply || !canReply || !activeInteraction || !selectedThreadKey) return;

    setSendingReply(true);
    setReplyError(null);
    setShowEmojiPicker(false);
    try {
      const sent = await sendFacebookReply({
        fbPageId,
        interactionType: 'chat',
        externalId: activeInteraction.externalId,
        recipientId: resolvedRecipientId,
        message: text,
      });
      const senderName = displayPageName || cleanPersonName(sent.senderName, 'Facebook Page');
      appendOptimisticReply(selectedThreadKey, {
        id: sent.id,
        senderRole: 'responder',
        senderId: fbPageId,
        senderName,
        text: sent.text,
        createdTime: sent.createdTime,
        attachments: [],
      });
      setReplyText('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
      void recordInteractionReply(activeInteraction.id, {
        text: sent.text,
        createdTime: sent.createdTime,
        responderName: senderName,
        responderId: fbPageId,
        preserveExistingRepliedAt:
          activeInteraction.latestSenderRole === 'customer'
            ? undefined
            : activeInteraction.repliedAt || undefined,
      }).catch(() => undefined);
    } catch (err) {
      setReplyError(
        err instanceof Error ? err.message : 'មិនអាចផ្ញើសារឆ្លើយតបទៅ Facebook បានទេ។',
      );
    } finally {
      setSendingReply(false);
    }
  };

  const sendAttachmentBlob = async (params: {
    type: 'image' | 'audio';
    url?: string;
    dataUrl?: string;
    name: string;
    label: string;
  }) => {
    if (!activeInteraction || !selectedThreadKey || !canReply) return;
    const sent = await sendFacebookReply({
      fbPageId,
      interactionType: 'chat',
      externalId: activeInteraction.externalId,
      recipientId: resolvedRecipientId,
      attachments: [
        {
          type: params.type,
          url: params.url,
          dataUrl: params.dataUrl,
          name: params.name,
        },
      ],
    });
    const senderName = displayPageName || cleanPersonName(sent.senderName, 'Facebook Page');
    const previewUrl = params.url || params.dataUrl || '';
    appendOptimisticReply(selectedThreadKey, {
      id: sent.id,
      senderRole: 'responder',
      senderId: fbPageId,
      senderName,
      text: '',
      createdTime: sent.createdTime,
      attachments: previewUrl
        ? [{ type: params.type, url: previewUrl, name: params.name }]
        : [],
    });
    void recordInteractionReply(activeInteraction.id, {
      text: params.label,
      createdTime: sent.createdTime,
      responderName: senderName,
      responderId: fbPageId,
      preserveExistingRepliedAt:
        activeInteraction.latestSenderRole === 'customer'
          ? undefined
          : activeInteraction.repliedAt || undefined,
    }).catch(() => undefined);
    if (sent.warnings && sent.warnings.length > 0) {
      setReplyError(sent.warnings.join(' · '));
    }
  };

  const handleImagePicked = async (file: File) => {
    if (!canReply || uploadingMedia || sendingReply) return;
    setReplyError(null);
    setUploadingMedia(true);
    setUploadProgress(0);
    try {
      if (cloudinaryReady) {
        const uploaded = await uploadMediaToCloudinary({
          file,
          filename: file.name || `photo_${Date.now()}.jpg`,
          kind: 'image',
          onProgress: setUploadProgress,
        });
        await sendAttachmentBlob({
          type: 'image',
          url: uploaded.url,
          name: file.name || 'image.jpg',
          label: '[រូបភាព]',
        });
      } else {
        const dataUrl = await compressImageToDataUrl(file);
        await sendAttachmentBlob({
          type: 'image',
          dataUrl,
          name: file.name || 'image.jpg',
          label: '[រូបភាព]',
        });
      }
    } catch (err) {
      setReplyError(
        err instanceof Error ? err.message : 'មិនអាចផ្ញើរូបភាពបានទេ។',
      );
    } finally {
      setUploadingMedia(false);
      setUploadProgress(0);
    }
  };

  const startVoiceRecording = async () => {
    if (!canReply || isRecording || sendingReply || uploadingMedia) return;
    setReplyError(null);
    setShowEmojiPicker(false);
    setShowBotDrawer(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setReplyError('កម្មវិធីរុករកនេះមិនគាំទ្រការថតសំឡេងផ្ទាល់ទេ។');
      return;
    }

    stopRecordingStream();
    cancelRecordingRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ];
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = new MediaRecorder(stream, {
        ...(supportedType ? { mimeType: supportedType } : {}),
        audioBitsPerSecond: 64000,
      });

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const shouldCancel = cancelRecordingRef.current;
        const rawMime = recorder.mimeType || supportedType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: rawMime });
        stopRecordingStream();
        if (shouldCancel || blob.size === 0) return;

        setUploadingMedia(true);
        setUploadProgress(0);
        try {
          const ext = rawMime.includes('mp4') ? 'm4a' : rawMime.includes('ogg') ? 'ogg' : 'webm';
          const fileName = `voice_${Date.now()}.${ext}`;
          if (cloudinaryReady) {
            const uploaded = await uploadMediaToCloudinary({
              file: blob,
              filename: fileName,
              kind: 'audio',
              onProgress: setUploadProgress,
            });
            await sendAttachmentBlob({
              type: 'audio',
              url: uploaded.url,
              name: fileName.replace(/\.(webm|ogg)$/i, '.mp3'),
              label: '[សំឡេង Voice]',
            });
          } else {
            const dataUrl = await readAudioFileToDataUrl(blob, rawMime);
            await sendAttachmentBlob({
              type: 'audio',
              dataUrl,
              name: fileName,
              label: '[សំឡេង Voice]',
            });
          }
        } catch (err) {
          setReplyError(
            err instanceof Error ? err.message : 'មិនអាចផ្ញើសារសំឡេងបានទេ។',
          );
        } finally {
          setUploadingMedia(false);
          setUploadProgress(0);
        }
      };

      const maxSec = cloudinaryReady ? 180 : 45;
      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (next >= maxSec && recorderRef.current?.state === 'recording') {
            recorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      stopRecordingStream();
      setReplyError('សូមអនុញ្ញាតឱ្យប្រើមីក្រូហ្វូន (Microphone permission) ជាមុនសិន។');
    }
  };

  const handleFinishVoiceRecording = (cancel: boolean) => {
    cancelRecordingRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    } else {
      stopRecordingStream();
    }
  };

  const waitWithCountdown = (
    seconds: number,
    onTick: (remaining: number) => void,
    typingParams?: { fbPageId: string; recipientId: string },
  ): Promise<boolean> => {
    return new Promise((resolve) => {
      const initialSec = Math.max(0, Math.round(seconds));
      if (initialSec === 0 || botRunCancelRef.current) {
        resolve(!botRunCancelRef.current);
        return;
      }
      const deadlineMs = Date.now() + initialSec * 1000;
      let lastDisplayed = initialSec;
      let lastTypingPingMs = Date.now();
      onTick(initialSec);
      if (typingParams) {
        void sendMessengerTypingAction({ ...typingParams, action: 'typing_on' });
      }
      const finish = () => {
        if (botDelayTimerRef.current !== null) {
          window.clearInterval(botDelayTimerRef.current);
          botDelayTimerRef.current = null;
        }
        botSkipDelayRef.current = null;
        resolve(!botRunCancelRef.current);
      };
      botSkipDelayRef.current = finish;
      botDelayTimerRef.current = window.setInterval(() => {
        if (botRunCancelRef.current) {
          finish();
          return;
        }
        const now = Date.now();
        const remaining = Math.max(0, Math.ceil((deadlineMs - now) / 1000));
        if (remaining <= 0) {
          finish();
          return;
        }
        if (typingParams && now - lastTypingPingMs >= 15000) {
          lastTypingPingMs = now;
          void sendMessengerTypingAction({ ...typingParams, action: 'typing_on' });
        }
        if (remaining !== lastDisplayed) {
          lastDisplayed = remaining;
          onTick(remaining);
        }
      }, 500);
    });
  };

  const handleSendBot = useCallback(
    async (
      bot: ChatBot,
      startStepIndex = 0,
      resumeTarget?: PendingBotRun,
    ) => {
      const targetFbPageId = resumeTarget?.fbPageId || fbPageId;
      const targetPageId = resumeTarget?.pageId || activeInteraction?.pageId || '';
      const targetPageName = resumeTarget?.pageName || displayPageName;
      const targetInteractionId = resumeTarget?.interactionId || activeInteraction?.id || '';
      const targetExternalId = resumeTarget?.externalId || activeInteraction?.externalId || '';
      const targetRecipientId = resumeTarget?.recipientId || resolvedRecipientId;
      const targetActorId = resumeTarget?.actorId || activeInteraction?.actorId || '';
      const targetCustomerName =
        resumeTarget?.customerName || selectedThread?.customerName || 'អតិថិជន';
      const targetThreadKey = resumeTarget
        ? `${resumeTarget.pageId}::${resumeTarget.actorId || resumeTarget.interactionId}`
        : selectedThreadKey;
      const targetCanReply = resumeTarget
        ? fbConnected || (Boolean(targetFbPageId) && vaultPageIds.includes(targetFbPageId))
        : canReply;

      if (
        sendingReply ||
        activeBotRun ||
        !targetCanReply ||
        !targetFbPageId ||
        !targetExternalId ||
        !targetInteractionId
      ) {
        return;
      }
      const steps = getBotSteps(bot);
      if (steps.length === 0) {
        setReplyError(`Bot «${bot.title}» មិនទាន់មានខ្លឹមសារទេ។`);
        return;
      }

      const safeStart = Math.max(0, Math.min(startStepIndex, steps.length));
      if (safeStart >= steps.length) {
        clearPendingBotRun(bot.id, targetInteractionId);
        setPendingBotRun(null);
        setAutoResumeSec(null);
        return;
      }

      // Select the target conversation smoothly when resuming from reload
      if (resumeTarget && targetThreadKey && selectedThreadKey !== targetThreadKey) {
        const existsInThreads = allChatThreads.some((t) => t.key === targetThreadKey);
        if (existsInThreads) {
          skipNextThreadAbortRef.current = true;
          setSelectedThreadKey(targetThreadKey);
        }
      }

      setPendingBotRun(null);
      setAutoResumeSec(null);
      botRunCancelRef.current = false;
      botExplicitCancelRef.current = false;
      setSendingReply(true);
      setReplyError(null);
      setShowBotDrawer(false);
      setShowEmojiPicker(false);

      let sentCount = safeStart;
      let completedAll = false;
      let failedWithError = false;
      const typingParams =
        targetFbPageId && targetRecipientId
          ? { fbPageId: targetFbPageId, recipientId: targetRecipientId }
          : undefined;
      let typingSent = false;

      const baseCheckpoint = {
        botId: bot.id,
        botTitle: bot.title,
        pageId: targetPageId,
        fbPageId: targetFbPageId,
        pageName: targetPageName,
        interactionId: targetInteractionId,
        externalId: targetExternalId,
        recipientId: targetRecipientId,
        actorId: targetActorId,
        customerName: targetCustomerName,
        totalSteps: steps.length,
      };

      try {
        for (let i = safeStart; i < steps.length; i += 1) {
          if (botRunCancelRef.current) break;
          const step = steps[i];
          const delaySec = Math.max(0, Math.round(step.delaySeconds || 0));
          const label = stepTypeLabel(step.type);

          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: i,
            inFlight: false,
          });

          setActiveBotRun({
            botId: bot.id,
            botTitle: bot.title,
            stepIndex: i,
            totalSteps: steps.length,
            stepLabel: label,
            remainingSec: delaySec,
            sending: false,
            sentCount,
          });

          if (delaySec > 0) {
            if (typingParams) typingSent = true;
            const ok = await waitWithCountdown(
              delaySec,
              (rem) => {
                if (!botRunCancelRef.current) {
                  setActiveBotRun((cur) => (cur ? { ...cur, remainingSec: rem } : cur));
                }
              },
              typingParams,
            );
            if (!ok || botRunCancelRef.current) break;
          }
          if (botRunCancelRef.current) break;

          // Mark step as in-flight right before network request so a crash mid-send never auto-duplicates
          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: i,
            inFlight: true,
          });

          setActiveBotRun({
            botId: bot.id,
            botTitle: bot.title,
            stepIndex: i,
            totalSteps: steps.length,
            stepLabel: label,
            remainingSec: 0,
            sending: true,
            sentCount,
          });

          const payload = stepToReplyPayload(step);
          const sent = await sendFacebookReply({
            fbPageId: targetFbPageId,
            interactionType: 'chat',
            externalId: targetExternalId,
            recipientId: targetRecipientId,
            message: payload.message,
            attachments: payload.attachments,
          });
          typingSent = false;

          const atts: ThreadAttachment[] = (sent.sentParts || [])
            .filter((p) => p.type !== 'text' && p.url)
            .map((p) => ({
              type: p.type === 'image' ? 'image' : p.type === 'audio' ? 'audio' : 'video',
              url: p.url || '',
              name: p.name,
            }));
          const senderName = targetPageName || cleanPersonName(sent.senderName, 'Facebook Page');
          if (targetThreadKey) {
            appendOptimisticReply(targetThreadKey, {
              id: sent.id,
              senderRole: 'responder',
              senderId: targetFbPageId,
              senderName,
              text: sent.text,
              createdTime: sent.createdTime,
              attachments: atts,
            });
          }

          sentCount = i + 1;
          // Immediately persist advancement past this sent step
          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: sentCount,
            inFlight: false,
          });

          if (sentCount === 1) {
            const existingInteraction =
              activeInteraction?.id === targetInteractionId
                ? activeInteraction
                : interactions.find((it) => it.id === targetInteractionId);
            void recordInteractionReply(targetInteractionId, {
              text: sent.text || `[${label}]`,
              createdTime: sent.createdTime,
              responderName: senderName,
              responderId: targetFbPageId,
              preserveExistingRepliedAt:
                existingInteraction?.latestSenderRole === 'customer'
                  ? undefined
                  : existingInteraction?.repliedAt || undefined,
            }).catch(() => undefined);
          }
        }
        if (!botRunCancelRef.current && sentCount >= steps.length) {
          completedAll = true;
        }
      } catch (err) {
        failedWithError = true;
        setReplyError(
          err instanceof Error ? err.message : `មិនអាចផ្ញើ Bot «${bot.title}» បានទេ។`,
        );
      } finally {
        if (typingSent && typingParams) {
          void sendMessengerTypingAction({ ...typingParams, action: 'typing_off' });
        }
        if (botDelayTimerRef.current !== null) {
          window.clearInterval(botDelayTimerRef.current);
          botDelayTimerRef.current = null;
        }
        botSkipDelayRef.current = null;
        if (completedAll || botExplicitCancelRef.current || (failedWithError && !botUnmountingRef.current)) {
          clearPendingBotRun(bot.id, targetInteractionId);
        }
        setActiveBotRun(null);
        setSendingReply(false);
      }
    },
    [
      activeBotRun,
      activeInteraction,
      allChatThreads,
      appendOptimisticReply,
      canReply,
      displayPageName,
      fbConnected,
      fbPageId,
      interactions,
      resolvedRecipientId,
      selectedThread?.customerName,
      selectedThreadKey,
      sendingReply,
      vaultPageIds,
    ],
  );

  // Safely auto-resume interrupted runs ONLY when reload occurred during wait timer (!inFlight)
  const pendingBotMatch = useMemo(
    () => (pendingBotRun ? chatBots.find((b) => b.id === pendingBotRun.botId) ?? null : null),
    [pendingBotRun, chatBots],
  );
  const canResumePendingPage = Boolean(
    pendingBotRun &&
      (fbConnected ||
        (Boolean(pendingBotRun.fbPageId) && vaultPageIds.includes(pendingBotRun.fbPageId))),
  );

  useEffect(() => {
    if (
      !pendingBotRun ||
      pendingBotRun.inFlight ||
      autoResumeTriggeredRef.current ||
      !pendingBotMatch ||
      !canResumePendingPage ||
      activeBotRun ||
      sendingReply
    ) {
      setAutoResumeSec(null);
      return;
    }

    let remaining = 3;
    setAutoResumeSec(remaining);
    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(timer);
        setAutoResumeSec(null);
        autoResumeTriggeredRef.current = true;
        void handleSendBot(pendingBotMatch, pendingBotRun.nextStepIndex, pendingBotRun);
      } else {
        setAutoResumeSec(remaining);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [
    pendingBotRun,
    pendingBotMatch,
    canResumePendingPage,
    activeBotRun,
    sendingReply,
    handleSendBot,
  ]);

  const availableBots = useMemo(
    () =>
      activeInteraction
        ? chatBots.filter((b) => b.isActive && botAppliesToPage(b, activeInteraction.pageId))
        : [],
    [chatBots, activeInteraction],
  );

  const hasLinkedFbPages = pages.some((p) => p.isActive && Boolean(p.fbPageId));
  const isThreadOpen = Boolean(selectedThread && activeInteraction);

  useEffect(() => {
    onMobileThreadOpenChange?.(isThreadOpen);
    return () => {
      onMobileThreadOpenChange?.(false);
    };
  }, [isThreadOpen, onMobileThreadOpenChange]);

  return (
    <div
      className={`flex flex-col bg-white lg:rounded-2xl lg:border lg:border-slate-200 overflow-hidden w-full lg:shadow-xs lg:h-[calc(100dvh-6.25rem)] ${
        isThreadOpen
          ? 'h-[100dvh]'
          : 'h-[calc(100dvh-4rem-env(safe-area-inset-top))]'
      }`}
    >
      {/* Reload-Resumable Chat Bot Banner */}
      {pendingBotRun && !activeBotRun && (
        <div className="px-3 sm:px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-amber-950">
            <Bot className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="leading-snug">
              <strong className="font-semibold">
                Bot «{pendingBotRun.botTitle}»
              </strong>{' '}
              ទៅ <strong className="font-semibold">{pendingBotRun.customerName}</strong> មិនទាន់ផ្ញើអស់ទេ ({pendingBotRun.nextStepIndex}/{pendingBotRun.totalSteps} ជំហាន)
              {pendingBotRun.inFlight
                ? ' — ត្រូវបានរំខានពេលកំពុងផ្ញើជំហានទី ' + (pendingBotRun.nextStepIndex + 1)
                : autoResumeSec !== null
                  ? ` — នឹងបន្តដោយស្វ័យប្រវត្តិក្នុង ${autoResumeSec}s`
                  : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {pendingBotMatch && canResumePendingPage && (
              <button
                type="button"
                onClick={() => {
                  autoResumeTriggeredRef.current = true;
                  setAutoResumeSec(null);
                  void handleSendBot(pendingBotMatch, pendingBotRun.nextStepIndex, pendingBotRun);
                }}
                className="px-2.5 py-1 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] cursor-pointer"
              >
                បន្តជំហាន {pendingBotRun.nextStepIndex + 1}
              </button>
            )}
            {pendingBotRun.inFlight &&
              pendingBotMatch &&
              canResumePendingPage &&
              pendingBotRun.nextStepIndex + 1 < pendingBotRun.totalSteps && (
                <button
                  type="button"
                  onClick={() => {
                    autoResumeTriggeredRef.current = true;
                    setAutoResumeSec(null);
                    void handleSendBot(
                      pendingBotMatch,
                      pendingBotRun.nextStepIndex + 1,
                      pendingBotRun,
                    );
                  }}
                  className="px-2.5 py-1 rounded-full bg-white border border-amber-300 text-amber-800 font-medium text-[11px] hover:bg-amber-100 cursor-pointer"
                >
                  រំលងទៅ {pendingBotRun.nextStepIndex + 2}
                </button>
              )}
            <button
              type="button"
              onClick={() => {
                autoResumeTriggeredRef.current = true;
                setAutoResumeSec(null);
                clearPendingBotRun(pendingBotRun.botId, pendingBotRun.interactionId);
                setPendingBotRun(null);
              }}
              className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-600 font-medium text-[11px] hover:bg-slate-50 cursor-pointer"
            >
              បោះបង់
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden w-full">
      {/* LEFT PANE: Messenger-style Inbox List (Chat ONLY) */}
      <aside
        className={`${
          selectedThread ? 'hidden lg:flex' : 'flex'
        } w-full lg:w-[340px] xl:w-[380px] shrink-0 flex-col border-r border-slate-200 bg-white min-h-0`}
      >
        {/* Inbox Header */}
        <div className="px-4 pt-3.5 pb-2.5 border-b border-slate-100 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Chat3D className="w-7 h-7 shrink-0" />
              <div className="min-w-0">
                <h2 className="text-lg font-bold text-slate-900 leading-tight truncate">
                  Live Chat
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {counts.unreplied > 0
                    ? `${counts.unreplied} មិនទាន់តប · ${counts.all} សន្ទនា`
                    : `${counts.all} សន្ទនា Chat`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {fbConnected && hasLinkedFbPages && (
                <button
                  type="button"
                  onClick={() => void onSyncNow(syncDays)}
                  disabled={syncing}
                  className="w-10 h-10 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700 disabled:opacity-60 transition-colors cursor-pointer"
                  title="ទាញ Chat ថ្មីពី Facebook"
                  aria-label="ទាញ Chat ថ្មីពី Facebook"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          {/* Search bar (Messenger pill style) */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ស្វែងរកឈ្មោះអតិថិជន ឬសារ..."
              className="w-full h-10 pl-10 pr-4 text-sm bg-slate-100 border-0 rounded-full text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0084FF]/30"
            />
          </div>

          {/* Page filter + Date range (strict click-to-expand, zero clipping on mobile) */}
          <div className="flex flex-col gap-2">
            {pages.length > 1 && (
              <select
                aria-label="ជ្រើសរើស Page"
                value={selectedPageId}
                onChange={(e) => setSelectedPageId(e.target.value)}
                className="w-full h-9 px-3 text-xs font-medium bg-slate-100 border-0 rounded-full text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#0084FF]/30"
              >
                <option value="all">គ្រប់ Page ({pages.length})</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            <div className="grid grid-cols-5 gap-1">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectDateRange(opt.key)}
                  className={`h-8 px-1 text-[11px] sm:text-xs font-medium rounded-full whitespace-nowrap transition-colors cursor-pointer flex items-center justify-center ${
                    dateRange === opt.key
                      ? 'bg-[#0084FF] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Status Filter Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'all', label: `ទាំងអស់ (${counts.all})` },
                { id: 'unreplied', label: `មិនទាន់តប (${counts.unreplied})` },
                { id: 'replied', label: `បានតប (${counts.replied})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-8 text-xs font-medium rounded-lg transition-colors truncate cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Thread List */}
        <div className="flex-1 overflow-y-auto overscroll-contain min-h-0 pb-[env(safe-area-inset-bottom)]">
          {loading ? (
            <div className="p-4 space-y-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3 animate-pulse">
                  <div className="w-12 h-12 rounded-full bg-slate-100 shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-slate-100 rounded w-1/2" />
                    <div className="h-3 bg-slate-100 rounded w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredThreads.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <Chat3D className="w-12 h-12 mx-auto opacity-80" />
              <div className="text-sm font-semibold text-slate-800">
                មិនទាន់មានសារ Chat ទេ
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">
                {canDirectChatAny
                  ? 'ទំព័រនេះបង្ហាញតែសារ Messenger Chat ប៉ុណ្ណោះ។ សាកល្បងចុចជ្រើសរើស ៧ ថ្ងៃ ឬរង់ចាំសារថ្មីចូលតាម Real-Time។'
                  : 'សូមភ្ជាប់គណនី Facebook ក្នុងទំព័រ «ការកំណត់» ម្ដង ដើម្បីទទួល និងចុច Chat Bot ផ្ញើទៅអតិថិជនផ្ទាល់។'}
              </p>
              {!canDirectChatAny && (
                <button
                  type="button"
                  onClick={onNavigatePages}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0084FF] hover:bg-[#0073E6] rounded-full cursor-pointer"
                >
                  <Link3D className="w-4 h-4" />
                  <span>ទៅភ្ជាប់ Facebook</span>
                </button>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100/70">
              {filteredThreads.map((item) => {
                const isSelected = item.key === selectedThreadKey;
                const unread = !item.isReplied;
                const itemPage = pagesById.get(item.latest.pageId);
                const itemFbPageId = itemPage?.fbPageId || item.latest.fbPageId || '';
                const itemPsid = (item.latest.actorId || '').trim();
                const itemAvatarUrl =
                  itemFbPageId && itemPsid ? avatarMap[`${itemFbPageId}:${itemPsid}`] ?? null : null;
                return (
                  <li key={item.key}>
                    <button
                      type="button"
                      onClick={() => setSelectedThreadKey(item.key)}
                      className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors cursor-pointer min-h-[72px] ${
                        isSelected
                          ? 'bg-blue-50/90'
                          : 'hover:bg-slate-50 active:bg-slate-100'
                      }`}
                    >
                      <div className="relative shrink-0">
                        <CustomerAvatar
                          name={item.customerName}
                          src={itemAvatarUrl}
                          sizeClass="w-12 h-12"
                          textClass="text-sm"
                          onError={() => handleAvatarError(itemFbPageId, itemPsid)}
                        />
                        {unread && (
                          <span
                            className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#0084FF] ring-2 ring-white"
                            aria-label="មិនទាន់ឆ្លើយតប"
                          />
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[15px] truncate ${
                              unread
                                ? 'font-bold text-slate-900'
                                : 'font-semibold text-slate-800'
                            }`}
                          >
                            {item.customerName}
                          </span>
                          <span
                            className={`text-[11px] shrink-0 font-mono tabular-nums ${
                              unread ? 'text-[#0084FF] font-semibold' : 'text-slate-400'
                            }`}
                          >
                            {formatShortTime(item.sortTime, item.latest.date)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 mt-0.5">
                          <p
                            className={`text-[13px] truncate ${
                              unread ? 'font-medium text-slate-800' : 'text-slate-500'
                            }`}
                          >
                            {item.snippet}
                          </p>
                          <ChevronRight className="w-4 h-4 text-slate-300 lg:hidden shrink-0" />
                        </div>

                        <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 truncate">
                          <span className="truncate">{item.pageName}</span>
                          {unread && item.waitLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-500 font-medium shrink-0">
                                រង់ចាំ {item.waitLabel}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* RIGHT PANE: Full Messenger Chat View */}
      <section
        className={`${
          selectedThread ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col min-w-0 min-h-0 bg-white relative`}
      >
        {!selectedThread || !activeInteraction ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Chat3D className="w-16 h-16 mb-3 opacity-85" />
            <h3 className="text-base font-semibold text-slate-800">
              ជ្រើសរើសការសន្ទនា Chat ដើម្បីចាប់ផ្ដើម
            </h3>
            <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
              អ្នកអាចអានសារ ឆ្លើយតបអតិថិជន ផ្ញើរូបភាព ថតសំឡេង Voice និងប្រើ Chat Bot ជំនួយបានភ្លាមៗនៅទីនេះ។
            </p>
          </div>
        ) : (
          <>
            {/* Messenger Chat Top Bar (safe-area-aware when full-screen on mobile) */}
            <div className="min-h-[60px] pt-[env(safe-area-inset-top)] lg:pt-0 lg:h-[60px] px-2 sm:px-4 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    abortActiveBotRun();
                    handleFinishVoiceRecording(true);
                    setSelectedThreadKey(null);
                  }}
                  className="lg:hidden w-11 h-11 rounded-full hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-[#0084FF] shrink-0 cursor-pointer"
                  aria-label="ត្រឡប់ទៅបញ្ជី Chat"
                >
                  <ArrowLeft className="w-6 h-6" />
                </button>

                <div className="relative shrink-0">
                  <CustomerAvatar
                    name={selectedThread.customerName}
                    src={
                      fbPageId && activeInteraction.actorId
                        ? avatarMap[`${fbPageId}:${activeInteraction.actorId.trim()}`] ?? null
                        : null
                    }
                    sizeClass="w-10 h-10"
                    textClass="text-xs"
                    onError={() =>
                      handleAvatarError(fbPageId, (activeInteraction.actorId || '').trim())
                    }
                  />
                  {!selectedThread.isReplied && (
                    <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="text-[15px] font-bold text-slate-900 truncate leading-tight">
                    {selectedThread.customerName}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate flex items-center gap-1.5">
                    <span className="truncate">{selectedThread.pageName}</span>
                    {selectedThread.isReplied ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-600 font-medium inline-flex items-center gap-0.5 shrink-0">
                          <CheckCheck className="w-3 h-3" />
                          បានតប
                        </span>
                      </>
                    ) : selectedThread.waitLabel ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-500 font-medium shrink-0">
                          រង់ចាំ {selectedThread.waitLabel}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {canAccessPage && fbPageId && activeInteraction.externalId && (
                  <button
                    type="button"
                    onClick={() => void loadThread(false)}
                    disabled={loadingThread}
                    className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-[#0084FF] disabled:opacity-50 cursor-pointer"
                    title="ធ្វើបច្ចុប្បន្នភាពសារ"
                    aria-label="ធ្វើបច្ចុប្បន្នភាពសារ"
                  >
                    <RefreshCw className={`w-4.5 h-4.5 ${loadingThread ? 'animate-spin' : ''}`} />
                  </button>
                )}
                {externalUrl && (
                  <a
                    href={externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-[#0084FF]"
                    title="បើកមើលលើ Facebook"
                    aria-label="បើកមើលលើ Facebook"
                  >
                    <ExternalLink className="w-4.5 h-4.5" />
                  </a>
                )}
              </div>
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-4 space-y-1.5 min-h-0 bg-white">
              {!canAccessPage && (
                <div className="mb-3 rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800">
                  Page នេះមិនទាន់មាន Page Access Token រក្សាទុកក្នុងគណនី Gmail នេះទេ — កំពុងបង្ហាញសារដែលបានរក្សាទុក។ សូមភ្ជាប់ Facebook Page ម្ដងក្នុង «ការកំណត់» ដើម្បីចុច Chat Bot និងឆ្លើយតបផ្ទាល់។
                </div>
              )}

              {threadError && (
                <div className="mb-3 rounded-2xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-700">
                  {threadError}
                </div>
              )}

              {loadingThread && displayMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  កំពុងទាញសារ...
                </div>
              ) : (
                displayMessages.map((msg, idx) => {
                  const isOutgoing = msg.senderRole === 'responder';
                  const prev = displayMessages[idx - 1];
                  const next = displayMessages[idx + 1];
                  const samePrev = prev && prev.senderRole === msg.senderRole;
                  const sameNext = next && next.senderRole === msg.senderRole;
                  const showTimestamp =
                    !prev ||
                    Math.abs(Date.parse(msg.createdTime) - Date.parse(prev.createdTime)) >
                      15 * 60 * 1000;
                  const isMediaOnly = !msg.text.trim() && msg.attachments.length > 0;
                  const bubbleRadius = isOutgoing
                    ? `${samePrev ? 'rounded-tr-md' : 'rounded-tr-2xl'} ${
                        sameNext ? 'rounded-br-md' : 'rounded-br-2xl'
                      } rounded-l-2xl`
                    : `${samePrev ? 'rounded-tl-md' : 'rounded-tl-2xl'} ${
                        sameNext ? 'rounded-bl-md' : 'rounded-bl-2xl'
                      } rounded-r-2xl`;

                  return (
                    <div key={msg.id} className="space-y-1">
                      {showTimestamp && msg.createdTime && (
                        <div className="py-2 text-center text-[11px] font-medium text-slate-400">
                          {formatExactDateTime(msg.createdTime, activeInteraction.date)}
                        </div>
                      )}
                      <div
                        className={`flex items-end gap-2 ${
                          isOutgoing ? 'justify-end' : 'justify-start'
                        } ${samePrev ? 'mt-0.5' : 'mt-2'}`}
                      >
                        {!isOutgoing && (
                          <div className="w-7 h-7 shrink-0">
                            {!sameNext && (
                              <CustomerAvatar
                                name={selectedThread.customerName}
                                src={
                                  fbPageId && activeInteraction.actorId
                                    ? avatarMap[`${fbPageId}:${activeInteraction.actorId.trim()}`] ??
                                      null
                                    : null
                                }
                                sizeClass="w-7 h-7"
                                textClass="text-[10px]"
                                onError={() =>
                                  handleAvatarError(
                                    fbPageId,
                                    (activeInteraction.actorId || '').trim(),
                                  )
                                }
                              />
                            )}
                          </div>
                        )}

                        <div
                          className={`max-w-[78%] sm:max-w-[68%] flex flex-col gap-1 ${
                            isOutgoing ? 'items-end' : 'items-start'
                          }`}
                        >
                          {msg.text.trim() && (
                            <div
                              className={`px-3.5 py-2 text-[14px] leading-relaxed whitespace-pre-wrap break-words ${bubbleRadius} ${
                                isOutgoing
                                  ? 'bg-[#0084FF] text-white'
                                  : 'bg-[#F0F2F5] text-slate-900'
                              }`}
                            >
                              {msg.text}
                            </div>
                          )}
                          {msg.attachments.map((att, aIdx) => (
                            <div key={`${msg.id}_att_${aIdx}`} className={isMediaOnly ? '' : 'mt-0.5'}>
                              <ChatBubbleAttachment
                                msgId={msg.id}
                                att={att}
                                interaction={activeInteraction}
                                isOutgoing={isOutgoing}
                                onPreviewMedia={onPreviewMedia}
                                resolveFreshAudioUrl={
                                  canAccessPage && fbPageId && activeInteraction.externalId
                                    ? async () => {
                                        const fresh = await fetchFacebookThread({
                                          fbPageId,
                                          interactionType: 'chat',
                                          externalId: activeInteraction.externalId,
                                          actorId: activeInteraction.actorId || undefined,
                                        });
                                        const match = fresh.messages.find((m) => m.id === msg.id);
                                        return match?.attachments[aIdx]?.url || att.url;
                                      }
                                    : undefined
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Active Bot Sequence Progress Strip */}
            {activeBotRun && (
              <div className="px-3 sm:px-4 py-2 bg-indigo-50 border-t border-indigo-200 flex items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0 text-indigo-900">
                  <Bot className="w-4 h-4 text-indigo-600 shrink-0 animate-pulse" />
                  <span className="font-semibold truncate">
                    {activeBotRun.botTitle} ({activeBotRun.stepIndex + 1}/{activeBotRun.totalSteps})
                  </span>
                  <span className="text-indigo-600 shrink-0 font-mono">
                    {activeBotRun.sending
                      ? 'កំពុងផ្ញើ...'
                      : activeBotRun.remainingSec > 0
                        ? `រង់ចាំ ${activeBotRun.remainingSec}s`
                        : activeBotRun.stepLabel}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeBotRun.remainingSec > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (botDelayTimerRef.current !== null) {
                          window.clearInterval(botDelayTimerRef.current);
                          botDelayTimerRef.current = null;
                        }
                        if (botSkipDelayRef.current) {
                          const r = botSkipDelayRef.current;
                          botSkipDelayRef.current = null;
                          r();
                        }
                      }}
                      className="px-2.5 py-1 rounded-full bg-indigo-600 text-white font-medium text-[11px] cursor-pointer"
                    >
                      ផ្ញើភ្លាម
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={abortActiveBotRun}
                    className="px-2.5 py-1 rounded-full bg-white border border-indigo-200 text-red-600 font-medium text-[11px] cursor-pointer"
                  >
                    បញ្ឈប់
                  </button>
                </div>
              </div>
            )}

            {/* Inline Upload Progress */}
            {uploadingMedia && (
              <div className="px-4 py-1.5 bg-blue-50 border-t border-blue-100 text-xs text-blue-700 flex items-center justify-between shrink-0">
                <span>កំពុងផ្ញើឯកសារ / Voice...</span>
                <span className="font-mono font-semibold">
                  {uploadProgress > 0 ? `${uploadProgress}%` : '...'}
                </span>
              </div>
            )}

            {/* Inline Reply Error */}
            {replyError && (
              <div className="px-3 sm:px-4 py-2 bg-red-50 border-t border-red-200 flex items-center justify-between gap-2 text-xs text-red-700 shrink-0">
                <span className="truncate">{replyError}</span>
                <button
                  type="button"
                  onClick={() => setReplyError(null)}
                  className="p-1 text-red-500 hover:text-red-800 shrink-0 cursor-pointer"
                  aria-label="បិទសារ Error"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Chat Bot Quick-Send Drawer (slides cleanly above composer) */}
            {showBotDrawer && (
              <div className="border-t border-slate-200 bg-slate-50 px-3 sm:px-4 py-3 max-h-[240px] overflow-y-auto shrink-0">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <Bot3D className="w-4 h-4" />
                    <span>Chat Bot ជំនួយ ({availableBots.length})</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onNavigateChatBots}
                      className="text-[11px] font-medium text-[#0084FF] hover:underline cursor-pointer"
                    >
                      គ្រប់គ្រង Bot
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBotDrawer(false)}
                      className="p-1 rounded-full hover:bg-slate-200 text-slate-500 cursor-pointer"
                      aria-label="បិទផ្ទាំង Bot"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {availableBots.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500">
                    មិនទាន់មាន Chat Bot សកម្មសម្រាប់ Page នេះទេ។
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {availableBots.map((bot) => {
                      const steps = getBotSteps(bot);
                      const delaySec = getTotalSequenceDelaySeconds(steps);
                      return (
                        <button
                          key={bot.id}
                          type="button"
                          disabled={!canReply || sendingReply || Boolean(activeBotRun)}
                          onClick={() => void handleSendBot(bot)}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 hover:border-[#0084FF] active:scale-[0.99] disabled:opacity-50 text-left flex items-center gap-2.5 transition-all cursor-pointer"
                        >
                          <span className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-lg shrink-0">
                            {bot.emoji || '🤖'}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {bot.title}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                              <span>{steps.length} ជំហាន</span>
                              {delaySec > 0 && (
                                <>
                                  <span>·</span>
                                  <span>{formatDelayKhmer(delaySec)}</span>
                                </>
                              )}
                              {steps.some((s) => s.type === 'audio') && (
                                <Mic className="w-3 h-3 text-purple-600 shrink-0" />
                              )}
                              {steps.some((s) => s.type === 'image') && (
                                <Image3D className="w-3 h-3 shrink-0" />
                              )}
                              {steps.some((s) => s.type === 'video') && (
                                <Video3D className="w-3 h-3 shrink-0" />
                              )}
                            </div>
                          </div>
                          <Send className="w-4 h-4 text-[#0084FF] shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Quick Emoji Picker */}
            {showEmojiPicker && (
              <div className="border-t border-slate-200 bg-white px-3 py-2 flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto shrink-0">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      setReplyText((prev) => `${prev}${emoji}`);
                      textareaRef.current?.focus();
                    }}
                    className="w-9 h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-xl cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Messenger-style Sticky Bottom Composer Bar */}
            <div className="border-t border-slate-200 bg-white px-2 sm:px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shrink-0">
              <input
                ref={imageInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void handleImagePicked(file);
                }}
              />

              {isRecording ? (
                /* Active Voice Recording Bar (Messenger Style) */
                <div className="flex items-center gap-2 h-11 px-1">
                  <button
                    type="button"
                    onClick={() => handleFinishVoiceRecording(true)}
                    className="w-10 h-10 rounded-full bg-slate-100 hover:bg-red-50 text-red-600 flex items-center justify-center shrink-0 cursor-pointer"
                    aria-label="បោះបង់ការថតសំឡេង"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>

                  <div className="flex-1 h-10 rounded-full bg-[#0084FF] text-white px-3.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full bg-red-400 animate-ping shrink-0" />
                      <span className="text-xs font-medium truncate">កំពុងថតសំឡេង...</span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                      {[10, 18, 12, 22, 14, 20, 11].map((h, i) => (
                        <span
                          key={i}
                          className="w-0.5 bg-white/85 rounded-full animate-pulse"
                          style={{ height: `${h}px`, animationDelay: `${i * 80}ms` }}
                        />
                      ))}
                    </div>
                    <span className="font-mono tabular-nums text-xs font-semibold shrink-0">
                      {formatRecSeconds(recordSeconds)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleFinishVoiceRecording(false)}
                    className="w-10 h-10 rounded-full bg-[#0084FF] hover:bg-[#0073E6] text-white flex items-center justify-center shrink-0 shadow-xs cursor-pointer"
                    aria-label="បញ្ឈប់ និងផ្ញើសំឡេង Voice"
                  >
                    <Square className="w-4 h-4 fill-current" />
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSendText(e)} className="flex items-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowEmojiPicker(false);
                      setShowBotDrawer((v) => !v);
                    }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      showBotDrawer
                        ? 'bg-indigo-100 text-indigo-700'
                        : 'text-[#0084FF] hover:bg-slate-100'
                    }`}
                    title="Chat Bot ជំនួយ"
                    aria-label="បើក Chat Bot ជំនួយ"
                  >
                    <Bot className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    disabled={!canReply || uploadingMedia || sendingReply}
                    onClick={() => imageInputRef.current?.click()}
                    className="w-10 h-10 rounded-full text-[#0084FF] hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                    title="ផ្ញើរូបភាព"
                    aria-label="ផ្ញើរូបភាព"
                  >
                    <ImageIcon className="w-5 h-5" />
                  </button>

                  <div className="flex-1 flex items-end bg-[#F0F2F5] rounded-[22px] pl-3.5 pr-1 py-1 min-w-0">
                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={replyText}
                      disabled={!canReply || sendingReply}
                      onChange={(e) => {
                        setReplyText(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(e.target.scrollHeight, 108)}px`;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && typeof window !== 'undefined' && window.innerWidth >= 1024) {
                          e.preventDefault();
                          void handleSendText();
                        }
                      }}
                      placeholder={
                        canReply
                          ? 'សរសេរសារ...'
                          : canAccessPage
                            ? 'មិនអាចឆ្លើយតបបានទេ'
                            : 'ភ្ជាប់ Page ម្ដងជាមុន'
                      }
                      className="flex-1 bg-transparent border-0 text-[15px] leading-6 text-slate-900 placeholder:text-slate-500 resize-none focus:outline-none py-1 max-h-[108px] disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowBotDrawer(false);
                        setShowEmojiPicker((v) => !v);
                      }}
                      className="w-8 h-8 rounded-full text-[#0084FF] hover:bg-slate-200/70 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Emoji"
                    >
                      <Smile className="w-5 h-5" />
                    </button>
                  </div>

                  {replyText.trim().length > 0 ? (
                    <button
                      type="submit"
                      disabled={!canReply || sendingReply}
                      className="w-10 h-10 rounded-full bg-[#0084FF] hover:bg-[#0073E6] active:scale-95 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-xs transition-all cursor-pointer"
                      aria-label="ផ្ញើសារ"
                    >
                      <Send className="w-4.5 h-4.5 translate-x-[1px]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canReply || uploadingMedia || sendingReply}
                      onClick={() => void startVoiceRecording()}
                      className="w-10 h-10 rounded-full bg-[#0084FF] hover:bg-[#0073E6] active:scale-95 disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-xs transition-all cursor-pointer"
                      title="ថតសំឡេង Voice"
                      aria-label="ថតសំឡេង Voice"
                    >
                      <Mic className="w-5 h-5" />
                    </button>
                  )}
                </form>
              )}
            </div>
          </>
        )}
      </section>
      </div>
    </div>
  );
}
