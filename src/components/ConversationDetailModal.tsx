import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert3D,
  Bot3D,
  Chat3D,
  Check3D,
  Clock3D,
  Close3D,
  ExternalLink3D,
  File3D,
  Image3D,
  Send3D,
  Smile3D,
  Sync3D,
  UserCheck3D,
  UserRound3D,
  Video3D,
} from './Icons3D';
import {
  fetchFacebookThread,
  sendFacebookReply,
  sendMessengerTypingAction,
  type ThreadAttachment,
  type ThreadDetailResult,
  type ThreadMessage,
} from '../lib/facebookApi';
import {
  QUICK_EMOJIS,
  botAppliesToPage,
  formatDelayKhmer,
  getBotSteps,
  getTotalSequenceDelaySeconds,
  stepToReplyPayload,
  stepTypeLabel,
} from '../lib/botMedia';
import { buildVoiceCacheKey } from '../lib/voiceCache';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { recordInteractionReply } from '../lib/reportService';
import {
  evaluateResponse,
  formatDurationKhmer,
  formatExactDateTime,
  type ResponseTier,
} from '../lib/responseTime';
import {
  clearPendingBotRun,
  savePendingBotRun,
  setBotRunActive,
} from '../lib/pendingBotRun';
import type { ChatBot, FacebookPage, PageInteraction } from '../types/report';

interface ConversationDetailModalProps {
  interaction: PageInteraction | null;
  page?: FacebookPage;
  allInteractions: PageInteraction[];
  chatBots?: ChatBot[];
  fbConnected: boolean;
  vaultPageIds?: string[];
  liveSyncEnabled?: boolean;
  onNavigateChatBots?: () => void;
  onClose: () => void;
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

function cleanPersonName(val: string | undefined, fallback: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === 'អ្នកប្រើប្រាស់ (A)' || trimmed === 'អ្នកប្រើប្រាស់ (B)') {
    return fallback;
  }
  return trimmed;
}

function getTierBadgeClass(tier: ResponseTier): string {
  if (tier === 'fast') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (tier === 'moderate') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (tier === 'slow') return 'bg-amber-50 text-amber-700 border-amber-200';
  if (tier === 'missed') return 'bg-red-50 text-red-700 border-red-200';
  if (tier === 'self_reply') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
}

function buildFallbackMessages(
  interaction: PageInteraction,
  allInteractions: PageInteraction[],
  fallbackPageName: string,
): ThreadMessage[] {
  const actorKey = interaction.actorId || interaction.actorName;
  const related = allInteractions.filter((item) => {
    if (item.id === interaction.id) return true;
    if (item.pageId !== interaction.pageId) return false;
    if (item.interactionType !== interaction.interactionType) return false;
    if ((item.actorId || item.actorName) !== actorKey) return false;
    return true;
  });

  const sortedItems = [...related].sort((a, b) =>
    (a.occurredAt || a.date).localeCompare(b.occurredAt || b.date),
  );
  const realActorName =
    [interaction, ...sortedItems]
      .map((it) => cleanPersonName(it.actorName, ''))
      .find((name) => name && name !== 'អតិថិជន Messenger') ||
    cleanPersonName(interaction.actorName, 'អតិថិជន');

  const msgs: ThreadMessage[] = [];
  for (const item of sortedItems) {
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
        (fallbackAtts.length > 0
          ? ''
          : '(មិនមានអក្សរ — អាចជាសាររូបភាព វីដេអូ ឬ Voice)'),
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
  return msgs;
}

function AttachmentRenderer({
  msgId,
  att,
  onPreviewImage,
  resolveFreshAudioUrl,
}: {
  msgId: string;
  att: ThreadAttachment;
  onPreviewImage: (url: string) => void;
  resolveFreshAudioUrl?: () => Promise<string>;
}) {
  if (att.type === 'sticker') {
    return (
      <div className="mt-2">
        <img
          src={att.url}
          alt={att.name || 'Sticker'}
          referrerPolicy="no-referrer"
          className="w-24 h-24 object-contain rounded-lg"
        />
      </div>
    );
  }

  if (att.type === 'image') {
    return (
      <div className="mt-2 space-y-1">
        <button
          type="button"
          onClick={() => onPreviewImage(att.url)}
          className="block group relative rounded-lg overflow-hidden border border-slate-200 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
          title="ចុចដើម្បីមើលរូបភាពធំ"
        >
          <img
            src={att.url}
            alt={att.name || 'រូបភាព'}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-64 object-contain rounded-lg transition-transform group-hover:scale-[1.01]"
          />
        </button>
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1 truncate">
            <Image3D className="w-4 h-4 shrink-0" />
            <span className="truncate">{att.name || 'រូបភាព'}</span>
          </span>
          <a
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-animated inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 shrink-0"
          >
            <span>បើករូប</span>
            <ExternalLink3D className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  if (att.type === 'video') {
    return (
      <div className="mt-2 space-y-1">
        <video
          src={att.url}
          poster={att.previewUrl}
          controls
          playsInline
          preload="metadata"
          className="w-full max-w-sm max-h-72 rounded-lg border border-slate-200 bg-slate-950"
        />
        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1 truncate">
            <Video3D className="w-4 h-4 shrink-0" />
            <span className="truncate">{att.name || 'វីដេអូ'}</span>
          </span>
          <a
            href={att.url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-animated inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 shrink-0"
          >
            <span>បើកវីដេអូ</span>
            <ExternalLink3D className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  if (att.type === 'audio') {
    const cacheKey = buildVoiceCacheKey(`msg_${msgId}`, att.url);
    return (
      <div className="mt-2 min-w-[240px] max-w-[340px]">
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
    <div className="mt-2">
      <a
        href={att.url}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-animated inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-blue-700 hover:bg-blue-50"
      >
        <File3D className="w-4 h-4 shrink-0" />
        <span className="truncate max-w-[220px]">{att.name || 'ឯកសារភ្ជាប់'}</span>
        <ExternalLink3D className="w-3.5 h-3.5 shrink-0" />
      </a>
    </div>
  );
}

export function ConversationDetailModal({
  interaction,
  page,
  allInteractions,
  chatBots = [],
  fbConnected,
  vaultPageIds = [],
  liveSyncEnabled = true,
  onNavigateChatBots,
  onClose,
}: ConversationDetailModalProps) {
  const [thread, setThread] = useState<ThreadDetailResult | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [optimisticReplies, setOptimisticReplies] = useState<ThreadMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [sendingBotId, setSendingBotId] = useState<string | null>(null);
  const [activeBotRun, setActiveBotRun] = useState<ActiveBotRun | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replySuccess, setReplySuccess] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [showBotStrip, setShowBotStrip] = useState(true);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const botRunCancelRef = useRef(false);
  const botExplicitCancelRef = useRef(false);
  const botUnmountingRef = useRef(false);
  const botSkipDelayRef = useRef<(() => void) | null>(null);
  const botDelayTimerRef = useRef<number | null>(null);
  const activeBotRunRef = useRef<ActiveBotRun | null>(null);
  activeBotRunRef.current = activeBotRun;

  const stopBotLoopSilently = useCallback(() => {
    botRunCancelRef.current = true;
    if (botDelayTimerRef.current !== null) {
      window.clearInterval(botDelayTimerRef.current);
      botDelayTimerRef.current = null;
    }
    if (botSkipDelayRef.current) {
      const resolver = botSkipDelayRef.current;
      botSkipDelayRef.current = null;
      resolver();
    }
  }, []);

  const abortActiveBotRun = useCallback(() => {
    botExplicitCancelRef.current = true;
    clearPendingBotRun();
    stopBotLoopSilently();
  }, [stopBotLoopSilently]);

  const skipCurrentBotDelay = useCallback(() => {
    if (botDelayTimerRef.current !== null) {
      window.clearInterval(botDelayTimerRef.current);
      botDelayTimerRef.current = null;
    }
    if (botSkipDelayRef.current) {
      const resolver = botSkipDelayRef.current;
      botSkipDelayRef.current = null;
      resolver();
    }
  }, []);

  useEffect(() => {
    setBotRunActive('conversation-modal', Boolean(activeBotRun));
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
      setBotRunActive('conversation-modal', false);
      stopBotLoopSilently();
    };
  }, [stopBotLoopSilently]);

  const interactionId = interaction?.id ?? '';
  const fbPageId = page?.fbPageId || interaction?.fbPageId || '';
  const displayPageName = page?.name || interaction?.pageName || 'Facebook Page';

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const canAccessPage = fbConnected || (Boolean(fbPageId) && vaultPageIds.includes(fbPageId));

  const loadThread = useCallback(
    async (silent = false) => {
      if (!interaction || !canAccessPage || !fbPageId || !interaction.externalId) {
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
          interactionType: interaction.interactionType,
          externalId: interaction.externalId,
          actorId: interaction.actorId || undefined,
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
        if (!silent) {
          setLoadingThread(false);
        }
      }
    },
    [interaction, canAccessPage, fbPageId],
  );

  useEffect(() => {
    if (activeBotRunRef.current) {
      abortActiveBotRun();
      setActiveBotRun(null);
    }
    setThread(null);
    setThreadError(null);
    setOptimisticReplies([]);
    setReplyText('');
    setReplyError(null);
    setReplySuccess(null);
    setPreviewImageUrl(null);
    setShowEmojiPicker(false);
    setSendingBotId(null);
    setSendingReply(false);
    if (interaction) {
      void loadThread(false);
    }
  }, [interactionId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!interaction || !liveSyncEnabled || !canAccessPage || !fbPageId || !interaction.externalId) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let currentIntervalMs = 35_000;

    const scheduleNext = (delayMs = currentIntervalMs) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void pollThread();
      }, delayMs);
    };

    const pollThread = async () => {
      if (cancelled) return;
      if (document.visibilityState === 'visible' && !activeBotRunRef.current) {
        try {
          const detail = await fetchFacebookThread({
            fbPageId,
            interactionType: interaction.interactionType,
            externalId: interaction.externalId,
            actorId: interaction.actorId || undefined,
          });
          if (!cancelled) {
            setThread(detail);
            setThreadError(null);
            currentIntervalMs = 35_000;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/\(#(?:4|17|32|613|80001|80002|80006)\)|rate limit|request limit/i.test(msg)) {
            currentIntervalMs = 90_000;
          }
        }
      }
      scheduleNext(currentIntervalMs);
    };

    scheduleNext(currentIntervalMs);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [interactionId, liveSyncEnabled, canAccessPage, fbPageId, interaction?.externalId, interaction?.interactionType, interaction?.actorId]);

  useEffect(() => {
    if (!interaction) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewImageUrl) {
          setPreviewImageUrl(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [interaction, previewImageUrl, onClose]);

  const fallbackMessages = useMemo(() => {
    if (!interaction) return [];
    return buildFallbackMessages(interaction, allInteractions, displayPageName);
  }, [interaction, allInteractions, displayPageName]);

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
    if (displayMessages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [displayMessages.length]);

  const effectiveInteraction = useMemo<PageInteraction | null>(() => {
    if (!interaction) return null;
    const latestOptimistic = optimisticReplies[optimisticReplies.length - 1];
    const responderMsgs = displayMessages.filter((m) => m.senderRole === 'responder');
    const firstReplyAfterCustomer = (() => {
      const cMs = interaction.occurredAt ? Date.parse(interaction.occurredAt) : Number.NaN;
      if (!Number.isNaN(cMs)) {
        return responderMsgs.find((m) => {
          const rMs = m.createdTime ? Date.parse(m.createdTime) : Number.NaN;
          return !Number.isNaN(rMs) && rMs >= cMs;
        });
      }
      return responderMsgs[responderMsgs.length - 1];
    })();

    const customerSpokeLast = interaction.latestSenderRole === 'customer' && !latestOptimistic;
    const inferredResponderName = customerSpokeLast
      ? ''
      : cleanPersonName(latestOptimistic?.senderName, '') ||
        cleanPersonName(interaction.responderName, '') ||
        cleanPersonName(firstReplyAfterCustomer?.senderName, '') ||
        '';
    const inferredRepliedAt = customerSpokeLast
      ? ''
      : interaction.repliedAt ||
        firstReplyAfterCustomer?.createdTime ||
        latestOptimistic?.createdTime ||
        '';
    const inferredReplyMessage = customerSpokeLast
      ? ''
      : interaction.replyMessage ||
        latestOptimistic?.text ||
        firstReplyAfterCustomer?.text ||
        '';

    return {
      ...interaction,
      responderName: inferredResponderName,
      repliedAt: inferredRepliedAt,
      replyMessage: inferredReplyMessage,
      latestSenderRole: latestOptimistic ? 'responder' : interaction.latestSenderRole,
    };
  }, [interaction, displayMessages, optimisticReplies]);

  if (!interaction || !effectiveInteraction) return null;

  const customerRealName = cleanPersonName(interaction.actorName, 'អតិថិជន');
  const responderRealName = cleanPersonName(effectiveInteraction.responderName, displayPageName);
  const ev = evaluateResponse(effectiveInteraction, nowMs);
  const resolvedRecipientId = thread?.recipientId || interaction.actorId || '';
  const externalUrl = thread?.permalinkUrl || interaction.permalinkUrl || '';
  const canReply =
    canAccessPage &&
    Boolean(fbPageId) &&
    Boolean(interaction.externalId) &&
    Boolean(resolvedRecipientId) &&
    (thread ? thread.canReply : true);

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = replyText.trim();
    if (!text || sendingReply || !canReply) return;

    setSendingReply(true);
    setReplyError(null);
    setReplySuccess(null);

    try {
      const sent = await sendFacebookReply({
        fbPageId,
        interactionType: interaction.interactionType,
        externalId: interaction.externalId,
        recipientId: resolvedRecipientId || undefined,
        message: text,
      });

      const pageSenderName = displayPageName || cleanPersonName(sent.senderName, 'Facebook Page');
      const newMsg: ThreadMessage = {
        id: sent.id,
        senderRole: 'responder',
        senderId: fbPageId,
        senderName: pageSenderName,
        text: sent.text,
        createdTime: sent.createdTime,
        attachments: [],
      };
      setOptimisticReplies((prev) => [...prev, newMsg]);
      setReplyText('');
      setReplySuccess('បានផ្ញើសារតបទៅ Facebook ជោគជ័យ');

      try {
        await recordInteractionReply(interaction.id, {
          text: sent.text,
          createdTime: sent.createdTime,
          responderName: pageSenderName,
          responderId: fbPageId,
          preserveExistingRepliedAt:
            interaction.latestSenderRole === 'customer'
              ? undefined
              : interaction.repliedAt || undefined,
        });
      } catch (persistErr) {
        console.error('Failed to sync reply to Firestore:', persistErr);
      }
    } catch (err) {
      setReplyError(
        err instanceof Error ? err.message : 'មិនអាចផ្ញើសារឆ្លើយតបទៅ Facebook បានទេ។',
      );
    } finally {
      setSendingReply(false);
    }
  };

  const availableBots = chatBots.filter(
    (bot) => bot.isActive && botAppliesToPage(bot, interaction.pageId),
  );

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
        void sendMessengerTypingAction({
          ...typingParams,
          action: 'typing_on',
        });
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
        // Meta automatically expires typing_on after ~20s, so refresh every 15s
        if (typingParams && now - lastTypingPingMs >= 15000) {
          lastTypingPingMs = now;
          void sendMessengerTypingAction({
            ...typingParams,
            action: 'typing_on',
          });
        }
        if (remaining !== lastDisplayed) {
          lastDisplayed = remaining;
          onTick(remaining);
        }
      }, 500);
    });
  };

  const handleSendBot = async (bot: ChatBot) => {
    if (sendingReply || activeBotRun || !canReply) return;
    const runnableSteps = getBotSteps(bot);

    if (runnableSteps.length === 0) {
      setReplyError(`Bot «${bot.title}» មិនទាន់មានខ្លឹមសារសម្រាប់ផ្ញើទេ។`);
      return;
    }

    botRunCancelRef.current = false;
    botExplicitCancelRef.current = false;
    setSendingReply(true);
    setSendingBotId(bot.id);
    setReplyError(null);
    setReplySuccess(null);
    setShowEmojiPicker(false);

    let sentCount = 0;
    let completedAll = false;
    const warnings: string[] = [];
    let stoppedByError = '';
    const isChatInteraction = interaction.interactionType === 'chat';

    const baseCheckpoint = {
      botId: bot.id,
      botTitle: bot.title,
      pageId: interaction.pageId,
      fbPageId,
      pageName: displayPageName,
      interactionId: interaction.id,
      externalId: interaction.externalId || '',
      recipientId: resolvedRecipientId || '',
      actorId: interaction.actorId || '',
      customerName: customerRealName,
      totalSteps: runnableSteps.length,
    };

    const typingParams =
      fbPageId && resolvedRecipientId
        ? { fbPageId, recipientId: resolvedRecipientId }
        : undefined;
    let typingSent = false;

    try {
      for (let i = 0; i < runnableSteps.length; i++) {
        if (botRunCancelRef.current) break;

        const step = runnableSteps[i];
        const delaySec = Math.max(0, Math.round(step.delaySeconds || 0));
        const label = stepTypeLabel(step.type);

        if (isChatInteraction && baseCheckpoint.externalId) {
          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: i,
            inFlight: false,
          });
        }

        setActiveBotRun({
          botId: bot.id,
          botTitle: bot.title,
          stepIndex: i,
          totalSteps: runnableSteps.length,
          stepLabel: label,
          remainingSec: delaySec,
          sending: false,
          sentCount,
        });

        if (delaySec > 0) {
          if (typingParams) typingSent = true;
          const proceed = await waitWithCountdown(
            delaySec,
            (rem) => {
              if (!botRunCancelRef.current) {
                setActiveBotRun((cur) => (cur ? { ...cur, remainingSec: rem } : cur));
              }
            },
            typingParams,
          );
          if (!proceed || botRunCancelRef.current) break;
        }

        if (botRunCancelRef.current) break;

        if (isChatInteraction && baseCheckpoint.externalId) {
          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: i,
            inFlight: true,
          });
        }

        setActiveBotRun({
          botId: bot.id,
          botTitle: bot.title,
          stepIndex: i,
          totalSteps: runnableSteps.length,
          stepLabel: label,
          remainingSec: 0,
          sending: true,
          sentCount,
        });

        const payload = stepToReplyPayload(step);
        const sent = await sendFacebookReply({
          fbPageId,
          interactionType: interaction.interactionType,
          externalId: interaction.externalId,
          recipientId: resolvedRecipientId || undefined,
          message: payload.message,
          attachments: payload.attachments,
        });

        // Sending a real message automatically clears typing_on on Messenger
        typingSent = false;

        const optimisticAtts: ThreadAttachment[] = (sent.sentParts || [])
          .filter((p) => p.type !== 'text' && p.url)
          .map((p) => ({
            type: p.type === 'image' ? 'image' : p.type === 'audio' ? 'audio' : 'video',
            url: p.url || '',
            name: p.name,
          }));

        const botPageSenderName = displayPageName || cleanPersonName(sent.senderName, 'Facebook Page');
        const newMsg: ThreadMessage = {
          id: sent.id,
          senderRole: 'responder',
          senderId: fbPageId,
          senderName: botPageSenderName,
          text: sent.text,
          createdTime: sent.createdTime,
          attachments: optimisticAtts,
        };
        setOptimisticReplies((prev) => [...prev, newMsg]);

        sentCount += 1;
        if (isChatInteraction && baseCheckpoint.externalId) {
          savePendingBotRun({
            ...baseCheckpoint,
            nextStepIndex: sentCount,
            inFlight: false,
          });
        }

        if (sent.warnings && sent.warnings.length > 0) {
          warnings.push(...sent.warnings);
        }

        // Record responder SLA timing on the very first sent step
        if (sentCount === 1) {
          try {
            await recordInteractionReply(interaction.id, {
              text: sent.text || `[${label}]`,
              createdTime: sent.createdTime,
              responderName: botPageSenderName,
              responderId: fbPageId,
              preserveExistingRepliedAt:
                interaction.latestSenderRole === 'customer'
                  ? undefined
                  : interaction.repliedAt || undefined,
            });
          } catch (persistErr) {
            console.error('Failed to sync bot reply to Firestore:', persistErr);
          }
        }
      }
      if (!botRunCancelRef.current && sentCount >= runnableSteps.length) {
        completedAll = true;
      }
    } catch (err) {
      stoppedByError = err instanceof Error ? err.message : `មិនអាចផ្ញើ Bot «${bot.title}» បានទេ។`;
    } finally {
      if (typingSent && typingParams) {
        void sendMessengerTypingAction({
          ...typingParams,
          action: 'typing_off',
        });
      }
      if (botDelayTimerRef.current !== null) {
        window.clearInterval(botDelayTimerRef.current);
        botDelayTimerRef.current = null;
      }
      botSkipDelayRef.current = null;
      if (
        isChatInteraction &&
        (completedAll ||
          botExplicitCancelRef.current ||
          (stoppedByError && !botUnmountingRef.current))
      ) {
        clearPendingBotRun(bot.id, interaction.id);
      }
      setActiveBotRun(null);
      setSendingReply(false);
      setSendingBotId(null);
    }

    if (stoppedByError) {
      setReplyError(
        sentCount > 0
          ? `${stoppedByError} (ផ្ញើបាន ${sentCount}/${runnableSteps.length} ជំហាន)`
          : stoppedByError,
      );
      return;
    }

    if (botRunCancelRef.current) {
      setReplySuccess(
        `បានបញ្ឈប់ Bot «${bot.title}» (ផ្ញើបាន ${sentCount}/${runnableSteps.length} ជំហាន)`,
      );
      return;
    }

    const notes: string[] = [];
    if (warnings.length > 0) {
      notes.push(...warnings);
    }

    const doneLabel =
      runnableSteps.length > 1
        ? `បានផ្ញើ Bot «${bot.title}» ទាំង ${sentCount} ជំហានជោគជ័យ`
        : `បានផ្ញើ Bot «${bot.title}» ទៅ Facebook ជោគជ័យ`;
    setReplySuccess(notes.length > 0 ? `${doneLabel} (កំណត់ចំណាំ: ${notes.join(' · ')})` : doneLabel);
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conversation-detail-modal-title"
    >
      <div className="modal-pop-in w-full max-w-3xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-white">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-blue-50 text-blue-700">
                <Chat3D className="w-4 h-4" />
                Messenger Chat
              </span>
              <h2
                id="conversation-detail-modal-title"
                className="text-base font-semibold text-slate-900 truncate"
              >
                ការសន្ទនាលម្អិត — {displayPageName}
              </h2>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <UserRound3D className="w-4 h-4 shrink-0" />
                <span>អតិថិជន:</span>
                <strong className="text-slate-900">{customerRealName}</strong>
              </span>
              <span className="text-slate-300" aria-hidden="true">
                ↔
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UserCheck3D className="w-4 h-4 shrink-0" />
                <span>អ្នកឆ្លើយតប:</span>
                <strong
                  className={
                    ev.isReplied ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {ev.isReplied ? responderRealName : 'មិនទាន់ឆ្លើយតប'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canAccessPage && fbPageId && interaction.externalId && (
              <button
                type="button"
                onClick={() => void loadThread()}
                disabled={loadingThread}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-lg whitespace-nowrap"
                title="ទាញសារចុងក្រោយឡើងវិញ"
              >
                <Sync3D className="w-4 h-4" spin={loadingThread} />
                <span className="hidden sm:inline">ធ្វើបច្ចុប្បន្នភាព</span>
              </button>
            )}
            {externalUrl && (
              <a
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-animated inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap"
              >
                <span className="hidden sm:inline">មើលលើ Facebook</span>
                <ExternalLink3D className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100"
              aria-label="បិទផ្ទាំងការសន្ទនាលម្អិត"
            >
              <Close3D className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Real-name Timing & Live Speed Summary Bar */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="animate-card-in card-hover-lift bg-white border border-slate-200/80 rounded-lg px-3 py-2" style={{ ['--stagger' as string]: 0 }}>
            <div className="text-[11px] text-slate-500 truncate">{customerRealName} ផ្ញើម៉ោង</div>
            <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
              {ev.customerTimeFull}
            </div>
          </div>

          <div className="animate-card-in card-hover-lift bg-white border border-slate-200/80 rounded-lg px-3 py-2" style={{ ['--stagger' as string]: 1 }}>
            <div className="text-[11px] text-slate-500 truncate">
              {ev.isReplied
                ? `${responderRealName} តបម៉ោង`
                : 'អ្នកឆ្លើយតប តបម៉ោង'}
            </div>
            <div className="font-mono tabular-nums font-semibold mt-0.5">
              {ev.isReplied ? (
                <span className="text-emerald-700">
                  {effectiveInteraction.repliedAt
                    ? formatExactDateTime(effectiveInteraction.repliedAt, interaction.date)
                    : ev.replyTimeFull || 'បានតប'}
                </span>
              ) : (
                <span className="text-red-700">មិនទាន់ឆ្លើយតប</span>
              )}
            </div>
          </div>

          <div
            className={`animate-card-in card-hover-lift border rounded-lg px-3 py-2 ${getTierBadgeClass(ev.tier)}`}
            style={{ ['--stagger' as string]: 2 }}
          >
            <div className="flex items-center gap-1.5 text-[11px] opacity-90">
              <Clock3D className="w-4 h-4 shrink-0" />
              <span>ស្ថានភាពល្បឿនឆ្លើយតប</span>
            </div>
            <div className="font-semibold mt-0.5 truncate">{ev.statusLabel}</div>
            {ev.durationLabel && (
              <div className="font-mono tabular-nums text-[11px] opacity-90 mt-0.5 inline-flex items-center gap-1.5">
                {!ev.isReplied && (
                  <span className="w-1.5 h-1.5 rounded-full bg-current animate-ping" />
                )}
                <span>
                  {ev.isReplied ? `ឆ្លើយតបក្នុង ${ev.durationLabel}` : `រង់ចាំ ${ev.durationLabel}`}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Conversation Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-3 bg-slate-50/40">
          {!canAccessPage ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
              <Alert3D className="w-5 h-5 shrink-0 mt-0.5" />
              <span>
                Page នេះមិនទាន់មាន Page Access Token រក្សាទុកក្នុងគណនី Gmail នេះទេ — កំពុងបង្ហាញទិន្នន័យសន្ទនាដែលបានរក្សាទុកក្នុងប្រព័ន្ធ (សម្រាប់រូបភាព វីដេអូ Voice និងការចុច Chat Bot ផ្ទាល់ សូមភ្ជាប់ Facebook Page ម្ដងក្នុងទំព័រ «ការកំណត់»)។
              </span>
            </div>
          ) : threadError ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
              <Alert3D className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <div className="font-medium">
                  មិនអាចទាញសារពេញលេញពី Facebook ផ្ទាល់បានទេ ({threadError})
                </div>
                <div className="mt-0.5 text-[11px] opacity-90">
                  ប្រព័ន្ធកំពុងបង្ហាញខ្លឹមសារសន្ទនារវាង {customerRealName} ↔ {responderRealName} ដែលបានរក្សាទុកជាជំនួស។
                </div>
              </div>
            </div>
          ) : null}

          {loadingThread && displayMessages.length <= 2 && (
            <div className="space-y-2.5 py-2">
              <div className="h-14 w-3/4 bg-slate-200/70 rounded-xl animate-pulse" />
              <div className="h-14 w-2/3 ml-auto bg-blue-100/70 rounded-xl animate-pulse" />
            </div>
          )}

          {displayMessages.length === 0 && !loadingThread ? (
            <div className="py-10 text-center text-xs text-slate-500">
              មិនទាន់មានខ្លឹមសារសន្ទនាលម្អិតទេ។
            </div>
          ) : (
            <div className="space-y-3">
              {displayMessages.map((msg, idx) => {
                const isCustomer = msg.senderRole === 'customer';
                const prevMsg = idx > 0 ? displayMessages[idx - 1] : null;
                let turnGapLabel = '';
                if (
                  !isCustomer &&
                  prevMsg &&
                  prevMsg.senderRole === 'customer' &&
                  prevMsg.createdTime &&
                  msg.createdTime
                ) {
                  const prevMs = Date.parse(prevMsg.createdTime);
                  const curMs = Date.parse(msg.createdTime);
                  if (!Number.isNaN(prevMs) && !Number.isNaN(curMs) && curMs >= prevMs) {
                    turnGapLabel = formatDurationKhmer(curMs - prevMs);
                  }
                }

                const senderDisplayName = isCustomer
                  ? cleanPersonName(msg.senderName, customerRealName)
                  : cleanPersonName(msg.senderName, responderRealName);

                return (
                  <div
                    key={msg.id}
                    className={`animate-row-in flex flex-col ${isCustomer ? 'items-start' : 'items-end'}`}
                    style={{ ['--stagger' as string]: idx }}
                  >
                    <div
                      className={`card-hover-lift max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 border shadow-2xs ${
                        isCustomer
                          ? 'bg-white border-slate-200 text-slate-900 rounded-tl-sm'
                          : 'bg-blue-50/90 border-blue-200 text-slate-900 rounded-tr-sm'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] mb-1">
                        <span
                          className={`font-semibold ${
                            isCustomer ? 'text-slate-800' : 'text-blue-700'
                          }`}
                        >
                          {senderDisplayName}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[10px] font-medium ${
                            isCustomer
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-blue-100 text-blue-700'
                          }`}
                        >
                          {isCustomer ? 'អតិថិជន' : 'អ្នកឆ្លើយតប'}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {formatExactDateTime(msg.createdTime, interaction.date)}
                        </span>
                        {turnGapLabel && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100/80 text-emerald-800 font-mono text-[10px]">
                            +{turnGapLabel}
                          </span>
                        )}
                      </div>

                      {msg.text && (
                        <p className="text-sm leading-relaxed whitespace-pre-wrap break-words text-slate-800">
                          {msg.text}
                        </p>
                      )}

                      {msg.attachments.length > 0 && (
                        <div className="space-y-1.5">
                          {msg.attachments.map((att, attIdx) => (
                            <AttachmentRenderer
                              key={`${msg.id}_att_${attIdx}`}
                              msgId={msg.id}
                              att={att}
                              onPreviewImage={setPreviewImageUrl}
                              resolveFreshAudioUrl={
                                att.type === 'audio' &&
                                canAccessPage &&
                                fbPageId &&
                                interaction.externalId
                                  ? async () => {
                                      const detail = await fetchFacebookThread({
                                        fbPageId,
                                        interactionType: interaction.interactionType,
                                        externalId: interaction.externalId,
                                        actorId: interaction.actorId || undefined,
                                      });
                                      const matchedMsg = detail.messages.find(
                                        (m) => m.id === msg.id,
                                      );
                                      const exactAtt = matchedMsg?.attachments[attIdx];
                                      if (exactAtt?.type === 'audio' && exactAtt.url) {
                                        return exactAtt.url;
                                      }
                                      const fallbackAudio = detail.messages
                                        .slice()
                                        .reverse()
                                        .flatMap((m) => m.attachments)
                                        .find((a) => a.type === 'audio' && a.url);
                                      if (fallbackAudio?.url) {
                                        return fallbackAudio.url;
                                      }
                                      throw new Error('រកមិនឃើញសារសំឡេង Voice ទេ។');
                                    }
                                  : undefined
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              {activeBotRun && !activeBotRun.sending && activeBotRun.remainingSec > 0 && (
                <div className="flex flex-col items-end">
                  <div className="rounded-2xl rounded-tr-sm border border-purple-200 bg-purple-50 px-3.5 py-2 inline-flex items-center gap-2 text-xs text-purple-800 shadow-2xs">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:300ms]" />
                    </span>
                    <span className="font-medium">
                      កំពុងវាយសារ... ({activeBotRun.stepLabel} ទី {activeBotRun.stepIndex + 1})
                    </span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Direct Reply Composer */}
        <form
          onSubmit={(e) => void handleSendReply(e)}
          className="px-5 py-3.5 border-t border-slate-200 bg-white space-y-2"
        >
          {replyError && (
            <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
              <Alert3D className="w-4 h-4 shrink-0" />
              <span>{replyError}</span>
            </div>
          )}
          {replySuccess && (
            <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
              <Check3D className="w-4 h-4 shrink-0" />
              <span>{replySuccess}</span>
            </div>
          )}

          {canReply ? (
            <div className="space-y-2">
              {/* Live Sequential Bot Progress Banner */}
              {activeBotRun && (
                <div className="rounded-xl border border-purple-200 bg-purple-50/90 px-3 py-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Bot3D className="w-5 h-5 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-purple-900 truncate">
                          កំពុងដំណើរការ Bot «{activeBotRun.botTitle}» — ជំហាន {activeBotRun.stepIndex + 1}/{activeBotRun.totalSteps} ({activeBotRun.stepLabel})
                        </div>
                        <div className="text-[11px] text-purple-700 inline-flex items-center gap-1.5">
                          {activeBotRun.sending ? (
                            <span>កំពុងផ្ញើជំហានទី {activeBotRun.stepIndex + 1} ទៅ Facebook...</span>
                          ) : activeBotRun.remainingSec > 0 ? (
                            <>
                              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:0ms]" />
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:150ms]" />
                                <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce [animation-delay:300ms]" />
                              </span>
                              <span>
                                {`កំពុងបង្ហាញសញ្ញា (...) ដល់អតិថិជន · ផ្ញើក្នុង ${formatDelayKhmer(activeBotRun.remainingSec)}`}
                              </span>
                            </>
                          ) : (
                            <span>កំពុងរៀបចំផ្ញើជំហានទី {activeBotRun.stepIndex + 1}...</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!activeBotRun.sending && activeBotRun.remainingSec > 0 && (
                        <button
                          type="button"
                          onClick={skipCurrentBotDelay}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-purple-600 hover:bg-purple-700 rounded-lg transition-colors"
                        >
                          ផ្ញើឥឡូវ
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={abortActiveBotRun}
                        className="px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        បញ្ឈប់
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-purple-200/70 overflow-hidden">
                      <div
                        className="h-full bg-purple-600 transition-all duration-300"
                        style={{
                          width: `${Math.round(
                            ((activeBotRun.sentCount + (activeBotRun.sending ? 0.5 : 0)) /
                              Math.max(1, activeBotRun.totalSteps)) *
                              100,
                          )}%`,
                        }}
                      />
                    </div>
                    <div className="text-[10px] text-purple-700/80">
                      សូមរក្សាផ្ទាំងការសន្ទនានេះឱ្យនៅបើករហូតដល់ Bot ផ្ញើសារចប់។
                    </div>
                  </div>
                </div>
              )}

              {/* Quick-Reply Chat Bot Bar */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-2.5 py-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowBotStrip((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700"
                    >
                      <Bot3D className="w-4 h-4" />
                      <span>Chat Bot ឆ្លើយរហ័ស ({availableBots.length})</span>
                    </button>
                    <span className="text-[11px] text-slate-500 truncate">
                      អ្នកផ្ញើ: <strong className="text-blue-700 font-semibold">{displayPageName}</strong>
                    </span>
                  </div>
                  {onNavigateChatBots && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateChatBots();
                      }}
                      className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      + គ្រប់គ្រង Bot
                    </button>
                  )}
                </div>

                {showBotStrip && (
                  availableBots.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      មិនទាន់មាន Chat Bot សម្រាប់ Page នេះទេ — ចុច “+ គ្រប់គ្រង Bot” ដើម្បីរៀបចំ Text, Emoji, រូបភាព, សំឡេង និងវីដេអូ។
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {availableBots.map((bot) => {
                        const steps = getBotSteps(bot);
                        const totalWait = getTotalSequenceDelaySeconds(steps);
                        const joinedText = steps
                          .filter((s) => s.type === 'text' && s.text.trim())
                          .map((s) => s.text.trim())
                          .join('\n');
                        const hasImg = steps.some((s) => s.type === 'image');
                        const hasAudio = steps.some((s) => s.type === 'audio');
                        const hasVideo = steps.some((s) => s.type === 'video');
                        const isSendingThis = sendingBotId === bot.id;

                        return (
                          <div
                            key={bot.id}
                            className="inline-flex items-center rounded-lg border border-purple-200 bg-white overflow-hidden shadow-xs"
                          >
                            <button
                              type="button"
                              disabled={sendingReply || Boolean(activeBotRun)}
                              onClick={() => void handleSendBot(bot)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-purple-50 disabled:opacity-50 transition-colors"
                              title={
                                steps.length > 1
                                  ? `ចុចដើម្បីឱ្យ Bot ផ្ញើទាំង ${steps.length} ជំហានបន្តបន្ទាប់ (រយៈពេល ~${formatDelayKhmer(totalWait)})`
                                  : 'ចុចដើម្បីផ្ញើ Bot នេះភ្លាមៗ'
                              }
                            >
                              <span>{bot.emoji || '🤖'}</span>
                              <span className="max-w-[140px] truncate">
                                {isSendingThis ? 'កំពុងផ្ញើ...' : bot.title}
                              </span>
                              {steps.length > 1 ? (
                                <span className="text-[10px] text-purple-700 font-semibold whitespace-nowrap">
                                  {steps.length} ជំហាន{totalWait > 0 ? ` · ${formatDelayKhmer(totalWait)}` : ''}
                                </span>
                              ) : (hasImg || hasAudio || hasVideo) ? (
                                <span className="text-[10px] text-purple-700 font-semibold">
                                  {[
                                    hasImg ? 'រូប' : '',
                                    hasAudio ? 'សំឡេង' : '',
                                    hasVideo ? 'វីដេអូ' : '',
                                  ]
                                    .filter(Boolean)
                                    .join('+')}
                                </span>
                              ) : null}
                            </button>
                            {joinedText && (
                              <button
                                type="button"
                                disabled={sendingReply || Boolean(activeBotRun)}
                                onClick={() =>
                                  setReplyText((prev) =>
                                    prev ? `${prev}\n${joinedText}` : joinedText,
                                  )
                                }
                                className="px-1.5 py-1 text-[10px] font-medium text-slate-500 border-l border-purple-100 hover:bg-slate-100 disabled:opacity-50"
                                title="បញ្ចូលអត្ថបទក្នុងប្រអប់សិន"
                              >
                                កែ
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )
                )}
              </div>

              {showEmojiPicker && (
                <div className="p-2 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-wrap gap-1">
                  {QUICK_EMOJIS.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => setReplyText((prev) => `${prev}${em}`)}
                      className="w-7 h-7 text-base rounded-lg hover:bg-white transition-colors"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((v) => !v)}
                  disabled={sendingReply}
                  className="p-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 shrink-0 disabled:opacity-50"
                  title="បញ្ចូល Emoji"
                  aria-label="បញ្ចូល Emoji"
                >
                  <Smile3D className="w-4 h-4" />
                </button>
                <textarea
                  rows={2}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendReply();
                    }
                  }}
                  placeholder={`វាយសារតបទៅ ${customerRealName} ក្នុង Messenger... (ចុច Enter ដើម្បីផ្ញើ)`}
                  disabled={sendingReply}
                  className="flex-1 resize-none px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={sendingReply || !replyText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-blue-600 rounded-xl hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Send3D className="w-4 h-4" />
                  <span>{sendingReply ? 'កំពុងផ្ញើ...' : 'ផ្ញើសារតប'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
              <span>
                {!canAccessPage
                  ? 'Page នេះមិនទាន់មាន Page Access Token រក្សាទុកក្នុងគណនី Gmail នេះទេ។ សូមភ្ជាប់ Facebook Page ម្ដងក្នុង «ការកំណត់» ដើម្បីចុច Chat Bot និងផ្ញើសារតបផ្ទាល់។'
                  : !fbPageId || !interaction.externalId
                    ? 'Page ឬកំណត់ត្រានេះមិនទាន់មានលេខសម្គាល់ Facebook គ្រប់គ្រាន់សម្រាប់តបសារទេ។'
                    : 'មិនទាន់មាន ID អ្នកទទួល Messenger ដើម្បីផ្ញើសារតបដោយផ្ទាល់ទេ។'}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 shrink-0"
              >
                បិទ
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Image Lightbox */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-xl bg-white/10 text-white hover:bg-white/20"
            aria-label="បិទរូបភាព"
          >
            <Close3D className="w-5 h-5" />
          </button>
          <img
            src={previewImageUrl}
            alt="រូបភាពពង្រីក"
            referrerPolicy="no-referrer"
            className="modal-pop-in max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
