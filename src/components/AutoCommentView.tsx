import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check3D,
  Close3D,
  Comment3D,
  Edit3D,
  Plus3D,
  Trash3D,
} from './Icons3D';
import {
  clearAllCommentQueueItems,
  createAutoCommentRule,
  deleteAutoCommentRule,
  deleteCommentQueueItem,
  fetchAutoCommentTokenStatus,
  retryCommentQueueItem,
  subscribeAutoCommentRules,
  subscribeCommentReplyQueue,
  toggleAutoCommentRuleActive,
  triggerProcessCommentQueue,
  updateAutoCommentRule,
  type AutoCommentTokenStatus,
} from '../lib/autoCommentService';
import { AutoCommentLeadsTab } from './AutoCommentLeadsTab';
import type {
  AutoCommentMatchMode,
  AutoCommentRule,
  AutoCommentRuleInput,
  CommentQueueStatus,
  CommentReplyQueueItem,
  FacebookPage,
} from '../types/report';

interface AutoCommentViewProps {
  uid: string;
  pages: FacebookPage[];
  fbConnected: boolean;
  onNavigateSettings: () => void;
}

type SubTab = 'rules' | 'commenters' | 'queue';

interface RuleDraft {
  name: string;
  pageId: string;
  postId: string;
  matchMode: AutoCommentMatchMode;
  keywordsText: string;
  delaySeconds: number;
  privateReplyEnabled: boolean;
  privateTemplatesText: string;
  publicReplyEnabled: boolean;
  publicTemplatesText: string;
  isActive: boolean;
}

const DEFAULT_DRAFT: RuleDraft = {
  name: '',
  pageId: '',
  postId: '',
  matchMode: 'all',
  keywordsText: 'តម្លៃ, price, inbox, សួរ',
  delaySeconds: 0,
  privateReplyEnabled: true,
  privateTemplatesText:
    'សួស្តីបង {{name}} អរគុណសម្រាប់ការ comment លើ {{page}}។ តើបងចង់សួរព័ត៌មានលម្អិតអំពីផលិតផលមួយណាដែរ?\nជំរាបសួរបង {{name}} ខាងយើងបានទទួល comment ហើយ។ សូមប្រាប់ខាងយើងពីម៉ូត ឬចំនួនដែលបងចាប់អារម្មណ៍។',
  publicReplyEnabled: false,
  publicTemplatesText:
    'អរគុណបង {{name}} ខាងយើងបានផ្ញើព័ត៌មានចូល Inbox រួចហើយ។\nបាទ/ចាស បង {{name}} សូមឆែកមើលសារក្នុង Messenger ណាបង។',
  isActive: true,
};

function ruleToDraft(rule: AutoCommentRule): RuleDraft {
  return {
    name: rule.name,
    pageId: rule.pageId,
    postId: rule.postId,
    matchMode: rule.matchMode,
    keywordsText: rule.keywords.join(', '),
    delaySeconds: rule.delaySeconds,
    privateReplyEnabled: rule.privateReplyEnabled,
    privateTemplatesText: rule.privateReplyTemplates.join('\n'),
    publicReplyEnabled: rule.publicReplyEnabled,
    publicTemplatesText: rule.publicReplyTemplates.join('\n'),
    isActive: rule.isActive,
  };
}

function splitLines(text: string, maxLen: number): string[] {
  return text
    .split('\n')
    .map((line) => line.trim().slice(0, maxLen))
    .filter(Boolean);
}

function splitKeywords(text: string): string[] {
  return text
    .split(/[,،\n]+/)
    .map((k) => k.trim())
    .filter(Boolean);
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  return new Date(ms).toLocaleString('km-KH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getStatusMeta(status: CommentQueueStatus): { label: string; className: string } {
  switch (status) {
    case 'sent':
      return { label: 'ផ្ញើជោគជ័យ', className: 'text-emerald-700 bg-emerald-50 border-emerald-200' };
    case 'partial':
      return { label: 'ផ្ញើបានខ្លះ', className: 'text-amber-700 bg-amber-50 border-amber-200' };
    case 'processing':
      return { label: 'កំពុងផ្ញើ…', className: 'text-blue-700 bg-blue-50 border-blue-200' };
    case 'failed':
      return { label: 'បរាជ័យ', className: 'text-rose-700 bg-rose-50 border-rose-200' };
    case 'skipped':
      return { label: 'រំលង', className: 'text-slate-600 bg-slate-100 border-slate-200' };
    case 'pending':
    default:
      return { label: 'កំពុងរង់ចាំ', className: 'text-indigo-700 bg-indigo-50 border-indigo-200' };
  }
}

export function AutoCommentView({
  uid,
  pages,
  fbConnected,
  onNavigateSettings,
}: AutoCommentViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('rules');
  const [rules, setRules] = useState<AutoCommentRule[]>([]);
  const [queueItems, setQueueItems] = useState<CommentReplyQueueItem[]>([]);
  const [loadingRules, setLoadingRules] = useState(true);
  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tokenStatus, setTokenStatus] = useState<AutoCommentTokenStatus | null>(null);
  const [processingQueue, setProcessingQueue] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AutoCommentRule | null>(null);
  const [draft, setDraft] = useState<RuleDraft>(DEFAULT_DRAFT);
  const [savingRule, setSavingRule] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [confirmDeleteQueueId, setConfirmDeleteQueueId] = useState<string | null>(null);
  const [confirmClearQueue, setConfirmClearQueue] = useState(false);
  const [clearingQueue, setClearingQueue] = useState(false);

  const connectedPages = useMemo(
    () => pages.filter((p) => p.isActive && Boolean(p.fbPageId)),
    [pages],
  );

  const loadTokenStatus = useCallback(async () => {
    try {
      const status = await fetchAutoCommentTokenStatus();
      setTokenStatus(status);
    } catch {
      setTokenStatus(null);
    }
  }, []);

  useEffect(() => {
    setLoadingRules(true);
    setLoadError(null);
    const unsubRules = subscribeAutoCommentRules(
      uid,
      (items) => {
        setRules(items);
        setLoadingRules(false);
      },
      (err) => {
        setLoadError(err.message);
        setLoadingRules(false);
      },
    );

    setLoadingQueue(true);
    const unsubQueue = subscribeCommentReplyQueue(
      uid,
      (items) => {
        setQueueItems(items);
        setLoadingQueue(false);
      },
      (err) => {
        setLoadError((prev) => prev || err.message);
        setLoadingQueue(false);
      },
    );

    void loadTokenStatus();

    return () => {
      unsubRules();
      unsubQueue();
    };
  }, [uid, loadTokenStatus]);

  // Quietly refresh token count a few times while automatic background Webhook sync completes
  useEffect(() => {
    if (!fbConnected || connectedPages.length === 0) return;
    if (tokenStatus && tokenStatus.tokenCount >= connectedPages.length) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      void loadTokenStatus();
      if (attempts >= 3) window.clearInterval(timer);
    }, 6_000);
    return () => window.clearInterval(timer);
  }, [fbConnected, connectedPages.length, tokenStatus, loadTokenStatus]);

  // Gentle auto-processor only when the browser tab is visible and there are due pending jobs
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || processingQueue) return;
      const nowMs = Date.now();
      const hasDueJob = queueItems.some((item) => {
        if (item.status === 'processing') {
          const updMs = Date.parse(item.updatedAt);
          return !Number.isNaN(updMs) && nowMs - updMs > 2 * 60 * 1000;
        }
        if (item.status !== 'pending') return false;
        const runMs = Date.parse(item.nextRunAt);
        return Number.isNaN(runMs) || runMs <= nowMs;
      });
      if (!hasDueJob) return;
      setProcessingQueue(true);
      void triggerProcessCommentQueue({ ignoreSchedule: false })
        .catch(() => {
          // Silent background retry
        })
        .finally(() => {
          setProcessingQueue(false);
        });
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [queueItems, processingQueue]);

  const stats = useMemo(() => {
    let activeRules = 0;
    let totalTriggered = 0;
    for (const r of rules) {
      if (r.isActive) activeRules += 1;
      totalTriggered += r.triggeredCount;
    }
    let pending = 0;
    let sent = 0;
    let failed = 0;
    const uniqueCommenters = new Set<string>();
    for (const q of queueItems) {
      if (q.status === 'pending' || q.status === 'processing') pending += 1;
      else if (q.status === 'sent' || q.status === 'partial') sent += 1;
      else if (q.status === 'failed') failed += 1;
      const personToken = q.commenterId.trim() || `name:${(q.commenterName.trim() || 'អតិថិជន Facebook').toLowerCase()}`;
      uniqueCommenters.add(`${q.fbPageId || 'unknown'}::${personToken}`);
    }
    return { activeRules, totalTriggered, pending, sent, failed, uniqueCommenters: uniqueCommenters.size };
  }, [rules, queueItems]);



  const handleRetryItem = async (queueId: string) => {
    setRetryingId(queueId);
    setBanner(null);
    try {
      const res = await retryCommentQueueItem(queueId);
      setBanner({
        kind: res.status === 'failed' ? 'error' : 'success',
        text:
          res.status === 'sent'
            ? 'បានផ្ញើឡើងវិញជោគជ័យ។'
            : res.status === 'partial'
              ? 'បានផ្ញើឡើងវិញបានផ្នែកខ្លះ។'
              : res.status === 'retried'
                ? 'កំពុងរៀបចំសាកផ្ញើម្ដងទៀត។'
                : 'ការផ្ញើឡើងវិញមិនទាន់ជោគជ័យទេ។',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចផ្ញើឡើងវិញបានទេ។',
      });
    } finally {
      setRetryingId(null);
    }
  };

  const openCreateModal = () => {
    setEditingRule(null);
    setDraft(DEFAULT_DRAFT);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (rule: AutoCommentRule) => {
    setEditingRule(rule);
    setDraft(ruleToDraft(rule));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setFormError('សូមបញ្ចូលឈ្មោះច្បាប់ (Rule Name)។');
      return;
    }

    const keywords = splitKeywords(draft.keywordsText);
    if (draft.matchMode === 'keywords' && keywords.length === 0) {
      setFormError('សូមបញ្ចូលពាក្យគន្លឹះយ៉ាងហោចណាស់ ១ ពាក្យ។');
      return;
    }

    const privateTemplates = splitLines(draft.privateTemplatesText, 1000);
    const publicTemplates = splitLines(draft.publicTemplatesText, 500);

    if (!draft.privateReplyEnabled && !draft.publicReplyEnabled) {
      setFormError('សូមបើកយ៉ាងហោចណាស់ Private Reply (Inbox) ឬ Public Comment Reply។');
      return;
    }
    if (draft.privateReplyEnabled && privateTemplates.length === 0) {
      setFormError('សូមបញ្ចូលសារ Private Reply យ៉ាងហោចណាស់ ១ ជួរ។');
      return;
    }
    if (draft.publicReplyEnabled && publicTemplates.length === 0) {
      setFormError('សូមបញ្ចូលសារ Public Reply យ៉ាងហោចណាស់ ១ ជួរ។');
      return;
    }

    const selectedPage = pages.find((p) => p.id === draft.pageId);
    const input: AutoCommentRuleInput = {
      pageId: selectedPage?.id ?? '',
      fbPageId: selectedPage?.fbPageId ?? '',
      pageName: selectedPage?.name ?? 'គ្រប់ Page ទាំងអស់',
      name: trimmedName,
      postId: draft.postId.trim().replace(/[^a-zA-Z0-9_-]/g, ''),
      matchMode: draft.matchMode,
      keywords,
      publicReplyEnabled: draft.publicReplyEnabled,
      publicReplyTemplates: publicTemplates,
      privateReplyEnabled: draft.privateReplyEnabled,
      privateReplyTemplates: privateTemplates,
      delaySeconds: Math.max(0, Math.min(300, Math.round(Number(draft.delaySeconds) || 0))),
      isActive: draft.isActive,
    };

    setSavingRule(true);
    try {
      if (editingRule) {
        await updateAutoCommentRule(editingRule.id, input);
        setBanner({ kind: 'success', text: 'បានកែប្រែច្បាប់ Auto Comment រួចរាល់។' });
      } else {
        await createAutoCommentRule(uid, input);
        setBanner({ kind: 'success', text: 'បានបង្កើតច្បាប់ Auto Comment ថ្មីរួចរាល់។' });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'មិនអាចរក្សាទុកច្បាប់ Auto Comment បានទេ។',
      );
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (rule: AutoCommentRule) => {
    try {
      await toggleAutoCommentRuleActive(rule.id, !rule.isActive);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចប្ដូរស្ថានភាពច្បាប់បានទេ។',
      });
    }
  };

  const handleConfirmDeleteRule = async (ruleId: string) => {
    try {
      await deleteAutoCommentRule(ruleId);
      setConfirmDeleteRuleId(null);
      setBanner({ kind: 'info', text: 'បានលុបច្បាប់ Auto Comment រួចហើយ។' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចលុបច្បាប់បានទេ។',
      });
    }
  };

  const handleConfirmDeleteQueue = async (queueId: string) => {
    try {
      await deleteCommentQueueItem(queueId);
      setConfirmDeleteQueueId(null);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចលុបកំណត់ត្រា Queue បានទេ។',
      });
    }
  };

  const handleClearAllQueue = async () => {
    setClearingQueue(true);
    setBanner(null);
    try {
      await clearAllCommentQueueItems(uid);
      setQueueItems([]);
      setConfirmDeleteQueueId(null);
      setConfirmClearQueue(false);
      setBanner({
        kind: 'info',
        text: 'បានលុបទិន្នន័យអ្នកចូល Comment និង Queue ទាំងអស់រួចរាល់។',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'មិនអាចលុបទិន្នន័យអ្នកចូល Comment និង Queue ទាំងអស់បានទេ។',
      });
    } finally {
      setClearingQueue(false);
    }
  };

  return (
    <div className="space-y-5 animate-card-in">
      {/* Header & Operational Status */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Comment3D className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900">
                Auto Comment → Private Reply (Inbox)
              </h1>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                ចាប់យក Comment ថ្មីពី Meta Webhook ស្វ័យប្រវត្តិ រួចបង្វិលសារឆ្លើយតប Anti-Spam ចូល Messenger Inbox និង/ឬ Reply ក្រោម Comment។
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
            >
              <Plus3D className="w-4 h-4" />
              បង្កើតច្បាប់ថ្មី
            </button>
          </div>
        </div>

        {/* Inline Single-Elevation Metric Strip */}
        <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-5 gap-4">
          <div>
            <div className="text-[11px] text-slate-500">Page Token អ៊ិនគ្រីប</div>
            <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
              {tokenStatus ? `${tokenStatus.tokenCount} / ${connectedPages.length}` : '—'}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">ច្បាប់កំពុងសកម្ម</div>
            <div className="mt-0.5 text-base font-bold text-blue-700 tabular-nums">
              {stats.activeRules}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">រង់ចាំក្នុង Queue</div>
            <div className="mt-0.5 text-base font-bold text-indigo-700 tabular-nums">
              {stats.pending}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">ផ្ញើជោគជ័យ</div>
            <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
              {stats.sent}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">បរាជ័យ</div>
            <div className="mt-0.5 text-base font-bold text-rose-600 tabular-nums">
              {stats.failed}
            </div>
          </div>
        </div>

        {!fbConnected && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-amber-900">
            <span>
              សូមភ្ជាប់គណនី Facebook ជាមុនសិន ដើម្បីអាច Sync Page Token និងបើក Webhook Feed សម្រាប់ Auto Comment។
            </span>
            <button
              type="button"
              onClick={onNavigateSettings}
              className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-medium whitespace-nowrap self-start sm:self-auto"
            >
              ទៅការកំណត់
            </button>
          </div>
        )}

        {banner && (
          <div
            className={`mt-4 rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${
              banner.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : banner.kind === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : 'border-blue-200 bg-blue-50 text-blue-800'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-current opacity-70 hover:opacity-100"
              aria-label="បិទ"
            >
              <Close3D className="w-4 h-4" />
            </button>
          </div>
        )}


        {loadError && (
          <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            មិនអាចទាញទិន្នន័យ Auto Comment បានទេ ({loadError}) — សូមពិនិត្យថាអ្នកបាន Run updated <code className="font-mono">supabase/schema.sql</code> រួចហើយ។
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubTab('rules')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
            subTab === 'rules'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          ច្បាប់ Auto Comment ({rules.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('commenters')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
            subTab === 'commenters'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          អ្នកចូល Comment ({stats.uniqueCommenters})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('queue')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 whitespace-nowrap transition-colors ${
            subTab === 'queue'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          Queue & ប្រវត្តិផ្ញើ ({queueItems.length})
        </button>
      </div>

      {/* Tab 1: Rules */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loadingRules ? (
              <div className="p-8 text-center text-xs text-slate-500">កំពុងទាញច្បាប់ Auto Comment…</div>
            ) : rules.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="mx-auto w-fit">
                  <Comment3D className="w-10 h-10 opacity-80" />
                </div>
                <div className="text-sm font-semibold text-slate-800">
                  មិនទាន់មានច្បាប់ Auto Comment ទេ
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  បង្កើតច្បាប់ដំបូង ដើម្បីចាប់ Comment អតិថិជន រួចផ្ញើសារចូល Messenger Inbox ដោយស្វ័យប្រវត្តិ។
                </p>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Plus3D className="w-4 h-4" />
                  បង្កើតច្បាប់ដំបូង
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {rules.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 truncate">
                          {rule.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md border ${
                            rule.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border-slate-200'
                          }`}
                        >
                          {rule.isActive ? 'សកម្ម' : 'បានផ្អាក'}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          • {rule.pageName || 'គ្រប់ Page ទាំងអស់'}
                        </span>
                        {rule.postId && (
                          <span className="text-[11px] font-mono text-slate-500">
                            • Post: {rule.postId}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          លក្ខខណ្ឌ៖{' '}
                          <strong className="text-slate-800">
                            {rule.matchMode === 'all'
                              ? 'គ្រប់ Comment ទាំងអស់'
                              : rule.keywords.join(', ')}
                          </strong>
                        </span>
                        <span>
                          ពន្យារពេល៖{' '}
                          <strong className="text-slate-800 tabular-nums">
                            {rule.delaySeconds} វិនាទី
                          </strong>
                        </span>
                        <span>
                          ផ្ញើរួច៖{' '}
                          <strong className="text-blue-700 tabular-nums">
                            {rule.triggeredCount}
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                        {rule.privateReplyEnabled && (
                          <span>
                            Inbox (Private): {rule.privateReplyTemplates.length} គំរូសារបង្វិល
                          </span>
                        )}
                        {rule.publicReplyEnabled && (
                          <span>
                            Comment (Public): {rule.publicReplyTemplates.length} គំរូសារបង្វិល
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          rule.isActive
                            ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {rule.isActive ? 'ផ្អាក' : 'បើកដំណើរការ'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(rule)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                        title="កែប្រែ"
                      >
                        <Edit3D className="w-3.5 h-3.5" />
                        កែ
                      </button>
                      {confirmDeleteRuleId === rule.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleConfirmDeleteRule(rule.id)}
                            className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                          >
                            បញ្ជាក់លុប
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteRuleId(null)}
                            className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                          >
                            បោះបង់
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteRuleId(rule.id)}
                          className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-rose-600 hover:border-rose-200"
                          title="លុបច្បាប់"
                        >
                          <Trash3D className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-500 px-1">
            ចំណាំ Meta Webhook៖ នៅក្នុង Meta for Developers → Webhooks → Page សូមបើក Subscribe field <strong className="font-mono text-slate-700">feed</strong> ដើម្បីឱ្យ Comment ថ្មីៗរត់ចូល Queue ដោយស្វ័យប្រវត្តិ (ប្រើ <code className="font-mono">{'{{name}}'}</code> សម្រាប់ឈ្មោះអតិថិជន និង <code className="font-mono">{'{{page}}'}</code> សម្រាប់ឈ្មោះ Page)។
          </p>
        </div>
      )}

      {/* Tab 2: Captured Commenters */}
      {subTab === 'commenters' && (
        <AutoCommentLeadsTab
          queueItems={queueItems}
          pages={pages}
          loading={loadingQueue}
          onClearAll={handleClearAllQueue}
          clearingAll={clearingQueue}
        />
      )}

      {/* Tab 3: Queue & Logs */}
      {subTab === 'queue' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-slate-700 tabular-nums">
              Queue & ប្រវត្តិផ្ញើ ({queueItems.length})
            </div>
            {confirmClearQueue ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={clearingQueue}
                  onClick={() => void handleClearAllQueue()}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  {clearingQueue ? 'កំពុងលុប…' : 'បញ្ជាក់លុបទាំងអស់'}
                </button>
                <button
                  type="button"
                  disabled={clearingQueue}
                  onClick={() => setConfirmClearQueue(false)}
                  className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                >
                  បោះបង់
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClearQueue(true)}
                disabled={queueItems.length === 0 || clearingQueue}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Trash3D className="w-3.5 h-3.5 shrink-0" />
                Clear all
              </button>
            )}
          </div>
          {loadingQueue ? (
            <div className="p-8 text-center text-xs text-slate-500">កំពុងទាញ Queue & ប្រវត្តិផ្ញើ…</div>
          ) : queueItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-800">
                មិនទាន់មាន Comment ចូល Queue ទេ
              </div>
              <p className="text-xs text-slate-500">
                នៅពេលអតិថិជន Comment លើ Post ដែលត្រូវនឹងច្បាប់ ប្រព័ន្ធនឹងបង្ហាញស្ថានភាពផ្ញើនៅទីនេះភ្លាមៗ។
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">អតិថិជន & Comment</th>
                    <th className="py-2.5 px-3">Page / ច្បាប់</th>
                    <th className="py-2.5 px-3">ការផ្ញើ</th>
                    <th className="py-2.5 px-3">ស្ថានភាព</th>
                    <th className="py-2.5 px-3">ពេលវេលា</th>
                    <th className="py-2.5 px-4 text-right">សកម្មភាព</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {queueItems.map((item) => {
                    const meta = getStatusMeta(item.status);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3 px-4 max-w-[280px]">
                          <div className="font-semibold text-slate-900 truncate">
                            {item.commenterName}
                          </div>
                          <div className="text-slate-600 mt-0.5 line-clamp-2 break-words">
                            {item.commentText || '(គ្មានអត្ថបទ)'}
                          </div>
                          {item.errorMessage && (
                            <div className="mt-1 text-[11px] text-rose-600 break-words">
                              {item.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-800">{item.pageName}</div>
                          <div className="text-[11px] text-slate-500">{item.ruleName || '—'}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap space-y-1">
                          {item.privateEnabled && (
                            <div className="flex items-center gap-1 text-[11px] text-slate-700">
                              <span
                                className={
                                  item.privateSent ? 'text-emerald-600 font-semibold' : 'text-slate-400'
                                }
                              >
                                {item.privateSent ? '✓' : '○'}
                              </span>
                              Inbox
                            </div>
                          )}
                          {item.publicEnabled && (
                            <div className="flex items-center gap-1 text-[11px] text-slate-700">
                              <span
                                className={
                                  item.publicSent ? 'text-emerald-600 font-semibold' : 'text-slate-400'
                                }
                              >
                                {item.publicSent ? '✓' : '○'}
                              </span>
                              Comment
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-medium rounded-md border ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                          <div className="text-[10px] text-slate-400 mt-1 tabular-nums">
                            សាកល្បង {item.attempts}/{item.maxAttempts}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                          <div>{formatDateTime(item.sentAt || item.createdAt)}</div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {(item.status === 'failed' ||
                              item.status === 'partial' ||
                              item.status === 'pending') && (
                              <button
                                type="button"
                                onClick={() => handleRetryItem(item.id)}
                                disabled={retryingId === item.id}
                                className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                              >
                                {retryingId === item.id ? 'កំពុងផ្ញើ…' : 'ផ្ញើឡើងវិញ'}
                              </button>
                            )}
                            {confirmDeleteQueueId === item.id ? (
                              <button
                                type="button"
                                onClick={() => handleConfirmDeleteQueue(item.id)}
                                className="px-2 py-1 text-[11px] font-semibold rounded-md bg-rose-600 text-white"
                              >
                                លុប
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteQueueId(item.id)}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-600"
                                title="លុបកំណត់ត្រា"
                              >
                                <Trash3D className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Rule Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {editingRule ? 'កែប្រែច្បាប់ Auto Comment' : 'បង្កើតច្បាប់ Auto Comment ថ្មី'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <Close3D className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-5 overflow-y-auto space-y-4 text-xs">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ឈ្មោះច្បាប់ *
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="ឧ. ចាប់ Comment សួរតម្លៃ"
                    maxLength={100}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ជ្រើសរើស Facebook Page
                  </label>
                  <select
                    value={draft.pageId}
                    onChange={(e) => setDraft((prev) => ({ ...prev, pageId: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  >
                    <option value="">គ្រប់ Page ទាំងអស់</option>
                    {connectedPages.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    លក្ខខណ្ឌចាប់ Comment
                  </label>
                  <select
                    value={draft.matchMode}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        matchMode: e.target.value === 'keywords' ? 'keywords' : 'all',
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  >
                    <option value="all">គ្រប់ Comment ទាំងអស់</option>
                    <option value="keywords">តាមពាក្យគន្លឹះ (Keywords)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Post ID (ស្រេចចិត្ត)
                  </label>
                  <input
                    type="text"
                    value={draft.postId}
                    onChange={(e) => setDraft((prev) => ({ ...prev, postId: e.target.value }))}
                    placeholder="ទុកទទេ = គ្រប់ Post"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ពន្យារពេលផ្ញើ (0–300 វិនាទី)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={draft.delaySeconds}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        delaySeconds: Math.max(0, Math.min(300, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              </div>

              {draft.matchMode === 'keywords' && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ពាក្យគន្លឹះ (បំបែកដោយសញ្ញាក្បៀស , )
                  </label>
                  <input
                    type="text"
                    value={draft.keywordsText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, keywordsText: e.target.value }))
                    }
                    placeholder="តម្លៃ, price, inbox, សួរ"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              )}

              {/* Private Reply (Inbox) */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.privateReplyEnabled}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, privateReplyEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  ផ្ញើសារចូល Messenger Inbox ស្វ័យប្រវត្តិ (Private Reply)
                </label>
                {draft.privateReplyEnabled && (
                  <>
                    <textarea
                      rows={4}
                      value={draft.privateTemplatesText}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, privateTemplatesText: e.target.value }))
                      }
                      placeholder="១ ជួរ = ១ គំរូសារ (ប្រព័ន្ធនឹងបង្វិលជ្រើសរើសដោយចៃដន្យ Anti-Spam)…"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                    />
                    <p className="text-[11px] text-slate-500">
                      សរសេរ ១ ជួរ ស្មើ ១ គំរូសារ — ប្រព័ន្ធនឹងចៃដន្យបង្វិលដើម្បីការពារ Spam។ គាំទ្រ{' '}
                      <code className="font-mono">{'{{name}}'}</code> និង{' '}
                      <code className="font-mono">{'{{page}}'}</code>។
                    </p>
                  </>
                )}
              </div>

              {/* Public Comment Reply */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.publicReplyEnabled}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, publicReplyEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  Reply ជាសាធារណៈក្រោម Comment ផងដែរ (Public Reply)
                </label>
                {draft.publicReplyEnabled && (
                  <textarea
                    rows={3}
                    value={draft.publicTemplatesText}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, publicTemplatesText: e.target.value }))
                    }
                    placeholder="១ ជួរ = ១ គំរូសារ Reply ក្រោម Comment…"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.isActive}
                    onChange={(e) => setDraft((prev) => ({ ...prev, isActive: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  បើកដំណើរការច្បាប់នេះភ្លាម
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium"
                  >
                    បោះបង់
                  </button>
                  <button
                    type="submit"
                    disabled={savingRule}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold"
                  >
                    <Check3D className="w-4 h-4" />
                    {savingRule ? 'កំពុងរក្សាទុក…' : 'រក្សាទុក'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
