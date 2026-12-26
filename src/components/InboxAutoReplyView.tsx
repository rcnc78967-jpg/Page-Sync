import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bot3D,
  Check3D,
  Close3D,
  Edit3D,
  Plus3D,
  Trash3D,
  Zap3D,
} from './Icons3D';
import {
  fetchAutoCommentTokenStatus,
  type AutoCommentTokenStatus,
} from '../lib/autoCommentService';
import {
  createInboxAutoReplyRule,
  deleteInboxAutoReplyRule,
  deleteInboxQueueItem,
  retryInboxReplyQueueItem,
  subscribeInboxAutoReplyRules,
  subscribeInboxReplyQueue,
  toggleInboxAutoReplyRuleActive,
  triggerProcessInboxReplyQueue,
  updateInboxAutoReplyRule,
} from '../lib/inboxAutoReplyService';
import type {
  ChatBot,
  CommentQueueStatus,
  FacebookPage,
  InboxAutoReplyRule,
  InboxAutoReplyRuleInput,
  InboxReplyMatchMode,
  InboxReplyQueueItem,
} from '../types/report';

interface InboxAutoReplyViewProps {
  uid: string;
  pages: FacebookPage[];
  chatBots: ChatBot[];
  fbConnected: boolean;
  onNavigateAutoComment: () => void;
  onNavigateChatBots: () => void;
  onNavigateSettings: () => void;
}

type SubTab = 'rules' | 'queue';

interface RuleDraft {
  name: string;
  pageId: string;
  matchMode: InboxReplyMatchMode;
  keywordsText: string;
  chatBotId: string;
  replyTemplatesText: string;
  cooldownSeconds: number;
  delaySeconds: number;
  isActive: boolean;
}

const DEFAULT_DRAFT: RuleDraft = {
  name: '',
  pageId: '',
  matchMode: 'keywords',
  keywordsText: 'តម្លៃ, price, សួរ, ទិញ, order',
  chatBotId: '',
  replyTemplatesText:
    'សួស្តីបង អរគុណសម្រាប់ការទាក់ទងមកកាន់ {{page}}។ តើបងចង់សួរព័ត៌មានលម្អិតអំពីផលិតផលមួយណាដែរ?\nជំរាបសួរបង ខាងយើងបានទទួលសារហើយ។ សូមប្រាប់ខាងយើងពីម៉ូត ឬចំនួនដែលបងចាប់អារម្មណ៍។',
  cooldownSeconds: 300,
  delaySeconds: 0,
  isActive: true,
};

function ruleToDraft(rule: InboxAutoReplyRule): RuleDraft {
  return {
    name: rule.name,
    pageId: rule.pageId,
    matchMode: rule.matchMode,
    keywordsText: rule.keywords.join(', '),
    chatBotId: rule.chatBotId,
    replyTemplatesText: rule.replyTemplates.join('\n'),
    cooldownSeconds: rule.cooldownSeconds,
    delaySeconds: rule.delaySeconds,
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

function formatCooldown(seconds: number): string {
  if (seconds <= 0) return 'គ្មាន (0 វិ.)';
  if (seconds < 60) return `${seconds} វិនាទី`;
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} នាទី`;
  const hrs = Math.round((seconds / 3600) * 10) / 10;
  return `${hrs} ម៉ោង`;
}

function getMatchModeLabel(mode: InboxReplyMatchMode): string {
  if (mode === 'exact') return 'ត្រូវពាក្យទាំងស្រុង';
  if (mode === 'all') return 'គ្រប់សារ / Welcome';
  return 'មានពាក្យគន្លឹះ';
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

export function InboxAutoReplyView({
  uid,
  pages,
  chatBots,
  fbConnected,
  onNavigateAutoComment,
  onNavigateChatBots,
  onNavigateSettings,
}: InboxAutoReplyViewProps) {
  const [subTab, setSubTab] = useState<SubTab>('rules');
  const [rules, setRules] = useState<InboxAutoReplyRule[]>([]);
  const [queueItems, setQueueItems] = useState<InboxReplyQueueItem[]>([]);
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
  const [editingRule, setEditingRule] = useState<InboxAutoReplyRule | null>(null);
  const [draft, setDraft] = useState<RuleDraft>(DEFAULT_DRAFT);
  const [savingRule, setSavingRule] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmDeleteRuleId, setConfirmDeleteRuleId] = useState<string | null>(null);
  const [confirmDeleteQueueId, setConfirmDeleteQueueId] = useState<string | null>(null);

  const connectedPages = useMemo(
    () => pages.filter((p) => p.isActive && Boolean(p.fbPageId)),
    [pages],
  );

  const availableChatBots = useMemo(
    () => chatBots.filter((b) => b.isActive !== false),
    [chatBots],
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
    const unsubRules = subscribeInboxAutoReplyRules(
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
    const unsubQueue = subscribeInboxReplyQueue(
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

  // Gentle auto-processor only when the browser tab is visible and a job is due or stuck >2m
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
      void triggerProcessInboxReplyQueue({ ignoreSchedule: false })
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
    for (const r of rules) {
      if (r.isActive) activeRules += 1;
    }
    let pending = 0;
    let sent = 0;
    let failed = 0;
    for (const q of queueItems) {
      if (q.status === 'pending' || q.status === 'processing') pending += 1;
      else if (q.status === 'sent' || q.status === 'partial') sent += 1;
      else if (q.status === 'failed') failed += 1;
    }
    return { activeRules, pending, sent, failed };
  }, [rules, queueItems]);

  const handleProcessQueueNow = async () => {
    setProcessingQueue(true);
    setBanner(null);
    try {
      const res = await triggerProcessInboxReplyQueue({ ignoreSchedule: true });
      if (res.processed === 0) {
        const hint =
          (tokenStatus?.tokenCount ?? 0) === 0
            ? ' (មិនទាន់មាន Page Token ទេ — សូមទៅ Auto Comment ដើម្បី Sync សិទ្ធិ Page ជាមុនសិន)'
            : ' — នៅពេលអតិថិជនផ្ញើសារចូល Messenger ប្រព័ន្ធនឹងឆ្លើយតបស្វ័យប្រវត្តិ។';
        setBanner({
          kind: 'info',
          text: `មិនមានសារ Inbox រង់ចាំក្នុង Queue ទេ${hint}`,
        });
      } else {
        const errHint = res.lastError ? ` | មូលហេតុ៖ ${res.lastError}` : '';
        setBanner({
          kind: res.failed > 0 && res.sent === 0 ? 'error' : res.failed > 0 ? 'info' : 'success',
          text: `បានដំណើរការ ${res.processed} សារ — ជោគជ័យ ${res.sent}, ខ្លះ ${res.partial}, រង់ចាំសាកម្ដងទៀត ${res.retried}, បរាជ័យ ${res.failed}${errHint}។`,
        });
      }
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចដំណើរការ Queue បានទេ។',
      });
    } finally {
      setProcessingQueue(false);
    }
  };

  const handleRetryItem = async (queueId: string) => {
    setRetryingId(queueId);
    setBanner(null);
    try {
      const res = await retryInboxReplyQueueItem(queueId);
      setBanner({
        kind: res.status === 'failed' ? 'error' : 'success',
        text:
          res.status === 'sent'
            ? 'បានផ្ញើសារឆ្លើយតបឡើងវិញជោគជ័យ។'
            : res.status === 'partial'
              ? 'បានផ្ញើសារឆ្លើយតបបានផ្នែកខ្លះ។'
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

  const openEditModal = (rule: InboxAutoReplyRule) => {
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
    if (draft.matchMode !== 'all' && keywords.length === 0) {
      setFormError('សូមបញ្ចូលពាក្យគន្លឹះយ៉ាងហោចណាស់ ១ ពាក្យ។');
      return;
    }

    const templates = splitLines(draft.replyTemplatesText, 2000);
    const selectedBot = chatBots.find((b) => b.id === draft.chatBotId);

    if (!selectedBot && templates.length === 0) {
      setFormError('សូមជ្រើសរើស Chat Bot ឬបញ្ចូលសារឆ្លើយតបយ៉ាងហោចណាស់ ១ ជួរ។');
      return;
    }

    const selectedPage = pages.find((p) => p.id === draft.pageId);
    const input: InboxAutoReplyRuleInput = {
      pageId: selectedPage?.id ?? '',
      fbPageId: selectedPage?.fbPageId ?? '',
      pageName: selectedPage?.name ?? 'គ្រប់ Page ទាំងអស់',
      name: trimmedName,
      matchMode: draft.matchMode,
      keywords: draft.matchMode === 'all' ? [] : keywords,
      chatBotId: selectedBot?.id ?? '',
      chatBotTitle: selectedBot?.title ?? '',
      replyTemplates: templates,
      cooldownSeconds: Math.max(0, Math.min(86400, Math.round(Number(draft.cooldownSeconds) || 0))),
      delaySeconds: Math.max(0, Math.min(300, Math.round(Number(draft.delaySeconds) || 0))),
      isActive: draft.isActive,
    };

    setSavingRule(true);
    try {
      if (editingRule) {
        await updateInboxAutoReplyRule(editingRule.id, input);
        setBanner({ kind: 'success', text: 'បានកែប្រែច្បាប់ Auto Inbox រួចរាល់។' });
      } else {
        await createInboxAutoReplyRule(uid, input);
        setBanner({ kind: 'success', text: 'បានបង្កើតច្បាប់ Auto Inbox ថ្មីរួចរាល់។' });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'មិនអាចរក្សាទុកច្បាប់ Auto Inbox បានទេ។',
      );
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (rule: InboxAutoReplyRule) => {
    try {
      await toggleInboxAutoReplyRuleActive(rule.id, !rule.isActive);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចប្ដូរស្ថានភាពច្បាប់បានទេ។',
      });
    }
  };

  const handleConfirmDeleteRule = async (ruleId: string) => {
    try {
      await deleteInboxAutoReplyRule(ruleId);
      setConfirmDeleteRuleId(null);
      setBanner({ kind: 'info', text: 'បានលុបច្បាប់ Auto Inbox រួចហើយ។' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចលុបច្បាប់បានទេ។',
      });
    }
  };

  const handleConfirmDeleteQueue = async (queueId: string) => {
    try {
      await deleteInboxQueueItem(queueId);
      setConfirmDeleteQueueId(null);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'មិនអាចលុបកំណត់ត្រា Queue បានទេ។',
      });
    }
  };

  return (
    <div className="space-y-5 animate-card-in">
      {/* Header & Operational Status */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <Bot3D className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900">
                Auto Inbox Chat Bot (Keyword Trigger ២៤/៧)
              </h1>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                ឆ្លើយតបសារ Messenger Inbox ដោយស្វ័យប្រវត្តិ ២៤/៧ តាមពាក្យគន្លឹះ (Keyword), ពាក្យត្រឹមត្រូវ (Exact), ឬ Welcome Message — ទោះបីជាបិទគេហទំព័រក៏ដោយ។
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleProcessQueueNow}
              disabled={processingQueue}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Zap3D className="w-4 h-4" />
              {processingQueue ? 'កំពុងផ្ញើ…' : 'ដំណើរការ Queue'}
            </button>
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
              សូមភ្ជាប់គណនី Facebook ជាមុនសិន ដើម្បីអាច Sync Page Token សម្រាប់ Auto Inbox។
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

        {fbConnected && tokenStatus && tokenStatus.tokenCount === 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-amber-900">
            <span>
              មិនទាន់មាន Page Token អ៊ិនគ្រីបនៅលើ Server ទេ។ សូមចុច «Sync សិទ្ធិ» ក្នុងទំព័រ Auto Comment ដើម្បីប្រើរួមគ្នា។
            </span>
            <button
              type="button"
              onClick={onNavigateAutoComment}
              className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-medium whitespace-nowrap self-start sm:self-auto"
            >
              ទៅ Auto Comment (Sync សិទ្ធិ)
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
            មិនអាចទាញទិន្នន័យ Auto Inbox បានទេ ({loadError}) — សូមពិនិត្យថាអ្នកបាន Run updated <code className="font-mono">supabase/schema.sql</code> រួចហើយ។
          </div>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 border-b border-slate-200">
        <button
          type="button"
          onClick={() => setSubTab('rules')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
            subTab === 'rules'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          ច្បាប់ឆ្លើយតប Inbox ({rules.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('queue')}
          className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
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
              <div className="p-8 text-center text-xs text-slate-500">កំពុងទាញច្បាប់ Auto Inbox…</div>
            ) : rules.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <div className="mx-auto w-fit">
                  <Bot3D className="w-10 h-10 opacity-80" />
                </div>
                <div className="text-sm font-semibold text-slate-800">
                  មិនទាន់មានច្បាប់ Auto Inbox ទេ
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  បង្កើតច្បាប់ដំបូង ដើម្បីឱ្យ Chat Bot ឆ្លើយតបសារអតិថិជនក្នុង Messenger ដោយស្វ័យប្រវត្តិ ២៤/៧។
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
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                        <span>
                          លក្ខខណ្ឌ ({getMatchModeLabel(rule.matchMode)})៖{' '}
                          <strong className="text-slate-800">
                            {rule.matchMode === 'all'
                              ? 'គ្រប់សារទាំងអស់'
                              : rule.keywords.join(', ') || '—'}
                          </strong>
                        </span>
                        <span>
                          Cooldown៖{' '}
                          <strong className="text-slate-800 tabular-nums">
                            {formatCooldown(rule.cooldownSeconds)}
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
                        {rule.chatBotId && (
                          <span className="text-blue-700 font-medium">
                            Chat Bot៖ {rule.chatBotTitle || rule.chatBotId}
                          </span>
                        )}
                        {rule.replyTemplates.length > 0 && (
                          <span>
                            សារបង្វិល៖ {rule.replyTemplates.length} គំរូ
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
            ប្រព័ន្ធប្រើ Meta Webhook <strong className="font-mono text-slate-700">messages</strong>, Page Token អ៊ិនគ្រីប និង Cron Job ដែលមានស្រាប់ដោយស្វ័យប្រវត្តិ (អាទិភាព៖ Page ជាក់លាក់ → ត្រូវពាក្យទាំងស្រុង → មានពាក្យគន្លឹះ → គ្រប់សារ / Welcome)។
          </p>
        </div>
      )}

      {/* Tab 2: Queue & Logs */}
      {subTab === 'queue' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingQueue ? (
            <div className="p-8 text-center text-xs text-slate-500">កំពុងទាញ Queue & ប្រវត្តិផ្ញើ…</div>
          ) : queueItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-800">
                មិនទាន់មានសារ Inbox ចូល Queue ទេ
              </div>
              <p className="text-xs text-slate-500">
                នៅពេលអតិថិជនផ្ញើសារចូល Messenger ដែលត្រូវនឹងច្បាប់ ប្រព័ន្ធនឹងបង្ហាញស្ថានភាពផ្ញើនៅទីនេះភ្លាមៗ។
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4">សារចូលពីអតិថិជន</th>
                    <th className="py-2.5 px-3">Page / ច្បាប់</th>
                    <th className="py-2.5 px-3">ការឆ្លើយតប</th>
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
                          <div className="text-slate-900 font-medium line-clamp-2 break-words">
                            {item.incomingText || '(សារ/Postback គ្មានអត្ថបទ)'}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                            PSID: {item.senderPsid}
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
                        <td className="py-3 px-3 max-w-[220px]">
                          {item.chatBotId ? (
                            <div className="text-[11px] font-medium text-blue-700">
                              Chat Bot Sequence
                            </div>
                          ) : null}
                          {item.replyText ? (
                            <div className="text-[11px] text-slate-600 line-clamp-2 break-words">
                              {item.replyText}
                            </div>
                          ) : !item.chatBotId ? (
                            <span className="text-[11px] text-slate-400">—</span>
                          ) : null}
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
                {editingRule ? 'កែប្រែច្បាប់ Auto Inbox' : 'បង្កើតច្បាប់ Auto Inbox ថ្មី'}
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
                    placeholder="ឧ. ឆ្លើយតបតម្លៃ / Welcome Message"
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
                    លក្ខខណ្ឌចាប់សារ
                  </label>
                  <select
                    value={draft.matchMode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        matchMode:
                          val === 'exact' || val === 'all' ? val : 'keywords',
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  >
                    <option value="keywords">មានពាក្យគន្លឹះ (Contains)</option>
                    <option value="exact">ត្រូវពាក្យទាំងស្រុង (Exact)</option>
                    <option value="all">គ្រប់សារ / Welcome Fallback</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Cooldown ក្នុងអតិថិជនម្នាក់ (វិ.)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={86400}
                    value={draft.cooldownSeconds}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        cooldownSeconds: Math.max(0, Math.min(86400, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    ពន្យារពេលផ្ញើ (0–300 វិ.)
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

              {draft.matchMode !== 'all' && (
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
                    placeholder="តម្លៃ, price, សួរ, ទិញ"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                  />
                </div>
              )}

              {/* Link Existing Multi-Step Chat Bot */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="font-semibold text-slate-800">
                    ភ្ជាប់ Chat Bot ដែលមានស្រាប់ (ផ្ញើអត្ថបទ / រូបភាព / សំឡេង / វីដេអូ តាមលំដាប់)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setModalOpen(false);
                      onNavigateChatBots();
                    }}
                    className="text-[11px] font-medium text-blue-700 hover:underline whitespace-nowrap"
                  >
                    គ្រប់គ្រង Chat Bot
                  </button>
                </div>
                <select
                  value={draft.chatBotId}
                  onChange={(e) => setDraft((prev) => ({ ...prev, chatBotId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                >
                  <option value="">— មិនភ្ជាប់ Chat Bot (ប្រើតែសារខាងក្រោម) —</option>
                  {availableChatBots.map((bot) => (
                    <option key={bot.id} value={bot.id}>
                      {bot.emoji ? `${bot.emoji} ` : ''}
                      {bot.title}
                      {bot.pageName ? ` (${bot.pageName})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Plain-Text Rotating Fallback Templates */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <label className="block font-semibold text-slate-800">
                  សារឆ្លើយតបបង្វិល Anti-Spam (សរសេរ ១ ជួរ = ១ គំរូសារ)
                </label>
                <textarea
                  rows={4}
                  value={draft.replyTemplatesText}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, replyTemplatesText: e.target.value }))
                  }
                  placeholder="បើអ្នកភ្ជាប់ Chat Bot រួច សារនេះនឹងប្រើជាសារបម្រុង (Fallback) ប្រសិនបើ Chat Bot មិនអាចផ្ញើបាន…"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
                <p className="text-[11px] text-slate-500">
                  គាំទ្រ <code className="font-mono">{'{{page}}'}</code> សម្រាប់ឈ្មោះ Page និង{' '}
                  <code className="font-mono">{'{{name}}'}</code>។ ប្រព័ន្ធការពារ Loop ដោយរំលងសារ echo របស់ Page ផ្ទាល់ខ្លួន។
                </p>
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
