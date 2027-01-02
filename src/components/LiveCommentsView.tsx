import { useMemo, useState, type CSSProperties } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  ExternalLink,
  MessageCircle,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import { getLocalDateStringFromIso, getTodayDateString } from '../lib/dateUtils';
import { playNewCommentVoiceAlert } from '../lib/chatNotification';
import { deletePageInteraction, markCommentReplyStatus } from '../lib/reportService';
import { PageAvatar } from './PageAvatar';
import type { FacebookPage, PageInteraction } from '../types/report';

interface LiveCommentsViewProps {
  pages: FacebookPage[];
  interactions: PageInteraction[];
  loading: boolean;
  responderName: string;
  commentSoundEnabled: boolean;
  onToggleCommentSound: () => void | Promise<void>;
  onOpenAutoComment: () => void;
}

type StatusFilter = 'all' | 'unreplied' | 'replied';
type DateFilter = 'today' | 'all';

function formatCommentTime(iso: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('km-KH', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatRelativeAgo(iso: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return `មុន ${diffSec} វិនាទី`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `មុន ${diffMin} នាទី`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `មុន ${diffHr} ម៉ោង`;
  const diffDay = Math.floor(diffHr / 24);
  return `មុន ${diffDay} ថ្ងៃ`;
}

export function LiveCommentsView({
  pages,
  interactions,
  loading,
  responderName,
  commentSoundEnabled,
  onToggleCommentSound,
  onOpenAutoComment,
}: LiveCommentsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPageId, setSelectedPageId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('today');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const todayStr = getTodayDateString();
  const pageNameById = useMemo(() => new Map(pages.map((p) => [p.id, p.name])), [pages]);
  const pageAvatarById = useMemo(
    () => new Map(pages.map((p) => [p.id, p.avatarUrl || ''])),
    [pages],
  );

  const allComments = useMemo(() => {
    return interactions
      .filter((item) => item.interactionType === 'comment')
      .sort((a, b) => (b.occurredAt || b.date).localeCompare(a.occurredAt || a.date));
  }, [interactions]);

  const stats = useMemo(() => {
    let total = 0;
    let unreplied = 0;
    let replied = 0;
    let todayCount = 0;
    for (const c of allComments) {
      total += 1;
      if (c.repliedAt) replied += 1;
      else unreplied += 1;
      if (
        c.date === todayStr ||
        (Boolean(c.occurredAt) && getLocalDateStringFromIso(c.occurredAt) === todayStr)
      ) {
        todayCount += 1;
      }
    }
    return { total, unreplied, replied, todayCount };
  }, [allComments, todayStr]);

  const filteredComments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allComments.filter((c) => {
      const isToday =
        c.date === todayStr ||
        (Boolean(c.occurredAt) && getLocalDateStringFromIso(c.occurredAt) === todayStr);
      if (dateFilter === 'today' && !isToday) return false;
      if (selectedPageId !== 'all' && c.pageId !== selectedPageId) return false;
      if (statusFilter === 'unreplied' && Boolean(c.repliedAt)) return false;
      if (statusFilter === 'replied' && !c.repliedAt) return false;
      if (!q) return true;
      const resolvedPage = (pageNameById.get(c.pageId) ?? c.pageName).toLowerCase();
      return (
        c.actorName.toLowerCase().includes(q) ||
        c.message.toLowerCase().includes(q) ||
        resolvedPage.includes(q)
      );
    });
  }, [allComments, dateFilter, todayStr, selectedPageId, statusFilter, searchQuery, pageNameById]);

  const showBanner = (kind: 'ok' | 'err', text: string) => {
    setBannerMsg({ kind, text });
    window.setTimeout(() => {
      setBannerMsg((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  const handleToggleReplied = async (item: PageInteraction) => {
    setBusyId(item.id);
    setConfirmDeleteId(null);
    try {
      const nextReplied = !item.repliedAt;
      await markCommentReplyStatus(item.id, nextReplied, responderName);
      showBanner(
        'ok',
        nextReplied
          ? `បានសម្គាល់ Comment របស់ ${item.actorName} ថាបានឆ្លើយតប។`
          : `បានត្រឡប់ Comment របស់ ${item.actorName} ទៅមិនទាន់ឆ្លើយតប។`,
      );
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'មិនអាចកែប្រែស្ថានភាព Comment បានទេ។');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: PageInteraction) => {
    if (confirmDeleteId !== item.id) {
      setConfirmDeleteId(item.id);
      return;
    }
    setBusyId(item.id);
    try {
      await deletePageInteraction(item.id);
      setConfirmDeleteId(null);
      showBanner('ok', 'បានលុប Comment ពីបញ្ជីរួចរាល់។');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'មិនអាចលុប Comment បានទេ។');
    } finally {
      setBusyId(null);
    }
  };

  const handleTestCommentVoice = () => {
    const samplePage = pages[0]?.name || 'Page របស់អ្នក';
    void playNewCommentVoiceAlert({
      actorName: 'សុខ ដារ៉ា',
      pageName: samplePage,
      forceTest: true,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <section
        className="animate-card-in rounded-2xl bg-gradient-to-r from-emerald-50 via-white to-amber-50/80 border border-emerald-200/80 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xs"
        style={{ '--stagger': 0 } as CSSProperties}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20 shrink-0">
            <MessageCircle className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">Comment ផ្ទាល់</h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                <Zap className="w-3 h-3" />
                0% Rate Limit
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTestCommentVoice}
            className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer whitespace-nowrap"
          >
            <Volume2 className="w-4 h-4" />
            <span>សាកសំឡេង Comment</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleCommentSound()}
            aria-pressed={commentSoundEnabled}
            className={`btn-animated inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer whitespace-nowrap ${
              commentSoundEnabled
                ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {commentSoundEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
            <span>{commentSoundEnabled ? 'សំឡេង: បើក' : 'សំឡេង: បិទ'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenAutoComment}
            className="btn-animated inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
            <span>កំណត់ Auto Comment</span>
          </button>
        </div>
      </section>

      {bannerMsg && (
        <div
          className={`animate-card-in rounded-xl px-4 py-3 text-xs sm:text-sm font-medium border ${
            bannerMsg.kind === 'ok'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}
        >
          {bannerMsg.text}
        </div>
      )}

      {/* KPI Strip */}
      <div
        className="animate-card-in grid grid-cols-2 lg:grid-cols-4 gap-3"
        style={{ '--stagger': 1 } as CSSProperties}
      >
        {[
          { label: 'Comment ថ្ងៃនេះ', value: stats.todayCount, tone: 'text-emerald-700' },
          { label: 'មិនទាន់ឆ្លើយតប', value: stats.unreplied, tone: stats.unreplied > 0 ? 'text-amber-700' : 'text-slate-800' },
          { label: 'បានឆ្លើយតប', value: stats.replied, tone: 'text-teal-700' },
          { label: 'Comment សរុប', value: stats.total, tone: 'text-slate-900' },
        ].map((item) => (
          <div
            key={item.label}
            className="bg-white border border-slate-200 rounded-xl px-4 py-3"
          >
            <div className="text-[11px] font-medium text-slate-500">{item.label}</div>
            <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${item.tone}`}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filters & Feed List */}
      <section
        className="animate-card-in bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs"
        style={{ '--stagger': 2 } as CSSProperties}
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'ថ្ងៃនេះ' },
                  { id: 'all', label: 'ទាំងអស់' },
                ] as { id: DateFilter; label: string }[]
              ).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDateFilter(d.id)}
                  className={`btn-animated px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                    dateFilter === d.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {d.label}
                </button>
              ))}
              <span className="h-4 w-px bg-slate-200 mx-1 hidden sm:inline-block" aria-hidden="true" />
              {(
                [
                  { id: 'all', label: 'គ្រប់ស្ថានភាព' },
                  { id: 'unreplied', label: 'មិនទាន់ឆ្លើយ' },
                  { id: 'replied', label: 'បានឆ្លើយ' },
                ] as { id: StatusFilter; label: string }[]
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`btn-animated px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                    statusFilter === st.id
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
              <select
                value={selectedPageId}
                onChange={(e) => setSelectedPageId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-400 focus:outline-none text-xs text-slate-800"
              >
                <option value="all">គ្រប់ Page ទាំងអស់</option>
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ស្វែងរកឈ្មោះ ឬសារ Comment..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-400 focus:outline-none text-xs text-slate-900"
                />
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredComments.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <MessageCircle className="w-9 h-9 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">
              {dateFilter === 'today'
                ? 'មិនទាន់មាន Comment ថ្មីថ្ងៃនេះទេ'
                : 'រកមិនឃើញ Comment ដែលត្រូវនឹងតម្រងទេ'}
            </div>
            <p className="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
              ពេលអតិថិជន Comment នៅលើ Post របស់ Page ដែលបាន Subscribe field <span className="font-mono">feed</span> វានឹងលោតចូលទីនេះភ្លាមៗដោយមិនប្រើ Rate Limit។
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredComments.map((item, idx) => {
              const displayPage = pageNameById.get(item.pageId) ?? item.pageName;
              const isReplied = Boolean(item.repliedAt);
              const isBusy = busyId === item.id;
              const isConfirmDelete = confirmDeleteId === item.id;
              const relAgo = formatRelativeAgo(item.occurredAt);
              const safeFbUrl =
                item.permalinkUrl && /^https:\/\//i.test(item.permalinkUrl)
                  ? item.permalinkUrl
                  : '';

              return (
                <article
                  key={item.id}
                  style={{ '--stagger': Math.min(idx, 6) } as CSSProperties}
                  className={`pp-cart-item-in p-4 sm:p-5 transition-colors hover:bg-emerald-50/35 ${
                    !isReplied ? 'border-l-4 border-l-amber-400' : 'border-l-4 border-l-emerald-500'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                          isReplied
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {(item.actorName || 'A').trim().charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {item.actorName || 'អតិថិជន Facebook'}
                          </span>
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                            <PageAvatar
                              name={displayPage}
                              src={pageAvatarById.get(item.pageId)}
                              size="xs"
                              className="border-emerald-200/80"
                            />
                            <span>{displayPage}</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                              isReplied
                                ? 'bg-teal-50 text-teal-700 border-teal-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                          >
                            {isReplied ? 'បានឆ្លើយតប' : 'មិនទាន់ឆ្លើយតប'}
                          </span>
                        </div>

                        <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200/70 rounded-xl px-3.5 py-2.5 break-words">
                          {item.message || '（Comment គ្មានអក្សរ ឬជារូបភាព/ស្ទីកគ័រ）'}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>{formatCommentTime(item.occurredAt || item.date)}</span>
                            {relAgo && <span className="text-emerald-700 font-medium">· {relAgo}</span>}
                          </span>
                          {isReplied && item.responderName && (
                            <span className="text-teal-700">
                              ឆ្លើយដោយ: <strong>{item.responderName}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 pl-13 lg:pl-0">
                      {safeFbUrl && (
                        <a
                          href={safeFbUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-xs font-semibold text-blue-700 whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>បើកលើ Facebook</span>
                        </a>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleReplied(item)}
                        className={`btn-animated inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                          isReplied
                            ? 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
                            : 'bg-emerald-600 hover:bg-emerald-700 border-emerald-600 text-white'
                        }`}
                      >
                        {isReplied ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>មិនទាន់ឆ្លើយ</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>សម្គាល់ថាបានឆ្លើយ</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(item)}
                        className={`btn-animated inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-60 cursor-pointer whitespace-nowrap ${
                          isConfirmDelete
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border-slate-200 hover:border-rose-200'
                        }`}
                        title={isConfirmDelete ? 'ចុចម្ដងទៀតដើម្បីបញ្ជាក់លុប' : 'លុប'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {isConfirmDelete && <span>បញ្ជាក់?</span>}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
