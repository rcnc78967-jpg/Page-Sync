import { Fragment, useMemo, useState } from 'react';
import {
  Chat3D,
  Comment3D,
  Download3D,
  ExternalLink3D,
  Search3D,
  Trash3D,
  Users3D,
} from './Icons3D';
import type {
  CommentQueueStatus,
  CommentReplyQueueItem,
  FacebookPage,
} from '../types/report';

interface AutoCommentLeadsTabProps {
  queueItems: CommentReplyQueueItem[];
  pages: FacebookPage[];
  loading: boolean;
  onClearAll?: () => Promise<void>;
  clearingAll?: boolean;
}

interface CommenterGroup {
  key: string;
  commenterId: string;
  commenterName: string;
  fbPageId: string;
  pageName: string;
  totalComments: number;
  inboxSentCount: number;
  publicSentCount: number;
  pendingCount: number;
  failedCount: number;
  latestCommentText: string;
  latestRuleName: string;
  latestCommentId: string;
  latestPostId: string;
  latestStatus: CommentQueueStatus;
  latestAt: string;
  latestAtMs: number;
  comments: CommentReplyQueueItem[];
}

type StatusFilter = 'all' | 'replied' | 'pending' | 'failed';

const SAFE_FB_OBJECT_ID = /^[0-9]+(?:_[0-9]+)?$/;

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

function buildSafeFacebookUrl(commentId: string, postId: string): string | null {
  const cId = commentId.trim();
  if (SAFE_FB_OBJECT_ID.test(cId)) {
    return `https://www.facebook.com/${cId}`;
  }
  const pId = postId.trim();
  if (SAFE_FB_OBJECT_ID.test(pId)) {
    return `https://www.facebook.com/${pId}`;
  }
  return null;
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function AutoCommentLeadsTab({
  queueItems,
  pages,
  loading,
  onClearAll,
  clearingAll = false,
}: AutoCommentLeadsTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPageKey, setSelectedPageKey] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const pageOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of pages) {
      if (p.fbPageId) {
        map.set(p.fbPageId, p.name || p.fbPageId);
      }
    }
    for (const q of queueItems) {
      if (q.fbPageId && !map.has(q.fbPageId)) {
        map.set(q.fbPageId, q.pageName || q.fbPageId);
      }
    }
    return Array.from(map.entries()).map(([fbPageId, pageName]) => ({
      fbPageId,
      pageName,
    }));
  }, [pages, queueItems]);

  const commenterGroups = useMemo<CommenterGroup[]>(() => {
    const groups = new Map<string, CommenterGroup>();

    for (const item of queueItems) {
      const normalizedId = item.commenterId.trim();
      const normalizedName = item.commenterName.trim() || 'អតិថិជន Facebook';
      const personToken = normalizedId || `name:${normalizedName.toLowerCase()}`;
      const key = `${item.fbPageId || 'unknown'}::${personToken}`;

      const itemTimeIso = item.createdAt || item.sentAt || item.updatedAt;
      const itemTimeMs = Date.parse(itemTimeIso);
      const safeMs = Number.isNaN(itemTimeMs) ? 0 : itemTimeMs;

      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          commenterId: normalizedId,
          commenterName: normalizedName,
          fbPageId: item.fbPageId,
          pageName: item.pageName || 'Facebook Page',
          totalComments: 0,
          inboxSentCount: 0,
          publicSentCount: 0,
          pendingCount: 0,
          failedCount: 0,
          latestCommentText: item.commentText,
          latestRuleName: item.ruleName,
          latestCommentId: item.commentId,
          latestPostId: item.postId,
          latestStatus: item.status,
          latestAt: itemTimeIso,
          latestAtMs: safeMs,
          comments: [],
        };
        groups.set(key, group);
      }

      group.totalComments += 1;
      if (item.privateSent) group.inboxSentCount += 1;
      if (item.publicSent) group.publicSentCount += 1;
      if (item.status === 'pending' || item.status === 'processing') group.pendingCount += 1;
      if (item.status === 'failed') group.failedCount += 1;
      group.comments.push(item);

      if (safeMs >= group.latestAtMs) {
        group.latestAtMs = safeMs;
        group.latestAt = itemTimeIso;
        group.latestCommentText = item.commentText;
        group.latestRuleName = item.ruleName;
        group.latestCommentId = item.commentId;
        group.latestPostId = item.postId;
        group.latestStatus = item.status;
        if (normalizedName && normalizedName !== 'អតិថិជន Facebook') {
          group.commenterName = normalizedName;
        }
      }
    }

    const result = Array.from(groups.values());
    for (const g of result) {
      g.comments.sort((a, b) => {
        const aMs = Date.parse(a.createdAt || a.sentAt || '') || 0;
        const bMs = Date.parse(b.createdAt || b.sentAt || '') || 0;
        return bMs - aMs;
      });
    }
    result.sort((a, b) => b.latestAtMs - a.latestAtMs);
    return result;
  }, [queueItems]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return commenterGroups.filter((group) => {
      if (selectedPageKey !== 'all' && group.fbPageId !== selectedPageKey) {
        return false;
      }
      if (statusFilter === 'replied') {
        if (group.inboxSentCount === 0 && group.publicSentCount === 0) return false;
      } else if (statusFilter === 'pending') {
        if (group.pendingCount === 0) return false;
      } else if (statusFilter === 'failed') {
        if (group.failedCount === 0) return false;
      }
      if (!q) return true;
      if (group.commenterName.toLowerCase().includes(q)) return true;
      if (group.commenterId.toLowerCase().includes(q)) return true;
      if (group.pageName.toLowerCase().includes(q)) return true;
      return group.comments.some((c) => c.commentText.toLowerCase().includes(q));
    });
  }, [commenterGroups, searchQuery, selectedPageKey, statusFilter]);

  const summary = useMemo(() => {
    let totalComments = 0;
    let totalInboxSent = 0;
    let totalPublicSent = 0;
    for (const g of filteredGroups) {
      totalComments += g.totalComments;
      totalInboxSent += g.inboxSentCount;
      totalPublicSent += g.publicSentCount;
    }
    return {
      uniqueCommenters: filteredGroups.length,
      totalComments,
      totalInboxSent,
      totalPublicSent,
    };
  }, [filteredGroups]);

  const handleExportCsv = () => {
    if (filteredGroups.length === 0) return;
    const headers = [
      'ឈ្មោះអ្នក Comment',
      'Facebook User ID',
      'Page',
      'ចំនួន Comment',
      'បានផ្ញើ Inbox',
      'បាន Reply Comment',
      'Comment ចុងក្រោយ',
      'ច្បាប់',
      'ស្ថានភាពចុងក្រោយ',
      'ពេលវេលាចុងក្រោយ',
    ];
    const rows = filteredGroups.map((g) => [
      g.commenterName,
      g.commenterId,
      g.pageName,
      g.totalComments,
      g.inboxSentCount,
      g.publicSentCount,
      g.latestCommentText,
      g.latestRuleName,
      getStatusMeta(g.latestStatus).label,
      formatDateTime(g.latestAt),
    ]);
    const csv =
      '\uFEFF' +
      [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    link.download = `pagepulse-commenters-${stamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Real-time summary strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Users3D className="w-6 h-6 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">
                ទិន្នន័យអ្នកចូល Comment (ចាប់ដោយ Auto Comment ស្វ័យប្រវត្តិ)
              </h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                រក្សាទុក និងបង្ហាញភ្លាមៗរាល់អតិថិជនដែល Comment ត្រូវនឹងច្បាប់ Auto Comment របស់អ្នក។
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredGroups.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Download3D className="w-4 h-4 shrink-0" />
              ទាញយក CSV
            </button>

            {onClearAll &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => {
                      void onClearAll().finally(() => {
                        setConfirmClearAll(false);
                        setExpandedKey(null);
                      });
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {clearingAll ? 'កំពុងលុប…' : 'បញ្ជាក់លុបទាំងអស់'}
                  </button>
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 whitespace-nowrap"
                  >
                    បោះបង់
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  disabled={queueItems.length === 0 || clearingAll}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  <Trash3D className="w-4 h-4 shrink-0" />
                  Clear all
                </button>
              ))}
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <div className="text-[11px] text-slate-500">អ្នក Comment សរុប</div>
            <div className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">
              {summary.uniqueCommenters}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Comment សរុប</div>
            <div className="mt-0.5 text-base font-bold text-blue-700 tabular-nums">
              {summary.totalComments}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">បានផ្ញើ Inbox</div>
            <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
              {summary.totalInboxSent}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">បាន Reply Comment</div>
            <div className="mt-0.5 text-base font-bold text-indigo-700 tabular-nums">
              {summary.totalPublicSent}
            </div>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <div className="relative md:col-span-6">
            <Search3D className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ស្វែងរកតាមឈ្មោះ, Facebook ID, ឬខ្លឹមសារ Comment…"
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={selectedPageKey}
              onChange={(e) => setSelectedPageKey(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
              aria-label="ជ្រើស Page"
            >
              <option value="all">គ្រប់ Page ទាំងអស់</option>
              {pageOptions.map((opt) => (
                <option key={opt.fbPageId} value={opt.fbPageId}>
                  {opt.pageName}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500"
              aria-label="ច្រោះតាមស្ថានភាព"
            >
              <option value="all">គ្រប់ស្ថានភាព</option>
              <option value="replied">បានឆ្លើយតបរួច (Inbox / Comment)</option>
              <option value="pending">កំពុងរង់ចាំ</option>
              <option value="failed">បរាជ័យ</option>
            </select>
          </div>
        </div>
      </div>

      {/* Captured Commenters Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            កំពុងទាញទិន្នន័យអ្នកចូល Comment…
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="mx-auto w-fit">
              <Comment3D className="w-10 h-10 opacity-75" />
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {commenterGroups.length === 0
                ? 'មិនទាន់មានអ្នកចូល Comment ត្រូវបានចាប់នៅឡើយទេ'
                : 'រកមិនឃើញអ្នក Comment ត្រូវនឹងលក្ខខណ្ឌស្វែងរកទេ'}
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {commenterGroups.length === 0
                ? 'នៅពេលអតិថិជន Comment លើ Post ហើយ Auto Comment ចាប់បាន ឈ្មោះ លេខសម្គាល់ Facebook និងខ្លឹមសារ Comment នឹងបង្ហាញនៅទីនេះដោយស្វ័យប្រវត្តិ។'
                : 'សូមសាកល្បងលុបពាក្យស្វែងរក ឬប្ដូរតម្រង Page / ស្ថានភាព។'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-2.5 px-4">អ្នកចូល Comment</th>
                  <th className="py-2.5 px-3">Comment ចុងក្រោយ</th>
                  <th className="py-2.5 px-3">Page / ច្បាប់</th>
                  <th className="py-2.5 px-3 text-center">ចំនួន</th>
                  <th className="py-2.5 px-3">ការឆ្លើយតប</th>
                  <th className="py-2.5 px-3">ពេលវេលាចុងក្រោយ</th>
                  <th className="py-2.5 px-4 text-right">លម្អិត</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredGroups.map((group) => {
                  const isExpanded = expandedKey === group.key;
                  const meta = getStatusMeta(group.latestStatus);
                  const fbUrl = buildSafeFacebookUrl(group.latestCommentId, group.latestPostId);

                  return (
                    <Fragment key={group.key}>
                      <tr className="hover:bg-slate-50/70 align-top">
                        <td className="py-3 px-4 max-w-[220px]">
                          <div className="font-semibold text-slate-900 truncate">
                            {group.commenterName}
                          </div>
                          {group.commenterId ? (
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                              ID: {group.commenterId}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-400 mt-0.5">គ្មាន ID</div>
                          )}
                        </td>

                        <td className="py-3 px-3 max-w-[280px]">
                          <div className="text-slate-700 line-clamp-2 break-words">
                            {group.latestCommentText || '(គ្មានអត្ថបទ)'}
                          </div>
                          <div className="mt-1">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border ${meta.className}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-medium text-slate-800">{group.pageName}</div>
                          <div className="text-[11px] text-slate-500">
                            {group.latestRuleName || '—'}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          <span className="inline-flex items-center justify-center min-w-[28px] px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-bold tabular-nums">
                            {group.totalComments}
                          </span>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap space-y-1 text-[11px]">
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <Chat3D className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Inbox:{' '}
                              <strong className="tabular-nums text-emerald-700">
                                {group.inboxSentCount}
                              </strong>
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-700">
                            <Comment3D className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              Reply:{' '}
                              <strong className="tabular-nums text-indigo-700">
                                {group.publicSentCount}
                              </strong>
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 whitespace-nowrap text-[11px] text-slate-500 tabular-nums">
                          {formatDateTime(group.latestAt)}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {fbUrl && (
                              <a
                                href={fbUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:border-blue-200 transition-colors"
                                title="បើកមើលលើ Facebook"
                              >
                                <ExternalLink3D className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedKey(isExpanded ? null : group.key)}
                              className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
                            >
                              {isExpanded ? 'បិទ' : 'មើល'}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={7} className="px-4 py-3.5">
                            <div className="text-[11px] font-semibold text-slate-700 mb-2">
                              ប្រវត្តិ Comment ទាំងអស់របស់ {group.commenterName} ({group.totalComments})
                            </div>
                            <div className="space-y-2">
                              {group.comments.map((c) => {
                                const cMeta = getStatusMeta(c.status);
                                const cUrl = buildSafeFacebookUrl(c.commentId, c.postId);
                                return (
                                  <div
                                    key={c.id}
                                    className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span
                                          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border ${cMeta.className}`}
                                        >
                                          {cMeta.label}
                                        </span>
                                        <span className="text-[11px] text-slate-500">
                                          {c.ruleName || '—'}
                                        </span>
                                        {c.postId && (
                                          <span className="text-[10px] font-mono text-slate-400">
                                            Post: {c.postId}
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className="text-[11px] text-slate-500 tabular-nums">
                                          {formatDateTime(c.createdAt || c.sentAt)}
                                        </span>
                                        {cUrl && (
                                          <a
                                            href={cUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[11px] font-medium text-blue-700 hover:underline inline-flex items-center gap-1"
                                          >
                                            បើកលើ FB
                                            <ExternalLink3D className="w-3 h-3" />
                                          </a>
                                        )}
                                      </div>
                                    </div>

                                    <div className="text-xs text-slate-800 break-words">
                                      <span className="font-semibold text-slate-500">Comment៖ </span>
                                      {c.commentText || '(គ្មានអត្ថបទ)'}
                                    </div>

                                    {c.privateReplyText && (
                                      <div className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-100 rounded px-2.5 py-1.5 break-words">
                                        <span className="font-semibold">
                                          Inbox Reply {c.privateSent ? '(បានផ្ញើ ✓)' : '(មិនទាន់ផ្ញើ)'}៖{' '}
                                        </span>
                                        {c.privateReplyText}
                                      </div>
                                    )}

                                    {c.publicReplyText && (
                                      <div className="text-[11px] text-indigo-800 bg-indigo-50/70 border border-indigo-100 rounded px-2.5 py-1.5 break-words">
                                        <span className="font-semibold">
                                          Public Reply {c.publicSent ? '(បានផ្ញើ ✓)' : '(មិនទាន់ផ្ញើ)'}៖{' '}
                                        </span>
                                        {c.publicReplyText}
                                      </div>
                                    )}

                                    {c.errorMessage && (
                                      <div className="text-[11px] text-rose-600 break-words">
                                        មូលហេតុ៖ {c.errorMessage}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
