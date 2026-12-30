import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert3D,
  Bot3D,
  Check3D,
  Clock3D,
  Close3D,
  Copy3D,
  Edit3D,
  Google3D,
  Image3D,
  Link3D,
  Mic3D,
  Pause3D,
  Play3D,
  Plus3D,
  Rotate3D,
  Search3D,
  Smile3D,
  Trash3D,
  Video3D,
  Volume3D,
} from './Icons3D';
import { MessengerVoiceBubble } from './MessengerVoiceBubble';
import {
  BOT_CATEGORIES,
  BOT_ICON_EMOJIS,
  QUICK_EMOJIS,
  STEP_DELAY_PRESETS,
  botAppliesToPage,
  compressImageToDataUrl,
  createEmptyBotStep,
  estimateStepsBytes,
  formatBotScopeLabel,
  formatBytesKb,
  formatDelayKhmer,
  getBotPageIds,
  getBotSteps,
  getTotalSequenceDelaySeconds,
  isValidHttpsUrl,
  readAudioFileToDataUrl,
  stepTypeLabel,
} from '../lib/botMedia';
import {
  fetchCloudinaryStatus,
  uploadMediaToCloudinary,
} from '../lib/cloudinaryApi';
import {
  SCHEMA_LIMITS,
  type ChatBot,
  type ChatBotInput,
  type ChatBotStep,
  type ChatBotStepType,
  type FacebookPage,
} from '../types/report';

interface ChatBotsViewProps {
  pages: FacebookPage[];
  chatBots: ChatBot[];
  loading: boolean;
  fbConnected?: boolean;
  onNavigatePages?: () => void;
  onCreateBot: (input: ChatBotInput) => Promise<void>;
  onUpdateBot: (botId: string, input: ChatBotInput) => Promise<void>;
  onToggleBotActive: (bot: ChatBot) => Promise<void>;
  onRequestDeleteBot: (bot: ChatBot) => void;
}

interface BotFormState {
  pageIds: string[]; // [] means available on all Facebook Pages
  title: string;
  category: string;
  emoji: string;
  steps: ChatBotStep[];
  sortOrder: number;
  isActive: boolean;
}

function emptyForm(sortOrder: number): BotFormState {
  return {
    pageIds: [],
    title: '',
    category: 'ស្វាគមន៍',
    emoji: '🤖',
    steps: [createEmptyBotStep('text', 0)],
    sortOrder,
    isActive: true,
  };
}

function botToForm(bot: ChatBot): BotFormState {
  const existingSteps = getBotSteps(bot);
  return {
    pageIds: getBotPageIds(bot),
    title: bot.title,
    category: bot.category || 'ទូទៅ',
    emoji: bot.emoji || '🤖',
    steps:
      existingSteps.length > 0
        ? existingSteps.map((s) => ({ ...s }))
        : [createEmptyBotStep('text', 0)],
    sortOrder: bot.sortOrder ?? 0,
    isActive: bot.isActive,
  };
}

function stepBadgeClasses(type: ChatBotStepType): string {
  if (type === 'image') return 'bg-sky-50 text-sky-700 border-sky-200';
  if (type === 'audio') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (type === 'video') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  return 'bg-purple-50 text-purple-700 border-purple-200';
}

function stepHasContent(step: ChatBotStep): boolean {
  if (step.type === 'text') return Boolean((step.text || '').trim());
  if (step.type === 'video') return Boolean((step.url || '').trim());
  return Boolean((step.dataUrl || '').trim() || (step.url || '').trim());
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe contexts
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function buildBotTextSummary(steps: ChatBotStep[]): string {
  return steps
    .filter((s) => s.type === 'text' && Boolean((s.text || '').trim()))
    .map((s) => (s.text || '').trim())
    .join('\n\n');
}

export function ChatBotsView({
  pages,
  chatBots,
  loading,
  fbConnected = false,
  onNavigatePages,
  onCreateBot,
  onUpdateBot,
  onToggleBotActive,
  onRequestDeleteBot,
}: ChatBotsViewProps) {
  const isStandaloneMode = pages.length === 0;
  const [pageFilter, setPageFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBot, setEditingBot] = useState<ChatBot | null>(null);
  const [form, setForm] = useState<BotFormState>(() => emptyForm(0));
  const [delayUnits, setDelayUnits] = useState<Record<string, 'sec' | 'min'>>({});
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [stepSuccess, setStepSuccess] = useState<Record<string, string>>({});
  const [activeEmojiStepId, setActiveEmojiStepId] = useState<string | null>(null);
  const [processingStepId, setProcessingStepId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [cloudinaryReady, setCloudinaryReady] = useState<boolean | null>(null);
  const [draggedStepIndex, setDraggedStepIndex] = useState<number | null>(null);
  const [dragOverStepIndex, setDragOverStepIndex] = useState<number | null>(null);
  const [recentlyMovedStepId, setRecentlyMovedStepId] = useState<string | null>(null);
  const dragAllowedRef = useRef(false);
  const moveHighlightTimerRef = useRef<number | null>(null);
  const [formPageScope, setFormPageScope] = useState<'all' | 'selected'>('all');
  const [assigningBot, setAssigningBot] = useState<ChatBot | null>(null);
  const [assignPageIds, setAssignPageIds] = useState<string[]>([]);
  const [assignScope, setAssignScope] = useState<'all' | 'selected'>('all');
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Copy feedback + standalone Chat Bot Runner / Preview Simulator
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyResetTimerRef = useRef<number | null>(null);
  const [runningBot, setRunningBot] = useState<ChatBot | null>(null);
  const [simSentCount, setSimSentCount] = useState<number>(0);
  const [simWaitingSeconds, setSimWaitingSeconds] = useState<number>(0);
  const [simRunning, setSimRunning] = useState<boolean>(false);
  const simTimeoutRef = useRef<number | null>(null);
  const simIntervalRef = useRef<number | null>(null);
  const simEndRef = useRef<HTMLDivElement | null>(null);

  const clearSimTimers = () => {
    if (simTimeoutRef.current !== null) {
      window.clearTimeout(simTimeoutRef.current);
      simTimeoutRef.current = null;
    }
    if (simIntervalRef.current !== null) {
      window.clearInterval(simIntervalRef.current);
      simIntervalRef.current = null;
    }
  };

  const handleCopy = async (key: string, value: string) => {
    const ok = await copyTextToClipboard(value);
    if (!ok) return;
    setCopiedKey(key);
    if (copyResetTimerRef.current !== null) {
      window.clearTimeout(copyResetTimerRef.current);
    }
    copyResetTimerRef.current = window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
      copyResetTimerRef.current = null;
    }, 1800);
  };

  const runningBotSteps = useMemo(
    () => (runningBot ? getBotSteps(runningBot) : []),
    [runningBot],
  );

  const openRunnerModal = (bot: ChatBot) => {
    clearSimTimers();
    setRunningBot(bot);
    setSimSentCount(0);
    setSimWaitingSeconds(0);
    setSimRunning(true);
  };

  const closeRunnerModal = () => {
    clearSimTimers();
    setSimRunning(false);
    setSimWaitingSeconds(0);
    setRunningBot(null);
  };

  const handleSimReplay = () => {
    clearSimTimers();
    setSimSentCount(0);
    setSimWaitingSeconds(0);
    setSimRunning(true);
  };

  const handleSimSkipWait = () => {
    clearSimTimers();
    setSimWaitingSeconds(0);
    setSimSentCount((c) => Math.min(runningBotSteps.length, c + 1));
    setSimRunning(true);
  };

  const handleSimTogglePause = () => {
    if (simSentCount >= runningBotSteps.length) {
      handleSimReplay();
      return;
    }
    setSimRunning((prev) => !prev);
  };

  useEffect(() => {
    if (!runningBot || !simRunning) {
      clearSimTimers();
      return;
    }
    if (simSentCount >= runningBotSteps.length) {
      setSimRunning(false);
      setSimWaitingSeconds(0);
      return;
    }
    const nextStep = runningBotSteps[simSentCount];
    const delaySec = Math.max(0, Math.round(nextStep.delaySeconds || 0));
    if (delaySec === 0) {
      simTimeoutRef.current = window.setTimeout(() => {
        simTimeoutRef.current = null;
        setSimSentCount((c) => c + 1);
      }, simSentCount === 0 ? 150 : 350);
      return () => clearSimTimers();
    }
    setSimWaitingSeconds(delaySec);
    simIntervalRef.current = window.setInterval(() => {
      setSimWaitingSeconds((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    simTimeoutRef.current = window.setTimeout(() => {
      clearSimTimers();
      setSimWaitingSeconds(0);
      setSimSentCount((c) => c + 1);
    }, delaySec * 1000);
    return () => clearSimTimers();
  }, [runningBot, simRunning, simSentCount, runningBotSteps]);

  useEffect(() => {
    if (runningBot && simSentCount > 0) {
      simEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [runningBot, simSentCount]);

  const setOneStepError = (stepId: string, message: string | null) => {
    setStepErrors((prev) => {
      if (!message) {
        if (!(stepId in prev)) return prev;
        const next = { ...prev };
        delete next[stepId];
        return next;
      }
      return { ...prev, [stepId]: message };
    });
  };

  const setOneStepSuccess = (stepId: string, message: string | null) => {
    setStepSuccess((prev) => {
      if (!message) {
        if (!(stepId in prev)) return prev;
        const next = { ...prev };
        delete next[stepId];
        return next;
      }
      return { ...prev, [stepId]: message };
    });
  };

  useEffect(() => {
    let active = true;
    void fetchCloudinaryStatus().then((ready) => {
      if (active) setCloudinaryReady(ready);
    });
    return () => {
      active = false;
    };
  }, []);

  // Built-in Microphone voice recorder scoped to one step at a time
  const [recordingStepId, setRecordingStepId] = useState<string | null>(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordingTargetRef = useRef<string | null>(null);

  const stopStream = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    recordingTargetRef.current = null;
    setRecordingStepId(null);
  };

  useEffect(() => {
    return () => {
      stopStream();
      clearSimTimers();
      if (moveHighlightTimerRef.current !== null) {
        window.clearTimeout(moveHighlightTimerRef.current);
        moveHighlightTimerRef.current = null;
      }
      if (copyResetTimerRef.current !== null) {
        window.clearTimeout(copyResetTimerRef.current);
        copyResetTimerRef.current = null;
      }
    };
  }, []);

  const filteredBots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chatBots.filter((bot) => {
      const assignedIds = getBotPageIds(bot);
      if (pageFilter === 'global' && assignedIds.length !== 0) return false;
      if (pageFilter !== 'all' && pageFilter !== 'global' && !botAppliesToPage(bot, pageFilter)) {
        return false;
      }
      if (categoryFilter !== 'all' && (bot.category || 'ទូទៅ') !== categoryFilter) return false;
      if (q) {
        const steps = getBotSteps(bot);
        const stepHay = steps.map((s) => `${s.text} ${s.name}`).join(' ');
        const scopeInfo = formatBotScopeLabel(bot, pages);
        const hay =
          `${bot.title} ${bot.category} ${bot.text} ${bot.pageName} ${scopeInfo.fullLabel} ${bot.audioName} ${bot.videoName} ${stepHay}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [chatBots, pageFilter, categoryFilter, searchQuery, pages]);

  const totalApproxBytes = useMemo(() => estimateStepsBytes(form.steps), [form.steps]);
  const cloudMediaCount = useMemo(
    () => form.steps.filter((s) => s.type !== 'text' && Boolean((s.url || '').trim()) && !s.dataUrl).length,
    [form.steps],
  );
  const totalDelaySeconds = useMemo(
    () => getTotalSequenceDelaySeconds(form.steps),
    [form.steps],
  );

  const usagePercent = Math.min(
    100,
    Math.round((totalApproxBytes / SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX) * 100),
  );

  const initDelayUnits = (steps: ChatBotStep[]) => {
    const map: Record<string, 'sec' | 'min'> = {};
    for (const s of steps) {
      map[s.id] = s.delaySeconds >= 60 && s.delaySeconds % 60 === 0 ? 'min' : 'sec';
    }
    return map;
  };

  const resetReorderState = () => {
    setDraggedStepIndex(null);
    setDragOverStepIndex(null);
    setRecentlyMovedStepId(null);
    dragAllowedRef.current = false;
    if (moveHighlightTimerRef.current !== null) {
      window.clearTimeout(moveHighlightTimerRef.current);
      moveHighlightTimerRef.current = null;
    }
  };

  const openCreateModal = () => {
    stopStream();
    resetReorderState();
    const next = emptyForm(chatBots.length);
    setEditingBot(null);
    setForm(next);
    setFormPageScope('all');
    setDelayUnits(initDelayUnits(next.steps));
    setFormError(null);
    setStepErrors({});
    setStepSuccess({});
    setActiveEmojiStepId(null);
    setUploadProgress(0);
    setModalOpen(true);
    void fetchCloudinaryStatus().then(setCloudinaryReady);
  };

  const openEditModal = (bot: ChatBot) => {
    stopStream();
    resetReorderState();
    const next = botToForm(bot);
    setEditingBot(bot);
    setForm(next);
    setFormPageScope(next.pageIds.length > 0 ? 'selected' : 'all');
    setDelayUnits(initDelayUnits(next.steps));
    setFormError(null);
    setStepErrors({});
    setStepSuccess({});
    setActiveEmojiStepId(null);
    setUploadProgress(0);
    setModalOpen(true);
    void fetchCloudinaryStatus().then(setCloudinaryReady);
  };

  const openAssignPagesModal = (bot: ChatBot) => {
    const ids = getBotPageIds(bot);
    setAssigningBot(bot);
    setAssignPageIds(ids);
    setAssignScope(ids.length > 0 ? 'selected' : 'all');
    setAssignError(null);
  };

  const closeAssignPagesModal = () => {
    if (assignSaving) return;
    setAssigningBot(null);
    setAssignError(null);
  };

  const toggleFormPageId = (targetId: string) => {
    setForm((prev) => {
      const exists = prev.pageIds.includes(targetId);
      const nextIds = exists
        ? prev.pageIds.filter((id) => id !== targetId)
        : [...prev.pageIds, targetId];
      return { ...prev, pageIds: nextIds };
    });
  };

  const toggleAssignPageId = (targetId: string) => {
    setAssignPageIds((prev) =>
      prev.includes(targetId) ? prev.filter((id) => id !== targetId) : [...prev, targetId],
    );
  };

  const handleSaveAssignedPages = async () => {
    if (!assigningBot) return;
    if (assignScope === 'selected' && assignPageIds.length === 0) {
      setAssignError('សូមជ្រើសរើសយ៉ាងតិច ១ Page ឬជ្រើស «គ្រប់ Page ទាំងអស់»។');
      return;
    }
    const finalPageIds = assignScope === 'all' ? [] : assignPageIds;
    const firstPage = finalPageIds[0]
      ? pages.find((p) => p.id === finalPageIds[0])
      : undefined;
    setAssignSaving(true);
    setAssignError(null);
    try {
      await onUpdateBot(assigningBot.id, {
        pageId: finalPageIds[0] || '',
        pageIds: finalPageIds,
        pageName: firstPage?.name || '',
        title: assigningBot.title,
        category: assigningBot.category || 'ទូទៅ',
        emoji: assigningBot.emoji || '🤖',
        text: assigningBot.text || '',
        imageDataUrl: assigningBot.imageDataUrl || '',
        imageUrl: assigningBot.imageUrl || '',
        audioDataUrl: assigningBot.audioDataUrl || '',
        audioUrl: assigningBot.audioUrl || '',
        audioName: assigningBot.audioName || '',
        videoUrl: assigningBot.videoUrl || '',
        videoName: assigningBot.videoName || '',
        steps: assigningBot.steps,
        sortOrder: assigningBot.sortOrder,
        isActive: assigningBot.isActive,
      });
      setAssigningBot(null);
    } catch (err) {
      setAssignError(
        err instanceof Error ? err.message : 'មិនអាចរក្សាទុកការភ្ជាប់ Page បានទេ។',
      );
    } finally {
      setAssignSaving(false);
    }
  };

  const closeModal = () => {
    stopStream();
    resetReorderState();
    setModalOpen(false);
    setEditingBot(null);
    setFormError(null);
    setStepErrors({});
    setStepSuccess({});
    setActiveEmojiStepId(null);
  };

  const updateStep = (stepId: string, updater: (step: ChatBotStep) => ChatBotStep) => {
    setForm((prev) => ({
      ...prev,
      steps: prev.steps.map((s) => (s.id === stepId ? updater(s) : s)),
    }));
  };

  const addStep = (type: ChatBotStepType) => {
    if (form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS) {
      setFormError(`អាចបន្ថែមបានអតិបរមា ${SCHEMA_LIMITS.BOT_MAX_STEPS} ជំហានប៉ុណ្ណោះក្នុង Bot មួយ។`);
      return;
    }
    setFormError(null);
    const defaultDelay = form.steps.length === 0 ? 0 : 5;
    const newStep = createEmptyBotStep(type, defaultDelay);
    setForm((prev) => ({ ...prev, steps: [...prev.steps, newStep] }));
    setDelayUnits((prev) => ({ ...prev, [newStep.id]: 'sec' }));
  };

  const removeStep = (stepId: string) => {
    if (recordingStepId === stepId) stopStream();
    if (activeEmojiStepId === stepId) setActiveEmojiStepId(null);
    setForm((prev) => {
      if (prev.steps.length <= 1) return prev;
      return { ...prev, steps: prev.steps.filter((s) => s.id !== stepId) };
    });
  };

  const moveStepToIndex = (fromIndex: number, toIndex: number) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      fromIndex >= form.steps.length ||
      toIndex < 0 ||
      toIndex >= form.steps.length
    ) {
      return;
    }
    const movedId = form.steps[fromIndex]?.id ?? null;
    setForm((prev) => {
      if (
        fromIndex < 0 ||
        fromIndex >= prev.steps.length ||
        toIndex < 0 ||
        toIndex >= prev.steps.length
      ) {
        return prev;
      }
      const copy = [...prev.steps];
      const [moved] = copy.splice(fromIndex, 1);
      copy.splice(toIndex, 0, moved);
      return { ...prev, steps: copy };
    });
    if (movedId) {
      setRecentlyMovedStepId(movedId);
      if (moveHighlightTimerRef.current !== null) {
        window.clearTimeout(moveHighlightTimerRef.current);
      }
      moveHighlightTimerRef.current = window.setTimeout(() => {
        setRecentlyMovedStepId(null);
        moveHighlightTimerRef.current = null;
      }, 1200);
    }
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    moveStepToIndex(index, index + direction);
  };

  const handleStepDragStart = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (!dragAllowedRef.current || form.steps.length <= 1) {
      e.preventDefault();
      return;
    }
    setDraggedStepIndex(index);
    setDragOverStepIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleStepDragOver = (e: DragEvent<HTMLDivElement>, index: number) => {
    if (draggedStepIndex === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverStepIndex !== index) {
      setDragOverStepIndex(index);
    }
  };

  const handleStepDrop = (e: DragEvent<HTMLDivElement>, targetIndex: number) => {
    if (draggedStepIndex === null) return;
    e.preventDefault();
    const fromIndex = draggedStepIndex;
    setDraggedStepIndex(null);
    setDragOverStepIndex(null);
    dragAllowedRef.current = false;
    moveStepToIndex(fromIndex, targetIndex);
  };

  const handleStepDragEnd = () => {
    setDraggedStepIndex(null);
    setDragOverStepIndex(null);
    dragAllowedRef.current = false;
  };

  const duplicateStep = (index: number) => {
    if (form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS) {
      setFormError(`អាចបន្ថែមបានអតិបរមា ${SCHEMA_LIMITS.BOT_MAX_STEPS} ជំហានប៉ុណ្ណោះក្នុង Bot មួយ។`);
      return;
    }
    setFormError(null);
    const src = form.steps[index];
    const cloned: ChatBotStep = {
      ...src,
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    };
    setForm((prev) => {
      const copy = [...prev.steps];
      copy.splice(index + 1, 0, cloned);
      return { ...prev, steps: copy };
    });
    setDelayUnits((prev) => ({ ...prev, [cloned.id]: prev[src.id] || 'sec' }));
  };

  const changeStepType = (stepId: string, nextType: ChatBotStepType) => {
    if (recordingStepId === stepId && nextType !== 'audio') {
      stopStream();
    }
    if (activeEmojiStepId === stepId && nextType !== 'text') {
      setActiveEmojiStepId(null);
    }
    updateStep(stepId, (s) => {
      if (s.type === nextType) return s;
      return {
        ...s,
        type: nextType,
        text: '',
        dataUrl: '',
        url: '',
        name: '',
      };
    });
  };

  const setStepDelay = (stepId: string, rawSeconds: number) => {
    const clamped = Math.max(
      0,
      Math.min(SCHEMA_LIMITS.BOT_STEP_DELAY_MAX, Math.round(Number.isFinite(rawSeconds) ? rawSeconds : 0)),
    );
    updateStep(stepId, (s) => ({ ...s, delaySeconds: clamped }));
  };

  const handleImageFile = async (stepId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingStepId(stepId);
    setUploadProgress(0);
    setFormError(null);
    setOneStepError(stepId, null);
    setOneStepSuccess(stepId, null);
    try {
      if (cloudinaryReady) {
        const uploaded = await uploadMediaToCloudinary({
          file,
          filename: file.name,
          kind: 'image',
          onProgress: setUploadProgress,
        });
        updateStep(stepId, (s) => ({
          ...s,
          dataUrl: '',
          url: uploaded.url,
          name: file.name.slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
        }));
        setOneStepSuccess(stepId, 'បាន Upload រូបភាពទៅ Cloudinary រួចរាល់');
      } else {
        const dataUrl = await compressImageToDataUrl(file);
        updateStep(stepId, (s) => ({
          ...s,
          dataUrl,
          url: '',
          name: file.name.slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
        }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'មិនអាចរៀបចំរូបភាពបានទេ។';
      setOneStepError(stepId, msg);
      setFormError(msg);
    } finally {
      setProcessingStepId(null);
      setUploadProgress(0);
    }
  };

  const handleAudioFile = async (stepId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingStepId(stepId);
    setUploadProgress(0);
    setFormError(null);
    setOneStepError(stepId, null);
    setOneStepSuccess(stepId, null);
    try {
      if (cloudinaryReady) {
        const uploaded = await uploadMediaToCloudinary({
          file,
          filename: file.name,
          kind: 'audio',
          onProgress: setUploadProgress,
        });
        updateStep(stepId, (s) => ({
          ...s,
          dataUrl: '',
          url: uploaded.url,
          name: file.name.slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
        }));
        setOneStepSuccess(stepId, 'បាន Upload សំឡេងទៅ Cloudinary រួចរាល់');
      } else {
        const dataUrl = await readAudioFileToDataUrl(file);
        updateStep(stepId, (s) => ({
          ...s,
          dataUrl,
          url: '',
          name: file.name.slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
        }));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'មិនអាចរៀបចំឯកសារសំឡេងបានទេ។';
      setOneStepError(stepId, msg);
      setFormError(msg);
    } finally {
      setProcessingStepId(null);
      setUploadProgress(0);
    }
  };

  const handleVideoFile = async (stepId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOneStepError(stepId, null);
    setOneStepSuccess(stepId, null);
    if (!cloudinaryReady) {
      const msg =
        'សូមកំណត់ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY និង CLOUDINARY_API_SECRET ក្នុង Secrets / Vercel ជាមុនសិន ដើម្បី Upload វីដេអូផ្ទាល់។';
      setOneStepError(stepId, msg);
      setFormError(msg);
      return;
    }
    setProcessingStepId(stepId);
    setUploadProgress(0);
    setFormError(null);
    try {
      const uploaded = await uploadMediaToCloudinary({
        file,
        filename: file.name,
        kind: 'video',
        onProgress: setUploadProgress,
      });
      updateStep(stepId, (s) => ({
        ...s,
        dataUrl: '',
        url: uploaded.url,
        name: s.name || file.name.replace(/\.[^.]+$/, '').slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
      }));
      setOneStepSuccess(stepId, 'បាន Upload វីដេអូជោគជ័យ! Link https:// ត្រូវបានបំពេញដោយស្វ័យប្រវត្តិ');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'មិនអាច Upload វីដេអូទៅ Cloudinary បានទេ។';
      setOneStepError(stepId, msg);
      setFormError(msg);
    } finally {
      setProcessingStepId(null);
      setUploadProgress(0);
    }
  };

  const startRecording = async (stepId: string) => {
    setFormError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setFormError('កម្មវិធីរុករកនេះមិនគាំទ្រការថតសំឡេងផ្ទាល់ទេ។ សូម Upload ឯកសារសំឡេងវិញ។');
      return;
    }

    stopStream();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Prefer AAC/MP4 (native Messenger Voice Note codec across iOS, Android & Desktop)
      const preferredTypes = [
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
      ];
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
      const recorder = new MediaRecorder(stream, {
        ...(supportedType ? { mimeType: supportedType } : {}),
        audioBitsPerSecond: 64000,
      });

      chunksRef.current = [];
      recordingTargetRef.current = stepId;
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        const targetId = recordingTargetRef.current || stepId;
        const rawMime = recorder.mimeType || supportedType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: rawMime });
        stopStream();
        if (blob.size === 0) return;
        setProcessingStepId(targetId);
        setUploadProgress(0);
        setOneStepError(targetId, null);
        setOneStepSuccess(targetId, null);
        try {
          const ext = rawMime.includes('mp4') ? 'm4a' : rawMime.includes('ogg') ? 'ogg' : 'webm';
          const fileName = `voice_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.${ext}`;
          if (cloudinaryReady) {
            const uploaded = await uploadMediaToCloudinary({
              file: blob,
              filename: fileName,
              kind: 'audio',
              onProgress: setUploadProgress,
            });
            updateStep(targetId, (s) => ({
              ...s,
              dataUrl: '',
              url: uploaded.url,
              name: fileName.replace(/\.(webm|ogg)$/i, '.mp3'),
            }));
            setOneStepSuccess(
              targetId,
              'បាន Upload Voice សំឡេងរួចរាល់ — ផ្ញើទៅអតិថិជនជា Voice Messenger ពិតៗ',
            );
          } else {
            const dataUrl = await readAudioFileToDataUrl(blob, rawMime);
            updateStep(targetId, (s) => ({
              ...s,
              dataUrl,
              url: '',
              name: fileName,
            }));
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'មិនអាចរក្សាទុកសំឡេងថតបានទេ។';
          setOneStepError(targetId, msg);
          setFormError(msg);
        } finally {
          setProcessingStepId(null);
          setUploadProgress(0);
        }
      };

      const maxRecordSeconds = cloudinaryReady ? 180 : 60;
      recorderRef.current = recorder;
      recorder.start(250);
      setRecordingStepId(stepId);
      setRecordSeconds(0);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => {
          const next = s + 1;
          if (next >= maxRecordSeconds && recorderRef.current?.state === 'recording') {
            recorderRef.current.stop();
          }
          return next;
        });
      }, 1000);
    } catch {
      stopStream();
      setFormError('សូមអនុញ្ញាតឱ្យប្រើមីក្រូហ្វូន (Microphone permission) ជាមុនសិន។');
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    } else {
      stopStream();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = form.title.trim();
    if (!title) {
      setFormError('សូមបញ្ចូលឈ្មោះ Bot។');
      return;
    }

    if (form.steps.length === 0) {
      setFormError('សូមបន្ថែមយ៉ាងតិច ១ ជំហាន។');
      return;
    }

    if (form.steps.length > SCHEMA_LIMITS.BOT_MAX_STEPS) {
      setFormError(`អាចរក្សាទុកបានអតិបរមា ${SCHEMA_LIMITS.BOT_MAX_STEPS} ជំហានប៉ុណ្ណោះ។`);
      return;
    }

    for (let i = 0; i < form.steps.length; i++) {
      const step = form.steps[i];
      const num = i + 1;
      if (!stepHasContent(step)) {
        setFormError(
          `ជំហានទី ${num} (${stepTypeLabel(step.type)}) មិនទាន់មានខ្លឹមសារទេ។ សូមបញ្ចូលទិន្នន័យ ឬចុចលុប ×។`,
        );
        return;
      }
      if (step.url && !isValidHttpsUrl(step.url)) {
        setFormError(`Link ក្នុងជំហានទី ${num} (${stepTypeLabel(step.type)}) ត្រូវតែផ្តើមដោយ https://`);
        return;
      }
    }

    if (totalApproxBytes > SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX) {
      setFormError(
        `ទំហំទិន្នន័យ Bot ធំពេក (លើស ${Math.round(SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX / 1024)} KB)។ សូម Upload រូបភាព/សំឡេង/វីដេអូតាម Cloudinary ដើម្បីផ្ទុកឯកសារធំៗបានច្រើន។`,
      );
      return;
    }

    const cleanedSteps: ChatBotStep[] = form.steps.map((s, idx) => ({
      id: s.id || `step_${Date.now()}_${idx}`,
      type: s.type,
      delaySeconds: Math.max(
        0,
        Math.min(SCHEMA_LIMITS.BOT_STEP_DELAY_MAX, Math.round(s.delaySeconds || 0)),
      ),
      text: s.type === 'text' ? s.text.slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX) : '',
      dataUrl: s.type === 'image' || s.type === 'audio' ? s.dataUrl : '',
      url: s.type === 'text' || s.dataUrl ? '' : s.url.trim(),
      name: s.type === 'text' ? '' : (s.name || '').trim().slice(0, SCHEMA_LIMITS.BOT_NAME_MAX),
    }));

    if (formPageScope === 'selected' && form.pageIds.length === 0) {
      setFormError('សូមជ្រើសរើសយ៉ាងតិច ១ Page ឬជ្រើស «គ្រប់ Page ទាំងអស់»។');
      return;
    }

    const finalPageIds = formPageScope === 'all' ? [] : form.pageIds;
    const primaryPageId = finalPageIds[0] || '';
    const matchedPage = primaryPageId ? pages.find((p) => p.id === primaryPageId) : undefined;
    const payload: ChatBotInput = {
      pageId: primaryPageId,
      pageIds: finalPageIds,
      pageName: matchedPage?.name || '',
      title,
      category: form.category.trim() || 'ទូទៅ',
      emoji: form.emoji.trim() || '🤖',
      // Keep legacy fields empty when saving multi-step sequence so base64 isn't duplicated
      text: '',
      imageDataUrl: '',
      imageUrl: '',
      audioDataUrl: '',
      audioUrl: '',
      audioName: '',
      videoUrl: '',
      videoName: '',
      steps: cleanedSteps,
      sortOrder: form.sortOrder,
      isActive: form.isActive,
    };

    setSaving(true);
    try {
      if (editingBot) {
        await onUpdateBot(editingBot.id, payload);
      } else {
        await onCreateBot(payload);
      }
      closeModal();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'មិនអាចរក្សាទុក Bot បានទេ។');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-purple-50 border border-purple-100 flex items-center justify-center shrink-0">
            <Bot3D className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Chat Bot / លំដាប់សារឆ្លើយតបដូចមនុស្ស
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              រៀបចំ Bot ផ្ញើសារបន្តបន្ទាប់តាមជំហាន (Text+Emoji, រូបភាព, សំឡេង Voice, វីដេអូ) ព្រមទាំងកំណត់រយៈពេលរង់ចាំមុនផ្ញើសារនីមួយៗដូចមនុស្ស Chat ផ្ទាល់។
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-sm transition-colors shrink-0"
        >
          <Plus3D className="w-5 h-5" />
          <span>បង្កើត Bot ថ្មី</span>
        </button>
      </div>

      {/* Standalone Gmail-only info bar */}
      {isStandaloneMode && (
        <div className="bg-purple-50/80 border border-purple-200 rounded-2xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white border border-purple-200 flex items-center justify-center shrink-0 mt-0.5">
              <Google3D className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-purple-900">
                របៀបប្រើដោយ Gmail តែមួយ — មិនចាំបាច់ភ្ជាប់ Facebook Page
              </div>
              <p className="text-xs text-purple-800/90 mt-0.5 leading-relaxed">
                អ្នកអាចបង្កើត រក្សាទុក កែលំដាប់ Upload រូបភាព/សំឡេង/វីដេអូ <strong>សាកល្បងរត់លំដាប់សារ</strong> និង <strong>ចម្លងសារ</strong> ប្រើបានភ្លាមៗ។ ពេលណាចង់ឱ្យ Bot ផ្ញើស្វ័យប្រវត្តិលើ Messenger សឹមភ្ជាប់ Facebook Page ពេលក្រោយ។
              </p>
            </div>
          </div>
          {onNavigatePages && (
            <button
              type="button"
              onClick={onNavigatePages}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-purple-700 bg-white hover:bg-purple-100 border border-purple-200 rounded-xl whitespace-nowrap shrink-0 transition-colors"
            >
              <Link3D className="w-4 h-4" />
              <span>{fbConnected ? 'ជ្រើស Page' : 'ភ្ជាប់ FB ពេលក្រោយ'}</span>
            </button>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2">
            <Search3D className="w-4 h-4" />
          </span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ស្វែងរកតាមឈ្មោះ Bot, អត្ថបទ ឬប្រភេទ..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
          />
        </div>

        {!isStandaloneMode && (
          <select
            value={pageFilter}
            onChange={(e) => setPageFilter(e.target.value)}
            aria-label="ច្រោះតាម Page"
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:bg-white focus:border-blue-600"
          >
            <option value="all">គ្រប់ Page ទាំងអស់</option>
            <option value="global">ប្រើរួម (គ្រប់ Page)</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="ច្រោះតាមប្រភេទ"
          className="px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:bg-white focus:border-blue-600"
        >
          <option value="all">គ្រប់ប្រភេទ</option>
          {BOT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Bot Grid */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-sm text-slate-500">
          កំពុងទាញបញ្ជី Chat Bot...
        </div>
      ) : filteredBots.length === 0 ? (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 mx-auto flex items-center justify-center mb-3">
            <Bot3D className="w-7 h-7" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">មិនទាន់មាន Chat Bot ទេ</h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            ចុចប៊ូតុង “បង្កើត Bot ថ្មី” ដើម្បីរៀបចំលំដាប់សារបន្តបន្ទាប់ (Text, Emoji, រូបភាព, សំឡេង Voice, វីដេអូ) ព្រមទាំងកំណត់រយៈពេលផ្ញើសារនីមួយៗ។
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl"
          >
            <Plus3D className="w-4 h-4" />
            <span>បង្កើត Bot ដំបូង</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredBots.map((bot) => {
            const steps = getBotSteps(bot);
            const totalWait = getTotalSequenceDelaySeconds(steps);
            const firstImage = steps.find((s) => s.type === 'image' && (s.dataUrl || s.url));
            const firstAudio = steps.find((s) => s.type === 'audio' && (s.dataUrl || s.url));
            const firstVideo = steps.find((s) => s.type === 'video' && s.url);
            const scopeInfo = formatBotScopeLabel(bot, pages);
            const allBotText = buildBotTextSummary(steps);
            const botCopyKey = `bot_${bot.id}`;

            return (
              <div
                key={bot.id}
                className={`bg-white border rounded-2xl p-4 shadow-sm flex flex-col gap-3 transition-colors ${
                  bot.isActive ? 'border-slate-200' : 'border-slate-200 bg-slate-50/70 opacity-75'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xl shrink-0">
                      {bot.emoji || '🤖'}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 truncate">{bot.title}</h3>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                        <span
                          className={`font-medium truncate max-w-[200px] ${
                            scopeInfo.isGlobal
                              ? 'text-emerald-700'
                              : scopeInfo.count >= 2
                                ? 'text-purple-700'
                                : 'text-blue-700'
                          }`}
                          title={isStandaloneMode && scopeInfo.isGlobal ? 'ប្រើផ្ទាល់ដោយគណនី Gmail' : scopeInfo.fullLabel}
                        >
                          {isStandaloneMode && scopeInfo.isGlobal ? 'ប្រើផ្ទាល់ (Gmail)' : scopeInfo.label}
                        </span>
                        {scopeInfo.count >= 2 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-purple-50 border border-purple-200 text-purple-700 text-[10px] font-semibold">
                            ប្រើរួម {scopeInfo.count} Page
                          </span>
                        )}
                        <span>·</span>
                        <span>{bot.category || 'ទូទៅ'}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void onToggleBotActive(bot)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors shrink-0 ${
                      bot.isActive
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {bot.isActive ? 'បើក' : 'បិទ'}
                  </button>
                </div>

                {/* Ordered step sequence preview */}
                <div className="space-y-2 flex-1">
                  {steps.length === 0 ? (
                    <div className="text-xs text-slate-400 italic bg-slate-50 border border-dashed border-slate-200 rounded-xl px-3 py-2">
                      មិនទាន់មានជំហានសារទេ
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {steps.slice(0, 4).map((step, idx) => (
                        <div
                          key={step.id || idx}
                          className="rounded-xl border border-slate-200/80 bg-slate-50 px-2.5 py-1.5 flex items-start gap-2"
                        >
                          <span className="w-5 h-5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${stepBadgeClasses(
                                  step.type,
                                )}`}
                              >
                                {stepTypeLabel(step.type)}
                              </span>
                              <span className="text-[10px] text-slate-500 font-medium inline-flex items-center gap-0.5">
                                <Clock3D className="w-3 h-3" />
                                {formatDelayKhmer(step.delaySeconds)}
                              </span>
                            </div>
                            {step.type === 'text' ? (
                              <p className="text-xs text-slate-700 line-clamp-2 break-words mt-0.5">
                                {step.text}
                              </p>
                            ) : (
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {step.name ||
                                  (step.type === 'image'
                                    ? 'រូបភាព'
                                    : step.type === 'audio'
                                      ? 'សំឡេង Voice'
                                      : step.url)}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}

                      {steps.length > 4 && (
                        <div className="text-[11px] font-medium text-purple-700 pl-2">
                          + {steps.length - 4} ជំហានទៀត
                        </div>
                      )}
                    </div>
                  )}

                  {/* Quick media previews */}
                  {firstImage && (
                    <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                      <img
                        src={firstImage.dataUrl || firstImage.url}
                        alt={bot.title}
                        className="w-full h-28 object-cover"
                      />
                    </div>
                  )}

                  {firstAudio && (
                    <div className="rounded-xl bg-blue-50/50 border border-blue-200/60 p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium text-blue-800">
                        <span className="inline-flex items-center gap-1 min-w-0 truncate">
                          <Volume3D className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{firstAudio.name || 'Voice Messenger'}</span>
                        </span>
                        <span className="text-[10px] text-blue-600 shrink-0">Voice ពិត</span>
                      </div>
                      <MessengerVoiceBubble compact src={firstAudio.dataUrl || firstAudio.url} />
                    </div>
                  )}

                  {firstVideo && (
                    <div className="rounded-xl bg-indigo-50/60 border border-indigo-200/70 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-indigo-700">
                      <span className="inline-flex items-center gap-1.5 min-w-0 font-medium">
                        <Video3D className="w-4 h-4 shrink-0" />
                        <span className="truncate">{firstVideo.name || 'វីដេអូ'}</span>
                      </span>
                      <a
                        href={firstVideo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline shrink-0"
                      >
                        <Link3D className="w-3.5 h-3.5" />
                        មើល
                      </a>
                    </div>
                  )}
                </div>

                {/* Sequence summary + actions */}
                <div className="pt-2.5 border-t border-slate-100 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-purple-700">{steps.length} ជំហាន</span>
                      <span>·</span>
                      <span>រយៈពេល {formatDelayKhmer(totalWait)}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={steps.length === 0}
                      onClick={() => openRunnerModal(bot)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg disabled:opacity-40"
                      title="សាកល្បងរត់លំដាប់សារ Chat Bot នេះផ្ទាល់ (មិនបាច់ភ្ជាប់ FB)"
                    >
                      <Play3D className="w-3.5 h-3.5" />
                      <span>សាកល្បង</span>
                    </button>
                    {allBotText && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(botCopyKey, allBotText)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          copiedKey === botCopyKey
                            ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                            : 'text-slate-700 bg-white hover:bg-slate-100 border-slate-200'
                        }`}
                        title="ចម្លងអត្ថបទទាំងអស់ក្នុង Bot នេះ"
                      >
                        {copiedKey === botCopyKey ? (
                          <Check3D className="w-3.5 h-3.5" />
                        ) : (
                          <Copy3D className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === botCopyKey ? 'បានចម្លង' : 'ចម្លង'}</span>
                      </button>
                    )}
                    {!isStandaloneMode && (
                      <button
                        type="button"
                        onClick={() => openAssignPagesModal(bot)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg"
                        title="ភ្ជាប់ Chat Bot នេះទៅ 2 Page ឬច្រើន"
                      >
                        <Link3D className="w-3.5 h-3.5" />
                        <span>Page</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(bot)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                    >
                      <Edit3D className="w-3.5 h-3.5" />
                      កែ
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDeleteBot(bot)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                    >
                      <Trash3D className="w-3.5 h-3.5" />
                      លុប
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Multi-Step Bot Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chatbot-modal-title"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="modal-pop-in w-full max-w-3xl max-h-[92vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Bot3D className="w-6 h-6" />
                <div>
                  <h3 id="chatbot-modal-title" className="text-base font-bold text-slate-900">
                    {editingBot ? 'កែប្រែ Chat Bot' : 'បង្កើត Chat Bot ថ្មី'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    រៀបចំលំដាប់សារបន្តបន្ទាប់ និងកំណត់រយៈពេលផ្ញើដូចមនុស្ស Chat ផ្ទាល់ (អតិបរមា {SCHEMA_LIMITS.BOT_MAX_STEPS} ជំហាន)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="បិទ"
              >
                <Close3D className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 overflow-y-auto space-y-5">
              {formError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2.5 flex items-center gap-2">
                  <Alert3D className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {cloudinaryReady === true && (
                <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-2">
                  <Check3D className="w-4 h-4 shrink-0" />
                  <span>
                    Cloudinary បានភ្ជាប់រួចរាល់ — អាច Upload វីដេអូ (≤ 25 MB), រូបភាព និងសំឡេងផ្ទាល់នៅទីនេះបានភ្លាមៗ (មិនស៊ីទំហំ Firestore ឡើយ)។
                  </span>
                </div>
              )}

              {cloudinaryReady === false && (
                <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-start gap-2">
                  <Alert3D className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    ដើម្បីបើក Upload វីដេអូ/រូបភាព/សំឡេងផ្ទាល់ទៅ Cloudinary សូមបន្ថែម{' '}
                    <code className="font-mono font-semibold">CLOUDINARY_CLOUD_NAME</code>,{' '}
                    <code className="font-mono font-semibold">CLOUDINARY_API_KEY</code> និង{' '}
                    <code className="font-mono font-semibold">CLOUDINARY_API_SECRET</code> ក្នុង Settings &gt; Secrets (និង Vercel Environment Variables)។
                  </span>
                </div>
              )}

              {/* Metadata: Title + Page + Category + Icon */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ឈ្មោះ Bot <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={SCHEMA_LIMITS.BOT_TITLE_MAX}
                    value={form.title}
                    onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="ឧ. ឆ្លើយតម្លៃ + រូបភាព + Voice"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-blue-600"
                  />
                </div>

                <div className="sm:col-span-2">
                  {isStandaloneMode ? (
                    <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
                      <strong>ប្រើផ្ទាល់ (គណនី Gmail តែមួយ)៖</strong> Bot នេះនឹងរក្សាទុកក្នុងគណនី Gmail របស់អ្នក ហើយអាចសាកល្បងរត់ និងចម្លងសារប្រើបានភ្លាមៗដោយមិនចាំបាច់ភ្ជាប់ Facebook Page។ ពេលណាភ្ជាប់ Page ពេលក្រោយ Bot នេះនឹងប្រើបានលើគ្រប់ Page ដោយស្វ័យប្រវត្តិ។
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-semibold text-slate-700">
                          ប្រើសម្រាប់ Page (អាចជ្រើសរួម 2 Page ឬច្រើន)
                        </label>
                        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setFormPageScope('all');
                              setForm((prev) => ({ ...prev, pageIds: [] }));
                            }}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                              formPageScope === 'all'
                                ? 'bg-white text-emerald-700 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            គ្រប់ Page ទាំងអស់
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormPageScope('selected')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                              formPageScope === 'selected'
                                ? 'bg-white text-purple-700 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            ជ្រើស Page ({form.pageIds.length})
                          </button>
                        </div>
                      </div>

                      {formPageScope === 'all' ? (
                        <div className="px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800">
                          Bot នេះអាចប្រើប្រាស់បាននៅលើ <strong>គ្រប់ Page ទាំងអស់</strong> ({pages.length} Page) ដោយមិនចាំបាច់បង្កើតស្ទួនទេ។
                        </div>
                      ) : (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-slate-600">
                          បានជ្រើសរើស៖{' '}
                          <strong className="text-purple-700">{form.pageIds.length}</strong> / {pages.length} Page
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setForm((prev) => ({
                                ...prev,
                                pageIds: pages.map((p) => p.id),
                              }))
                            }
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                          >
                            ជ្រើសទាំងអស់
                          </button>
                          <button
                            type="button"
                            onClick={() => setForm((prev) => ({ ...prev, pageIds: [] }))}
                            className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 font-medium"
                          >
                            ដោះទាំងអស់
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                        {pages.map((p) => {
                          const checked = form.pageIds.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-purple-50 border-purple-400 text-purple-900 font-semibold'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleFormPageId(p.id)}
                                className="w-4 h-4 rounded accent-purple-600 shrink-0"
                              />
                              <span className="truncate">{p.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                      )}
                    </>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ប្រភេទ
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:bg-white focus:border-blue-600"
                  >
                    {BOT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Emoji សម្គាល់ Bot
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {BOT_ICON_EMOJIS.slice(0, 10).map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, emoji: em }))}
                        className={`w-8 h-8 text-base rounded-lg border transition-colors ${
                          form.emoji === em
                            ? 'bg-blue-50 border-blue-500'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sequence Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    លំដាប់សារបន្តបន្ទាប់ ({form.steps.length}/{SCHEMA_LIMITS.BOT_MAX_STEPS})
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Bot នឹងផ្ញើតាមលេខរៀង ទី 1 → ទី 2 → ទី 3 ដោយរង់ចាំតាមនាទី/វិនាទីដែលបានកំណត់
                    {form.steps.length > 1 && (
                      <span className="block text-purple-700 font-medium mt-0.5">
                        អាចប្ដូរលំដាប់សារបាន៖ ជ្រើស «ទី…» លើជំហានណាមួយ, ចុច ↑/↓, ឬអូសទម្លាក់តាមរូប ⋮⋮
                      </span>
                    )}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-xs font-semibold text-purple-800">
                  <Clock3D className="w-3.5 h-3.5" />
                  <span>សរុប: {formatDelayKhmer(totalDelaySeconds)}</span>
                </div>
              </div>

              {/* Numbered Step Timeline */}
              <div className="relative space-y-3">
                {form.steps.map((step, index) => {
                  const unit = delayUnits[step.id] || 'sec';
                  const displayDelayVal =
                    unit === 'min' ? Math.round((step.delaySeconds / 60) * 10) / 10 : step.delaySeconds;
                  const isProcessingThis = processingStepId === step.id;
                  const isRecordingThis = recordingStepId === step.id;
                  const isEmojiOpen = activeEmojiStepId === step.id;
                  const isDraggingThis = draggedStepIndex === index;
                  const isDragOverThis =
                    dragOverStepIndex === index && draggedStepIndex !== null && draggedStepIndex !== index;
                  const isRecentlyMoved = recentlyMovedStepId === step.id;

                  return (
                    <div
                      key={step.id}
                      className="relative"
                      draggable={form.steps.length > 1}
                      onDragStart={(e) => handleStepDragStart(e, index)}
                      onDragOver={(e) => handleStepDragOver(e, index)}
                      onDrop={(e) => handleStepDrop(e, index)}
                      onDragEnd={handleStepDragEnd}
                    >
                      {/* Vertical connector between steps */}
                      {index < form.steps.length - 1 && (
                        <div
                          className="absolute left-5 -bottom-3 w-0.5 h-3 bg-purple-200 pointer-events-none"
                          aria-hidden="true"
                        />
                      )}

                      <div
                        className={`rounded-2xl border p-3.5 space-y-3 transition-all ${
                          isDraggingThis
                            ? 'opacity-55 border-dashed border-purple-400 bg-purple-50/40 scale-[0.99]'
                            : isDragOverThis
                              ? 'border-purple-500 ring-2 ring-purple-400/60 bg-purple-50/60'
                              : isRecentlyMoved
                                ? 'border-purple-500 ring-2 ring-purple-300 bg-purple-50/40'
                                : 'border-slate-200 bg-slate-50/70'
                        }`}
                      >
                        {/* Step top toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {form.steps.length > 1 && (
                              <span
                                onMouseDown={() => {
                                  dragAllowedRef.current = true;
                                }}
                                onMouseUp={() => {
                                  dragAllowedRef.current = false;
                                }}
                                title="អូសដើម្បីប្ដូរទីតាំងលំដាប់សារ"
                                aria-label="អូសដើម្បីប្ដូរទីតាំងលំដាប់សារ"
                                className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-slate-400 hover:text-purple-700 hover:bg-purple-100/70 cursor-grab active:cursor-grabbing select-none shrink-0"
                              >
                                <svg
                                  viewBox="0 0 16 16"
                                  fill="currentColor"
                                  className="w-3.5 h-3.5"
                                  aria-hidden="true"
                                >
                                  <circle cx="5.5" cy="3.5" r="1.25" />
                                  <circle cx="10.5" cy="3.5" r="1.25" />
                                  <circle cx="5.5" cy="8" r="1.25" />
                                  <circle cx="10.5" cy="8" r="1.25" />
                                  <circle cx="5.5" cy="12.5" r="1.25" />
                                  <circle cx="10.5" cy="12.5" r="1.25" />
                                </svg>
                              </span>
                            )}

                            {form.steps.length > 1 ? (
                              <label
                                className="inline-flex items-center shrink-0"
                                title="ជ្រើសលេខរៀងដើម្បីប្ដូរទីតាំងសារភ្លាមៗ (ឧ. ទី 3 → ទី 1)"
                              >
                                <span className="sr-only">ប្ដូរទីតាំងជំហានទី {index + 1}</span>
                                <select
                                  value={index}
                                  onChange={(e) => {
                                    const nextIdx = Number(e.target.value);
                                    if (Number.isInteger(nextIdx)) {
                                      moveStepToIndex(index, nextIdx);
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white border border-purple-500 text-xs font-bold cursor-pointer focus:outline-none focus:ring-2 focus:ring-purple-300"
                                  aria-label={`ប្ដូរទីតាំងលំដាប់សារ ទី ${index + 1}`}
                                >
                                  {form.steps.map((optStep, optIdx) => (
                                    <option
                                      key={optStep.id}
                                      value={optIdx}
                                      className="bg-white text-slate-900 font-semibold"
                                    >
                                      ទី {optIdx + 1}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <span className="px-2 py-0.5 rounded-lg bg-purple-600 text-white text-xs font-bold shrink-0">
                                ទី {index + 1}
                              </span>
                            )}

                            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 gap-0.5">
                              {(['text', 'image', 'audio', 'video'] as ChatBotStepType[]).map(
                                (typeOpt) => (
                                  <button
                                    key={typeOpt}
                                    type="button"
                                    onClick={() => changeStepType(step.id, typeOpt)}
                                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                                      step.type === typeOpt
                                        ? 'bg-slate-900 text-white'
                                        : 'text-slate-600 hover:bg-slate-100'
                                    }`}
                                  >
                                    {stepTypeLabel(typeOpt)}
                                  </button>
                                ),
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => moveStep(index, -1)}
                              className="px-2 py-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                              title="រំកិលឡើងលើ"
                              aria-label="រំកិលឡើងលើ"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={index === form.steps.length - 1}
                              onClick={() => moveStep(index, 1)}
                              className="px-2 py-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                              title="រំកិលចុះក្រោម"
                              aria-label="រំកិលចុះក្រោម"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              disabled={form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS}
                              onClick={() => duplicateStep(index)}
                              className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-35"
                              title="ចម្លងជំហាននេះ"
                            >
                              ចម្លង
                            </button>
                            <button
                              type="button"
                              disabled={form.steps.length <= 1}
                              onClick={() => removeStep(step.id)}
                              className="px-2 py-1 text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-35"
                              title="លុបជំហាននេះ"
                              aria-label="លុបជំហាននេះ"
                            >
                              ×
                            </button>
                          </div>
                        </div>

                        {/* Delay selector */}
                        <div className="bg-white border border-slate-200 rounded-xl px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <Clock3D className="w-4 h-4 shrink-0" />
                            <span className="font-semibold text-slate-700">រង់ចាំមុនផ្ញើ:</span>
                            <input
                              type="number"
                              min={0}
                              max={unit === 'min' ? 60 : SCHEMA_LIMITS.BOT_STEP_DELAY_MAX}
                              step={unit === 'min' ? 0.5 : 1}
                              value={displayDelayVal}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                if (Number.isNaN(val)) {
                                  setStepDelay(step.id, 0);
                                } else {
                                  setStepDelay(step.id, unit === 'min' ? val * 60 : val);
                                }
                              }}
                              className="w-20 px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:bg-white focus:border-blue-600"
                            />
                            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setDelayUnits((prev) => ({ ...prev, [step.id]: 'sec' }))
                                }
                                className={`px-2 py-0.5 text-[11px] font-medium rounded-md ${
                                  unit === 'sec'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                វិនាទី
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDelayUnits((prev) => ({ ...prev, [step.id]: 'min' }))
                                }
                                className={`px-2 py-0.5 text-[11px] font-medium rounded-md ${
                                  unit === 'min'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                នាទី
                              </button>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {STEP_DELAY_PRESETS.map((preset) => (
                              <button
                                key={preset.seconds}
                                type="button"
                                onClick={() => {
                                  setStepDelay(step.id, preset.seconds);
                                  setDelayUnits((prev) => ({
                                    ...prev,
                                    [step.id]: preset.seconds >= 60 ? 'min' : 'sec',
                                  }));
                                }}
                                className={`px-2 py-0.5 text-[11px] rounded-md border transition-colors ${
                                  step.delaySeconds === preset.seconds
                                    ? 'bg-purple-100 text-purple-800 border-purple-300 font-semibold'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Step content editor */}
                        {step.type === 'text' && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-slate-600">
                                {step.delaySeconds === 0
                                  ? 'ផ្ញើសារអក្សរភ្លាមៗ'
                                  : `រង់ចាំ ${formatDelayKhmer(step.delaySeconds)} រួចផ្ញើសារអក្សរ`}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setActiveEmojiStepId((cur) => (cur === step.id ? null : step.id))
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg"
                              >
                                <Smile3D className="w-3.5 h-3.5" />
                                <span>Emoji</span>
                              </button>
                            </div>

                            {isEmojiOpen && (
                              <div className="p-2 bg-amber-50/70 border border-amber-200 rounded-xl flex flex-wrap gap-1">
                                {QUICK_EMOJIS.map((em) => (
                                  <button
                                    key={em}
                                    type="button"
                                    onClick={() =>
                                      updateStep(step.id, (s) => ({
                                        ...s,
                                        text: `${s.text}${em}`.slice(0, SCHEMA_LIMITS.BOT_TEXT_MAX),
                                      }))
                                    }
                                    className="w-7 h-7 text-base rounded-lg hover:bg-white transition-colors"
                                  >
                                    {em}
                                  </button>
                                ))}
                              </div>
                            )}

                            <textarea
                              rows={3}
                              maxLength={SCHEMA_LIMITS.BOT_TEXT_MAX}
                              value={step.text}
                              onChange={(e) =>
                                updateStep(step.id, (s) => ({ ...s, text: e.target.value }))
                              }
                              placeholder={
                                index === 0
                                  ? 'ឧ. សួស្តីបង! អរគុណដែលបានទាក់ទងមកហាង 🙏✨'
                                  : 'ឧ. ឈុតនេះតម្លៃ 15$ ដឹកជញ្ជូនហ្វ្រីទូទាំងប្រទេសបង 😊'
                              }
                              className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-blue-600"
                            />
                            <div className="text-right text-[10px] text-slate-400">
                              {step.text.length} / {SCHEMA_LIMITS.BOT_TEXT_MAX}
                            </div>
                          </div>
                        )}

                        {step.type === 'image' && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-800">
                                <Image3D className="w-4 h-4" />
                                <span>រូបភាព (ផ្ញើក្នុង Messenger Chat)</span>
                              </span>
                              <label className="cursor-pointer inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg">
                                <span>
                                  {isProcessingThis
                                    ? cloudinaryReady
                                      ? `កំពុង Upload... ${uploadProgress}%`
                                      : 'កំពុងបង្រួម...'
                                    : cloudinaryReady
                                      ? 'Upload រូបភាព (Cloudinary)'
                                      : 'Upload រូបភាព'}
                                </span>
                                <input
                                  type="file"
                                  accept="image/jpeg,image/png,image/webp,image/gif"
                                  className="sr-only"
                                  disabled={isProcessingThis}
                                  onChange={(e) => void handleImageFile(step.id, e)}
                                />
                              </label>
                            </div>

                            {isProcessingThis && cloudinaryReady && (
                              <div className="h-1.5 w-full rounded-full bg-sky-100 overflow-hidden">
                                <div
                                  className="h-full bg-sky-600 transition-all duration-150"
                                  style={{ width: `${uploadProgress}%` }}
                                />
                              </div>
                            )}

                            {step.dataUrl || step.url ? (
                              <div className="space-y-2">
                                <div className="flex items-start gap-3 bg-white border border-slate-200 rounded-xl p-2.5">
                                  <img
                                    src={step.dataUrl || step.url}
                                    alt={step.name || 'Preview'}
                                    className="w-20 h-20 object-cover rounded-lg border border-slate-200 bg-slate-100"
                                  />
                                  <div className="space-y-1 text-xs text-slate-600 min-w-0 flex-1">
                                    <div className="truncate font-medium">{step.name || 'រូបភាព'}</div>
                                    <div>
                                      {step.dataUrl
                                        ? `ទំហំ: ${formatBytesKb(step.dataUrl.length)}`
                                        : 'រក្សាទុកលើ Cloud / HTTPS'}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateStep(step.id, (s) => ({
                                          ...s,
                                          dataUrl: '',
                                          url: '',
                                          name: '',
                                        }))
                                      }
                                      className="px-2 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                                    >
                                      ដករូបភាពចេញ
                                    </button>
                                  </div>
                                </div>
                                {!step.dataUrl && (
                                  <input
                                    type="url"
                                    value={step.url}
                                    onChange={(e) =>
                                      updateStep(step.id, (s) => ({ ...s, url: e.target.value }))
                                    }
                                    placeholder="Link រូបភាព https://..."
                                    className="w-full px-3 py-1.5 text-[11px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                                  />
                                )}
                              </div>
                            ) : (
                              <input
                                type="url"
                                value={step.url}
                                onChange={(e) =>
                                  updateStep(step.id, (s) => ({ ...s, url: e.target.value }))
                                }
                                placeholder="ឬដាក់ Link រូបភាព https://..."
                                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                              />
                            )}
                          </div>
                        )}

                        {step.type === 'audio' && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-800">
                                <Mic3D className="w-4 h-4" />
                                <span>Voice សំឡេង (ផ្ញើជា Voice Messenger ពិតៗ)</span>
                              </span>
                              <div className="flex items-center gap-1.5">
                                {isRecordingThis ? (
                                  <button
                                    type="button"
                                    onClick={stopRecording}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
                                  >
                                    <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                                    <span>
                                      បញ្ឈប់ថត ({recordSeconds}s / {cloudinaryReady ? '180s' : '60s'})
                                    </span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => void startRecording(step.id)}
                                    disabled={isProcessingThis || Boolean(recordingStepId)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg disabled:opacity-50"
                                  >
                                    <span>ថត Voice</span>
                                  </button>
                                )}

                                <label className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg">
                                  <span>
                                    {isProcessingThis
                                      ? cloudinaryReady
                                        ? `Upload... ${uploadProgress}%`
                                        : 'កំពុងអាន...'
                                      : cloudinaryReady
                                        ? 'Upload សំឡេង (Cloudinary)'
                                        : 'Upload សំឡេង'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="audio/*"
                                    className="sr-only"
                                    disabled={isProcessingThis || Boolean(recordingStepId)}
                                    onChange={(e) => void handleAudioFile(step.id, e)}
                                  />
                                </label>
                              </div>
                            </div>

                            {isProcessingThis && cloudinaryReady && (
                              <div className="h-1.5 w-full rounded-full bg-rose-100 overflow-hidden">
                                <div
                                  className="h-full bg-rose-600 transition-all duration-150"
                                  style={{ width: `${uploadProgress}%` }}
                                />
                              </div>
                            )}

                            {step.dataUrl || step.url ? (
                              <div className="space-y-2 bg-white border border-blue-200/80 rounded-xl p-2.5">
                                <MessengerVoiceBubble src={step.dataUrl || step.url} />
                                <div className="flex items-center justify-between text-xs text-slate-600 gap-2">
                                  <span className="truncate">
                                    {step.name || 'Voice'} ·{' '}
                                    {step.dataUrl
                                      ? formatBytesKb(step.dataUrl.length)
                                      : 'រក្សាទុកលើ Cloud (ផ្ញើជា Voice Messenger ពិតៗ)'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateStep(step.id, (s) => ({
                                        ...s,
                                        dataUrl: '',
                                        url: '',
                                        name: '',
                                      }))
                                    }
                                    className="px-2 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg shrink-0"
                                  >
                                    ដកសំឡេងចេញ
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <input
                                type="url"
                                value={step.url}
                                onChange={(e) =>
                                  updateStep(step.id, (s) => ({ ...s, url: e.target.value }))
                                }
                                placeholder="ឬដាក់ Link សំឡេង https://... (.mp3 / .m4a / .ogg)"
                                className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                              />
                            )}
                          </div>
                        )}

                        {step.type === 'video' && (
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-800">
                                <Video3D className="w-4 h-4" />
                                <span>វីដេអូ (ផ្ញើជាវីដេអូពិតក្នុង Messenger Chat)</span>
                              </span>

                              <label
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors ${
                                  cloudinaryReady
                                    ? 'cursor-pointer text-white bg-indigo-600 hover:bg-indigo-700 border-indigo-600'
                                    : 'cursor-not-allowed text-slate-400 bg-slate-100 border-slate-200'
                                }`}
                                title={
                                  cloudinaryReady
                                    ? 'Upload វីដេអូផ្ទាល់ទៅ Cloudinary (≤ 25 MB)'
                                    : 'សូមកំណត់ Cloudinary API Keys ក្នុង Secrets / Vercel ជាមុនសិន'
                                }
                              >
                                <span>
                                  {isProcessingThis
                                    ? `កំពុង Upload... ${uploadProgress}%`
                                    : 'Upload វីដេអូ (Cloudinary)'}
                                </span>
                                <input
                                  type="file"
                                  accept="video/mp4,video/webm,video/quicktime"
                                  className="sr-only"
                                  disabled={isProcessingThis || !cloudinaryReady}
                                  onChange={(e) => void handleVideoFile(step.id, e)}
                                />
                              </label>
                            </div>

                            {isProcessingThis && (
                              <div className="space-y-1">
                                <div className="h-1.5 w-full rounded-full bg-indigo-100 overflow-hidden">
                                  <div
                                    className="h-full bg-indigo-600 transition-all duration-150"
                                    style={{ width: `${uploadProgress}%` }}
                                  />
                                </div>
                                <div className="text-[11px] text-indigo-700 font-medium">
                                  កំពុង Upload វីដេអូទៅ Cloudinary... {uploadProgress}%
                                </div>
                              </div>
                            )}

                            {step.url && isValidHttpsUrl(step.url) && (
                              <div className="rounded-xl border border-indigo-200 bg-white p-2 space-y-2">
                                <video
                                  controls
                                  playsInline
                                  preload="metadata"
                                  src={step.url}
                                  className="w-full max-h-52 rounded-lg bg-slate-950"
                                />
                                <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                                  <span className="truncate font-medium">
                                    {step.name || 'វីដេអូ'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateStep(step.id, (s) => ({
                                        ...s,
                                        url: '',
                                        name: '',
                                      }))
                                    }
                                    className="px-2 py-1 text-[11px] font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg shrink-0"
                                  >
                                    ដកវីដេអូចេញ
                                  </button>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="url"
                                value={step.url}
                                onChange={(e) =>
                                  updateStep(step.id, (s) => ({ ...s, url: e.target.value }))
                                }
                                placeholder="ឬដាក់ Link https://... (.mp4)"
                                className="sm:col-span-2 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                              />
                              <input
                                type="text"
                                maxLength={SCHEMA_LIMITS.BOT_NAME_MAX}
                                value={step.name}
                                onChange={(e) =>
                                  updateStep(step.id, (s) => ({ ...s, name: e.target.value }))
                                }
                                placeholder="ចំណងជើងវីដេអូ (ស្រេចចិត្ត)"
                                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                              />
                            </div>
                            <p className="text-[11px] text-slate-500">
                              {cloudinaryReady
                                ? 'ចុច Upload វីដេអូ MP4/MOV/WebM (≤ 25 MB) ឬដាក់ Link HTTPS ផ្ទាល់ — នឹងបង្ហាញជាវីដេអូ Play ផ្ទាល់ក្នុង Messenger។'
                                : 'គួរប្រើ Link `.mp4` ផ្ទាល់ (CDN/Cloudinary — អតិបរមា 25 MB តាម Meta) ដើម្បីផ្ញើជាវីដេអូពិតទៅភ្ញៀវ។'}
                            </p>
                          </div>
                        )}

                        {stepErrors[step.id] && (
                          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 flex items-start gap-2">
                            <Alert3D className="w-4 h-4 shrink-0 mt-0.5" />
                            <span className="break-words">{stepErrors[step.id]}</span>
                          </div>
                        )}
                        {stepSuccess[step.id] && !stepErrors[step.id] && (
                          <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-start gap-2">
                            <Check3D className="w-4 h-4 shrink-0 mt-0.5" />
                            <span className="break-words">{stepSuccess[step.id]}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add step buttons */}
              <div className="rounded-2xl border border-dashed border-purple-300 bg-purple-50/40 p-3 space-y-2">
                <div className="text-xs font-semibold text-purple-900">
                  + បន្ថែមជំហានបន្តបន្ទាប់:
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    disabled={form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS}
                    onClick={() => addStep('text')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-purple-800 bg-white border border-purple-200 hover:bg-purple-50 rounded-xl disabled:opacity-40"
                  >
                    <Smile3D className="w-4 h-4" />
                    <span>+ Text / Emoji</span>
                  </button>
                  <button
                    type="button"
                    disabled={form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS}
                    onClick={() => addStep('image')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-sky-800 bg-white border border-sky-200 hover:bg-sky-50 rounded-xl disabled:opacity-40"
                  >
                    <Image3D className="w-4 h-4" />
                    <span>+ រូបភាព</span>
                  </button>
                  <button
                    type="button"
                    disabled={form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS}
                    onClick={() => addStep('audio')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-800 bg-white border border-rose-200 hover:bg-rose-50 rounded-xl disabled:opacity-40"
                  >
                    <Mic3D className="w-4 h-4" />
                    <span>+ សំឡេង</span>
                  </button>
                  <button
                    type="button"
                    disabled={form.steps.length >= SCHEMA_LIMITS.BOT_MAX_STEPS}
                    onClick={() => addStep('video')}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-800 bg-white border border-indigo-200 hover:bg-indigo-50 rounded-xl disabled:opacity-40"
                  >
                    <Video3D className="w-4 h-4" />
                    <span>+ វីដេអូ</span>
                  </button>
                </div>
              </div>

              {/* Storage meter */}
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
                  <span className="font-semibold">
                    ទំហំរក្សាទុកក្នុង Bot នេះ (គ្រប់ជំហានរួមគ្នា)
                  </span>
                  <span className={usagePercent > 90 ? 'text-red-600 font-semibold font-mono' : 'font-medium font-mono'}>
                    {formatBytesKb(totalApproxBytes)} / {formatBytesKb(SCHEMA_LIMITS.BOT_TOTAL_BYTES_MAX)}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      usagePercent > 90
                        ? 'bg-red-500'
                        : usagePercent > 70
                          ? 'bg-amber-500'
                          : 'bg-blue-600'
                    }`}
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-0.5">
                  <span>
                    ជំហានសរុប៖{' '}
                    <strong className="text-slate-800">
                      {form.steps.length}/{SCHEMA_LIMITS.BOT_MAX_STEPS}
                    </strong>{' '}
                    · អក្សររហូតដល់ {SCHEMA_LIMITS.BOT_TEXT_MAX} តួ/សារ
                  </span>
                  {cloudinaryReady ? (
                    <span className="text-emerald-700 font-medium">
                      Cloudinary Cloud៖ {cloudMediaCount} ឯកសារ (វីដេអូ/សំឡេង 25 MB · រូប 10 MB/ឯកសារ)
                    </span>
                  ) : (
                    <span>បើក Cloudinary ដើម្បីផ្ទុកវីដេអូ/រូប/សំឡេងធំៗបានច្រើន</span>
                  )}
                </div>
              </div>
            </div>

            {/* Always-visible error bar above footer when scrolled */}
            {formError && (
              <div className="px-5 py-2 border-t border-red-200 bg-red-50 text-xs text-red-700 flex items-center gap-2">
                <Alert3D className="w-4 h-4 shrink-0" />
                <span className="break-words">{formError}</span>
              </div>
            )}

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{form.steps.length} ជំហាន</span>
                <span> · រយៈពេលផ្ញើសរុប ~{formatDelayKhmer(totalDelaySeconds)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
                >
                  បោះបង់
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(processingStepId) || Boolean(recordingStepId)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl"
                >
                  <Check3D className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'កំពុងរក្សាទុក...'
                      : editingBot
                        ? 'រក្សាទុកការកែប្រែ'
                        : 'រក្សាទុក Bot'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Quick Assign Bot to Multiple Pages Modal */}
      {assigningBot && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="assign-bot-pages-title"
        >
          <div className="modal-pop-in w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-lg shrink-0">
                  {assigningBot.emoji || '🤖'}
                </span>
                <div className="min-w-0">
                  <h3
                    id="assign-bot-pages-title"
                    className="text-sm sm:text-base font-bold text-slate-900 truncate"
                  >
                    ភ្ជាប់ Chat Bot ទៅច្រើន Page
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">{assigningBot.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAssignPagesModal}
                disabled={assignSaving}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                aria-label="បិទ"
              >
                <Close3D className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAssignScope('all');
                    setAssignPageIds([]);
                    setAssignError(null);
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                    assignScope === 'all'
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  គ្រប់ Page ទាំងអស់
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAssignScope('selected');
                    setAssignError(null);
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                    assignScope === 'selected'
                      ? 'bg-purple-50 border-purple-400 text-purple-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  ជ្រើស Page ({assignPageIds.length})
                </button>
              </div>

              {assignScope === 'all' ? (
                <div className="px-3.5 py-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-800 leading-relaxed">
                  Chat Bot នេះនឹងបង្ហាញ និងប្រើរួមបាននៅលើ <strong>គ្រប់ Page ទាំងអស់</strong> ({pages.length} Page) ដោយស្វ័យប្រវត្តិ។
                </div>
              ) : pages.length === 0 ? (
                <div className="px-3.5 py-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  មិនទាន់មាន Page Facebook ត្រូវបានភ្ជាប់ទេ។
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600">
                      បានជ្រើសរើស <strong className="text-purple-700">{assignPageIds.length}</strong> /{' '}
                      {pages.length} Page
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAssignPageIds(pages.map((p) => p.id))}
                        className="px-2 py-1 text-[11px] rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
                      >
                        ជ្រើសទាំងអស់
                      </button>
                      <button
                        type="button"
                        onClick={() => setAssignPageIds([])}
                        className="px-2 py-1 text-[11px] rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium"
                      >
                        ដោះទាំងអស់
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                    {pages.map((p) => {
                      const checked = assignPageIds.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'bg-purple-50 border-purple-400 text-purple-900 font-semibold'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleAssignPageId(p.id)}
                            className="w-4 h-4 rounded accent-purple-600 shrink-0"
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {assignError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 flex items-start gap-2">
                  <Alert3D className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{assignError}</span>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeAssignPagesModal}
                disabled={assignSaving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
              >
                បោះបង់
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAssignedPages()}
                disabled={assignSaving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 rounded-xl"
              >
                <Check3D className="w-4 h-4" />
                <span>{assignSaving ? 'កំពុងរក្សាទុក...' : 'រក្សាទុក Page'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Standalone Chat Bot Runner / Preview Simulator Modal */}
      {runningBot && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/65 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="chatbot-runner-title"
        >
          <div className="modal-pop-in w-full max-w-xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-xl shrink-0">
                  {runningBot.emoji || '🤖'}
                </span>
                <div className="min-w-0">
                  <h3
                    id="chatbot-runner-title"
                    className="text-sm sm:text-base font-bold text-slate-900 truncate"
                  >
                    សាកល្បង Chat Bot៖ {runningBot.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {runningBotSteps.length} ជំហាន · បង្ហាញតាមលំដាប់ ទី 1 → ទី {runningBotSteps.length} ដូច Messenger
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeRunnerModal}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                aria-label="បិទ"
              >
                <Close3D className="w-5 h-5" />
              </button>
            </div>

            {/* Simulated chat stream */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/80 min-h-[260px]">
              {runningBotSteps.slice(0, simSentCount).map((step, idx) => {
                const copyStepKey = `sim_${runningBot.id}_${step.id || idx}`;
                const copyValue = step.type === 'text' ? step.text : step.url;
                return (
                  <div key={step.id || idx} className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-500 px-1">
                      <span className="font-bold text-purple-700">ទី {idx + 1}</span>
                      <span>·</span>
                      <span>{stepTypeLabel(step.type)}</span>
                      <span>·</span>
                      <span>{formatDelayKhmer(step.delaySeconds)}</span>
                    </div>

                    <div className="max-w-[90%] rounded-2xl rounded-tr-sm border border-blue-200 bg-white shadow-xs p-3 space-y-2">
                      {step.type === 'text' && (
                        <p className="text-sm text-slate-900 whitespace-pre-wrap break-words leading-relaxed">
                          {step.text}
                        </p>
                      )}

                      {step.type === 'image' && (step.dataUrl || step.url) && (
                        <img
                          src={step.dataUrl || step.url}
                          alt={step.name || 'រូបភាព'}
                          className="max-h-64 rounded-xl border border-slate-200 bg-slate-100 object-contain"
                        />
                      )}

                      {step.type === 'audio' && (step.dataUrl || step.url) && (
                        <div className="min-w-[220px] space-y-1">
                          <MessengerVoiceBubble src={step.dataUrl || step.url} />
                          {step.name && (
                            <div className="text-[10px] text-slate-500 truncate">{step.name}</div>
                          )}
                        </div>
                      )}

                      {step.type === 'video' && step.url && (
                        <div className="space-y-1">
                          <video
                            controls
                            playsInline
                            preload="metadata"
                            src={step.url}
                            className="w-full max-h-64 rounded-xl bg-slate-950"
                          />
                          {step.name && (
                            <div className="text-[10px] text-slate-500 truncate">{step.name}</div>
                          )}
                        </div>
                      )}

                      {copyValue && (
                        <div className="flex justify-end pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => void handleCopy(copyStepKey, copyValue)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors ${
                              copiedKey === copyStepKey
                                ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                : 'text-slate-600 bg-slate-50 hover:bg-slate-100 border-slate-200'
                            }`}
                          >
                            {copiedKey === copyStepKey ? (
                              <Check3D className="w-3 h-3" />
                            ) : (
                              <Copy3D className="w-3 h-3" />
                            )}
                            <span>
                              {copiedKey === copyStepKey
                                ? 'បានចម្លង'
                                : step.type === 'text'
                                  ? 'ចម្លងសារ'
                                  : 'ចម្លង Link'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {/* Typing indicator / waiting state */}
              {simSentCount < runningBotSteps.length && (
                <div className="flex flex-col items-end gap-1.5">
                  <div className="rounded-2xl rounded-tr-sm border border-purple-200 bg-purple-50 px-3.5 py-2.5 flex items-center gap-2.5">
                    {simRunning ? (
                      <>
                        <span className="inline-flex items-center gap-1" aria-hidden="true">
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce" />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce"
                            style={{ animationDelay: '150ms' }}
                          />
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-purple-500 animate-bounce"
                            style={{ animationDelay: '300ms' }}
                          />
                        </span>
                        <span className="text-xs text-purple-800 font-medium">
                          {simWaitingSeconds > 0
                            ? `កំពុងរង់ចាំ ${simWaitingSeconds} វិនាទី មុនផ្ញើជំហានទី ${simSentCount + 1}...`
                            : `កំពុងផ្ញើជំហានទី ${simSentCount + 1}...`}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-slate-700 font-medium">
                        បានផ្អាកនៅមុនជំហានទី {simSentCount + 1}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleSimSkipWait}
                      className="px-2 py-0.5 text-[11px] font-semibold text-white bg-purple-600 hover:bg-purple-700 rounded-md shrink-0"
                    >
                      ផ្ញើភ្លាម
                    </button>
                  </div>
                </div>
              )}

              {simSentCount >= runningBotSteps.length && runningBotSteps.length > 0 && (
                <div className="text-center py-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-700">
                    <Check3D className="w-3.5 h-3.5" />
                    <span>បានរត់គ្រប់ {runningBotSteps.length} ជំហានរួចរាល់</span>
                  </span>
                </div>
              )}

              <div ref={simEndRef} />
            </div>

            {/* Footer controls */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleSimTogglePause}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
                >
                  {simRunning ? (
                    <Pause3D className="w-3.5 h-3.5" />
                  ) : (
                    <Play3D className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {simSentCount >= runningBotSteps.length
                      ? 'រត់ម្ដងទៀត'
                      : simRunning
                        ? 'ផ្អាក'
                        : 'បន្ត'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleSimReplay}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl"
                >
                  <Rotate3D className="w-3.5 h-3.5" />
                  <span>ចាប់ផ្ដើមឡើងវិញ</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {buildBotTextSummary(runningBotSteps) && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        `sim_all_${runningBot.id}`,
                        buildBotTextSummary(runningBotSteps),
                      )
                    }
                    className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                      copiedKey === `sim_all_${runningBot.id}`
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-blue-700 bg-blue-50 hover:bg-blue-100 border-blue-200'
                    }`}
                  >
                    {copiedKey === `sim_all_${runningBot.id}` ? (
                      <Check3D className="w-3.5 h-3.5" />
                    ) : (
                      <Copy3D className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {copiedKey === `sim_all_${runningBot.id}`
                        ? 'បានចម្លងទាំងអស់'
                        : 'ចម្លងសារទាំងអស់'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeRunnerModal}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl"
                >
                  បិទ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
