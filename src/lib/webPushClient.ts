import { supabase } from './supabase';

export interface WebPushStatus {
  supported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  permission: NotificationPermission | 'unsupported';
  serverConfigured: boolean;
  subscribed: boolean;
  notifyChat: boolean;
  notifyComment: boolean;
  tableMissing: boolean;
  endpoint: string;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  if (!supabase) return {};
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

function detectDeviceEnvironment(): {
  supported: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  permission: NotificationPermission | 'unsupported';
} {
  if (typeof window === 'undefined') {
    return { supported: false, isIOS: false, isStandalone: false, permission: 'unsupported' };
  }
  const ua = window.navigator.userAgent.toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  const supported =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  const permission: NotificationPermission | 'unsupported' =
    'Notification' in window ? Notification.permission : 'unsupported';
  return { supported, isIOS, isStandalone, permission };
}

function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent;
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/windows/i.test(ua)) return 'Windows';
  if (/mac os/i.test(ua)) return 'macOS';
  return 'Web Browser';
}

export async function fetchWebPushStatus(): Promise<WebPushStatus> {
  const env = detectDeviceEnvironment();
  let serverConfigured = false;
  try {
    const cfgRes = await fetch('/api/push/config', { cache: 'no-store' });
    if (cfgRes.ok) {
      const cfg = (await cfgRes.json()) as { configured?: boolean };
      serverConfigured = Boolean(cfg.configured);
    }
  } catch {
    serverConfigured = false;
  }

  if (!env.supported) {
    return {
      ...env,
      serverConfigured,
      subscribed: false,
      notifyChat: true,
      notifyComment: true,
      tableMissing: false,
      endpoint: '',
    };
  }

  let endpoint = '';
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const existingSub = await reg?.pushManager.getSubscription();
    endpoint = existingSub?.endpoint || '';
  } catch {
    endpoint = '';
  }

  if (!endpoint) {
    return {
      ...env,
      serverConfigured,
      subscribed: false,
      notifyChat: true,
      notifyComment: true,
      tableMissing: false,
      endpoint: '',
    };
  }

  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch(
      `/api/push/status?endpoint=${encodeURIComponent(endpoint)}`,
      { headers: { ...authHeaders }, cache: 'no-store' },
    );
    if (res.ok) {
      const data = (await res.json()) as {
        subscribed?: boolean;
        notifyChat?: boolean;
        notifyComment?: boolean;
        tableMissing?: boolean;
      };
      return {
        ...env,
        serverConfigured,
        subscribed: Boolean(data.subscribed),
        notifyChat: data.notifyChat !== false,
        notifyComment: data.notifyComment !== false,
        tableMissing: Boolean(data.tableMissing),
        endpoint,
      };
    }
  } catch {
    // Ignore transient status fetch failure
  }

  return {
    ...env,
    serverConfigured,
    subscribed: false,
    notifyChat: true,
    notifyComment: true,
    tableMissing: false,
    endpoint,
  };
}

export async function enableWebPushOnDevice(opts?: {
  notifyChat?: boolean;
  notifyComment?: boolean;
}): Promise<{
  ok: boolean;
  endpoint?: string;
  tableMissing?: boolean;
  error?: string;
}> {
  const env = detectDeviceEnvironment();
  if (!env.supported) {
    return {
      ok: false,
      error: env.isIOS && !env.isStandalone
        ? 'នៅលើ iPhone/iPad សូមចុច Share → Add to Home Screen ជាមុនសិន ទើបអាចបើក Web Push បាន។'
        : 'Browser នេះមិនគាំទ្រ Web Push Notification ទេ។',
    };
  }

  let publicKey = '';
  try {
    const cfgRes = await fetch('/api/push/config', { cache: 'no-store' });
    const cfg = (await cfgRes.json().catch(() => ({}))) as {
      configured?: boolean;
      publicKey?: string;
    };
    if (!cfg.configured || !cfg.publicKey) {
      return {
        ok: false,
        error: 'មិនទាន់កំណត់ VAPID_PUBLIC_KEY និង VAPID_PRIVATE_KEY លើ Server ទេ។',
      };
    }
    publicKey = cfg.publicKey;
  } catch {
    return { ok: false, error: 'មិនអាចទាញការកំណត់ Web Push ពី Server បានទេ។' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      error: 'អ្នកមិនបានអនុញ្ញាត Notification លើ Browser ទេ។ សូមបើក Allow ក្នុងការកំណត់ Browser ហើយសាកម្ដងទៀត។',
    };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        subscription: subscription.toJSON(),
        notifyChat: opts?.notifyChat ?? true,
        notifyComment: opts?.notifyComment ?? true,
        deviceLabel: getDeviceLabel(),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      tableMissing?: boolean;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        tableMissing: Boolean(data.tableMissing),
        error: data.error || 'មិនអាចរក្សាទុក Web Push បានទេ។',
      };
    }
    return { ok: true, endpoint: subscription.endpoint };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'មិនអាចចុះឈ្មោះ Web Push បានទេ។',
    };
  }
}

export async function disableWebPushOnDevice(): Promise<{
  ok: boolean;
  error?: string;
}> {
  const env = detectDeviceEnvironment();
  if (!env.supported) return { ok: true };

  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    const endpoint = sub?.endpoint || '';
    if (sub) {
      await sub.unsubscribe().catch(() => false);
    }
    if (endpoint) {
      const authHeaders = await getBearerHeaders();
      await fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({ endpoint }),
      });
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'មិនអាចបិទ Web Push បានទេ។',
    };
  }
}

export async function updateWebPushPrefsOnDevice(
  endpoint: string,
  prefs: { notifyChat?: boolean; notifyComment?: boolean },
): Promise<{ ok: boolean; error?: string }> {
  if (!endpoint) return { ok: false, error: 'Missing subscription' };
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/push/preferences', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({ endpoint, ...prefs }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'មិនអាចរក្សាទុកជម្រើស Web Push បានទេ។' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
}

export async function sendTestWebPushNotification(): Promise<{
  ok: boolean;
  error?: string;
  tableMissing?: boolean;
}> {
  try {
    const authHeaders = await getBearerHeaders();
    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      tableMissing?: boolean;
    };
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        tableMissing: Boolean(data.tableMissing),
        error: data.error || 'មិនអាចផ្ញើសារសាកល្បង Web Push បានទេ។',
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'មិនអាចភ្ជាប់ទៅ Server បានទេ។' };
  }
}
