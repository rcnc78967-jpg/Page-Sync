import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

export const MASTER_DEVELOPER_EMAIL = 'darahouthr@gmail.com';
export const FREE_TRIAL_DAYS = 15;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const FREE_TRIAL_MS = FREE_TRIAL_DAYS * DAY_MS;
const DEVELOPER_MAX_EXPIRES_MS = 4070908800000; // 2099-01-01 UTC (safely under rules cap)

const USER_LICENSES_COLLECTION = 'userLicenses';
const APP_CONFIG_COLLECTION = 'appConfig';
const DEVELOPER_CONFIG_DOC_ID = 'developer';

export type LicenseStatus = 'active' | 'disabled';
export type LicensePlan = 'trial' | 'paid' | 'developer';

export interface UserLicense {
  userId: string;
  email: string;
  displayName: string;
  photoURL: string;
  status: LicenseStatus;
  plan: LicensePlan;
  trialStartedAtMs: number;
  expiresAtMs: number;
  note: string;
  lastLoginAtMs: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface DeveloperContactConfig {
  telegramUrl: string;
  telegramHandle: string;
  supportNote: string;
  updatedBy: string;
  updatedAt: unknown;
}

export interface LicenseEvaluation {
  allowed: boolean;
  reason: 'developer' | 'active' | 'trial' | 'expired' | 'disabled';
  remainingMs: number;
  remainingDays: number;
  expiresAtMs: number;
}

export function isMasterDeveloperEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase() === MASTER_DEVELOPER_EMAIL);
}

export function isMasterDeveloperUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return Boolean(user.emailVerified && isMasterDeveloperEmail(user.email));
}

function sanitizeSafeHttpsUrl(value: string | null | undefined, maxLen: number): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('https://')) return '';
  return trimmed.slice(0, maxLen);
}

function sanitizeShortText(value: string | null | undefined, maxLen: number): string {
  return (value ?? '').trim().slice(0, maxLen);
}

export function normalizeTelegramInput(rawInput: string): {
  url: string;
  handle: string;
  error?: string;
} {
  const raw = rawInput.trim();
  if (!raw) {
    return { url: '', handle: '' };
  }

  let candidate = raw;
  if (candidate.startsWith('@')) {
    const username = candidate.slice(1).trim();
    if (!/^[A-Za-z0-9_]{3,64}$/.test(username)) {
      return {
        url: '',
        handle: '',
        error: 'សូមបញ្ចូល Telegram username ឱ្យត្រឹមត្រូវ (ឧ. @username ឬ https://t.me/username)។',
      };
    }
    return {
      url: `https://t.me/${username}`,
      handle: `@${username}`,
    };
  }

  if (/^(t\.me|telegram\.me)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (/^http:\/\/(t\.me|telegram\.me)\//i.test(candidate)) {
    candidate = candidate.replace(/^http:\/\//i, 'https://');
  } else if (!/^https:\/\//i.test(candidate) && /^[A-Za-z0-9_]{3,64}$/.test(candidate)) {
    return {
      url: `https://t.me/${candidate}`,
      handle: `@${candidate}`,
    };
  }

  if (!/^https:\/\/(t\.me|telegram\.me)\/[A-Za-z0-9_/+\-?=&.%]+$/.test(candidate)) {
    return {
      url: '',
      handle: '',
      error: 'តំណ Telegram ត្រូវតែចាប់ផ្ដើមដោយ https://t.me/ ឬ @username (ឧ. https://t.me/yourname)។',
    };
  }

  if (candidate.length > 300) {
    return {
      url: '',
      handle: '',
      error: 'តំណ Telegram វែងពេក (អតិបរមា 300 តួអក្សរ)។',
    };
  }

  const pathPart = candidate.replace(/^https:\/\/(t\.me|telegram\.me)\//i, '').split(/[?#/]/)[0] ?? '';
  const handle =
    pathPart && !pathPart.startsWith('+') && /^[A-Za-z0-9_]{3,64}$/.test(pathPart)
      ? `@${pathPart}`
      : '';

  return { url: candidate, handle };
}

function mapLicenseDoc(id: string, d: Record<string, unknown>): UserLicense {
  const status: LicenseStatus = d.status === 'disabled' ? 'disabled' : 'active';
  const planRaw = d.plan;
  const plan: LicensePlan =
    planRaw === 'developer' ? 'developer' : planRaw === 'paid' ? 'paid' : 'trial';

  return {
    userId: String(d.userId ?? id),
    email: String(d.email ?? '').toLowerCase(),
    displayName: String(d.displayName ?? ''),
    photoURL: String(d.photoURL ?? ''),
    status,
    plan,
    trialStartedAtMs: Number(d.trialStartedAtMs ?? Date.now()),
    expiresAtMs: Number(d.expiresAtMs ?? Date.now()),
    note: String(d.note ?? ''),
    lastLoginAtMs: Number(d.lastLoginAtMs ?? Date.now()),
    createdAt: d.createdAt ?? null,
    updatedAt: d.updatedAt ?? null,
  };
}

export function evaluateLicenseAccess(
  license: UserLicense | null,
  isMasterDev: boolean,
  nowMs: number = Date.now(),
): LicenseEvaluation {
  if (isMasterDev) {
    return {
      allowed: true,
      reason: 'developer',
      remainingMs: Number.MAX_SAFE_INTEGER,
      remainingDays: 9999,
      expiresAtMs: DEVELOPER_MAX_EXPIRES_MS,
    };
  }

  if (!license) {
    return {
      allowed: false,
      reason: 'expired',
      remainingMs: 0,
      remainingDays: 0,
      expiresAtMs: 0,
    };
  }

  if (license.status === 'disabled') {
    return {
      allowed: false,
      reason: 'disabled',
      remainingMs: Math.max(0, license.expiresAtMs - nowMs),
      remainingDays: Math.max(0, Math.ceil((license.expiresAtMs - nowMs) / DAY_MS)),
      expiresAtMs: license.expiresAtMs,
    };
  }

  const remainingMs = license.expiresAtMs - nowMs;
  if (remainingMs <= 0) {
    return {
      allowed: false,
      reason: 'expired',
      remainingMs: 0,
      remainingDays: 0,
      expiresAtMs: license.expiresAtMs,
    };
  }

  return {
    allowed: true,
    reason: license.plan === 'trial' ? 'trial' : 'active',
    remainingMs,
    remainingDays: Math.max(1, Math.ceil(remainingMs / DAY_MS)),
    expiresAtMs: license.expiresAtMs,
  };
}

export function formatLicenseDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatLicenseDateInputValue(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : Date.now();
  const d = new Date(safeMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

async function fetchServerNowMs(): Promise<number> {
  try {
    const res = await fetch('/api/health', { method: 'GET', cache: 'no-store' });
    const headerDate = res.headers.get('date');
    if (headerDate) {
      const parsed = Date.parse(headerDate);
      if (Number.isFinite(parsed) && parsed > 1700000000000) {
        return parsed;
      }
    }
  } catch {
    // Fallback to client clock when offline/unreachable
  }
  return Date.now();
}

export async function ensureUserLicense(user: User): Promise<UserLicense> {
  const email = (user.email ?? '').trim().toLowerCase();
  if (!email) {
    throw new Error('គណនី Google នេះមិនមានអាសយដ្ឋាន Gmail ទេ។');
  }

  const ref = doc(db, USER_LICENSES_COLLECTION, user.uid);
  const isDev = isMasterDeveloperUser(user);
  const nowMs = await fetchServerNowMs();
  const safeName = sanitizeShortText(user.displayName, 120);
  const safePhoto = sanitizeSafeHttpsUrl(user.photoURL, 500);

  let snap;
  try {
    snap = await getDocFromServer(ref);
  } catch {
    snap = await getDoc(ref);
  }

  if (!snap.exists()) {
    const trialStartedAtMs = Math.floor(nowMs);
    const expiresAtMs = isDev ? DEVELOPER_MAX_EXPIRES_MS : trialStartedAtMs + FREE_TRIAL_MS;
    const payload = {
      userId: user.uid,
      email,
      displayName: safeName,
      photoURL: safePhoto,
      status: 'active' as LicenseStatus,
      plan: (isDev ? 'developer' : 'trial') as LicensePlan,
      trialStartedAtMs,
      expiresAtMs,
      note: isDev ? 'Master Developer Account' : '',
      lastLoginAtMs: trialStartedAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(ref, payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${USER_LICENSES_COLLECTION}/${user.uid}`);
    }
    return mapLicenseDoc(user.uid, payload);
  }

  const existingData = snap.data() as Record<string, unknown>;
  try {
    await updateDoc(ref, {
      displayName: safeName,
      photoURL: safePhoto,
      lastLoginAtMs: Math.floor(nowMs),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not refresh lastLoginAtMs on userLicense:', error);
  }
  return mapLicenseDoc(snap.id, {
    ...existingData,
    displayName: safeName,
    photoURL: safePhoto,
    lastLoginAtMs: Math.floor(nowMs),
  });
}

export function subscribeMyLicense(
  uid: string,
  onData: (license: UserLicense | null) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const ref = doc(db, USER_LICENSES_COLLECTION, uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapLicenseDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `${USER_LICENSES_COLLECTION}/${uid}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export function subscribeAllUserLicenses(
  onData: (licenses: UserLicense[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(collection(db, USER_LICENSES_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) =>
        mapLicenseDoc(d.id, d.data() as Record<string, unknown>),
      );
      items.sort((a, b) => {
        if (a.plan === 'developer' && b.plan !== 'developer') return -1;
        if (b.plan === 'developer' && a.plan !== 'developer') return 1;
        return b.lastLoginAtMs - a.lastLoginAtMs;
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, USER_LICENSES_COLLECTION);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function updateUserLicenseByDeveloper(
  targetUserId: string,
  patch: {
    status?: LicenseStatus;
    plan?: LicensePlan;
    expiresAtMs?: number;
    note?: string;
  },
): Promise<void> {
  const ref = doc(db, USER_LICENSES_COLLECTION, targetUserId);
  const updatePayload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.status !== undefined) {
    updatePayload.status = patch.status;
  }
  if (patch.plan !== undefined) {
    updatePayload.plan = patch.plan;
  }
  if (patch.expiresAtMs !== undefined) {
    updatePayload.expiresAtMs = Math.min(
      DEVELOPER_MAX_EXPIRES_MS,
      Math.max(1700000000000, Math.floor(patch.expiresAtMs)),
    );
  }
  if (patch.note !== undefined) {
    updatePayload.note = sanitizeShortText(patch.note, 300);
  }
  try {
    await updateDoc(ref, updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${USER_LICENSES_COLLECTION}/${targetUserId}`);
  }
}

export function subscribeDeveloperConfig(
  onData: (config: DeveloperContactConfig | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const ref = doc(db, APP_CONFIG_COLLECTION, DEVELOPER_CONFIG_DOC_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onData({
        telegramUrl: String(d.telegramUrl ?? ''),
        telegramHandle: String(d.telegramHandle ?? ''),
        supportNote: String(d.supportNote ?? ''),
        updatedBy: String(d.updatedBy ?? ''),
        updatedAt: d.updatedAt ?? null,
      });
    },
    (error) => {
      if (onError) {
        try {
          handleFirestoreError(
            error,
            OperationType.GET,
            `${APP_CONFIG_COLLECTION}/${DEVELOPER_CONFIG_DOC_ID}`,
          );
        } catch (wrapped) {
          onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      }
    },
  );
}

export async function saveDeveloperConfig(
  developerUid: string,
  input: { telegramInput: string; supportNote: string },
): Promise<DeveloperContactConfig> {
  const normalized = normalizeTelegramInput(input.telegramInput);
  if (normalized.error) {
    throw new Error(normalized.error);
  }
  const supportNote = sanitizeShortText(input.supportNote, 300);
  const ref = doc(db, APP_CONFIG_COLLECTION, DEVELOPER_CONFIG_DOC_ID);
  const payload = {
    telegramUrl: normalized.url,
    telegramHandle: normalized.handle,
    supportNote,
    updatedBy: developerUid,
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload, { merge: false });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `${APP_CONFIG_COLLECTION}/${DEVELOPER_CONFIG_DOC_ID}`,
    );
  }
  return {
    telegramUrl: normalized.url,
    telegramHandle: normalized.handle,
    supportNote,
    updatedBy: developerUid,
    updatedAt: new Date().toISOString(),
  };
}
