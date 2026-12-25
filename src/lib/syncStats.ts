import { getTodayDateString } from './dateUtils';
import type { SyncSourceStats } from '../types/report';

const STORAGE_PREFIX = 'pagepulse_sync_source_stats_v1_';

export function createEmptySyncSourceStats(date: string = getTodayDateString()): SyncSourceStats {
  return {
    date,
    webhookEvents: 0,
    liveNameEnrichPulls: 0,
    liveNameEnrichRecords: 0,
    manualSyncPulls: 0,
    manualSyncRecords: 0,
    lastWebhookAt: null,
    lastLiveEnrichAt: null,
    lastManualSyncAt: null,
    lastManualDays: 1,
  };
}

export function loadSyncSourceStats(uid: string): SyncSourceStats {
  const today = getTodayDateString();
  if (!uid) return createEmptySyncSourceStats(today);
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return createEmptySyncSourceStats(today);
    const parsed = JSON.parse(raw) as Partial<SyncSourceStats>;
    if (!parsed || parsed.date !== today) {
      return createEmptySyncSourceStats(today);
    }
    return {
      date: today,
      webhookEvents: Math.max(0, Math.floor(Number(parsed.webhookEvents) || 0)),
      liveNameEnrichPulls: Math.max(0, Math.floor(Number(parsed.liveNameEnrichPulls) || 0)),
      liveNameEnrichRecords: Math.max(0, Math.floor(Number(parsed.liveNameEnrichRecords) || 0)),
      manualSyncPulls: Math.max(0, Math.floor(Number(parsed.manualSyncPulls) || 0)),
      manualSyncRecords: Math.max(0, Math.floor(Number(parsed.manualSyncRecords) || 0)),
      lastWebhookAt: typeof parsed.lastWebhookAt === 'string' ? parsed.lastWebhookAt : null,
      lastLiveEnrichAt: typeof parsed.lastLiveEnrichAt === 'string' ? parsed.lastLiveEnrichAt : null,
      lastManualSyncAt: typeof parsed.lastManualSyncAt === 'string' ? parsed.lastManualSyncAt : null,
      lastManualDays: Math.max(1, Math.min(31, Math.floor(Number(parsed.lastManualDays) || 1))),
    };
  } catch {
    return createEmptySyncSourceStats(today);
  }
}

export function saveSyncSourceStats(uid: string, stats: SyncSourceStats): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${uid}`, JSON.stringify(stats));
  } catch {
    // Ignore storage quota issues
  }
}
