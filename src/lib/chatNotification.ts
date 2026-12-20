const SOUND_ALERT_STORAGE_KEY = 'pagepulse_sound_alert_enabled';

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

export async function playNewChatVoiceAlert(details: {
  actorName: string;
  pageName: string;
}): Promise<void> {
  if (typeof window === 'undefined' || !isSoundAlertEnabled()) return;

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
      playCrispChime(ctx);
    }
  }

  try {
    if ('speechSynthesis' in window && typeof window.SpeechSynthesisUtterance !== 'undefined') {
      const synth = window.speechSynthesis;
      synth.cancel();

      const voices = synth.getVoices();
      const kmVoice = voices.find((v) => v.lang.toLowerCase().startsWith('km'));
      const safeActor = (details.actorName || '').trim() || 'អតិថិជន';
      const safePage = (details.pageName || '').trim() || 'Page';

      const utterance = new window.SpeechSynthesisUtterance(
        kmVoice
          ? `មានឆាតថ្មីចូលពី ${safeActor} លើ ${safePage}`
          : `New incoming chat from ${safeActor} on ${safePage}`,
      );
      if (kmVoice) {
        utterance.voice = kmVoice;
        utterance.lang = kmVoice.lang;
      } else {
        utterance.lang = 'en-US';
      }
      utterance.rate = 1.08;
      utterance.pitch = 1.05;
      utterance.volume = 0.95;

      window.setTimeout(() => {
        try {
          synth.speak(utterance);
        } catch {
          // Ignore speech synthesis errors
        }
      }, 220);
    }
  } catch {
    // Ignore speech synthesis errors
  }
}
