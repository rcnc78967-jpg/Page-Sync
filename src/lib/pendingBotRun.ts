export interface PendingBotRun {
  botId: string;
  botTitle: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  interactionId: string;
  externalId: string;
  recipientId: string;
  actorId: string;
  customerName: string;
  nextStepIndex: number;
  totalSteps: number;
  inFlight: boolean;
  savedAtMs: number;
}

const STORAGE_KEY = 'pagepulse_pending_bot_run_v1';
const PENDING_RUN_TTL_MS = 15 * 60 * 1000; // 15 minutes

declare global {
  interface Window {
    __PAGEPULSE_BOT_RUNNING__?: boolean;
  }
}

const activeBotRunOwners = new Set<string>();

export function setBotRunActive(ownerKey: string, active: boolean): void {
  if (active) {
    activeBotRunOwners.add(ownerKey);
  } else {
    activeBotRunOwners.delete(ownerKey);
  }
  if (typeof window !== 'undefined') {
    window.__PAGEPULSE_BOT_RUNNING__ = activeBotRunOwners.size > 0;
  }
}

export function isAnyBotRunActive(): boolean {
  return activeBotRunOwners.size > 0 || (typeof window !== 'undefined' && Boolean(window.__PAGEPULSE_BOT_RUNNING__));
}

export function savePendingBotRun(run: Omit<PendingBotRun, 'savedAtMs'>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (run.nextStepIndex >= run.totalSteps || run.totalSteps <= 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const payload: PendingBotRun = {
      ...run,
      savedAtMs: Date.now(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getPendingBotRun(): PendingBotRun | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingBotRun>;
    if (
      !parsed ||
      typeof parsed.botId !== 'string' ||
      typeof parsed.interactionId !== 'string' ||
      typeof parsed.externalId !== 'string' ||
      typeof parsed.fbPageId !== 'string' ||
      typeof parsed.nextStepIndex !== 'number' ||
      typeof parsed.totalSteps !== 'number' ||
      typeof parsed.savedAtMs !== 'number'
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (
      Date.now() - parsed.savedAtMs > PENDING_RUN_TTL_MS ||
      parsed.nextStepIndex < 0 ||
      parsed.nextStepIndex >= parsed.totalSteps
    ) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      botId: parsed.botId,
      botTitle: typeof parsed.botTitle === 'string' ? parsed.botTitle : 'Chat Bot',
      pageId: typeof parsed.pageId === 'string' ? parsed.pageId : '',
      fbPageId: parsed.fbPageId,
      pageName: typeof parsed.pageName === 'string' ? parsed.pageName : 'Facebook Page',
      interactionId: parsed.interactionId,
      externalId: parsed.externalId,
      recipientId: typeof parsed.recipientId === 'string' ? parsed.recipientId : '',
      actorId: typeof parsed.actorId === 'string' ? parsed.actorId : '',
      customerName: typeof parsed.customerName === 'string' ? parsed.customerName : 'អតិថិជន',
      nextStepIndex: parsed.nextStepIndex,
      totalSteps: parsed.totalSteps,
      inFlight: Boolean(parsed.inFlight),
      savedAtMs: parsed.savedAtMs,
    };
  } catch {
    return null;
  }
}

export function clearPendingBotRun(matchBotId?: string, matchInteractionId?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (matchBotId || matchInteractionId) {
      const current = getPendingBotRun();
      if (!current) return;
      if (matchBotId && current.botId !== matchBotId) return;
      if (matchInteractionId && current.interactionId !== matchInteractionId) return;
    }
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
