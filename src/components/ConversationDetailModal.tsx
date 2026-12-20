import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert3D,
  Chat3D,
  Check3D,
  Clock3D,
  Close3D,
  Comment3D,
  ExternalLink3D,
  File3D,
  Image3D,
  Send3D,
  Sync3D,
  UserCheck3D,
  UserRound3D,
  Video3D,
} from './Icons3D';
import {
  fetchFacebookThread,
  sendFacebookReply,
  type ThreadAttachment,
  type ThreadDetailResult,
  type ThreadMessage,
} from '../lib/facebookApi';
import { buildVoiceCacheKey } from '../lib/voiceCache';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import { recordInteractionReply } from '../lib/reportService';
import {
  evaluateResponse,
  formatDurationKhmer,
  formatExactDateTime,
  type ResponseTier,
} from '../lib/responseTime';
import type { FacebookPage, PageInteraction } from '../types/report';

interface ConversationDetailModalProps {
  interaction: PageInteraction | null;
  page?: FacebookPage;
  allInteractions: PageInteraction[];
  fbConnected: boolean;
  liveSyncEnabled?: boolean;
  onClose: () => void;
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
    if (interaction.interactionType === 'comment') {
      return item.date === interaction.date;
    }
    return true;
  });

  const sortedItems = [...related].sort((a, b) =>
    (a.occurredAt || a.date).localeCompare(b.occurredAt || b.date),
  );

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
      senderName: cleanPersonName(item.actorName, 'អតិថិជន'),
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
  fbConnected,
  liveSyncEnabled = true,
  onClose,
}: ConversationDetailModalProps) {
  const [thread, setThread] = useState<ThreadDetailResult | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [optimisticReplies, setOptimisticReplies] = useState<ThreadMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replySuccess, setReplySuccess] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const interactionId = interaction?.id ?? '';
  const fbPageId = page?.fbPageId || interaction?.fbPageId || '';
  const displayPageName = page?.name || interaction?.pageName || 'Facebook Page';

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadThread = useCallback(
    async (silent = false) => {
      if (!interaction || !fbConnected || !fbPageId || !interaction.externalId) {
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
    [interaction, fbConnected, fbPageId],
  );

  useEffect(() => {
    setThread(null);
    setThreadError(null);
    setOptimisticReplies([]);
    setReplyText('');
    setReplyError(null);
    setReplySuccess(null);
    setPreviewImageUrl(null);
    if (interaction) {
      void loadThread(false);
    }
  }, [interactionId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!interaction || !liveSyncEnabled || !fbConnected || !fbPageId || !interaction.externalId) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let currentIntervalMs = 12000;

    const scheduleNext = (delayMs = currentIntervalMs) => {
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void pollThread();
      }, delayMs);
    };

    const pollThread = async () => {
      if (cancelled) return;
      if (document.visibilityState === 'visible') {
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
            currentIntervalMs = 12000;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (/\(#(?:4|17|32|613|80001|80002|80006)\)|rate limit|request limit/i.test(msg)) {
            currentIntervalMs = 45000;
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
  }, [interactionId, liveSyncEnabled, fbConnected, fbPageId, interaction?.externalId, interaction?.interactionType, interaction?.actorId]);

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
        !base.some(
          (b) =>
            b.senderRole === 'responder' &&
            b.text === r.text &&
            Math.abs(Date.parse(b.createdTime) - Date.parse(r.createdTime)) < 15000,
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

    const inferredResponderName =
      cleanPersonName(interaction.responderName, '') ||
      cleanPersonName(latestOptimistic?.senderName, '') ||
      cleanPersonName(firstReplyAfterCustomer?.senderName, '') ||
      '';
    const inferredRepliedAt =
      interaction.repliedAt ||
      firstReplyAfterCustomer?.createdTime ||
      latestOptimistic?.createdTime ||
      '';
    const inferredReplyMessage =
      interaction.replyMessage ||
      latestOptimistic?.text ||
      firstReplyAfterCustomer?.text ||
      '';

    return {
      ...interaction,
      responderName: inferredResponderName,
      repliedAt: inferredRepliedAt,
      replyMessage: inferredReplyMessage,
    };
  }, [interaction, displayMessages, optimisticReplies]);

  if (!interaction || !effectiveInteraction) return null;

  const customerRealName = cleanPersonName(interaction.actorName, 'អតិថិជន');
  const responderRealName = cleanPersonName(effectiveInteraction.responderName, displayPageName);
  const ev = evaluateResponse(effectiveInteraction, nowMs);
  const resolvedRecipientId = thread?.recipientId || interaction.actorId || '';
  const externalUrl = thread?.permalinkUrl || interaction.permalinkUrl || '';
  const canReply =
    fbConnected &&
    Boolean(fbPageId) &&
    Boolean(interaction.externalId) &&
    (interaction.interactionType === 'comment' || Boolean(resolvedRecipientId)) &&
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

      const newMsg: ThreadMessage = {
        id: sent.id,
        senderRole: 'responder',
        senderId: fbPageId,
        senderName: cleanPersonName(sent.senderName, displayPageName),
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
          responderName: cleanPersonName(sent.senderName, displayPageName),
          responderId: fbPageId,
          preserveExistingRepliedAt: interaction.repliedAt || undefined,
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
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                  interaction.interactionType === 'chat'
                    ? 'bg-blue-50 text-blue-700'
                    : 'bg-teal-50 text-teal-700'
                }`}
              >
                {interaction.interactionType === 'chat' ? (
                  <>
                    <Chat3D className="w-4 h-4" />
                    Messenger Chat
                  </>
                ) : (
                  <>
                    <Comment3D className="w-4 h-4" />
                    Comment
                  </>
                )}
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
                <span>អ្នកផ្ញើ:</span>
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
                    effectiveInteraction.responderName ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {effectiveInteraction.responderName ? responderRealName : 'មិនទាន់ឆ្លើយតប'}
                </strong>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {fbConnected && fbPageId && interaction.externalId && (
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
              {effectiveInteraction.responderName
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
          {!fbConnected ? (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
              <Alert3D className="w-5 h-5 shrink-0 mt-0.5" />
              <span>
                អ្នកមិនទាន់បានភ្ជាប់គណនី Facebook ក្នុង Session នេះទេ — កំពុងបង្ហាញទិន្នន័យសន្ទនាដែលបានរក្សាទុកក្នុងប្រព័ន្ធ (សម្រាប់រូបភាព វីដេអូ Voice និងការតបសារផ្ទាល់ សូមភ្ជាប់ Facebook ក្នុងទំព័រ «គ្រប់គ្រង Page»)។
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
                                fbConnected &&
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
            <div className="flex items-end gap-2.5">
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
                placeholder={
                  interaction.interactionType === 'chat'
                    ? `វាយសារតបទៅ ${customerRealName} ក្នុង Messenger... (ចុច Enter ដើម្បីផ្ញើ)`
                    : `វាយសារឆ្លើយតប Comment របស់ ${customerRealName}... (ចុច Enter ដើម្បីផ្ញើ)`
                }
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
          ) : (
            <div className="flex items-center justify-between gap-3 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5">
              <span>
                {!fbConnected
                  ? 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន ដើម្បីអាចផ្ញើសារតបដោយផ្ទាល់ពី Web App បាន។'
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
