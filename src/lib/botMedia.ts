import { SCHEMA_LIMITS, type ChatBot, type ChatBotStep, type ChatBotStepType } from '../types/report';
import type { ReplyAttachmentInput } from './facebookApi';

export const BOT_CATEGORIES = [
  'ស្វាគមន៍',
  'តម្លៃ',
  'ដឹកជញ្ជូន',
  'ទីតាំង',
  'ទូទាត់',
  'ប្រូម៉ូសិន',
  'ទូទៅ',
] as const;

export const BOT_ICON_EMOJIS = [
  '🤖',
  '👋',
  '💰',
  '🛍️',
  '📦',
  '🚚',
  '📍',
  '💳',
  '📞',
  '🙏',
  '🔥',
  '✨',
  '❤️',
  '🎉',
  '⏰',
  '✅',
] as const;

export const QUICK_EMOJIS = [
  '🙏',
  '😊',
  '😄',
  '😍',
  '🥰',
  '❤️',
  '💖',
  '👍',
  '👏',
  '🔥',
  '✨',
  '🎉',
  '💰',
  '🛍️',
  '📦',
  '🚚',
  '📍',
  '📞',
  '💬',
  '⏰',
  '✅',
  '⭐',
  '💯',
  '🎁',
  '💵',
  '🧾',
  '📌',
  '👉',
] as const;

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/webm',
  'audio/wav',
  'audio/aac',
]);

export function formatBytesKb(charsOrBytes: number): string {
  const kb = Math.max(0, charsOrBytes) / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function normalizeAudioMime(rawMime: string): string {
  const clean = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (clean === 'audio/mp3') return 'audio/mpeg';
  if (clean === 'audio/x-m4a' || clean === 'audio/m4a') return 'audio/mp4';
  if (ALLOWED_AUDIO_MIMES.has(clean)) return clean;
  if (clean === 'video/webm') return 'audio/webm';
  return '';
}

export function isValidHttpsUrl(raw: string): boolean {
  const trimmed = (raw || '').trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function readBlobAsDataUrl(blob: Blob, overrideMime?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('មិនអាចអានឯកសារបានទេ។'));
        return;
      }
      if (!overrideMime) {
        resolve(result);
        return;
      }
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('ទម្រង់ឯកសារមិនត្រឹមត្រូវទេ។'));
        return;
      }
      resolve(`data:${overrideMime};base64,${result.slice(commaIdx + 1)}`);
    };
    reader.onerror = () => reject(new Error('មានបញ្ហាពេលអានឯកសារ។'));
    reader.readAsDataURL(blob);
  });
}

export async function compressImageToDataUrl(
  file: File,
  maxDataUrlLen = SCHEMA_LIMITS.BOT_DATA_URL_MAX,
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('សូមជ្រើសរើសឯកសាររូបភាព (JPG, PNG, WebP ឬ GIF)។');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('មិនអាចបើករូបភាពនេះបានទេ។'));
      el.src = objectUrl;
    });

    const maxDims = [1080, 900, 760, 600, 480];
    const qualities = [0.82, 0.72, 0.62, 0.5, 0.4];

    for (const maxDim of maxDims) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('កម្មវិធីរុករកមិនគាំទ្រការបង្រួមរូបភាពទេ។');
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const quality of qualities) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= maxDataUrlLen) {
          return dataUrl;
        }
      }
    }

    throw new Error('រូបភាពធំពេកមិនអាចបង្រួមឱ្យក្រោម 450 KB បានទេ។ សូមប្រើរូបភាពតូចជាងនេះ ឬដាក់ Link HTTPS។');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function readAudioFileToDataUrl(
  file: File | Blob,
  mimeHint?: string,
  maxDataUrlLen = SCHEMA_LIMITS.BOT_DATA_URL_MAX,
): Promise<string> {
  const mime = normalizeAudioMime(mimeHint || file.type);
  if (!mime) {
    throw new Error('គាំទ្រតែឯកសារសំឡេង MP3, M4A, OGG, WebM, WAV ឬ AAC ប៉ុណ្ណោះ។');
  }
  const dataUrl = await readBlobAsDataUrl(file, mime);
  if (dataUrl.length > maxDataUrlLen) {
    throw new Error(
      `ឯកសារសំឡេងធំពេក (${formatBytesKb(dataUrl.length)}) — អតិបរមា ${formatBytesKb(maxDataUrlLen)}។ សូមថតសំឡេងខ្លីជាងនេះ ឬដាក់ Link HTTPS។`,
    );
  }
  return dataUrl;
}

export function buildBotAttachments(bot: ChatBot): ReplyAttachmentInput[] {
  const parts: ReplyAttachmentInput[] = [];
  if (bot.imageDataUrl) {
    parts.push({ type: 'image', dataUrl: bot.imageDataUrl, name: `${bot.title || 'image'}.jpg` });
  } else if (bot.imageUrl) {
    parts.push({ type: 'image', url: bot.imageUrl, name: bot.title || 'image' });
  }

  if (bot.audioDataUrl) {
    parts.push({
      type: 'audio',
      dataUrl: bot.audioDataUrl,
      name: bot.audioName || `${bot.title || 'voice'}.mp3`,
    });
  } else if (bot.audioUrl) {
    parts.push({
      type: 'audio',
      url: bot.audioUrl,
      name: bot.audioName || 'Voice',
    });
  }

  if (bot.videoUrl) {
    parts.push({
      type: 'video',
      url: bot.videoUrl,
      name: bot.videoName || 'Video',
    });
  }
  return parts;
}

export const STEP_DELAY_PRESETS = [
  { seconds: 0, label: 'ភ្លាមៗ' },
  { seconds: 3, label: '3 វិ' },
  { seconds: 5, label: '5 វិ' },
  { seconds: 10, label: '10 វិ' },
  { seconds: 30, label: '30 វិ' },
  { seconds: 60, label: '1 នាទី' },
  { seconds: 120, label: '2 នាទី' },
] as const;

export function createEmptyBotStep(
  type: ChatBotStepType = 'text',
  delaySeconds = 0,
): ChatBotStep {
  return {
    id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    type,
    delaySeconds,
    text: '',
    dataUrl: '',
    url: '',
    name: '',
  };
}

export function formatDelayKhmer(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds || 0));
  if (safe === 0) return 'ភ្លាមៗ';
  if (safe < 60) return `${safe} វិនាទី`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (rem === 0) return `${mins} នាទី`;
  return `${mins} នាទី ${rem} វិនាទី`;
}

export function stepTypeLabel(type: ChatBotStepType): string {
  if (type === 'image') return 'រូបភាព';
  if (type === 'audio') return 'សំឡេង';
  if (type === 'video') return 'វីដេអូ';
  return 'Text';
}

export function getBotSteps(bot: ChatBot): ChatBotStep[] {
  if (Array.isArray(bot.steps) && bot.steps.length > 0) {
    return bot.steps.filter((s) => {
      if (s.type === 'text') return Boolean((s.text || '').trim());
      if (s.type === 'video') return Boolean((s.url || '').trim());
      return Boolean((s.dataUrl || '').trim() || (s.url || '').trim());
    });
  }

  // Backward compatibility for legacy single-message Bots
  const legacy: ChatBotStep[] = [];
  if ((bot.text || '').trim()) {
    legacy.push({
      id: `${bot.id}_text`,
      type: 'text',
      delaySeconds: 0,
      text: bot.text,
      dataUrl: '',
      url: '',
      name: '',
    });
  }
  if (bot.imageDataUrl || bot.imageUrl) {
    legacy.push({
      id: `${bot.id}_image`,
      type: 'image',
      delaySeconds: 0,
      text: '',
      dataUrl: bot.imageDataUrl || '',
      url: bot.imageDataUrl ? '' : bot.imageUrl || '',
      name: bot.title || 'image',
    });
  }
  if (bot.audioDataUrl || bot.audioUrl) {
    legacy.push({
      id: `${bot.id}_audio`,
      type: 'audio',
      delaySeconds: 0,
      text: '',
      dataUrl: bot.audioDataUrl || '',
      url: bot.audioDataUrl ? '' : bot.audioUrl || '',
      name: bot.audioName || 'Voice',
    });
  }
  if (bot.videoUrl) {
    legacy.push({
      id: `${bot.id}_video`,
      type: 'video',
      delaySeconds: 0,
      text: '',
      dataUrl: '',
      url: bot.videoUrl,
      name: bot.videoName || 'Video',
    });
  }
  return legacy;
}

export function stepToReplyPayload(step: ChatBotStep): {
  message: string;
  attachments: ReplyAttachmentInput[];
} {
  if (step.type === 'text') {
    return {
      message: (step.text || '').trim(),
      attachments: [],
    };
  }
  if (step.type === 'image') {
    return {
      message: '',
      attachments: [
        step.dataUrl
          ? { type: 'image', dataUrl: step.dataUrl, name: step.name || 'image.jpg' }
          : { type: 'image', url: step.url, name: step.name || 'image' },
      ],
    };
  }
  if (step.type === 'audio') {
    return {
      message: '',
      attachments: [
        step.dataUrl
          ? { type: 'audio', dataUrl: step.dataUrl, name: step.name || 'voice.mp3' }
          : { type: 'audio', url: step.url, name: step.name || 'Voice' },
      ],
    };
  }
  return {
    message: '',
    attachments: [{ type: 'video', url: step.url, name: step.name || 'Video' }],
  };
}

export function estimateStepsBytes(steps: ChatBotStep[]): number {
  let total = 0;
  for (const s of steps) {
    total += (s.text || '').length + (s.dataUrl || '').length + (s.url || '').length + (s.name || '').length + 64;
  }
  return total;
}

export function getTotalSequenceDelaySeconds(steps: ChatBotStep[]): number {
  return steps.reduce((sum, s) => sum + Math.max(0, Math.round(s.delaySeconds || 0)), 0);
}

export function getBotPageIds(bot: Pick<ChatBot, 'pageId' | 'pageIds'>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  if (Array.isArray(bot.pageIds) && bot.pageIds.length > 0) {
    for (const raw of bot.pageIds) {
      const cleaned = typeof raw === 'string' ? raw.trim() : '';
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        result.push(cleaned);
      }
    }
    return result;
  }
  const legacy = (bot.pageId || '').trim();
  if (legacy) {
    return [legacy];
  }
  return [];
}

export function botAppliesToPage(
  bot: Pick<ChatBot, 'pageId' | 'pageIds'>,
  targetPageId: string,
): boolean {
  const ids = getBotPageIds(bot);
  if (ids.length === 0) return true;
  if (!targetPageId) return false;
  return ids.includes(targetPageId);
}

export function formatBotScopeLabel(
  bot: Pick<ChatBot, 'pageId' | 'pageIds' | 'pageName'>,
  pages: Array<{ id: string; name: string }>,
): { label: string; fullLabel: string; count: number; isGlobal: boolean } {
  const ids = getBotPageIds(bot);
  if (ids.length === 0) {
    return {
      label: 'គ្រប់ Page',
      fullLabel: 'គ្រប់ Page ទាំងអស់',
      count: 0,
      isGlobal: true,
    };
  }
  const pageNameMap = new Map(pages.map((p) => [p.id, p.name]));
  const names = ids.map((id, idx) => {
    const found = pageNameMap.get(id);
    if (found) return found;
    if (idx === 0 && bot.pageName) return bot.pageName;
    return 'Page';
  });
  const fullLabel = names.join(', ');
  if (names.length === 1) {
    return { label: names[0], fullLabel, count: 1, isGlobal: false };
  }
  if (names.length === 2) {
    return { label: `${names[0]}, ${names[1]}`, fullLabel, count: 2, isGlobal: false };
  }
  return {
    label: `${names[0]}, ${names[1]} +${names.length - 2}`,
    fullLabel,
    count: names.length,
    isGlobal: false,
  };
}


