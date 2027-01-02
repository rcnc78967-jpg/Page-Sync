export type TimestampValue = string | { seconds: number; nanoseconds?: number } | null;

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_\-]+$/,
  FB_PAGE_ID_PATTERN: /^[a-zA-Z0-9_\-]*$/,
  DATE_PATTERN: /^\d{4}-\d{2}-\d{2}$/,
  PAGE_NAME_MIN: 1,
  PAGE_NAME_MAX: 80,
  CATEGORY_MIN: 1,
  CATEGORY_MAX: 50,
  HANDLE_MAX: 80,
  FB_PAGE_ID_MAX: 64,
  PAGE_AVATAR_URL_MAX: 500,
  LAST_SYNCED_MAX: 40,
  NOTE_MAX: 300,
  ACTOR_ID_MAX: 64,
  ACTOR_NAME_MAX: 120,
  EXTERNAL_ID_MAX: 128,
  PERMALINK_MAX: 300,
  MEDIA_URL_MAX: 2000,
  MEDIA_NAME_MAX: 200,
  TARGET_MIN: 0,
  TARGET_MAX: 100000,
  COUNT_MIN: 0,
  COUNT_MAX: 1000000,
  BOT_TITLE_MAX: 80,
  BOT_CATEGORY_MAX: 40,
  BOT_EMOJI_MAX: 16,
  BOT_TEXT_MAX: 2000,
  BOT_DATA_URL_MAX: 450000,
  BOT_NAME_MAX: 120,
  BOT_TOTAL_BYTES_MAX: 980000,
  BOT_MAX_STEPS: 50,
  BOT_STEP_DELAY_MAX: 3600,
} as const;

export type SyncSource = 'manual' | 'facebook';
export type InteractionType = 'comment' | 'chat';
export type InteractionMediaType = '' | 'image' | 'video' | 'audio' | 'sticker' | 'file';
export type InteractionSenderRole = '' | 'customer' | 'responder';

export interface FacebookPage {
  id: string;
  ownerId: string;
  name: string;
  category: string;
  pageHandle: string;
  fbPageId: string;
  avatarUrl?: string;
  autoSyncEnabled: boolean;
  lastSyncedAt: string;
  dailyChatTarget: number;
  dailyCommentTarget: number;
  isActive: boolean;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface FacebookPageInput {
  name: string;
  category: string;
  pageHandle: string;
  fbPageId?: string;
  avatarUrl?: string;
  autoSyncEnabled?: boolean;
  dailyChatTarget: number;
  dailyCommentTarget: number;
  isActive: boolean;
}

export interface DailyReport {
  id: string;
  ownerId: string;
  pageId: string;
  pageName: string;
  date: string; // YYYY-MM-DD
  chatCount: number;
  commentCount: number;
  note: string;
  syncSource: SyncSource;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface DailyReportInput {
  pageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  note: string;
  syncSource?: SyncSource;
}

export interface PageInteraction {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  interactionType: InteractionType;
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  permalinkUrl: string;
  responderId: string;
  responderName: string;
  replyMessage: string;
  repliedAt: string;
  replyToName: string;
  mediaType?: InteractionMediaType;
  mediaUrl?: string;
  mediaPreviewUrl?: string;
  mediaName?: string;
  latestSenderRole?: InteractionSenderRole;
  latestSenderName?: string;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export type MissedSlaStatus = 'unreplied' | 'replied_late';

export interface MissedSlaAlert {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  interactionId: string;
  interactionType: InteractionType;
  externalId: string;
  actorId: string;
  actorName: string;
  message: string;
  date: string;
  occurredAt: string;
  detectedOverdueAt: string;
  responderId: string;
  responderName: string;
  replyMessage: string;
  repliedAt: string;
  status: MissedSlaStatus;
  durationMs: number;
  permalinkUrl: string;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export type ChatBotStepType = 'text' | 'image' | 'audio' | 'video';

export interface ChatBotStep {
  id: string;
  type: ChatBotStepType;
  delaySeconds: number;
  text: string;
  dataUrl: string;
  url: string;
  name: string;
}

export interface ChatBot {
  id: string;
  ownerId: string;
  pageId: string; // '' means available on all Facebook Pages (legacy single-page fallback)
  pageIds?: string[]; // [] means available on all Pages; 1+ IDs restricts to those specific Pages
  pageName: string;
  title: string;
  category: string;
  emoji: string;
  text: string;
  imageDataUrl: string;
  imageUrl: string;
  audioDataUrl: string;
  audioUrl: string;
  audioName: string;
  videoUrl: string;
  videoName: string;
  steps?: ChatBotStep[];
  sortOrder: number;
  isActive: boolean;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface ChatBotInput {
  pageId: string;
  pageIds?: string[];
  pageName: string;
  title: string;
  category: string;
  emoji: string;
  text: string;
  imageDataUrl: string;
  imageUrl: string;
  audioDataUrl: string;
  audioUrl: string;
  audioName: string;
  videoUrl: string;
  videoName: string;
  steps?: ChatBotStep[];
  sortOrder?: number;
  isActive: boolean;
}

export type SyncModeKey = 'webhook' | 'liveNameEnrich' | 'manualSync';

export interface SyncSourceStats {
  date: string; // YYYY-MM-DD
  webhookEvents: number;
  liveNameEnrichPulls: number;
  liveNameEnrichRecords: number;
  manualSyncPulls: number;
  manualSyncRecords: number;
  lastWebhookAt: string | null;
  lastLiveEnrichAt: string | null;
  lastManualSyncAt: string | null;
  lastManualDays: number;
}

export interface ActiveSyncProgress {
  mode: 'liveNameEnrich' | 'manualSync';
  completed: number;
  total: number;
  pageName: string;
  days: number;
}

export type AutoCommentMatchMode = 'all' | 'keywords';
export type CommentQueueStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'partial'
  | 'failed'
  | 'skipped';

export interface AutoCommentRule {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  name: string;
  postId: string;
  matchMode: AutoCommentMatchMode;
  keywords: string[];
  publicReplyEnabled: boolean;
  publicReplyTemplates: string[];
  privateReplyEnabled: boolean;
  privateReplyTemplates: string[];
  delaySeconds: number;
  isActive: boolean;
  triggeredCount: number;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface AutoCommentRuleInput {
  pageId: string;
  fbPageId: string;
  pageName: string;
  name: string;
  postId: string;
  matchMode: AutoCommentMatchMode;
  keywords: string[];
  publicReplyEnabled: boolean;
  publicReplyTemplates: string[];
  privateReplyEnabled: boolean;
  privateReplyTemplates: string[];
  delaySeconds: number;
  isActive: boolean;
}

export interface CommentReplyQueueItem {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  ruleId: string;
  ruleName: string;
  commentId: string;
  postId: string;
  commenterId: string;
  commenterName: string;
  commentText: string;
  publicReplyText: string;
  privateReplyText: string;
  publicEnabled: boolean;
  privateEnabled: boolean;
  publicSent: boolean;
  privateSent: boolean;
  status: CommentQueueStatus;
  errorMessage: string;
  attempts: number;
  maxAttempts: number;
  nextRunAt: string;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InboxReplyMatchMode = 'keywords' | 'exact' | 'all';

export interface InboxAutoReplyRule {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  name: string;
  matchMode: InboxReplyMatchMode;
  keywords: string[];
  chatBotId: string;
  chatBotTitle: string;
  replyTemplates: string[];
  cooldownSeconds: number;
  delaySeconds: number;
  isActive: boolean;
  triggeredCount: number;
  createdAt: TimestampValue;
  updatedAt: TimestampValue;
}

export interface InboxAutoReplyRuleInput {
  pageId: string;
  fbPageId: string;
  pageName: string;
  name: string;
  matchMode: InboxReplyMatchMode;
  keywords: string[];
  chatBotId: string;
  chatBotTitle: string;
  replyTemplates: string[];
  cooldownSeconds: number;
  delaySeconds: number;
  isActive: boolean;
}

export interface InboxReplyQueueItem {
  id: string;
  ownerId: string;
  pageId: string;
  fbPageId: string;
  pageName: string;
  ruleId: string;
  ruleName: string;
  messageId: string;
  senderPsid: string;
  incomingText: string;
  chatBotId: string;
  replyText: string;
  status: CommentQueueStatus;
  errorMessage: string;
  attempts: number;
  maxAttempts: number;
  nextRunAt: string;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}
