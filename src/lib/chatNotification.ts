const SOUND_ALERT_STORAGE_KEY = 'pagepulse_sound_alert_enabled';
const COMMENT_SOUND_ALERT_STORAGE_KEY = 'pagepulse_comment_sound_alert_enabled';

let sharedAudioContext: AudioContext | null = null;
let listenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    try {
      sharedAudioContext = new AudioCtx();
    } catch {
      return null;
    }
  }
  return sharedAudioContext;
}

export function isSoundAlertEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SOUND_ALERT_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setSoundAlertEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_ALERT_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage error
  }
}

export function isCommentSoundAlertEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(COMMENT_SOUND_ALERT_STORAGE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setCommentSoundAlertEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(COMMENT_SOUND_ALERT_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage error
  }
}

export async function unlockAudioNotifications(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

export function attachAudioUnlockListeners(): () => void {
  if (typeof window === 'undefined' || listenersAttached) {
    return () => {};
  }
  listenersAttached = true;

  const handleGesture = () => {
    void unlockAudioNotifications();
  };

  window.addEventListener('pointerdown', handleGesture, { passive: true });
  window.addEventListener('keydown', handleGesture, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', handleGesture);
    window.removeEventListener('keydown', handleGesture);
    listenersAttached = false;
  };
}

function playCrispChime(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 880, start: 0, duration: 0.14, gain: 0.22 },
      { freq: 1174.66, start: 0.11, duration: 0.16, gain: 0.24 },
      { freq: 1567.98, start: 0.23, duration: 0.28, gain: 0.26 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gainNode.gain.setValueAtTime(0.0001, now + note.start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.02);
    }
  } catch {
    // Ignore Web Audio errors
  }
}

/**
 * Distinct warm double-bell chime for incoming Page Comments so responders
 * immediately tell Comment apart from Chat's bright ascending triangle ping.
 */
function playCommentChime(ctx: AudioContext): void {
  try {
    const now = ctx.currentTime;
    const notes = [
      { freq: 659.25, start: 0, duration: 0.22, gain: 0.24 }, // E5
      { freq: 493.88, start: 0.17, duration: 0.24, gain: 0.22 }, // B4
      { freq: 659.25, start: 0.36, duration: 0.32, gain: 0.26 }, // E5 soft confirm
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.start);

      gainNode.gain.setValueAtTime(0.0001, now + note.start);
      gainNode.gain.exponentialRampToValueAtTime(note.gain, now + note.start + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + note.start + note.duration);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(now + note.start);
      osc.stop(now + note.start + note.duration + 0.03);
    }
  } catch {
    // Ignore Web Audio errors
  }
}

export type AlertVoiceLang = 'km' | 'en' | 'ko';

interface SpeechSegment {
  text: string;
  lang: AlertVoiceLang;
}

const KHMER_CHAR_RE = /[\u1780-\u17FF\u19E0-\u19FF]/;
const HANGUL_CHAR_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/;
const LATIN_CHAR_RE = /[A-Za-z]/;
const KHMER_GLOBAL_RE = /[\u1780-\u17FF\u19E0-\u19FF]/g;
const HANGUL_GLOBAL_RE = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g;
const LATIN_GLOBAL_RE = /[A-Za-z]/g;

const PLACEHOLDER_CUSTOMER_NAMES = new Set([
  'អតិថិជន',
  'អតិថិជនថ្មី',
  'អតិថិជន Messenger',
  'អ្នកប្រើប្រាស់ (A)',
  'អ្នកប្រើប្រាស់ Facebook',
  'customer',
  'facebook user',
  'messenger user',
]);

const PLACEHOLDER_PAGE_NAMES = new Set(['page', 'facebook page']);

let activePlaybackToken = 0;
let activeSegmentTimer: number | null = null;
let voicesListenerAttached = false;
let cachedVoices: SpeechSynthesisVoice[] = [];

function clearSegmentTimer(): void {
  if (activeSegmentTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeSegmentTimer);
    activeSegmentTimer = null;
  }
}

function getSpeechSynth(): SpeechSynthesis | null {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof window.SpeechSynthesisUtterance === 'undefined'
  ) {
    return null;
  }
  return window.speechSynthesis;
}

function ensureVoicesListener(synth: SpeechSynthesis): void {
  if (voicesListenerAttached) return;
  voicesListenerAttached = true;
  const refresh = () => {
    try {
      const list = synth.getVoices();
      if (list.length > 0) cachedVoices = list;
    } catch {
      // Ignore voice list errors
    }
  };
  refresh();
  try {
    synth.addEventListener('voiceschanged', refresh);
  } catch {
    // Older browsers may not support addEventListener on speechSynthesis
  }
}

async function waitForVoices(synth: SpeechSynthesis, timeoutMs = 300): Promise<SpeechSynthesisVoice[]> {
  ensureVoicesListener(synth);
  const immediate = synth.getVoices();
  if (immediate.length > 0) {
    cachedVoices = immediate;
    return immediate;
  }
  if (cachedVoices.length > 0) return cachedVoices;

  return new Promise<SpeechSynthesisVoice[]>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      try {
        synth.removeEventListener('voiceschanged', onVoicesChanged);
      } catch {
        // Ignore
      }
      const list = synth.getVoices();
      if (list.length > 0) cachedVoices = list;
      resolve(cachedVoices);
    };
    const onVoicesChanged = () => finish();
    try {
      synth.addEventListener('voiceschanged', onVoicesChanged);
    } catch {
      // Ignore
    }
    window.setTimeout(finish, timeoutMs);
  });
}

function findBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: AlertVoiceLang,
): SpeechSynthesisVoice | null {
  const exactTargets: Record<AlertVoiceLang, string[]> = {
    km: ['km-kh', 'km'],
    ko: ['ko-kr', 'ko'],
    en: ['en-us', 'en-gb', 'en'],
  };
  const prefix = lang;
  const matching = voices.filter((v) => {
    const code = (v.lang || '').toLowerCase();
    return code === prefix || code.startsWith(`${prefix}-`) || code.startsWith(`${prefix}_`);
  });
  if (matching.length === 0) return null;

  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    const code = (v.lang || '').toLowerCase().replace('_', '-');
    const name = (v.name || '').toLowerCase();
    let score = 0;
    if (exactTargets[lang].includes(code)) score += 30;
    if (v.default) score += 8;
    if (v.localService) score += 4;
    if (name.includes('natural') || name.includes('neural') || name.includes('premium')) score += 12;
    if (name.includes('google')) score += 10;
    if (name.includes('microsoft')) score += 8;
    return score;
  };

  return [...matching].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
}

export function getAvailableAlertVoiceLanguages(): Record<AlertVoiceLang, boolean> {
  const synth = getSpeechSynth();
  if (!synth) return { km: false, en: false, ko: false };
  ensureVoicesListener(synth);
  const voices = synth.getVoices();
  const list = voices.length > 0 ? voices : cachedVoices;
  return {
    km: Boolean(findBestVoice(list, 'km')),
    en: Boolean(findBestVoice(list, 'en')),
    ko: Boolean(findBestVoice(list, 'ko')),
  };
}

function sanitizeForSpeech(raw: string): string {
  // Keep Khmer, Korean Hangul, Latin letters, digits, spaces, and basic hyphens/apostrophes
  const cleaned = (raw || '')
    .replace(/[^\u1780-\u17FF\u19E0-\u19FF\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318FA-Za-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned;
}

function detectDominantLang(text: string): AlertVoiceLang | null {
  if (!text) return null;
  const kmCount = text.match(KHMER_GLOBAL_RE)?.length ?? 0;
  const koCount = text.match(HANGUL_GLOBAL_RE)?.length ?? 0;
  const enCount = text.match(LATIN_GLOBAL_RE)?.length ?? 0;
  if (kmCount === 0 && koCount === 0 && enCount === 0) return null;
  if (kmCount >= koCount && kmCount >= enCount && kmCount > 0) return 'km';
  if (koCount >= enCount && koCount > 0) return 'ko';
  return 'en';
}

function splitMixedScriptRuns(
  text: string,
  voiceMap: Record<AlertVoiceLang, SpeechSynthesisVoice | null>,
): SpeechSegment[] {
  const words = text.split(/\s+/).filter(Boolean);
  const runs: SpeechSegment[] = [];

  for (const word of words) {
    let lang = detectDominantLang(word);
    if (!lang) {
      lang = runs[runs.length - 1]?.lang ?? 'en';
    }
    // Avoid sending unpronounceable scripts to an incompatible fallback voice
    if (!voiceMap[lang]) {
      const latinOnly = word.replace(/[^A-Za-z0-9'-]/g, '').trim();
      if (latinOnly && voiceMap.en) {
        lang = 'en';
        pushMergedSegment(runs, latinOnly, lang);
      }
      continue;
    }
    pushMergedSegment(runs, word, lang);
  }

  return runs;
}

function pushMergedSegment(segments: SpeechSegment[], text: string, lang: AlertVoiceLang): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const last = segments[segments.length - 1];
  if (last && last.lang === lang) {
    last.text = `${last.text} ${trimmed}`;
  } else {
    segments.push({ text: trimmed, lang });
  }
}

function hasScript(text: string, lang: AlertVoiceLang): boolean {
  if (lang === 'km') return KHMER_CHAR_RE.test(text);
  if (lang === 'ko') return HANGUL_CHAR_RE.test(text);
  return LATIN_CHAR_RE.test(text);
}

function getDefaultCustomerLabel(lang: AlertVoiceLang): string {
  if (lang === 'km') return 'អតិថិជន';
  if (lang === 'ko') return '고객';
  return 'a customer';
}

function getDefaultPageLabel(lang: AlertVoiceLang): string {
  if (lang === 'km') return 'ទំព័រ';
  if (lang === 'ko') return '페이지';
  return 'your page';
}

function isReadableWithVoices(
  text: string,
  voiceMap: Record<AlertVoiceLang, SpeechSynthesisVoice | null>,
): boolean {
  if (!text) return false;
  if (hasScript(text, 'km') && voiceMap.km) return true;
  if (hasScript(text, 'ko') && voiceMap.ko) return true;
  if (hasScript(text, 'en') && voiceMap.en) return true;
  return false;
}

function buildSpeechSegments(
  rawActorName: string,
  rawPageName: string,
  voiceMap: Record<AlertVoiceLang, SpeechSynthesisVoice | null>,
  kind: 'chat' | 'comment' = 'chat',
): SpeechSegment[] {
  const cleanActor = sanitizeForSpeech(rawActorName);
  const cleanPage = sanitizeForSpeech(rawPageName);

  const actorIsPlaceholder =
    !cleanActor || PLACEHOLDER_CUSTOMER_NAMES.has(cleanActor.toLowerCase());
  const pageIsPlaceholder =
    !cleanPage || PLACEHOLDER_PAGE_NAMES.has(cleanPage.toLowerCase());

  const actorDominant = actorIsPlaceholder ? null : detectDominantLang(cleanActor);
  const pageDominant = pageIsPlaceholder ? null : detectDominantLang(cleanPage);

  // Pick announcement frame language based on available device voices and dominant scripts
  let frameLang: AlertVoiceLang = 'en';
  if ((actorDominant === 'km' || pageDominant === 'km') && voiceMap.km) {
    frameLang = 'km';
  } else if ((actorDominant === 'ko' || pageDominant === 'ko') && voiceMap.ko) {
    frameLang = 'ko';
  } else if (actorDominant === 'en' || pageDominant === 'en') {
    frameLang = 'en';
  } else if (voiceMap.km) {
    frameLang = 'km';
  } else if (voiceMap.ko && (actorDominant === 'ko' || pageDominant === 'ko')) {
    frameLang = 'ko';
  }

  const resolveNameSegments = (
    raw: string,
    isPlaceholder: boolean,
    role: 'actor' | 'page',
  ): SpeechSegment[] => {
    if (isPlaceholder || !isReadableWithVoices(raw, voiceMap)) {
      return [
        {
          text: role === 'actor' ? getDefaultCustomerLabel(frameLang) : getDefaultPageLabel(frameLang),
          lang: frameLang,
        },
      ];
    }
    const mixed = splitMixedScriptRuns(raw, voiceMap);
    if (mixed.length > 0) return mixed;
    return [
      {
        text: role === 'actor' ? getDefaultCustomerLabel(frameLang) : getDefaultPageLabel(frameLang),
        lang: frameLang,
      },
    ];
  };

  const actorSegments = resolveNameSegments(cleanActor, actorIsPlaceholder, 'actor');
  const pageSegments = resolveNameSegments(cleanPage, pageIsPlaceholder, 'page');
  const hasSpecificPage = !pageIsPlaceholder && isReadableWithVoices(cleanPage, voiceMap);

  const segments: SpeechSegment[] = [];

  if (kind === 'comment') {
    if (frameLang === 'km') {
      pushMergedSegment(segments, 'មានខមិនថ្មីពី', 'km');
      for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
      if (hasSpecificPage) {
        pushMergedSegment(segments, 'នៅលើផេក', 'km');
        for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
      }
    } else if (frameLang === 'ko') {
      for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
      pushMergedSegment(segments, '님이', 'ko');
      if (hasSpecificPage) {
        for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
        pushMergedSegment(segments, '에', 'ko');
      }
      pushMergedSegment(segments, '새 댓글을 남겼습니다', 'ko');
    } else {
      pushMergedSegment(segments, 'New comment from', 'en');
      for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
      if (hasSpecificPage) {
        pushMergedSegment(segments, 'on', 'en');
        for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
      }
    }
    return segments;
  }

  if (frameLang === 'km') {
    pushMergedSegment(segments, 'មានឆាតថ្មីចូលពី', 'km');
    for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
    if (hasSpecificPage) {
      pushMergedSegment(segments, 'នៅលើ', 'km');
      for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
    }
  } else if (frameLang === 'ko') {
    for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
    pushMergedSegment(segments, '님에게서', 'ko');
    if (hasSpecificPage) {
      for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
    }
    pushMergedSegment(segments, '새 채팅이 도착했습니다', 'ko');
  } else {
    pushMergedSegment(segments, 'New incoming chat from', 'en');
    for (const seg of actorSegments) pushMergedSegment(segments, seg.text, seg.lang);
    if (hasSpecificPage) {
      pushMergedSegment(segments, 'on', 'en');
      for (const seg of pageSegments) pushMergedSegment(segments, seg.text, seg.lang);
    }
  }

  return segments;
}

const LOCALE_BY_LANG: Record<AlertVoiceLang, string> = {
  km: 'km-KH',
  ko: 'ko-KR',
  en: 'en-US',
};

const RATE_BY_LANG: Record<AlertVoiceLang, number> = {
  km: 0.98,
  ko: 1.02,
  en: 1.05,
};

const COMMENT_RATE_BY_LANG: Record<AlertVoiceLang, number> = {
  km: 0.93,
  ko: 0.97,
  en: 0.99,
};

function speakSegmentsSequentially(
  synth: SpeechSynthesis,
  segments: SpeechSegment[],
  voiceMap: Record<AlertVoiceLang, SpeechSynthesisVoice | null>,
  token: number,
  kind: 'chat' | 'comment' = 'chat',
): void {
  let index = 0;

  const playNext = () => {
    if (token !== activePlaybackToken) return;
    clearSegmentTimer();
    const segment = segments[index++];
    if (!segment) return;

    const utterance = new window.SpeechSynthesisUtterance(segment.text);
    const chosenVoice = voiceMap[segment.lang];
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang || LOCALE_BY_LANG[segment.lang];
    } else {
      utterance.lang = LOCALE_BY_LANG[segment.lang];
    }
    utterance.rate =
      kind === 'comment' ? COMMENT_RATE_BY_LANG[segment.lang] : RATE_BY_LANG[segment.lang];
    utterance.pitch = kind === 'comment' ? 0.88 : 1.05;
    utterance.volume = 0.95;

    let advanced = false;
    const advance = () => {
      if (advanced || token !== activePlaybackToken) return;
      advanced = true;
      clearSegmentTimer();
      playNext();
    };

    utterance.onend = advance;
    utterance.onerror = advance;

    // Safety timer in case a browser forgets to emit onend
    const maxMs = Math.min(8000, Math.max(2500, segment.text.length * 220));
    activeSegmentTimer = window.setTimeout(advance, maxMs);

    try {
      synth.speak(utterance);
    } catch {
      advance();
    }
  };

  playNext();
}

async function playAlertByKind(
  kind: 'chat' | 'comment',
  details: {
    actorName: string;
    pageName: string;
    forceTest?: boolean;
  },
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!details.forceTest) {
    if (kind === 'comment' && !isCommentSoundAlertEnabled()) return;
    if (kind === 'chat' && !isSoundAlertEnabled()) return;
  }

  const ctx = getAudioContext();
  if (ctx) {
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Autoplay blocked before first gesture; still try speechSynthesis below
      }
    }
    if (ctx.state === 'running') {
      if (kind === 'comment') playCommentChime(ctx);
      else playCrispChime(ctx);
    }
  }

  try {
    const synth = getSpeechSynth();
    if (!synth) return;

    const token = ++activePlaybackToken;
    clearSegmentTimer();
    synth.cancel();

    const voices = await waitForVoices(synth, 300);
    if (token !== activePlaybackToken) return;

    const voiceMap: Record<AlertVoiceLang, SpeechSynthesisVoice | null> = {
      km: findBestVoice(voices, 'km'),
      ko: findBestVoice(voices, 'ko'),
      en: findBestVoice(voices, 'en'),
    };

    const segments = buildSpeechSegments(details.actorName, details.pageName, voiceMap, kind);
    if (segments.length === 0) return;

    window.setTimeout(
      () => {
        if (token !== activePlaybackToken) return;
        speakSegmentsSequentially(synth, segments, voiceMap, token, kind);
      },
      kind === 'comment' ? 380 : 220,
    );
  } catch {
    // Ignore speech synthesis errors
  }
}

export async function playNewChatVoiceAlert(details: {
  actorName: string;
  pageName: string;
  forceTest?: boolean;
}): Promise<void> {
  return playAlertByKind('chat', details);
}

export async function playNewCommentVoiceAlert(details: {
  actorName: string;
  pageName: string;
  forceTest?: boolean;
}): Promise<void> {
  return playAlertByKind('comment', details);
}
