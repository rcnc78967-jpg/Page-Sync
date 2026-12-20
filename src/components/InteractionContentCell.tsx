import { useEffect, useState } from 'react';
import { Close3D, ExternalLink3D, File3D, Image3D, Sync3D, Video3D } from './Icons3D';
import { fetchFacebookThread } from '../lib/facebookApi';
import { buildVoiceCacheKey } from '../lib/voiceCache';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import type { PageInteraction } from '../types/report';

export interface MediaPreviewRequest {
  type: 'image' | 'video';
  url: string;
  previewUrl?: string;
  title?: string;
  interaction: PageInteraction;
}

interface InteractionContentCellProps {
  item: PageInteraction;
  onPreviewMedia: (media: MediaPreviewRequest) => void;
  fbConnected?: boolean;
  maxWidthClass?: string;
}

function resolveRealSenderName(
  item: PageInteraction,
  role: 'customer' | 'responder' | '',
): string {
  const clean = (val: string | undefined): string => {
    const trimmed = (val || '').trim();
    if (!trimmed || trimmed === 'អ្នកប្រើប្រាស់ (A)' || trimmed === 'អ្នកប្រើប្រាស់ (B)') {
      return '';
    }
    return trimmed;
  };

  if (role === 'responder') {
    return (
      clean(item.latestSenderName) ||
      clean(item.responderName) ||
      clean(item.pageName) ||
      'អ្នកឆ្លើយតប Page'
    );
  }
  if (role === 'customer') {
    return clean(item.latestSenderName) || clean(item.actorName) || 'អតិថិជន';
  }
  return '';
}

export function InteractionContentCell({
  item,
  onPreviewMedia,
  fbConnected = false,
  maxWidthClass = 'max-w-sm',
}: InteractionContentCellProps) {
  const effectiveSenderRole: 'customer' | 'responder' | '' =
    item.latestSenderRole === 'customer' || item.latestSenderRole === 'responder'
      ? item.latestSenderRole
      : item.responderName && item.replyMessage && item.message === item.replyMessage
        ? 'responder'
        : item.actorName
          ? 'customer'
          : '';

  const realSenderName = resolveRealSenderName(item, effectiveSenderRole);

  const senderBadge =
    effectiveSenderRole === 'responder' && realSenderName ? (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80 text-[11px] font-semibold shrink-0 whitespace-nowrap max-w-[140px] truncate"
        title={`អ្នកឆ្លើយតប៖ ${realSenderName}`}
      >
        {realSenderName}
      </span>
    ) : effectiveSenderRole === 'customer' && realSenderName ? (
      <span
        className="inline-flex items-center px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/80 text-[11px] font-semibold shrink-0 whitespace-nowrap max-w-[140px] truncate"
        title={`អតិថិជន៖ ${realSenderName}`}
      >
        {realSenderName}
      </span>
    ) : null;

  if (item.mediaType === 'audio') {
    const cacheKey = buildVoiceCacheKey(`int_${item.id}`, item.mediaUrl || undefined);
    const resolveFreshVoiceUrl = async (): Promise<string> => {
      if (!fbConnected || !item.fbPageId || !item.externalId) {
        throw new Error('សូមភ្ជាប់គណនី Facebook ជាមុនសិន ដើម្បីទាញសំឡេង Voice។');
      }
      const detail = await fetchFacebookThread({
        fbPageId: item.fbPageId,
        interactionType: item.interactionType,
        externalId: item.externalId,
        actorId: item.actorId || undefined,
      });
      const audioMsgs = detail.messages
        .slice()
        .reverse()
        .flatMap((m) => m.attachments)
        .filter((att) => att.type === 'audio' && att.url);
      if (audioMsgs[0]?.url) {
        return audioMsgs[0].url;
      }
      throw new Error('រកមិនឃើញសារសំឡេង Voice នៅក្នុងសារនេះទេ។');
    };

    return (
      <div className="inline-flex flex-col gap-1 min-w-[210px] max-w-[260px]">
        {senderBadge && <div className="flex items-center gap-1.5">{senderBadge}</div>}
        <VoiceMessagePlayer
          variant="compact"
          cacheKey={cacheKey}
          audioUrl={item.mediaUrl || undefined}
          resolveFreshUrl={resolveFreshVoiceUrl}
          label={item.mediaName || 'សារសំឡេង (Voice)'}
        />
        {item.message && (
          <span className={`block text-xs text-slate-600 truncate ${maxWidthClass}`} title={item.message}>
            {item.message}
          </span>
        )}
      </div>
    );
  }

  if (item.mediaType === 'image' || item.mediaType === 'sticker') {
    return (
      <div className="inline-flex items-center gap-1.5 min-w-0">
        {senderBadge}
        <button
          type="button"
          onClick={() =>
            onPreviewMedia({
              type: 'image',
              url: item.mediaUrl || '',
              previewUrl: item.mediaPreviewUrl || '',
              title: item.mediaName || item.message || 'Picture',
              interaction: item,
            })
          }
          title={item.message || 'ចុចដើម្បីបើកមើល Picture'}
          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800 underline underline-offset-2 cursor-pointer whitespace-nowrap"
        >
          <Image3D className="w-4 h-4 shrink-0" />
          <span>Picture</span>
        </button>
      </div>
    );
  }

  if (item.mediaType === 'video') {
    return (
      <div className="inline-flex items-center gap-1.5 min-w-0">
        {senderBadge}
        <button
          type="button"
          onClick={() =>
            onPreviewMedia({
              type: 'video',
              url: item.mediaUrl || '',
              previewUrl: item.mediaPreviewUrl || '',
              title: item.mediaName || item.message || 'Video',
              interaction: item,
            })
          }
          title={item.message || 'ចុចដើម្បីបើកមើល Video'}
          className="inline-flex items-center gap-1 text-xs font-semibold text-purple-600 hover:text-purple-800 underline underline-offset-2 cursor-pointer whitespace-nowrap"
        >
          <Video3D className="w-4 h-4 shrink-0" />
          <span>Video</span>
        </button>
      </div>
    );
  }

  if (item.mediaType === 'file') {
    if (item.mediaUrl) {
      return (
        <div className={`inline-flex items-center gap-1.5 min-w-0 ${maxWidthClass}`}>
          {senderBadge}
          <a
            href={item.mediaUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 hover:underline max-w-[200px] truncate"
            title={item.mediaName || item.message || 'File'}
          >
            <File3D className="w-4 h-4 shrink-0" />
            <span className="truncate">{item.mediaName || item.message || 'File'}</span>
          </a>
        </div>
      );
    }
    return (
      <div className={`flex items-center gap-1.5 min-w-0 ${maxWidthClass}`} title={item.mediaName || item.message}>
        {senderBadge}
        <span className="truncate">{item.message || item.mediaName || 'File'}</span>
      </div>
    );
  }

  if (item.message) {
    return (
      <div
        className={`flex items-center gap-1.5 min-w-0 ${maxWidthClass}`}
        title={realSenderName ? `${realSenderName}: ${item.message}` : item.message}
      >
        {senderBadge}
        <span className="truncate text-slate-700">{item.message}</span>
      </div>
    );
  }

  return <span className="text-slate-400">—</span>;
}

interface MediaPreviewModalProps {
  media: MediaPreviewRequest | null;
  fbConnected: boolean;
  onClose: () => void;
}

export function MediaPreviewModal({ media, fbConnected, onClose }: MediaPreviewModalProps) {
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [triedRefresh, setTriedRefresh] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const mediaUrl = media?.url ?? '';
  const mediaPreviewUrl = media?.previewUrl ?? '';
  const mediaType = media?.type ?? 'image';
  const interactionId = media?.interaction.id ?? '';
  const fbPageId = media?.interaction.fbPageId ?? '';
  const externalId = media?.interaction.externalId ?? '';
  const interactionType = media?.interaction.interactionType ?? 'chat';
  const actorId = media?.interaction.actorId ?? '';

  const refreshFromThread = async () => {
    if (!fbConnected || !fbPageId || !externalId) {
      setErrorMsg('មិនអាចទាញឯកសារភ្ជាប់ពី Facebook បានទេ។ សូមពិនិត្យការភ្ជាប់គណនី Facebook។');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setTriedRefresh(true);
    try {
      const detail = await fetchFacebookThread({
        fbPageId,
        interactionType,
        externalId,
        actorId: actorId || undefined,
      });
      const matchingAtts = detail.messages
        .slice()
        .reverse()
        .flatMap((m) => m.attachments)
        .filter((att) =>
          mediaType === 'image'
            ? (att.type === 'image' || att.type === 'sticker') && att.url
            : att.type === 'video' && att.url,
        );
      if (matchingAtts[0]?.url) {
        setResolvedUrl(matchingAtts[0].url);
        if (matchingAtts[0].previewUrl) {
          setResolvedPreviewUrl(matchingAtts[0].previewUrl);
        }
      } else {
        setErrorMsg(`រកមិនឃើញ ${mediaType === 'image' ? 'Picture' : 'Video'} នៅក្នុងសារនេះទេ។`);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'មិនអាចទាញឯកសារពី Facebook បានទេ។',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!media) return;
    setResolvedUrl(mediaUrl);
    setResolvedPreviewUrl(mediaPreviewUrl);
    setErrorMsg(null);
    setTriedRefresh(false);
    if (!mediaUrl) {
      void refreshFromThread();
    }
  }, [media, interactionId, mediaUrl, mediaPreviewUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!media) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [media, onClose]);

  if (!media) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={media.type === 'image' ? 'បើកមើល Picture' : 'បើកមើល Video'}
      onClick={onClose}
    >
      <div
        className="modal-pop-in w-full max-w-3xl bg-slate-900 border border-slate-700/80 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            {media.type === 'image' ? (
              <Image3D className="w-7 h-7 shrink-0" />
            ) : (
              <Video3D className="w-7 h-7 shrink-0" />
            )}
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {media.type === 'image' ? 'Picture' : 'Video'} ·{' '}
                {media.interaction.actorName === 'អ្នកប្រើប្រាស់ (A)' ||
                media.interaction.actorName === 'អ្នកប្រើប្រាស់ (B)'
                  ? 'អតិថិជន'
                  : media.interaction.actorName || 'អតិថិជន'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {media.interaction.pageName}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {resolvedUrl && (
              <a
                href={resolvedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-animated inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg"
              >
                <span>បើកផ្ទាំងថ្មី</span>
                <ExternalLink3D className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              aria-label="បិទ"
            >
              <Close3D className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center p-4 bg-slate-950 min-h-[260px] overflow-auto">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-slate-300 text-xs">
              <Sync3D className="w-7 h-7" spin />
              <span>កំពុងទាញ {media.type === 'image' ? 'Picture' : 'Video'}...</span>
            </div>
          ) : errorMsg ? (
            <div className="text-center text-xs text-amber-300 max-w-md space-y-2">
              <p>{errorMsg}</p>
            </div>
          ) : !resolvedUrl ? (
            <div className="text-xs text-slate-400">មិនមានតំណ {media.type === 'image' ? 'Picture' : 'Video'} ទេ</div>
          ) : media.type === 'image' ? (
            <img
              src={resolvedUrl}
              alt={media.title || 'Picture'}
              referrerPolicy="no-referrer"
              onError={() => {
                if (!triedRefresh) {
                  void refreshFromThread();
                } else {
                  setErrorMsg('មិនអាចបើក Picture នេះបានទេ។');
                }
              }}
              className="max-w-full max-h-[75vh] object-contain rounded-lg"
            />
          ) : (
            <video
              src={resolvedUrl}
              poster={resolvedPreviewUrl || undefined}
              controls
              autoPlay
              playsInline
              onError={() => {
                if (!triedRefresh) {
                  void refreshFromThread();
                } else {
                  setErrorMsg('មិនអាចចាក់ Video នេះបានទេ។');
                }
              }}
              className="w-full max-h-[75vh] rounded-lg bg-black"
            />
          )}
        </div>
      </div>
    </div>
  );
}
