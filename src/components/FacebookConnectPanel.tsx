import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  Briefcase3D,
  Check3D,
  Copy3D,
  Link3D,
  Sync3D,
  Unlink3D,
  UserCheck3D,
  Zap3D,
} from './Icons3D';
import {
  getFacebookAuthUrl,
  isTrustedOAuthOrigin,
  subscribeFacebookWebhooks,
  type AssetShareScope,
  type FacebookAccountInfo,
  type FacebookAuthStatus,
  type FacebookBusinessPortfolio,
  type ManagedFacebookPage,
} from '../lib/facebookApi';
import type { FacebookPage } from '../types/report';

interface FacebookConnectPanelProps {
  status: FacebookAuthStatus | null;
  statusError: string | null;
  fbAccount: FacebookAccountInfo | null;
  fbBusinesses: FacebookBusinessPortfolio[];
  managedPages: ManagedFacebookPage[];
  trackedPages: FacebookPage[];
  syncing: boolean;
  syncMessage: string | null;
  onRefreshStatus: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onImportFacebookPage: (fbPage: ManagedFacebookPage) => Promise<void>;
  onImportSelectedFacebookPages: (fbPages: ManagedFacebookPage[]) => Promise<void>;
  onImportAllFacebookPages: () => Promise<void>;
  onSyncNow: (days: number) => Promise<void>;
  onToggleAutoSync: (page: FacebookPage) => Promise<void>;
}

type AssetViewFilter = 'all' | 'business' | 'account';

export function FacebookConnectPanel({
  status,
  statusError,
  fbAccount,
  fbBusinesses,
  managedPages,
  trackedPages,
  syncing,
  syncMessage,
  onRefreshStatus,
  onDisconnect,
  onImportFacebookPage,
  onImportSelectedFacebookPages,
  onImportAllFacebookPages,
  onSyncNow,
  onToggleAutoSync,
}: FacebookConnectPanelProps) {
  const [connecting, setConnecting] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [importingSelected, setImportingSelected] = useState(false);
  const [importingAll, setImportingAll] = useState(false);
  const [refreshingList, setRefreshingList] = useState(false);
  const [assetScope, setAssetScope] = useState<AssetShareScope>('both');
  const [assetFilter, setAssetFilter] = useState<AssetViewFilter>('all');
  const [selectedPageIds, setSelectedPageIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedVerifyToken, setCopiedVerifyToken] = useState(false);
  const [subscribingWebhooks, setSubscribingWebhooks] = useState(false);
  const [webhookMessage, setWebhookMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void onRefreshStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(
          typeof event.data.error === 'string'
            ? event.data.error
            : 'ការភ្ជាប់ Facebook មិនបានសម្រេចទេ។',
        );
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [onRefreshStatus]);

  const linkedByFbId = useMemo(() => {
    const map = new Map<string, FacebookPage>();
    for (const p of trackedPages) {
      if (p.fbPageId) {
        map.set(p.fbPageId, p);
      }
    }
    return map;
  }, [trackedPages]);

  const unlinkedPages = useMemo(
    () => managedPages.filter((p) => !linkedByFbId.has(p.id)),
    [managedPages, linkedByFbId],
  );

  // Clean up selections when pages become linked or disappear
  useEffect(() => {
    setSelectedPageIds((prev) => {
      if (prev.size === 0) return prev;
      const unlinkedIds = new Set(unlinkedPages.map((p) => p.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (unlinkedIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [unlinkedPages]);

  const handleConnect = async (scopeToUse = assetScope) => {
    setError(null);
    setConnecting(true);
    try {
      const url = await getFacebookAuthUrl({ assetScope: scopeToUse });
      const popup = window.open(url, 'oauth_popup', 'width=620,height=740');
      if (!popup) {
        setConnecting(false);
        setError('កម្មវិធីរុករកបានបិទ Pop-up។ សូមអនុញ្ញាត Pop-up ដើម្បីភ្ជាប់ Facebook។');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(() => {
        let isClosed = false;
        try {
          isClosed = popup.closed;
        } catch {
          return;
        }
        if (!isClosed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        void onRefreshStatus();
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការបើកការភ្ជាប់ Facebook');
    }
  };

  const callbackUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/auth/callback`
      : status?.callbackUrl || '';

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/facebook/webhook`
      : status?.webhookUrl || '';

  const handleCopyCallback = async () => {
    if (!callbackUrl) return;
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyWebhookUrl = async () => {
    if (!webhookUrl) return;
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhookUrl(true);
      window.setTimeout(() => setCopiedWebhookUrl(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyVerifyToken = async () => {
    if (!status?.webhookVerifyToken) return;
    try {
      await navigator.clipboard.writeText(status.webhookVerifyToken);
      setCopiedVerifyToken(true);
      window.setTimeout(() => setCopiedVerifyToken(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSubscribeWebhooks = async () => {
    setSubscribingWebhooks(true);
    setWebhookMessage(null);
    try {
      const targetIds = trackedPages
        .filter((p) => p.isActive && Boolean(p.fbPageId))
        .map((p) => p.fbPageId);
      const res = await subscribeFacebookWebhooks(targetIds.length > 0 ? targetIds : undefined);
      if (res.subscribedCount > 0 && res.failedCount === 0) {
        setWebhookMessage({
          kind: 'success',
          text: `បានភ្ជាប់ Real-time Webhook ទៅ ${res.subscribedCount} Page ជោគជ័យ!`,
        });
      } else if (res.subscribedCount > 0) {
        setWebhookMessage({
          kind: 'success',
          text: `បានភ្ជាប់ ${res.subscribedCount} Page ជោគជ័យ (បរាជ័យ ${res.failedCount} Page៖ ${res.errors[0]?.message ?? ''})`,
        });
      } else {
        setWebhookMessage({
          kind: 'error',
          text:
            res.errors[0]?.message ||
            'មិនទាន់អាចភ្ជាប់ Webhook ទៅ Page បានទេ។ សូមប្រាកដថា Callback URL ត្រូវបាន Verify នៅក្នុង Meta App Dashboard ជាមុន។',
        });
      }
      await onRefreshStatus();
    } catch (err) {
      setWebhookMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចភ្ជាប់ Webhook ទៅ Page បានទេ។',
      });
    } finally {
      setSubscribingWebhooks(false);
    }
  };

  const handleImport = async (fbPage: ManagedFacebookPage) => {
    setImportingId(fbPage.id);
    setError(null);
    try {
      await onImportFacebookPage(fbPage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'មិនអាចនាំចូល Page Facebook បានទេ។');
    } finally {
      setImportingId(null);
    }
  };

  const handleImportSelected = async () => {
    const selected = unlinkedPages.filter((p) => selectedPageIds.has(p.id));
    if (selected.length === 0) return;
    setImportingSelected(true);
    setError(null);
    try {
      await onImportSelectedFacebookPages(selected);
      setSelectedPageIds(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'មិនអាចនាំចូល Page ដែលបានជ្រើសរើសបានទេ។',
      );
    } finally {
      setImportingSelected(false);
    }
  };

  const handleImportAll = async () => {
    if (unlinkedPages.length === 0) return;
    setImportingAll(true);
    setError(null);
    try {
      await onImportAllFacebookPages();
      setSelectedPageIds(new Set());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'មិនអាចនាំចូល Page Facebook ទាំងអស់បានទេ។',
      );
    } finally {
      setImportingAll(false);
    }
  };

  const handleRefreshManagedList = async () => {
    setRefreshingList(true);
    setError(null);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshingList(false);
    }
  };

  // Group assets into Business Portfolios and Your Account
  const { businessGroups, accountPages } = useMemo(() => {
    const bizMap = new Map<
      string,
      { id: string; name: string; pages: ManagedFacebookPage[] }
    >();

    for (const biz of fbBusinesses) {
      bizMap.set(biz.id, { id: biz.id, name: biz.name, pages: [] });
    }

    const personalPages: ManagedFacebookPage[] = [];

    for (const page of managedPages) {
      if (page.assetSource === 'business') {
        const key = page.businessId || 'business_default';
        const existing = bizMap.get(key);
        if (existing) {
          existing.pages.push(page);
        } else {
          bizMap.set(key, {
            id: key,
            name: page.businessName || 'Business Portfolio',
            pages: [page],
          });
        }
      } else {
        personalPages.push(page);
      }
    }

    // When filtering specifically by "Your account", also include pages marked inAccount
    const extraAccountPages =
      assetFilter === 'account'
        ? managedPages.filter((p) => p.assetSource === 'business' && p.inAccount)
        : [];

    return {
      businessGroups: Array.from(bizMap.values()),
      accountPages: [...personalPages, ...extraAccountPages],
    };
  }, [fbBusinesses, managedPages, assetFilter]);

  const toggleSingleSelection = (pageId: string) => {
    setSelectedPageIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) {
        next.delete(pageId);
      } else {
        next.add(pageId);
      }
      return next;
    });
  };

  const toggleGroupSelection = (groupPages: ManagedFacebookPage[]) => {
    const groupUnlinkedIds = groupPages
      .filter((p) => !linkedByFbId.has(p.id))
      .map((p) => p.id);
    if (groupUnlinkedIds.length === 0) return;

    setSelectedPageIds((prev) => {
      const allSelected = groupUnlinkedIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allSelected) {
        groupUnlinkedIds.forEach((id) => next.delete(id));
      } else {
        groupUnlinkedIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const selectAllUnlinked = () => {
    if (unlinkedPages.length === 0) return;
    if (selectedPageIds.size === unlinkedPages.length) {
      setSelectedPageIds(new Set());
    } else {
      setSelectedPageIds(new Set(unlinkedPages.map((p) => p.id)));
    }
  };

  const showBusinessSections = assetFilter === 'all' || assetFilter === 'business';
  const showAccountSection = assetFilter === 'all' || assetFilter === 'account';

  const renderPageRow = (fbPage: ManagedFacebookPage, idx = 0) => {
    const linkedPage = linkedByFbId.get(fbPage.id);
    const isChecked = selectedPageIds.has(fbPage.id);

    return (
      <div
        key={fbPage.id}
        className="animate-row-in list-row-animated flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-4 py-3 bg-white"
        style={{ '--stagger': idx } as CSSProperties}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          {!linkedPage ? (
            <input
              type="checkbox"
              checked={isChecked}
              onChange={() => toggleSingleSelection(fbPage.id)}
              aria-label={`ជ្រើសរើស ${fbPage.name}`}
              className="mt-1 sm:mt-0 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
            />
          ) : (
            <Check3D className="w-4 h-4 mt-0.5 sm:mt-0 shrink-0" />
          )}

          <div
            className="min-w-0 cursor-pointer"
            onClick={() => {
              if (!linkedPage) toggleSingleSelection(fbPage.id);
            }}
          >
            <div className="text-sm font-medium text-slate-900 truncate">
              {fbPage.name}
            </div>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
              <span>{fbPage.category}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">ID: {fbPage.id}</span>
              {fbPage.inAccount && fbPage.assetSource === 'business' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[11px] text-slate-500">ក៏មានក្នុង Your account</span>
                </>
              )}
            </div>
          </div>
        </div>

        {linkedPage ? (
          <div className="flex items-center gap-3 shrink-0 pl-7 sm:pl-0">
            <span className="text-xs text-slate-600">
              ភ្ជាប់ទៅ <strong className="text-slate-900">{linkedPage.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => void onToggleAutoSync(linkedPage)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                linkedPage.autoSyncEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {linkedPage.autoSyncEnabled ? 'Auto-Sync: បើក' : 'Auto-Sync: បិទ'}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleImport(fbPage)}
            disabled={importingId === fbPage.id || importingAll || importingSelected}
            className="btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto ml-7 sm:ml-0"
          >
            <Link3D className="w-4 h-4" />
            <span>
              {importingId === fbPage.id ? 'កំពុងភ្ជាប់...' : 'នាំចូល & បើក Auto-Sync'}
            </span>
          </button>
        )}
      </div>
    );
  };

  return (
    <section
      className="animate-card-in card-hover-lift bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      style={{ '--stagger': 0 } as CSSProperties}
    >
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            ភ្ជាប់ Facebook Page ផ្ទាល់ (Auto-Sync ប្រចាំថ្ងៃ)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            ភ្ជាប់ជាមួយ Meta Graph API ដើម្បីទាញចំនួនអ្នកចូល Chat និង Comment រៀងរាល់ថ្ងៃដោយស្វ័យប្រវត្តិ
          </p>
        </div>

        {status?.connected ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void onSyncNow(2)}
              disabled={syncing}
              className="btn-animated inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 shadow-sm"
            >
              <Sync3D className="w-4 h-4" spin={syncing} />
              <span>{syncing ? 'កំពុងទាញទិន្នន័យ...' : 'ទាញទិន្នន័យថ្ងៃនេះ'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSyncNow(7)}
              disabled={syncing}
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              ទាញ ៧ ថ្ងៃចុងក្រោយ
            </button>
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={syncing || connecting}
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              title="បើកផ្ទាំង Select the business assets to share with PagePulse ម្ដងទៀត"
            >
              <Link3D className="w-4 h-4" />
              <span>{connecting ? 'កំពុងបើក...' : 'ជ្រើសរើស Asset ម្ដងទៀត'}</span>
            </button>
            <button
              type="button"
              onClick={() => void onDisconnect()}
              disabled={syncing || connecting}
              className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Unlink3D className="w-4 h-4" />
              ផ្ដាច់ Facebook
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleConnect()}
            disabled={connecting || status === null || !status.configured}
            className="btn-animated inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto shadow-sm"
          >
            <Link3D className="w-4 h-4" />
            <span>
              {connecting
                ? 'កំពុងភ្ជាប់...'
                : status === null && !statusError
                  ? 'កំពុងពិនិត្យ...'
                  : 'ភ្ជាប់គណនី Facebook'}
            </span>
          </button>
        )}
      </div>

      {status?.configured && (
        <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
          <div className="text-xs font-medium text-slate-800">
            Select the business assets to share with PagePulse (ប្រភព Asset ពេលភ្ជាប់ Meta OAuth)៖
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAssetScope('both')}
              className={`btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                assetScope === 'both'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Briefcase3D className="w-4 h-4" />
              <UserCheck3D className="w-4 h-4" />
              <span>ទាំង Business portfolio &amp; Your account (ណែនាំ)</span>
            </button>
            <button
              type="button"
              onClick={() => setAssetScope('business')}
              className={`btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                assetScope === 'business'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Briefcase3D className="w-4 h-4" />
              <span>Business portfolio ប៉ុណ្ណោះ</span>
            </button>
            <button
              type="button"
              onClick={() => setAssetScope('account')}
              className={`btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                assetScope === 'account'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <UserCheck3D className="w-4 h-4" />
              <span>Your account ប៉ុណ្ណោះ</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            ជម្រើស «ទាំង Business portfolio &amp; Your account» នឹងស្នើសុំសិទ្ធិ{' '}
            <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">
              business_management
            </code>{' '}
            និង{' '}
            <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">
              pages_show_list
            </code>{' '}
            ដើម្បីឱ្យអ្នកអាចធីកជ្រើសរើស Page ពីទាំង Business portfolio និង Your account នៅលើផ្ទាំង Facebook។
          </p>
        </div>
      )}

      {(error || statusError) && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <span>{error || statusError}</span>
          {statusError && (
            <button
              type="button"
              onClick={() => void onRefreshStatus()}
              className="text-xs font-medium text-red-800 underline hover:text-red-900 whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              សាកល្បងម្ដងទៀត
            </button>
          )}
        </div>
      )}

      {syncMessage && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${
            syncMessage.includes('ចំណាំ') || syncMessage.includes('មិនទាន់អាច')
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <Check3D className="w-4 h-4 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {status && !status.configured && (
        <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2.5 text-xs text-amber-900">
          <p className="font-medium">
            ត្រូវការកំណត់ Meta App ID និង App Secret ជាមុនសិន ដើម្បីប្រើប្រាស់ការភ្ជាប់ Facebook ដោយផ្ទាល់៖
          </p>
          <ol className="list-decimal list-inside space-y-1 text-amber-800">
            <li>
              បង្កើត App នៅក្នុង Meta for Developers ហើយបើក Facebook Login for Business
            </li>
            <li>
              ដាក់ Valid OAuth Redirect URI ខាងក្រោមទៅក្នុងការកំណត់ Meta App៖
            </li>
          </ol>
          <div className="flex items-center gap-2 bg-white border border-amber-200 rounded-md px-3 py-2">
            <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
              {callbackUrl}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyCallback()}
              className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              {copiedUrl ? <Check3D className="w-4 h-4" /> : <Copy3D className="w-4 h-4" />}
              <span>{copiedUrl ? 'បានចម្លង' : 'ចម្លង'}</span>
            </button>
          </div>
          <p className="text-amber-800">
            បន្ទាប់មកដាក់ <code className="font-mono font-semibold">FACEBOOK_APP_ID</code> និង{' '}
            <code className="font-mono font-semibold">FACEBOOK_APP_SECRET</code> នៅក្នុង Settings &gt; Secrets។
          </p>
        </div>
      )}

      {status?.configured && !status.connected && (
        <details className="text-xs text-slate-600 border-t border-slate-100 pt-3">
          <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900 select-none">
            ជួបបញ្ហាពេលភ្ជាប់ Facebook (Domain 1349048 ឬ Invalid Scopes)? មើលវិធីកំណត់នៅ Meta
          </summary>
          <div className="mt-2.5 p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5 text-slate-700 leading-relaxed">
            <p className="font-medium text-slate-900">
              ១. កំណត់ Domain និង Redirect URI (កែបញ្ហា error_code=1349048)៖
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                ចូលទៅ <strong>Meta for Developers &rarr; App Settings &rarr; Basic &rarr; App Domains</strong> រួចបន្ថែម Domain បច្ចុប្បន្ន៖{' '}
                <code className="font-mono text-[11px] bg-white px-1.5 py-0.5 border border-slate-200 rounded">
                  {typeof window !== 'undefined' ? window.location.hostname : ''}
                </code>
              </li>
              <li>
                ចូលទៅ <strong>Facebook Login &rarr; Settings &rarr; Valid OAuth Redirect URIs</strong> រួចបន្ថែម Link ខាងក្រោម ហើយចុច <strong>Save Changes</strong>៖
              </li>
            </ol>
            <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-3 py-2">
              <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
                {callbackUrl}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCallback()}
                className="btn-animated inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
              >
                {copiedUrl ? <Check3D className="w-4 h-4" /> : <Copy3D className="w-4 h-4" />}
                <span>{copiedUrl ? 'បានចម្លង' : 'ចម្លង'}</span>
              </button>
            </div>

            <p className="font-medium text-slate-900 pt-1">
              ២. បើកសិទ្ធិ Page &amp; Business Permissions (កែបញ្ហា Invalid Scopes)៖
            </p>
            <ol className="list-decimal list-inside space-y-1">
              <li>
                ចូលទៅ <strong>Use cases</strong> រួចជ្រើសរើស Business / Manage everything on your Page (ឬ <strong>Facebook Login for Business</strong>)។
              </li>
              <li>
                ចុច <strong>Customize / Permissions</strong> រួចបន្ថែមសិទ្ធិទាំង ៥ នេះ៖{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_show_list</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_read_engagement</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_messaging</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">pages_read_user_content</code>,{' '}
                <code className="font-mono text-[11px] bg-white px-1 py-0.5 border border-slate-200 rounded">business_management</code>។
              </li>
              <li>
                ប្រសិនបើប្រើ Configuration ID សូមដាក់លេខសម្គាល់ទៅក្នុង Secret ឈ្មោះ{' '}
                <code className="font-mono font-semibold">FACEBOOK_LOGIN_CONFIG_ID</code>។
              </li>
            </ol>
          </div>
        </details>
      )}

      {status?.connected && (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <details
            open={!status.webhookActive}
            className="border border-slate-200 rounded-lg bg-slate-50/80 p-3.5 text-xs text-slate-700"
          >
            <summary className="cursor-pointer flex flex-wrap items-center justify-between gap-2 select-none">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <Zap3D className="w-4 h-4 shrink-0" />
                <span>Real-time Meta Webhook (ភ្ជាប់ភ្លាមៗ គ្មាន Rate Limit)</span>
              </div>
              <div className="flex items-center gap-2">
                {status.webhookActive ? (
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-100 text-emerald-800 border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    កំពុងទទួលទិន្នន័យ Real-time ({status.webhookActivePages ?? 1} Page)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                    សូមភ្ជាប់ Webhook ដើម្បីទទួលភ្លាមៗ &lt;១ វិនាទី
                  </span>
                )}
              </div>
            </summary>

            <div className="mt-3 pt-3 border-t border-slate-200/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-slate-600 leading-relaxed">
                  ប្រព័ន្ធប្រើ Meta Webhook + SSE Push ដើម្បីរុញ Comment និង Chat ចូលភ្លាមៗដោយមិនបាច់ទាញ Graph API ញឹកញាប់ដែលនាំឱ្យជាប់ Rate Limit ពី Meta ឬ Business portfolio ទេ។
                </p>
                <button
                  type="button"
                  onClick={() => void handleSubscribeWebhooks()}
                  disabled={subscribingWebhooks || managedPages.length === 0}
                  className="btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Zap3D className="w-3.5 h-3.5" />
                  <span>
                    {subscribingWebhooks ? 'កំពុងភ្ជាប់ Webhook...' : 'ភ្ជាប់ Webhook ទៅ Page'}
                  </span>
                </button>
              </div>

              {webhookMessage && (
                <div
                  className={`p-2.5 rounded-md border text-xs ${
                    webhookMessage.kind === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {webhookMessage.text}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-600">
                    1. Webhook Callback URL (ដាក់ក្នុង Meta App &rarr; Webhooks &rarr; Page)
                  </div>
                  <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                    <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
                      {webhookUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyWebhookUrl()}
                      className="btn-animated inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
                    >
                      {copiedWebhookUrl ? (
                        <Check3D className="w-3.5 h-3.5" />
                      ) : (
                        <Copy3D className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedWebhookUrl ? 'បានចម្លង' : 'ចម្លង'}</span>
                    </button>
                  </div>
                </div>

                {status.webhookVerifyToken && (
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-600">
                      2. Verify Token (ដាក់ក្នុង Meta App &rarr; Webhooks &rarr; Verify Token)
                    </div>
                    <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
                      <code className="font-mono text-[11px] text-slate-800 truncate flex-1">
                        {status.webhookVerifyToken}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyVerifyToken()}
                        className="btn-animated inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
                      >
                        {copiedVerifyToken ? (
                          <Check3D className="w-3.5 h-3.5" />
                        ) : (
                          <Copy3D className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedVerifyToken ? 'បានចម្លង' : 'ចម្លង'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="text-[11px] text-slate-500">
                សិទ្ធិ Webhook Fields ដែលត្រូវ Subscribe នៅលើ Page៖{' '}
                <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">feed</code>,{' '}
                <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">messages</code>,{' '}
                <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">messaging_postbacks</code>,{' '}
                <code className="font-mono bg-white px-1 py-0.5 border border-slate-200 rounded">message_echoes</code>។
              </div>
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 text-emerald-700 font-medium">
              <Check3D className="w-4 h-4" />
              <span>
                Select the business assets to share with PagePulse ({managedPages.length} Pages)
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleRefreshManagedList()}
                disabled={refreshingList || syncing}
                className="btn-animated inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                <Sync3D className="w-3.5 h-3.5" spin={refreshingList} />
                <span>ផ្ទុកបញ្ជី Asset ឡើងវិញ</span>
              </button>
              {unlinkedPages.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={selectAllUnlinked}
                    disabled={importingAll || importingSelected}
                    className="btn-animated inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>
                      {selectedPageIds.size === unlinkedPages.length
                        ? 'ដកការជ្រើសរើស'
                        : `ជ្រើសរើសទាំងអស់ (${unlinkedPages.length})`}
                    </span>
                  </button>
                  {selectedPageIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleImportSelected()}
                      disabled={importingSelected || importingAll || syncing}
                      className="btn-animated inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 shadow-sm"
                    >
                      <Link3D className="w-3.5 h-3.5" />
                      <span>
                        {importingSelected
                          ? 'កំពុងភ្ជាប់...'
                          : `ភ្ជាប់ Asset ដែលបានជ្រើស (${selectedPageIds.size})`}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleImportAll()}
                    disabled={importingAll || importingSelected || syncing}
                    className="btn-animated inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Link3D className="w-3.5 h-3.5" />
                    <span>
                      {importingAll
                        ? 'កំពុងនាំចូលទាំងអស់...'
                        : `នាំចូលទាំងអស់ (${unlinkedPages.length})`}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setAssetFilter('all')}
              className={`btn-animated px-2.5 py-1 rounded-md border font-medium transition-colors ${
                assetFilter === 'all'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              ទាំងអស់ ({managedPages.length})
            </button>
            <button
              type="button"
              onClick={() => setAssetFilter('business')}
              className={`btn-animated inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium transition-colors ${
                assetFilter === 'business'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Briefcase3D className="w-3.5 h-3.5" />
              <span>
                Business portfolio ({managedPages.filter((p) => p.assetSource === 'business').length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setAssetFilter('account')}
              className={`btn-animated inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium transition-colors ${
                assetFilter === 'account'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <UserCheck3D className="w-3.5 h-3.5" />
              <span>
                Your account (
                {
                  managedPages.filter((p) => p.assetSource !== 'business' || p.inAccount).length
                }
                )
              </span>
            </button>
          </div>

          {managedPages.length === 0 && businessGroups.length === 0 ? (
            <p className="text-xs text-slate-500 py-2">
              រកមិនឃើញ Page Facebook ដែលគណនីនេះគ្រប់គ្រងទេ។ សូមចុច «ជ្រើសរើស Asset ម្ដងទៀត» ហើយធីក Page ក្នុង Business portfolio និង Your account។
            </p>
          ) : (
            <div className="space-y-3">
              {showBusinessSections &&
                businessGroups.map((biz, bIdx) => {
                  const bizUnlinked = biz.pages.filter((p) => !linkedByFbId.has(p.id));
                  const allBizSelected =
                    bizUnlinked.length > 0 &&
                    bizUnlinked.every((p) => selectedPageIds.has(p.id));
                  return (
                    <div
                      key={biz.id}
                      className="animate-card-in card-hover-lift border border-slate-200 rounded-lg overflow-hidden"
                      style={{ '--stagger': bIdx } as CSSProperties}
                    >
                      <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                        <div className="flex items-center gap-2 min-w-0">
                          {bizUnlinked.length > 0 && (
                            <input
                              type="checkbox"
                              checked={allBizSelected}
                              onChange={() => toggleGroupSelection(biz.pages)}
                              aria-label={`ជ្រើសរើសទាំងអស់ក្នុង ${biz.name}`}
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                            />
                          )}
                          <Briefcase3D className="w-4 h-4 shrink-0" />
                          <span className="text-xs font-semibold text-slate-900 truncate">
                            Business portfolio: {biz.name}
                          </span>
                          {biz.id !== 'assigned' && biz.id !== 'business_default' && (
                            <span className="text-[11px] font-mono text-slate-400 hidden sm:inline">
                              ({biz.id})
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">
                          {biz.pages.length} Page
                        </span>
                      </div>

                      {biz.pages.length === 0 ? (
                        <div className="px-4 py-3 text-xs text-slate-500 bg-white flex flex-wrap items-center justify-between gap-2">
                          <span>
                            មិនទាន់មាន Page ត្រូវបាន Share ពី Business portfolio នេះទេ។
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleConnect('both')}
                            className="text-blue-600 hover:underline font-medium"
                          >
                            ជ្រើសរើស Page ក្នុង Facebook ម្ដងទៀត
                          </button>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {biz.pages.map((p, idx) => renderPageRow(p, idx))}
                        </div>
                      )}
                    </div>
                  );
                })}

              {showAccountSection && (
                <div
                  className="animate-card-in card-hover-lift border border-slate-200 rounded-lg overflow-hidden"
                  style={{ '--stagger': businessGroups.length } as CSSProperties}
                >
                  <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
                    <div className="flex items-center gap-2 min-w-0">
                      {accountPages.some((p) => !linkedByFbId.has(p.id)) && (
                        <input
                          type="checkbox"
                          checked={
                            accountPages.filter((p) => !linkedByFbId.has(p.id)).length > 0 &&
                            accountPages
                              .filter((p) => !linkedByFbId.has(p.id))
                              .every((p) => selectedPageIds.has(p.id))
                          }
                          onChange={() => toggleGroupSelection(accountPages)}
                          aria-label="ជ្រើសរើស Page ទាំងអស់ក្នុង Your account"
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 shrink-0"
                        />
                      )}
                      <UserCheck3D className="w-4 h-4 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        Your account{fbAccount?.name ? `: ${fbAccount.name}` : ''}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {accountPages.length} Page
                    </span>
                  </div>

                  {accountPages.length === 0 ? (
                    <div className="px-4 py-3 text-xs text-slate-500 bg-white">
                      មិនមាន Page ផ្ទាល់ខ្លួនបន្ថែមក្រៅពី Business portfolio ទេ។
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {accountPages.map((p, idx) => renderPageRow(p, idx))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-relaxed">
            បើបាត់ Business portfolio ឬ Page ណាមួយ សូមចុច <strong>«ជ្រើសរើស Asset ម្ដងទៀត»</strong> ហើយនៅលើផ្ទាំង <strong>Select the business assets to share with PagePulse</strong> របស់ Facebook សូមជ្រើសរើសទាំង <strong>Business portfolio</strong> និង <strong>Your account</strong> ឬពិនិត្យនៅក្នុង{' '}
            <a
              href="https://www.facebook.com/settings?tab=business_tools"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline font-medium"
            >
              Facebook Business Integrations
            </a>
            ។
          </p>
        </div>
      )}
    </section>
  );
}
