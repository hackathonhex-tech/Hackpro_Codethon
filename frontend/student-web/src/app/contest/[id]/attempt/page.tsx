'use client';

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { contestApi, proctorApi, authApi, resolveMediaUrl } from '@/lib/api';
import { getExamSessionId } from '@/lib/apiClient';
import { useProctorMonitor } from '@/lib/useProctorMonitor';
import { getSocket } from '@/lib/socket';
import { detectBrowserExtensions } from '@/lib/extensionDetector';
import { isRunningInSeb } from '@/lib/seb';
import { isClientRunnable, runCodeInBrowser } from '@/lib/clientRunner';
import { useAuthStore } from '@/store/authStore';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Spinner } from '@/components/ui/Spinner';
import { CodeEditor } from '@/components/ui/CodeEditor';
import { AttemptSkeleton } from '@/components/ui/Skeleton';
import { StageTransitionGate } from '@/components/StageTransitionGate';
import { VibeVivaRecorderModal } from '@/components/VibeVivaRecorderModal';
import {
  Clock,
  AlertTriangle,
  Play,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
  SendHorizontal,
  Code2,
  Terminal,
  RotateCcw,
  Bookmark,
  HelpCircle,
  FileText,
  ShieldCheck,
  Maximize2,
  Minimize2,
  CheckSquare,
  ArrowLeftRight,
  GripVertical,
  Info,
  CheckCircle2,
  X,
  Menu,
  Smartphone,
  WrapText,
  Image as ImageIcon,
  ZoomIn,
  Camera,
  Mic,
  MicOff,
  Volume2,
  Lock,
  LayoutGrid,
  Lightbulb,
  Bug,
} from 'lucide-react';

interface McqOption {
  id?: string;
  text: string;
}

interface TestCase {
  id?: string;
  input: string;
  expectedOutput?: string;
  output?: string;
  explanation?: string;
}

interface Question {
  _id?: string;
  id?: string;
  sectionId?: string;
  type: 'mcq' | 'fill_blank' | 'coding';
  title: string;
  statement: string;
  marks: number;
  negativeMarks?: number;
  order?: number;
  promptImageUrl?: string;
  isMultiSelect?: boolean;
  mcqOptions?: McqOption[];
  fillBlankConfig?: {
    promptImageUrl?: string;
    placeholder?: string;
  };
  codingConfig?: {
    inputFormat?: string;
    outputFormat?: string;
    constraints?: string;
    examples?: string;
    timeLimitMs?: number;
    memoryLimitMb?: number;
    allowedLanguages?: string[];
    starterCode?: Record<string, string>;
    sampleTestCases?: TestCase[];
    hiddenTestCasesCount?: number;
  };
}

interface Section {
  _id?: string;
  id?: string;
  title: string;
  order?: number;
  questions: Question[];
}

interface ProctorConfig {
  enabled?: boolean;
  detectTabSwitch?: boolean;
  blockTabSwitch?: boolean;
  detectWindowBlur?: boolean;
  blockCopyPaste?: boolean;
  enforceFullscreen?: boolean;
  blockRightClick?: boolean;
  blockPrintScreen?: boolean;
  enableWebcam?: boolean;
  enableAudioMonitor?: boolean;
  detectMultipleLogin?: boolean;
  recordVideoClips?: boolean;
  maxViolations?: number;
  violationAction?: 'warn' | 'flag' | 'auto_submit';
  autoSubmitOnLimit?: boolean;
  headerWarningOnly?: boolean;
}

interface StageSummary {
  stageOrder: number;
  title: string;
  stageType?: 'standard' | 'vibe_debug';
  durationMinutes: number;
  passingCriteria?: {
    metric: 'score_points' | 'correct_count' | 'percentage';
    minPassValue: number;
  };
  vibeConfig?: {
    maxPromptsPerQuestion?: number;
    promptCooldownSeconds?: number;
    debugBugCount?: number;
    primaryProvider?: 'auto' | 'openai' | 'gemini' | 'groq';
  };
  status: string;
  result?: any;
}

interface AttemptState {
  _id?: string;
  id?: string;
  status: string;
  remainingSeconds: number;
  endsAt?: string;
  assessmentMode?: 'standard' | 'chained';
  currentStage?: number | null;
  unlockedStages?: number[];
  stageAwaitingStart?: boolean;
  stageWaitingUntil?: string | null;
  waitRemainingSeconds?: number;
  stageResults?: any[];
  stageSummaries?: StageSummary[];
  disqualifiedAtStage?: number | null;
  baselineFaceUrl?: string | null;
  baselineFaceSignature?: any;
  attempt?: {
    endsAt?: string;
    startedAt?: string;
    remainingSeconds?: number;
    status?: string;
    currentStage?: number | null;
    unlockedStages?: number[];
    stageAwaitingStart?: boolean;
    stageWaitingUntil?: string | null;
    waitRemainingSeconds?: number;
    stageResults?: any[];
    disqualifiedAtStage?: number | null;
    baselineFaceUrl?: string | null;
    baselineFaceSignature?: any;
  };
  sections?: Section[];
  questions?: Question[];
  savedAnswers?: any[];
  codeRunCooldownSeconds?: number;
  maxCodeSubmissions?: number;
  submissionCounts?: Record<string, number>;
  lastRunTimestamps?: Record<string, number>;
  contest?: {
    id?: string;
    title?: string;
    description?: string;
    instructions?: string;
    assessmentMode?: 'standard' | 'chained';
    stageSummaries?: StageSummary[];
    activeStage?: {
      stageOrder: number;
      title: string;
      stageType?: 'standard' | 'vibe_debug';
      durationMinutes: number;
      passingCriteria?: {
        metric: 'score_points' | 'correct_count' | 'percentage';
        minPassValue: number;
      };
      vibeConfig?: {
        maxPromptsPerQuestion?: number;
        promptCooldownSeconds?: number;
        debugBugCount?: number;
        primaryProvider?: 'auto' | 'openai' | 'gemini' | 'groq';
      };
    } | null;
    proctorConfig?: ProctorConfig;
    codeRunCooldownSeconds?: number;
    maxCodeSubmissions?: number;
    isTurnedOff?: boolean;
    activationMode?: string;
    sebConfig?: {
      enabled?: boolean;
      strictKeyValidation?: boolean;
      allowQuitAfterSubmit?: boolean;
    };
  };
  vibeStates?: Record<string, any>;
  startedAt?: string;
  submittedAt?: string;
}

interface AnswerState {
  selectedOptions?: string[];
  textAnswer?: string;
  code?: string;
  language?: string;
  codesByLanguage?: Record<string, string>;
}

interface RunCaseResult {
  caseNumber: number;
  input: string;
  expectedOutput: string;
  actualOutput: string;
  stderr?: string;
  verdict: string;
  timeMs?: number;
  passed: boolean;
}

interface RunResult {
  isCustomInput?: boolean;
  overallVerdict?: string;
  verdict?: string;
  error?: string;
  input?: string;
  stdout?: string;
  stderr?: string;
  passed?: boolean;
  cases?: RunCaseResult[];
  totalCases?: number;
  passedCases?: number;
  timeMs?: number;
}

interface SubmitCaseResult {
  caseNumber: number;
  isSample?: boolean;
  isHidden?: boolean;
  verdict: string;
  passed: boolean;
  timeMs?: number;
  input?: string;
  expectedOutput?: string;
  actualOutput?: string;
  stderr?: string;
}

interface CodeResult {
  submissionId?: string;
  verdict: string;
  passedCases?: number;
  totalCases?: number;
  earnedScore?: number;
  maxScore?: number;
  score?: number;
  cases?: SubmitCaseResult[];
}

const SUPPORTED_LANGUAGES = [
  { id: 71, name: 'Python 3 (v3.12)', key: 'python' },
  { id: 62, name: 'Java (JDK 21 LTS)', key: 'java' },
  { id: 51, name: 'C# (.NET / Roslyn)', key: 'csharp' },
  { id: 63, name: 'JavaScript (Node.js)', key: 'javascript' },
];

const DEFAULT_STARTER_CODE: Record<string, string> = {
  python: `# Write your Python solution here\nimport sys\n\ndef main():\n    # Read all input from standard input (handles multi-line and single-line tokens)\n    # tokens = sys.stdin.read().split()\n    # Or line by line: input_line = input()\n    pass\n\nif __name__ == '__main__':\n    main()\n`,
  java: `import java.util.*;\nimport java.io.*;\n\npublic class Solution {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        // Write your Java solution here\n    }\n}\n`,
  csharp: `using System;\n\nclass Program {\n    static void Main(string[] args) {\n        // Write your C# solution here\n        // string line = Console.ReadLine();\n    }\n}\n`,
  javascript: `const fs = require('fs');\n\nfunction solve() {\n    const input = fs.readFileSync(0, 'utf-8').trim();\n    // Write your solution here\n}\n\nsolve();\n`,
};

export default function AttemptPage() {
  const { id: contestId } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, accessToken } = useAuthStore();

  const { data: meUser } = useQuery({
    queryKey: ['me-attempt'],
    queryFn: authApi.me,
    staleTime: 60_000,
  });
  const currentUser = meUser || user;

  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);

  // Mobile Tab Toggle: 'question' or 'answer'
  const [mobileTab, setMobileTab] = useState<'question' | 'answer'>('question');

  // Answers & Reviews
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [visitedQuestions, setVisitedQuestions] = useState<Set<string>>(new Set());
  const [markedForReview, setMarkedForReview] = useState<Set<string>>(new Set());

  // Coding Runner
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [submitCodeResult, setSubmitCodeResult] = useState<CodeResult | null>(null);
  const [runningCode, setRunningCode] = useState(false);
  const [submittingCode, setSubmittingCode] = useState(false);
  const [customInput, setCustomInput] = useState('');
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [activeConsoleTab, setActiveConsoleTab] = useState<'testcases' | 'result'>('testcases');
  const [selectedCaseIdx, setSelectedCaseIdx] = useState<number>(0);
  const [hiddenCasesExpanded, setHiddenCasesExpanded] = useState<boolean>(false);

  // Fullscreen & Proctoring State
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [needsFullscreenGate, setNeedsFullscreenGate] = useState(false);
  const [violationCount, setViolationCount] = useState(0);
  const [warningCount, setWarningCount] = useState(0);
  const [violationModal, setViolationModal] = useState(false);
  const [lastViolationReason, setLastViolationReason] = useState('');
  const [disqualified, setDisqualified] = useState(false);
  const [sessionConflictWarning, setSessionConflictWarning] = useState<string | null>(null);
  const [headerWarningNotice, setHeaderWarningNotice] = useState<string | null>(null);
  const [pipMinimized, setPipMinimized] = useState(false);
  const [pipPos, setPipPos] = useState<{ x: number; y: number } | null>(null);
  const pipCardRef = useRef<HTMLDivElement | null>(null);
  const pipDragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const drag = pipDragRef.current;
      const el = pipCardRef.current;
      if (!drag || !el || typeof window === 'undefined') return;
      const rect = el.getBoundingClientRect();
      const maxX = Math.max(12, window.innerWidth - rect.width - 12);
      const maxY = Math.max(12, window.innerHeight - rect.height - 12);
      const nextX = Math.min(maxX, Math.max(12, drag.origX + (e.clientX - drag.startX)));
      const nextY = Math.min(maxY, Math.max(12, drag.origY + (e.clientY - drag.startY)));
      setPipPos({ x: nextX, y: nextY });
    };

    const handlePointerUp = () => {
      pipDragRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  useEffect(() => {
    const clampPipPosition = () => {
      const el = pipCardRef.current;
      if (!el || typeof window === 'undefined') return;
      setPipPos((prev) => {
        if (!prev) return prev;
        const rect = el.getBoundingClientRect();
        const maxX = Math.max(12, window.innerWidth - rect.width - 12);
        const maxY = Math.max(12, window.innerHeight - rect.height - 12);
        const x = Math.min(maxX, Math.max(12, prev.x));
        const y = Math.min(maxY, Math.max(12, prev.y));
        return x === prev.x && y === prev.y ? prev : { x, y };
      });
    };

    const rafId = requestAnimationFrame(clampPipPosition);
    window.addEventListener('resize', clampPipPosition);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', clampPipPosition);
    };
  }, [pipMinimized]);
  const [screenshotShield, setScreenshotShield] = useState(false);
  const [focusBlurShield, setFocusBlurShield] = useState<string | null>(null);
  const [extensionBlockReasons, setExtensionBlockReasons] = useState<string[] | null>(null);
  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);
  const shortcutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFocusViolationAtRef = useRef<number>(0);
  const lastSidePanelAtRef = useRef<number>(0);
  const lastPasteBlockAtRef = useRef<number>(0);
  const lastExtensionAtRef = useRef<number>(0);
  const lastCodeKeyRef = useRef<string>('');
  const prevCodeValueRef = useRef<string>('');
  const prevFillValueRef = useRef<string>('');
  const prevFillQIdRef = useRef<string>('');
  const fillBlankMobileRef = useRef<HTMLTextAreaElement | null>(null);
  const fillBlankDesktopRef = useRef<HTMLTextAreaElement | null>(null);

  // Drawer / Modals
  const [showQuestionDrawer, setShowQuestionDrawer] = useState(false);
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false);
  const [submitConfirmText, setSubmitConfirmText] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [stageWaitScreen, setStageWaitScreen] = useState<{
    qualified: boolean;
    stageResult: any;
    nextStage?: any;
    stageWaitingUntil?: string | null;
  } | null>(null);
  const [stageWaitRemaining, setStageWaitRemaining] = useState<number>(0);
  const [startingNextStage, setStartingNextStage] = useState<boolean>(false);
  const [stageWaitError, setStageWaitError] = useState<string | null>(null);
  const [postSubmitCountdown, setPostSubmitCountdown] = useState<{
    secondsLeft: number;
    title: string;
    message: string;
    nextAction: 'viva' | 'none';
    questionId: string;
    questionTitle: string;
    vivaConfig?: any;
  } | null>(null);
  const [activeVivaModal, setActiveVivaModal] = useState<{
    questionId: string;
    questionTitle: string;
    prompt: string;
    maxDurationSeconds: number;
    codeWeightPercent: number;
    vivaWeightPercent: number;
  } | null>(null);
  const [completedVivaIds, setCompletedVivaIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!postSubmitCountdown) return;
    if (postSubmitCountdown.secondsLeft <= 0) {
      const done = postSubmitCountdown;
      setPostSubmitCountdown(null);
      if (done.nextAction === 'viva' && done.vivaConfig?.enabled) {
        setActiveVivaModal({
          questionId: done.questionId,
          questionTitle: done.questionTitle,
          prompt:
            done.vivaConfig.prompt ||
            'Explain your approach, logic, time complexity, and edge cases handled.',
          maxDurationSeconds: Number(done.vivaConfig.maxDurationSeconds) || 90,
          codeWeightPercent: done.vivaConfig.codeWeightPercent ?? 70,
          vivaWeightPercent: done.vivaConfig.vivaWeightPercent ?? 30,
        });
      }
      return;
    }
    const id = setTimeout(() => {
      setPostSubmitCountdown((prev) =>
        prev ? { ...prev, secondsLeft: prev.secondsLeft - 1 } : null
      );
    }, 1000);
    return () => clearTimeout(id);
  }, [postSubmitCountdown]);
  const [vibePromptOpen, setVibePromptOpen] = useState<boolean>(false);
  const [problemPanelSide, setProblemPanelSide] = useState<'left' | 'right'>('left');
  const [splitWidthPct, setSplitWidthPct] = useState<number>(36);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const isDraggingSplitRef = useRef<boolean>(false);

  useEffect(() => {
    if (showSubmitConfirm) {
      setSubmitConfirmText('');
    }
  }, [showSubmitConfirm]);
  const [showInstructionsModal, setShowInstructionsModal] = useState(false);
  const [showQuestionPaperModal, setShowQuestionPaperModal] = useState(false);
  const [zoomedImageUrl, setZoomedImageUrl] = useState<string | null>(null);
  const fillSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isLangOpen, setIsLangOpen] = useState(false);
  const [editorFontSize, setEditorFontSize] = useState<'sm' | 'base' | 'lg'>('sm');
  const [isConsoleCollapsed, setIsConsoleCollapsed] = useState(false);
  const [isConsoleExpanded, setIsConsoleExpanded] = useState(false);
  const [isWordWrap, setIsWordWrap] = useState(true);
  const drawerTouchStartY = useRef<number | null>(null);

  // Auto-collapse console drawer on mobile devices so editor has maximum vertical space to scroll
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsConsoleCollapsed(true);
    }
  }, []);
  const [isEditorMaximized, setIsEditorMaximized] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState<number>(0);
  const [submissionCounts, setSubmissionCounts] = useState<Record<string, number>>({});
  const [vibeStates, setVibeStates] = useState<Record<string, any>>({});
  const [vibePrompts, setVibePrompts] = useState<Record<string, string>>({});
  const [vibeGenerating, setVibeGenerating] = useState(false);
  const [vibeDebugging, setVibeDebugging] = useState(false);
  const [vibeError, setVibeError] = useState<string | null>(null);
  const [vibeCooldown, setVibeCooldown] = useState<number>(0);

  const autoSaveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const serverClockOffsetRef = useRef<number>(0);
  const answersRef = useRef<Record<string, AnswerState>>({});
  const markedForReviewRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    markedForReviewRef.current = markedForReview;
  }, [markedForReview]);

  // Fetch Attempt State
  const {
    data: stateData,
    isLoading,
    isError: isAttemptError,
    error: attemptError,
  } = useQuery({
    queryKey: ['attempt-state', contestId],
    queryFn: async () => {
      const data = await contestApi.getAttemptState(contestId);
      if (data?.serverTime) {
        const serverMs = new Date(data.serverTime).getTime();
        if (!isNaN(serverMs)) {
          serverClockOffsetRef.current = serverMs - Date.now();
        }
      } else if (typeof data?.remainingSeconds === 'number' && (data?.endsAt || data?.attempt?.endsAt)) {
        const endMs = new Date(data.endsAt || data.attempt.endsAt).getTime();
        if (!isNaN(endMs)) {
          serverClockOffsetRef.current = endMs - data.remainingSeconds * 1000 - Date.now();
        }
      }
      return data;
    },
    refetchInterval: 60000,
    retry: (failureCount, err: any) => {
      const status = err?.response?.status;
      if (status === 401 || status === 403 || status === 404) return false;
      return failureCount < 2;
    },
  });

  const attempt = stateData as AttemptState | null;
  const isChained = Boolean(
    (attempt?.assessmentMode === 'chained' || attempt?.contest?.assessmentMode === 'chained') &&
      ((attempt?.stageSummaries?.length || 0) > 0 || (attempt?.contest?.stageSummaries?.length || 0) > 0)
  );
  const stageSummaries: StageSummary[] =
    attempt?.stageSummaries || attempt?.contest?.stageSummaries || [];
  const currentStageOrder =
    Number(attempt?.currentStage || attempt?.attempt?.currentStage || stageSummaries[0]?.stageOrder || 1);
  const activeStageMeta =
    attempt?.contest?.activeStage ||
    stageSummaries.find((s) => Number(s.stageOrder) === currentStageOrder) ||
    null;
  const isVibeStage = activeStageMeta?.stageType === 'vibe_debug';
  const checkIsVibeQuestion = (q: any) =>
    Boolean(
      isVibeStage &&
        (q?.isVibeCoding || q?.originalType === 'vibe_coding' || q?.type === 'vibe_coding')
    );
  const isFinalChainedStage =
    !isChained ||
    stageSummaries.findIndex((s) => Number(s.stageOrder) === currentStageOrder) >= stageSummaries.length - 1;
  const attemptErrCode = String((attemptError as any)?.response?.data?.error?.code || '');
  const attemptErrStatus = Number((attemptError as any)?.response?.status || 0);
  const blockedBySebError =
    attemptErrCode === 'SEB_REQUIRED' ||
    attemptErrCode === 'SEB_CONFIG_MISMATCH' ||
    (attemptErrStatus === 403 && /safe exam browser|seb/i.test(String((attemptError as any)?.response?.data?.error?.message || '')));
  const blockedBySebClient = Boolean(
    attempt?.contest?.sebConfig?.enabled && !isRunningInSeb() && !currentUser?.isSuperAdmin
  );
  const sebAccessBlocked = blockedBySebError || blockedBySebClient;

  useEffect(() => {
    if (sebAccessBlocked && contestId) {
      router.replace(`/contest/${contestId}`);
    }
  }, [sebAccessBlocked, contestId, router]);

  // Format sections and questions safely — always keep normal Coding separate from Vibe Coding & Debug
  const sections: Section[] = useMemo(() => {
    if (!attempt) return [];
    let rawSections: Section[] = [];
    if (attempt.sections && attempt.sections.length > 0) {
      rawSections = attempt.sections;
    } else if (attempt.questions && attempt.questions.length > 0) {
      const grouped: Record<string, Question[]> = {};
      attempt.questions.forEach((q) => {
        const secId = q.sectionId || 'default';
        if (!grouped[secId]) grouped[secId] = [];
        grouped[secId].push(q);
      });
      rawSections = Object.entries(grouped).map(([secId, qList], idx) => ({
        id: secId,
        _id: secId,
        title: `Section ${idx + 1}`,
        questions: qList,
      }));
    }

    const splitResult: Section[] = [];
    for (const sec of rawSections) {
      const qs = Array.isArray(sec.questions) ? sec.questions : [];
      const isVibeQ = (q: any) =>
        Boolean(q?.isVibeCoding || q?.originalType === 'vibe_coding' || q?.type === 'vibe_coding');
      const codingQs = qs.filter((q) => q.type === 'coding' || isVibeQ(q));
      const hasOnlyCoding = qs.length > 0 && codingQs.length === qs.length;

      if (hasOnlyCoding) {
        const normalCoding = qs.filter((q) => !isVibeQ(q));
        const vibeCoding = qs.filter((q) => isVibeQ(q));
        const baseId = sec.id || sec._id || 'coding';
        if (normalCoding.length > 0 && vibeCoding.length > 0) {
          splitResult.push({
            ...sec,
            id: `${baseId}__coding`,
            _id: `${baseId}__coding`,
            title: 'Coding Assessment',
            questions: normalCoding,
          });
          splitResult.push({
            ...sec,
            id: `${baseId}__vibe`,
            _id: `${baseId}__vibe`,
            title: 'Vibe Coding & Debug',
            questions: vibeCoding,
          });
          continue;
        }
        if (normalCoding.length > 0 && /vibe/i.test(String(sec.title || ''))) {
          splitResult.push({
            ...sec,
            title: 'Coding Assessment',
          });
          continue;
        }
      }
      splitResult.push(sec);
    }
    return splitResult;
  }, [attempt]);

  // Timer Setup (Authoritative Server Wall-Clock Timing synced with serverTime)
  const [remaining, setRemaining] = useState<number | null>(null);
  const [isAutoSubmitting, setIsAutoSubmitting] = useState(false);
  const [examFinished, setExamFinished] = useState(false);
  const expiredRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const stopMediaRef = useRef<() => void>(() => {});
  const gatesActiveRef = useRef(false);

  const lastSavedSnapshotRef = useRef<Map<string, string>>(new Map());

  const serializeAnswerSnapshot = useCallback((ans: AnswerState, isMarked: boolean) => {
    return JSON.stringify({
      selectedOptions: ans.selectedOptions || [],
      textAnswer: ans.textAnswer || '',
      code: ans.code || '',
      language: ans.language || 'python',
      isMarked,
    });
  }, []);

  const buildBatchedPayload = useCallback((onlyDirty: boolean) => {
    const entries = Object.entries(answersRef.current);
    const batch: {
      questionId: string;
      selectedOptions: string[];
      textAnswer: string;
      draftCode: string;
      language: string;
      isMarkedForReview: boolean;
      _snap: string;
    }[] = [];

    for (const [questionId, ans] of entries) {
      const hasContent =
        (ans.selectedOptions && ans.selectedOptions.length > 0) ||
        Boolean(ans.textAnswer?.trim()) ||
        Boolean(ans.code);
      const isMarked = markedForReviewRef.current.has(questionId);
      if (!hasContent && !isMarked && !lastSavedSnapshotRef.current.has(questionId)) {
        continue;
      }
      const snap = serializeAnswerSnapshot(ans, isMarked);
      if (onlyDirty && lastSavedSnapshotRef.current.get(questionId) === snap) {
        continue;
      }
      batch.push({
        questionId,
        selectedOptions: ans.selectedOptions || [],
        textAnswer: ans.textAnswer || '',
        draftCode: ans.code || '',
        language: ans.language || 'python',
        isMarkedForReview: isMarked,
        _snap: snap,
      });
    }
    return batch;
  }, [serializeAnswerSnapshot]);

  const flushAllAnswers = useCallback(async () => {
    const dirtyBatch = buildBatchedPayload(true);
    if (dirtyBatch.length === 0) return;

    const payload = dirtyBatch.map(({ _snap, ...rest }) => rest);
    await Promise.race([
      contestApi
        .saveAnswersBatch(contestId, payload)
        .then(() => {
          for (const item of dirtyBatch) {
            lastSavedSnapshotRef.current.set(item.questionId, item._snap);
          }
        })
        .catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 1200)),
    ]);
  }, [contestId, buildBatchedPayload]);

  // Finish Attempt / Chained Stage Mutation
  const finishMutation = useMutation({
    mutationFn: async (reason?: string) => {
      isSubmittingRef.current = true;
      const shouldForceTerminate = reason === 'violation' || reason === 'admin_terminated';
      const shouldEndWholeExam = shouldForceTerminate || !isChained || isFinalChainedStage;
      if (shouldEndWholeExam) {
        setExamFinished(true);
        stopMediaRef.current();
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      }
      await flushAllAnswers();
      if (isChained && !shouldForceTerminate) {
        const stageReason = reason === 'time_expired' ? 'stage_time_expired' : (reason || 'stage_submit');
        return contestApi.advanceStage(contestId, stageReason);
      }
      return contestApi.finishAttempt(contestId, reason || 'user_submit');
    },
    onSuccess: async (res: any) => {
      setShowSubmitConfirm(false);
      if (isChained && res && res.completedAllStages === false && res.qualified) {
        isSubmittingRef.current = false;
        expiredRef.current = false;
        setExamFinished(false);
        setIsAutoSubmitting(false);
        if (res.endsAt && typeof res.remainingSeconds === 'number') {
          const endMs = new Date(res.endsAt).getTime();
          if (!isNaN(endMs)) {
            serverClockOffsetRef.current = endMs - res.remainingSeconds * 1000 - Date.now();
          }
          setRemaining(res.remainingSeconds);
        }
        setActiveSectionIdx(0);
        setActiveQuestionIdx(0);
        setRunResult(null);
        setSubmitCodeResult(null);
        setSubmitConfirmText('');
        if (res.stageAwaitingStart) {
          setStageWaitScreen({
            qualified: true,
            stageResult: res.stageResult,
            nextStage: res.nextStage,
            stageWaitingUntil: res.stageWaitingUntil || null,
          });
          setStageWaitRemaining(Number(res.waitRemainingSeconds) || 30);
          setStageWaitError(null);
        }
        await queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
        return;
      }

      if (isChained && res && res.qualified === false) {
        setExamFinished(true);
        stopMediaRef.current();
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        router.replace(`/contest/${contestId}/results`);
        return;
      }

      setExamFinished(true);
      stopMediaRef.current();
      router.replace(`/contest/${contestId}/results`);
    },
    onError: async () => {
      try {
        const latest = await contestApi.getAttemptState(contestId);
        if (latest?.status === 'submitted' || latest?.status === 'graded' || latest?.attempt?.status === 'submitted') {
          setShowSubmitConfirm(false);
          router.replace(`/contest/${contestId}/results`);
          return;
        }
        if (isChained) {
          const retryRes = await contestApi.advanceStage(
            contestId,
            expiredRef.current ? 'stage_time_expired' : 'stage_submit'
          );
          if (retryRes?.completedAllStages === false && retryRes?.qualified) {
            isSubmittingRef.current = false;
            expiredRef.current = false;
            setExamFinished(false);
            setIsAutoSubmitting(false);
            setShowSubmitConfirm(false);
            if (retryRes.stageAwaitingStart) {
              setStageWaitScreen({
                qualified: true,
                stageResult: retryRes.stageResult,
                nextStage: retryRes.nextStage,
                stageWaitingUntil: retryRes.stageWaitingUntil || null,
              });
              setStageWaitRemaining(Number(retryRes.waitRemainingSeconds) || 30);
              setStageWaitError(null);
            }
            await queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
            return;
          }
          setShowSubmitConfirm(false);
          router.replace(`/contest/${contestId}/results`);
          return;
        }
        // Retry finish once if attempt is still in_progress
        await contestApi.finishAttempt(contestId, expiredRef.current ? 'time_expired' : 'user_submit');
        setShowSubmitConfirm(false);
        router.replace(`/contest/${contestId}/results`);
      } catch {
        isSubmittingRef.current = false;
        expiredRef.current = false;
        setExamFinished(false);
        setIsAutoSubmitting(false);
      }
    },
  });

  const finishMutateRef = useRef(finishMutation.mutate);
  useEffect(() => {
    finishMutateRef.current = finishMutation.mutate;
  }, [finishMutation.mutate]);

  const isChainedRef = useRef<boolean>(false);
  const isFinalChainedStageRef = useRef<boolean>(true);
  useEffect(() => {
    isChainedRef.current = isChained;
    isFinalChainedStageRef.current = isFinalChainedStage;
  }, [isChained, isFinalChainedStage]);

  const handleExpire = useCallback((reason: string = 'time_expired') => {
    if (!expiredRef.current && !isSubmittingRef.current) {
      expiredRef.current = true;
      setIsAutoSubmitting(true);
      const shouldEndWholeExam =
        reason === 'violation' ||
        reason === 'admin_terminated' ||
        !isChainedRef.current ||
        isFinalChainedStageRef.current;
      if (shouldEndWholeExam) {
        setExamFinished(true);
        stopMediaRef.current();
      }

      // Add 0-5s random jitter on automated timer expiry to avoid thundering-herd /finish spikes at 2,000+ users
      const jitterMs = reason === 'time_expired' ? Math.floor(Math.random() * 5000) : 0;
      if (jitterMs > 0) {
        setTimeout(() => {
          finishMutateRef.current(reason);
        }, jitterMs);
      } else {
        finishMutateRef.current(reason);
      }
    }
  }, []);

  // Authoritative remaining seconds calculation based on server endsAt & server clock offset
  const targetEndsAt = attempt?.endsAt || attempt?.attempt?.endsAt;
  const parsedEndMs = targetEndsAt ? new Date(targetEndsAt).getTime() : NaN;
  const hasAuthoritativeEndMs = Number.isFinite(parsedEndMs);
  const fallbackRemaining = typeof attempt?.remainingSeconds === 'number' ? attempt.remainingSeconds : 0;

  const calculateRemainingSeconds = useCallback(() => {
    if (!hasAuthoritativeEndMs) {
      return fallbackRemaining;
    }
    const serverNow = Date.now() + serverClockOffsetRef.current;
    const diff = Math.floor((parsedEndMs - serverNow) / 1000);
    return Math.max(0, diff);
  }, [hasAuthoritativeEndMs, parsedEndMs, fallbackRemaining]);

  const activeWaitUntil =
    stageWaitScreen?.stageWaitingUntil ||
    (attempt?.stageAwaitingStart ? attempt?.stageWaitingUntil || attempt?.attempt?.stageWaitingUntil : null);
  const isWaitingForNextStage = Boolean(
    stageWaitScreen?.qualified ||
      (isChained && attempt?.stageAwaitingStart && attempt?.status === 'in_progress')
  );

  // Live 30-Second Next-Round Cooldown Timer
  useEffect(() => {
    if (!isWaitingForNextStage) return;
    const calcWaitSecs = () => {
      if (activeWaitUntil) {
        const targetMs = new Date(activeWaitUntil).getTime();
        if (!isNaN(targetMs)) {
          const serverNow = Date.now() + serverClockOffsetRef.current;
          return Math.max(0, Math.ceil((targetMs - serverNow) / 1000));
        }
      }
      return Math.max(0, Number(attempt?.waitRemainingSeconds ?? stageWaitRemaining) || 0);
    };
    setStageWaitRemaining(calcWaitSecs());
    const id = setInterval(() => {
      setStageWaitRemaining(calcWaitSecs());
    }, 1000);
    return () => clearInterval(id);
  }, [isWaitingForNextStage, activeWaitUntil, attempt?.waitRemainingSeconds]);

  // Dynamic Split Drag Handlers (Resize Left <-> Right Panels)
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!isDraggingSplitRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = e.clientX - rect.left;
      const rawPct =
        problemPanelSide === 'left'
          ? (relX / rect.width) * 100
          : ((rect.width - relX) / rect.width) * 100;
      setSplitWidthPct(Math.max(26, Math.min(58, Math.round(rawPct * 10) / 10)));
    };
    const onUp = () => {
      if (isDraggingSplitRef.current) {
        isDraggingSplitRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [problemPanelSide]);

  // Live Wall-Clock Timer: immune to mobile background sleep and client clock skew
  useEffect(() => {
    if (!attempt || isWaitingForNextStage || !hasAuthoritativeEndMs) return;
    const current = calculateRemainingSeconds();
    setRemaining(current);

    if (current <= 0 && attempt.status === 'in_progress') {
      handleExpire('time_expired');
      return;
    }

    const interval = setInterval(() => {
      if (isSubmittingRef.current || expiredRef.current || isWaitingForNextStage) {
        clearInterval(interval);
        return;
      }
      const rem = calculateRemainingSeconds();
      setRemaining(rem);
      if (rem <= 0) {
        clearInterval(interval);
        if (attempt.status === 'in_progress') {
          handleExpire('time_expired');
        }
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [attempt?.status, isWaitingForNextStage, hasAuthoritativeEndMs, targetEndsAt, fallbackRemaining, calculateRemainingSeconds, handleExpire]);

  // Window visibility / mobile app resume listener: auto-submit instantly if time ran out while device was asleep
  useEffect(() => {
    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        attempt?.status === 'in_progress' &&
        !isWaitingForNextStage &&
        hasAuthoritativeEndMs
      ) {
        const rem = calculateRemainingSeconds();
        setRemaining(rem);
        if (rem <= 0) {
          handleExpire('time_expired');
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
    };
  }, [attempt?.status, isWaitingForNextStage, hasAuthoritativeEndMs, calculateRemainingSeconds, handleExpire]);

  // Real-time listener: connect socket, join contest room, sync timer/settings changes & auto-submit
  useEffect(() => {
    if (!contestId) return;
    const socket = getSocket();
    if (accessToken) {
      socket.auth = { token: accessToken };
    }
    if (!socket.connected) {
      socket.connect();
    }

    const realAttemptId = attempt?.id || attempt?._id || (attempt as any)?.attemptId;
    const joinRooms = () => {
      socket.emit('join:contest', { contestId });
      if (realAttemptId) {
        socket.emit('join:attempt', { attemptId: realAttemptId });
      }
    };
    if (socket.connected) {
      joinRooms();
    }
    socket.on('connect', joinRooms);

    const handleStatusChange = (data: any) => {
      if (data?.contestId === contestId && data?.isTurnedOff) {
        handleExpire('contest_turned_off');
      } else if (!data?.contestId || data?.contestId === contestId) {
        queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
      }
    };

    const handleTimerOrSettingsSync = (data: any) => {
      if (!data?.contestId || data?.contestId === contestId) {
        queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
      }
    };

    const handleAutoSubmitted = (data: any) => {
      if (data?.contestId === contestId && (!data?.userId || data.userId === currentUser?.userId || data.userId === currentUser?.id)) {
        setExamFinished(true);
        stopMediaRef.current();
        if (typeof document !== 'undefined' && document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        if (typeof window !== 'undefined') {
          window.location.href = `/contest/${contestId}/results`;
        }
      }
    };

    socket.on('contest:status-changed', handleStatusChange);
    socket.on('contest:settings-changed', handleTimerOrSettingsSync);
    socket.on('timer:sync', handleTimerOrSettingsSync);
    socket.on('attempt:auto-submitted', handleAutoSubmitted);
    return () => {
      socket.off('connect', joinRooms);
      socket.off('contest:status-changed', handleStatusChange);
      socket.off('contest:settings-changed', handleTimerOrSettingsSync);
      socket.off('timer:sync', handleTimerOrSettingsSync);
      socket.off('attempt:auto-submitted', handleAutoSubmitted);
    };
  }, [contestId, accessToken, attempt?.id, attempt?._id, currentUser?.userId, currentUser?.id, handleExpire, queryClient]);

  // Check on mount if contest was turned off by admin
  useEffect(() => {
    if (attempt) {
      const isOff = Boolean((attempt as any)?.isTurnedOff || attempt?.contest?.isTurnedOff);
      if (isOff && attempt.status === 'in_progress') {
        handleExpire('contest_turned_off');
      }
    }
  }, [attempt, handleExpire]);

  // If attempt was already submitted, stop camera/mic and redirect candidate immediately to results
  useEffect(() => {
    if (attempt?.status === 'submitted' || attempt?.status === 'graded') {
      setExamFinished(true);
      stopMediaRef.current();
      if (typeof window !== 'undefined') {
        window.location.href = `/contest/${contestId}/results`;
      }
    }
  }, [attempt?.status, contestId]);

  const formatTimer = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return {
      hours: String(h).padStart(2, '0'),
      minutes: String(m).padStart(2, '0'),
      seconds: String(s).padStart(2, '0'),
    };
  };

  const displayRemaining = remaining !== null ? remaining : calculateRemainingSeconds();
  const timerObj = formatTimer(displayRemaining);

  // Active Section & Question Pointers
  const activeSection = sections[activeSectionIdx] || sections[0];
  const currentQuestions = activeSection?.questions || [];
  const activeQuestion: Question | undefined = currentQuestions[activeQuestionIdx];
  const qId = activeQuestion?._id || activeQuestion?.id || '';

  // Mark current question as visited
  useEffect(() => {
    if (qId) {
      setVisitedQuestions((prev) => {
        if (!prev.has(qId)) {
          const next = new Set(prev);
          next.add(qId);
          return next;
        }
        return prev;
      });
    }
  }, [qId]);

  // Live Cooldown Timer for Code Run
  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  // Live Cooldown Timer for Vibe AI Prompting
  useEffect(() => {
    if (vibeCooldown <= 0) return;
    const timer = setInterval(() => {
      setVibeCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [vibeCooldown]);

  // Hydrate Vibe states from backend attempt payload
  useEffect(() => {
    if (attempt?.vibeStates && typeof attempt.vibeStates === 'object') {
      setVibeStates((prev) => ({ ...prev, ...attempt.vibeStates }));
      setVibePrompts((prev) => {
        const next = { ...prev };
        Object.entries(attempt.vibeStates || {}).forEach(([id, st]: [string, any]) => {
          if (st?.promptText && !next[id]) {
            next[id] = st.promptText;
          }
        });
        return next;
      });
    }
  }, [attempt?.vibeStates]);

  // Clear stale Vibe error when changing questions
  useEffect(() => {
    setVibeError(null);
  }, [qId]);

  // Sync submission counts & cooling state from attempt
  useEffect(() => {
    setSubmissionCounts(attempt?.submissionCounts || {});
    if (qId && attempt?.lastRunTimestamps?.[qId]) {
      const cooldownSec = attempt?.codeRunCooldownSeconds ?? attempt?.contest?.codeRunCooldownSeconds ?? 30;
      const elapsed = Math.floor((Date.now() - attempt.lastRunTimestamps[qId]) / 1000);
      if (elapsed < cooldownSec) {
        setCooldownRemaining(cooldownSec - elapsed);
      } else {
        setCooldownRemaining(0);
      }
    } else {
      setCooldownRemaining(0);
    }
  }, [attempt, qId]);

  // Real-time listener: if admin revokes/unlocks the attempt, refresh state cleanly
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !contestId) return;

    const onAttemptRevoked = (data: any) => {
      const currentAttId = attempt?.id || (attempt as any)?._id;
      if (!data?.attemptId || !currentAttId || data.attemptId === currentAttId) {
        queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
        hasInitializedAnswersRef.current = false;
        setAnswers({});
        setSubmissionCounts({});
        setRunResult(null);
        setSubmitCodeResult(null);
        setMarkedForReview(new Set());
        setVisitedQuestions(new Set());
        setCooldownRemaining(0);
        setVibeStates({});
        setVibePrompts({});
        setVibeCooldown(0);
        setVibeError(null);
      }
    };

    const onSessionConflict = (data: any) => {
      const mySession = getExamSessionId();
      if (data?.newSessionId && mySession && data.newSessionId !== mySession) {
        setSessionConflictWarning('Multiple login detected: your account was opened from another browser or device.');
      }
    };

    socket.on('attempt:revoked', onAttemptRevoked);
    socket.on('attempt:session-conflict', onSessionConflict);
    return () => {
      socket.off('attempt:revoked', onAttemptRevoked);
      socket.off('attempt:session-conflict', onSessionConflict);
    };
  }, [contestId, attempt?.id, queryClient]);

  const resolvedAttemptId =
    (attempt as any)?.attempt?.id ||
    (attempt as any)?.attempt?._id ||
    (attempt as any)?.attemptId ||
    attempt?._id ||
    attempt?.id ||
    '';

  const resolvedBaselineFaceSignature =
    attempt?.attempt?.baselineFaceSignature || attempt?.baselineFaceSignature || null;
  const rawBaselineFaceUrl =
    attempt?.attempt?.baselineFaceUrl || attempt?.baselineFaceUrl || null;
  const resolvedBaselineFaceUrl = rawBaselineFaceUrl ? resolveMediaUrl(rawBaselineFaceUrl) : null;

  const {
    status: proctorStatus,
    previewVideoRef,
    clearAudioWarning,
    clearVisionWarning,
    retryMedia,
    stopMedia,
    captureSnapshotNow,
    triggerClipWindowForEvent,
  } = useProctorMonitor({
    contestId,
    attemptId: resolvedAttemptId,
    config: attempt?.contest?.proctorConfig,
    isActiveAttempt:
      !examFinished &&
      !isAutoSubmitting &&
      !disqualified &&
      Boolean(attempt?.contest?.proctorConfig?.enabled) &&
      (attempt?.status === 'in_progress' || (attempt as any)?.attempt?.status === 'in_progress'),
    baselineFaceSignature: resolvedBaselineFaceSignature,
    baselineFaceUrl: resolvedBaselineFaceUrl,
    onWarningShown: (payload) => {
      const isStrikeEvent =
        payload.type !== 'periodic_check' &&
        payload.type !== 'audio_noise' &&
        payload.type !== 'audio_mute' &&
        payload.type !== 'text_selection' &&
        payload.type !== 'poor_lighting' &&
        payload.type !== 'face_glare';
      setWarningCount((c) => c + 1);
      if (isStrikeEvent) {
        setViolationCount((v) => v + 1);
      }
      if (attempt?.contest?.proctorConfig?.headerWarningOnly) {
        setHeaderWarningNotice(payload.reason);
      }
    },
    onViolationLogged: (payload) => {
      if (payload.violationCount !== undefined) {
        setViolationCount((prev) => Math.max(prev, payload.violationCount!));
      }
      const cfg = attempt?.contest?.proctorConfig;
      const isHeaderOnly = Boolean(cfg?.headerWarningOnly);
      const maxLimit = payload.maxViolations || cfg?.maxViolations || 5;
      const autoSubmitEnabled =
        !isHeaderOnly &&
        cfg?.autoSubmitOnLimit !== false &&
        cfg?.violationAction !== 'warn' &&
        cfg?.violationAction !== 'flag';
      const isStrikeEvent =
        payload.type !== 'periodic_check' &&
        payload.type !== 'audio_noise' &&
        payload.type !== 'audio_mute' &&
        payload.type !== 'text_selection' &&
        payload.type !== 'poor_lighting' &&
        payload.type !== 'face_glare';

      if (
        !isHeaderOnly &&
        (payload.autoSubmitted ||
          (isStrikeEvent && autoSubmitEnabled && (payload.violationCount ?? 0) >= maxLimit))
      ) {
        setDisqualified(true);
        setIsAutoSubmitting(true);
        setExamFinished(true);
        stopMediaRef.current();
        finishMutateRef.current('proctor_violation_limit');
        return;
      }
      if (isHeaderOnly) {
        setHeaderWarningNotice(payload.reason);
        return;
      }
      // Highlight immediately with prominent security warning modal for vision, head-turn, device, multi-face & session violations
      const shouldShowModal =
        payload.severity === 'high' ||
        payload.type === 'looking_away' ||
        payload.type === 'no_face' ||
        payload.type === 'face_covered' ||
        payload.type === 'face_mismatch' ||
        payload.type === 'camera_blocked' ||
        payload.type === 'multiple_faces' ||
        payload.type === 'object_detected' ||
        payload.type === 'multiple_login';
      if (shouldShowModal) {
        setLastViolationReason(payload.reason);
        setViolationModal(true);
      }
    },
  });

  useEffect(() => {
    stopMediaRef.current = stopMedia;
  }, [stopMedia]);

  const proctorCfg = attempt?.contest?.proctorConfig;
  const requiresCamGate = Boolean(proctorCfg?.enabled && proctorCfg?.enableWebcam !== false);
  const requiresMicGate = Boolean(requiresCamGate && proctorCfg?.enableAudioMonitor !== false);
  const needsMediaGate =
    requiresCamGate &&
    !examFinished &&
    !isAutoSubmitting &&
    !disqualified &&
    attempt?.status === 'in_progress' &&
    proctorStatus.cameraState !== 'idle' &&
    proctorStatus.cameraState !== 'initializing' &&
    (proctorStatus.cameraState === 'denied' ||
      proctorStatus.cameraState === 'unsupported' ||
      (requiresMicGate && (proctorStatus.micState === 'denied' || proctorStatus.micState === 'muted')));
  const hasActiveAlert = Boolean(
    proctorStatus.audioWarning ||
      proctorStatus.visionWarning ||
      sessionConflictWarning ||
      headerWarningNotice
  );
  useEffect(() => {
    if (hasActiveAlert) {
      setWarningCount((c) => (c < 1 ? 1 : c));
    }
  }, [hasActiveAlert]);
  gatesActiveRef.current = Boolean(needsMediaGate || needsFullscreenGate);

  const hasInitializedAnswersRef = useRef(false);

  // Initialize saved answers from backend (once when attempt data loads)
  useEffect(() => {
    if (hasInitializedAnswersRef.current) return;
    if (attempt?.savedAnswers && Array.isArray(attempt.savedAnswers)) {
      hasInitializedAnswersRef.current = true;
      if (attempt.savedAnswers.length > 0) {
        const initialAnswers: Record<string, AnswerState> = {};
        const initialReviews = new Set<string>();

        attempt.savedAnswers.forEach((sa) => {
          const id = sa.questionId || sa.question?._id || sa.question?.id;
          if (id) {
            const hydrated: AnswerState = {
              selectedOptions: sa.selectedOptions || [],
              textAnswer: sa.textAnswer || '',
              code: sa.draftCode || sa.code || '',
              language: sa.language || 'python',
            };
            initialAnswers[id] = hydrated;
            if (sa.isMarkedForReview) {
              initialReviews.add(id);
            }
            lastSavedSnapshotRef.current.set(
              id,
              serializeAnswerSnapshot(hydrated, Boolean(sa.isMarkedForReview))
            );
          }
        });

        setAnswers(initialAnswers);
        setMarkedForReview(initialReviews);
      }
    }
  }, [attempt?.savedAnswers, serializeAnswerSnapshot]);

  // Batched dirty-only autosave every 25s + 0-5s jitter (replaces per-question write fan-out)
  useEffect(() => {
    let cancelled = false;
    const scheduleNextSave = () => {
      const jitterDelay = 25000 + Math.floor(Math.random() * 5000);
      autoSaveRef.current = setTimeout(async () => {
        if (cancelled) return;
        const dirtyBatch = buildBatchedPayload(true);
        if (dirtyBatch.length > 0 && attempt?.status === 'in_progress') {
          const payload = dirtyBatch.map(({ _snap, ...rest }) => rest);
          try {
            await contestApi.saveAnswersBatch(contestId, payload);
            for (const item of dirtyBatch) {
              lastSavedSnapshotRef.current.set(item.questionId, item._snap);
            }
          } catch {}
        }
        if (!cancelled) {
          scheduleNextSave();
        }
      }, jitterDelay);
    };

    scheduleNextSave();
    return () => {
      cancelled = true;
      if (autoSaveRef.current) clearTimeout(autoSaveRef.current);
    };
  }, [contestId, attempt?.status, buildBatchedPayload]);

  // Sync persisted strike count from backend on load/refresh
  useEffect(() => {
    const serverViolCount = (attempt as any)?.attempt?.violationCount ?? (attempt as any)?.violationCount;
    if (typeof serverViolCount === 'number' && serverViolCount > 0) {
      setViolationCount((prev) => Math.max(prev, serverViolCount));
      const cfg = attempt?.contest?.proctorConfig;
      const isHeaderOnly = Boolean(cfg?.headerWarningOnly);
      const maxLimit = cfg?.maxViolations || 5;
      const autoSubmitEnabled =
        !isHeaderOnly &&
        cfg?.autoSubmitOnLimit !== false &&
        cfg?.violationAction !== 'warn' &&
        cfg?.violationAction !== 'flag';
      if (
        autoSubmitEnabled &&
        serverViolCount >= maxLimit &&
        attempt?.status === 'in_progress' &&
        !isSubmittingRef.current &&
        !disqualified
      ) {
        setDisqualified(true);
        setIsAutoSubmitting(true);
        setExamFinished(true);
        stopMediaRef.current();
        finishMutateRef.current('proctor_violation_limit');
      }
    }
  }, [attempt, disqualified]);

  // Strict Proctoring Violation Logger
  const logViolation = useCallback(
    async (type: string, reasonDescription: string) => {
      if (isSubmittingRef.current || expiredRef.current || examFinished) return;

      // Deduplicate rapid simultaneous focus events (e.g. window.blur + visibilitychange firing together on Alt+Tab)
      if (type === 'tab_switch' || type === 'window_blur') {
        const now = Date.now();
        if (now - lastFocusViolationAtRef.current < 2200) {
          return;
        }
        lastFocusViolationAtRef.current = now;
      }

      const isAdvisoryOnly =
        type === 'periodic_check' ||
        type === 'audio_noise' ||
        type === 'audio_mute' ||
        type === 'text_selection' ||
        type === 'poor_lighting' ||
        type === 'face_glare';
      setWarningCount((c) => c + 1);
      if (!isAdvisoryOnly) {
        setViolationCount((prev) => prev + 1);
      }

      const realAttemptId =
        (attempt as any)?.attempt?.id ||
        (attempt as any)?.attempt?._id ||
        (attempt as any)?.attemptId ||
        attempt?._id ||
        attempt?.id ||
        '';

      let serverViolationCount: number | undefined;
      let serverAutoSubmitted = false;

      try {
        const snap = await captureSnapshotNow(type).catch(
          () => ({} as { evidenceKey?: string; evidenceUrl?: string })
        );
        const res = await proctorApi.logEvent({
          contestId,
          attemptId: realAttemptId,
          type,
          evidenceKey: snap.evidenceKey,
          evidenceUrl: snap.evidenceUrl,
          details: { reason: reasonDescription },
        });
        if (typeof res?.violationCount === 'number') {
          serverViolationCount = res.violationCount;
        }
        if (res?.autoSubmitted) {
          serverAutoSubmitted = true;
        }
        if (res?.eventId) {
          triggerClipWindowForEvent(res.eventId, type);
        }
      } catch (err) {
        console.warn('Proctoring log error:', err);
      }

      const cfg = attempt?.contest?.proctorConfig;
      const isHeaderOnly = Boolean(cfg?.headerWarningOnly);
      const maxLimit = cfg?.maxViolations || 5;
      const autoSubmitEnabled =
        !isHeaderOnly &&
        cfg?.autoSubmitOnLimit !== false &&
        cfg?.violationAction !== 'warn' &&
        cfg?.violationAction !== 'flag';

      setViolationCount((prev) => {
        const next = Math.max(prev, serverViolationCount ?? 0);
        setLastViolationReason(reasonDescription);

        if (!isHeaderOnly && (serverAutoSubmitted || (next >= maxLimit && autoSubmitEnabled))) {
          setDisqualified(true);
          setIsAutoSubmitting(true);
          setExamFinished(true);
          stopMediaRef.current();
          finishMutateRef.current('proctoring_disqualified');
        } else if (isHeaderOnly) {
          setHeaderWarningNotice(reasonDescription);
        } else {
          setViolationModal(true);
        }
        return next;
      });
    },
    [contestId, attempt, examFinished, captureSnapshotNow, triggerClipWindowForEvent]
  );

  // Fullscreen Request Handler
  const requestStrictFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
      setNeedsFullscreenGate(false);
    } catch (err) {
      // User refused or browser blocked fullscreen
      setNeedsFullscreenGate(true);
    }
  };

  // Fullscreen & Proctoring Listeners
  useEffect(() => {
    const cfg = attempt?.contest?.proctorConfig;
    if (!cfg?.enabled) return;

    // Check fullscreen on load if enforced
    if (cfg.enforceFullscreen) {
      if (!document.fullscreenElement) {
        setNeedsFullscreenGate(true);
      } else {
        setIsFullscreen(true);
      }
    }

    const onFullscreenChange = () => {
      const isNowFullscreen = !!document.fullscreenElement;
      setIsFullscreen(isNowFullscreen);

      if (isSubmittingRef.current || expiredRef.current) return;

      if (cfg.enforceFullscreen && !isNowFullscreen) {
        setNeedsFullscreenGate(true);
        logViolation('fullscreen_exit', 'Exited fullscreen examination mode.');
      }
    };

    const detectTabSwitchEnabled = Boolean(cfg.detectTabSwitch ?? cfg.blockTabSwitch ?? true);

    const initialDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

    const isSidePanelOpen = () => {
      if (typeof window === 'undefined' || window.screen.width < 900) return false;
      // Ignore browser zoom (e.g. 125%-200% zoom shrinks innerWidth relative to outerWidth)
      const currentDpr = window.devicePixelRatio || 1;
      const zoomRatio = initialDpr > 0 ? currentDpr / initialDpr : 1;
      if (Math.abs(zoomRatio - 1) > 0.05) return false;
      const chromeGap = window.outerWidth - window.innerWidth;
      return chromeGap >= 220;
    };

    const isHeaderOnly = Boolean(cfg.headerWarningOnly);
    const onVisibilityChange = () => {
      if (isSubmittingRef.current || expiredRef.current || gatesActiveRef.current) return;
      if (document.hidden && detectTabSwitchEnabled) {
        if (!isHeaderOnly) {
          setFocusBlurShield('Tab switch or minimized browser detected! Return to the assessment window immediately.');
        }
        logViolation('tab_switch', 'Switched away to another browser tab.');
      }
    };

    const onWindowBlur = () => {
      if (isSubmittingRef.current || expiredRef.current || gatesActiveRef.current) return;
      if (detectTabSwitchEnabled) {
        if (!isHeaderOnly) {
          setFocusBlurShield('External window, Alt+Tab, or browser AI sidebar (e.g. Ask Gemini) detected! Click inside the assessment to continue.');
        }
        logViolation('window_blur', 'Window lost focus (Alt+Tab, external app, or browser sidebar/Ask Gemini).');
      }
    };

    const onWindowFocus = () => {
      if (!isSidePanelOpen()) {
        setFocusBlurShield(null);
      }
    };

    const onWindowResize = () => {
      if (isSubmittingRef.current || expiredRef.current || gatesActiveRef.current) return;
      if (isSidePanelOpen()) {
        if (!isHeaderOnly) {
          setFocusBlurShield('Browser side panel / AI assistant (e.g. Ask Gemini or DevTools) or split-screen detected! Close all sidebars to continue.');
        }
        const now = Date.now();
        if (now - lastSidePanelAtRef.current >= 6000) {
          lastSidePanelAtRef.current = now;
          logViolation('side_panel', 'Browser side panel / Ask Gemini / split-screen detected.');
        }
      } else {
        setFocusBlurShield((prev) => (prev && prev.includes('side panel') ? null : prev));
      }
    };

    // Periodic focus & side-panel audit (catches Ask Gemini clicks and OS overlays even if blur was suppressed)
    const focusPoll = setInterval(() => {
      if (isSubmittingRef.current || expiredRef.current || gatesActiveRef.current) return;
      const extRes = detectBrowserExtensions();
      if (extRes.detected) {
        setExtensionBlockReasons(extRes.reasons);
        const now = Date.now();
        if (now - lastExtensionAtRef.current >= 10000) {
          lastExtensionAtRef.current = now;
          logViolation('extension_detected', `Active browser extension detected: ${extRes.reasons.join(', ')}`);
        }
        return;
      } else {
        setExtensionBlockReasons((prev) => (prev ? null : prev));
      }
      if (isSidePanelOpen()) {
        if (!isHeaderOnly) {
          setFocusBlurShield('Browser side panel / AI assistant (e.g. Ask Gemini or DevTools) or split-screen detected! Close all sidebars to continue.');
        }
        const now = Date.now();
        if (now - lastSidePanelAtRef.current >= 8000) {
          lastSidePanelAtRef.current = now;
          logViolation('side_panel', 'Browser side panel / Ask Gemini / split-screen remained open.');
        }
        return;
      }
      if (detectTabSwitchEnabled && typeof document.hasFocus === 'function' && !document.hasFocus()) {
        if (!isHeaderOnly) {
          setFocusBlurShield('Assessment window is not focused. Close external popups/sidebars and click inside the exam.');
        }
        const now = Date.now();
        if (now - lastFocusViolationAtRef.current >= 7000) {
          logViolation('window_blur', 'Focus remained outside the assessment window.');
        }
      }
    }, 1200);

    const onCopy = (e: ClipboardEvent) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('copy', 'Attempted clipboard copy action.');
      }
    };

    const onCut = (e: ClipboardEvent) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('cut', 'Attempted clipboard cut action.');
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('paste', 'Attempted clipboard paste action.');
      }
    };

    const onDragStart = (e: DragEvent) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault();
      }
    };

    const triggerScreenshotBlock = (reason: string) => {
      if (!isHeaderOnly) {
        setScreenshotShield(true);
        setTimeout(() => setScreenshotShield(false), 2600);
      }
      try {
        navigator.clipboard?.writeText?.('Screenshots are disabled during proctored assessments.').catch(() => {});
      } catch {}
      logViolation('print_screen', reason);
    };

    const showBlockedKeyNotice = (msg: string) => {
      setShortcutNotice(msg);
      if (shortcutTimerRef.current) clearTimeout(shortcutTimerRef.current);
      shortcutTimerRef.current = setTimeout(() => setShortcutNotice(null), 2200);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!cfg.blockCopyPaste) return;
      const key = (e.key || '').toLowerCase();

      // Block ForcePaste & clipboard extension hotkeys (Alt+P, Alt+Shift+S, Alt+Shift+T)
      if (e.altKey && (key === 'p' || (e.shiftKey && (key === 's' || key === 't')))) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('paste', 'Blocked ForcePaste extension shortcut.');
        return;
      }

      // Immediately black out screen if Windows / Meta key is pressed (e.g. Win+PrintScreen, Win+Shift+S)
      if (!isHeaderOnly && (e.key === 'Meta' || e.metaKey)) {
        setScreenshotShield(true);
        setTimeout(() => setScreenshotShield(false), 2000);
      }

      // Block PrintScreen & OS/Browser Screenshot & Print shortcuts
      if (
        e.key === 'PrintScreen' ||
        e.code === 'PrintScreen' ||
        (e.metaKey && e.shiftKey && ['s', '3', '4', '5'].includes(key)) ||
        (e.ctrlKey && e.shiftKey && key === 's') ||
        ((e.ctrlKey || e.metaKey) && key === 'p')
      ) {
        e.preventDefault();
        e.stopPropagation();
        triggerScreenshotBlock('Screenshot or Print shortcut blocked during assessment.');
        return;
      }

      // Block DevTools / Inspect shortcuts
      if (
        e.key === 'F12' ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) ||
        ((e.ctrlKey || e.metaKey) && key === 'u')
      ) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('devtools_open', 'Developer tools / page source shortcut blocked.');
        return;
      }

      // Block all Ctrl / Cmd shortcuts during exam
      if (e.ctrlKey || e.metaKey) {
        if (key === 'control' || key === 'meta' || key === 'shift' || key === 'alt') return;
        e.preventDefault();
        e.stopPropagation();
        if (key === 'c') {
          logViolation('copy', 'Blocked Ctrl+C copy attempt.');
        } else if (key === 'v') {
          logViolation('paste', 'Blocked Ctrl+V paste attempt.');
        } else if (key === 'x') {
          logViolation('cut', 'Blocked Ctrl+X cut attempt.');
        } else {
          showBlockedKeyNotice('Ctrl / Cmd keyboard shortcuts & screenshots are disabled during this assessment.');
        }
      }
    };

    const onBeforeInput = (e: Event) => {
      if (!cfg.blockCopyPaste) return;
      const inputEv = e as InputEvent;
      const inputType = inputEv.inputType || '';
      const targetEl = e.target as HTMLElement | null;
      const isFillBlankTarget = Boolean(targetEl?.closest?.('[data-fill-blank="true"]'));
      const isVibePromptTarget = Boolean(targetEl?.closest?.('[data-vibe-prompt="true"]'));
      if (
        (isFillBlankTarget || isVibePromptTarget) &&
        inputEv.isTrusted &&
        (inputType === 'insertLineBreak' || inputType === 'insertParagraph')
      ) {
        return;
      }
      if (!inputEv.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - lastPasteBlockAtRef.current > 2500) {
          lastPasteBlockAtRef.current = now;
          logViolation('paste', 'Blocked synthetic / ForcePaste extension input.');
        }
        return;
      }
      if (
        inputType === 'insertFromPaste' ||
        inputType === 'insertFromDrop' ||
        inputType === 'insertFromPasteAsQuotation' ||
        (inputType === 'insertText' && (inputEv.data?.length || 0) >= 5)
      ) {
        e.preventDefault();
        e.stopPropagation();
        const now = Date.now();
        if (now - lastPasteBlockAtRef.current > 2500) {
          lastPasteBlockAtRef.current = now;
          logViolation('paste', 'Blocked clipboard / ForcePaste insertion.');
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!cfg.blockCopyPaste) return;
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        e.preventDefault();
        e.stopPropagation();
        triggerScreenshotBlock('PrintScreen screenshot attempt blocked.');
      }
    };

    const onBeforePrint = (e: Event) => {
      if (cfg.blockCopyPaste) {
        e.preventDefault();
        triggerScreenshotBlock('Browser printing blocked during assessment.');
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (cfg.blockRightClick || cfg.blockCopyPaste) {
        e.preventDefault();
        e.stopPropagation();
        logViolation('context_menu', 'Right-click context menu prohibited.');
      }
    };

    const initialExt = detectBrowserExtensions();
    if (initialExt.detected) {
      setExtensionBlockReasons(initialExt.reasons);
      const now = Date.now();
      if (now - lastExtensionAtRef.current >= 10000) {
        lastExtensionAtRef.current = now;
        logViolation('extension_detected', `Active browser extension detected: ${initialExt.reasons.join(', ')}`);
      }
    }

    const domObserver = new MutationObserver(() => {
      if (isSubmittingRef.current || expiredRef.current) return;
      const res = detectBrowserExtensions();
      if (res.detected) {
        setExtensionBlockReasons(res.reasons);
        const now = Date.now();
        if (now - lastExtensionAtRef.current >= 10000) {
          lastExtensionAtRef.current = now;
          logViolation('extension_detected', `Extension DOM injection detected: ${res.reasons.join(', ')}`);
        }
      }
    });
    try {
      domObserver.observe(document.documentElement, { childList: true, subtree: false });
      if (document.body) {
        domObserver.observe(document.body, { childList: true, subtree: false });
      }
    } catch {}

    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('resize', onWindowResize);
    window.addEventListener('copy', onCopy as EventListener, true);
    window.addEventListener('cut', onCut as EventListener, true);
    window.addEventListener('paste', onPaste as EventListener, true);
    window.addEventListener('beforeinput', onBeforeInput, true);
    window.addEventListener('dragstart', onDragStart as EventListener, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('contextmenu', onContextMenu as EventListener, true);

    return () => {
      clearInterval(focusPoll);
      try {
        domObserver.disconnect();
      } catch {}
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('resize', onWindowResize);
      window.removeEventListener('copy', onCopy as EventListener, true);
      window.removeEventListener('cut', onCut as EventListener, true);
      window.removeEventListener('paste', onPaste as EventListener, true);
      window.removeEventListener('beforeinput', onBeforeInput, true);
      window.removeEventListener('dragstart', onDragStart as EventListener, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('contextmenu', onContextMenu as EventListener, true);
    };
  }, [attempt, logViolation]);

  // JEE Status Helper
  const getQuestionJeeStatus = (targetQId: string) => {
    const ans = answers[targetQId];
    const isAnswered =
      (ans?.selectedOptions && ans.selectedOptions.length > 0) ||
      (ans?.textAnswer !== undefined && ans.textAnswer.trim().length > 0) ||
      (ans?.code && ans.code.trim().length > 10);
    const isMarked = markedForReview.has(targetQId);

    if (isAnswered && isMarked) return 'answered_and_marked';
    if (isAnswered) return 'answered';
    if (isMarked) return 'marked_for_review';
    if (visitedQuestions.has(targetQId)) return 'not_answered';
    return 'not_visited';
  };

  const currentAnswer = answers[qId];

  // Option selection
  const handleSelectOption = (optId: string) => {
    if (!qId) return;
    if (attempt?.status === 'submitted' || attempt?.status === 'graded') {
      router.replace(`/contest/${contestId}/results`);
      return;
    }
    setAnswers((prev) => {
      const prevAns = prev[qId];
      const prevSelected = prevAns?.selectedOptions || [];
      let newSelected: string[];

      if (activeQuestion?.isMultiSelect) {
        newSelected = prevSelected.includes(optId)
          ? prevSelected.filter((id) => id !== optId)
          : [...prevSelected, optId];
      } else {
        newSelected = prevSelected.includes(optId) ? [] : [optId];
      }

      const next = {
        ...prev,
        [qId]: {
          ...prevAns,
          selectedOptions: newSelected,
        },
      };
      contestApi
        .saveAnswer(contestId, {
          questionId: qId,
          selectedOptions: newSelected,
          isMarkedForReview: markedForReview.has(qId),
        })
        .catch(() => {});
      return next;
    });
  };

  const handleFillBlankChange = (val: string) => {
    if (!qId) return;
    if (attempt?.status === 'submitted' || attempt?.status === 'graded') {
      router.replace(`/contest/${contestId}/results`);
      return;
    }

    const prevKey = prevFillQIdRef.current;
    const prevVal = prevKey === qId ? prevFillValueRef.current : (currentAnswer?.textAnswer ?? '');
    prevFillQIdRef.current = qId;

    const cfg = attempt?.contest?.proctorConfig;
    if (cfg?.enabled && cfg?.blockCopyPaste && val.length - prevVal.length >= 25) {
      const now = Date.now();
      if (now - lastPasteBlockAtRef.current > 2000) {
        lastPasteBlockAtRef.current = now;
        logViolation('paste', 'Blocked bulk text / extension paste into answer input.');
      }
      return;
    }
    prevFillValueRef.current = val;

    setAnswers((prev) => ({
      ...prev,
      [qId]: {
        ...prev[qId],
        textAnswer: val,
      },
    }));
    if (fillSaveTimerRef.current) clearTimeout(fillSaveTimerRef.current);
    fillSaveTimerRef.current = setTimeout(() => {
      contestApi
        .saveAnswer(contestId, {
          questionId: qId,
          textAnswer: val,
          isMarkedForReview: markedForReviewRef.current.has(qId),
        })
        .catch(() => {});
    }, 500);
  };

  const insertNewLineInFillBlank = (targetRef: React.RefObject<HTMLTextAreaElement | null>) => {
    const el = targetRef.current;
    const currentVal = currentAnswer?.textAnswer ?? '';
    if (!el) {
      handleFillBlankChange(`${currentVal}\n`);
      return;
    }
    const start = el.selectionStart ?? currentVal.length;
    const end = el.selectionEnd ?? currentVal.length;
    const nextVal = `${currentVal.slice(0, start)}\n${currentVal.slice(end)}`;
    handleFillBlankChange(nextVal);
    requestAnimationFrame(() => {
      el.focus();
      const caret = start + 1;
      try {
        el.setSelectionRange(caret, caret);
      } catch {}
    });
  };

  // Clear Response
  const handleClearResponse = () => {
    if (!qId) return;
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[qId];
      return next;
    });
    setMarkedForReview((prev) => {
      const next = new Set(prev);
      next.delete(qId);
      return next;
    });
    contestApi
      .saveAnswer(contestId, {
        questionId: qId,
        selectedOptions: [],
        textAnswer: '',
        draftCode: '',
        isMarkedForReview: false,
      })
      .catch(() => {});
  };

  // Reset Starter Code
  const handleResetCode = () => {
    setShowResetConfirm(false);
    if (!qId) return;
    const lang = currentAnswer?.language || 'python';
    const starter = activeQuestion?.codingConfig?.starterCode?.[lang] || DEFAULT_STARTER_CODE[lang] || '';
    setAnswers((prev) => {
      const existing = prev[qId];
      return {
        ...prev,
        [qId]: {
          ...existing,
          code: starter,
          codesByLanguage: {
            ...(existing?.codesByLanguage || {}),
            [lang]: starter,
          },
        },
      };
    });
  };

  // Navigation & Save Helpers
  const handleSaveAndNext = () => {
    const qViva = (activeQuestion as any)?.vivaConfig;
    const alreadyDidViva = Boolean(
      qId &&
        (completedVivaIds[qId] ||
          (attempt as any)?.vivaResponses?.[qId] ||
          (attempt as any)?.attempt?.vivaResponses?.[qId])
    );
    const hasSubmittedThisQ = Boolean(qId && (submissionCounts[qId] || 0) > 0);
    const debugDoneForSave = !checkIsVibeQuestion(activeQuestion) || isVibeCompleted;
    if (qViva?.enabled && hasSubmittedThisQ && debugDoneForSave && !alreadyDidViva && !activeVivaModal) {
      setActiveVivaModal({
        questionId: qId,
        questionTitle: activeQuestion?.title || 'Coding Challenge',
        prompt:
          qViva.prompt ||
          'Explain your approach, logic, time complexity, and edge cases handled.',
        maxDurationSeconds: Number(qViva.maxDurationSeconds) || 90,
        codeWeightPercent: qViva.codeWeightPercent ?? 70,
        vivaWeightPercent: qViva.vivaWeightPercent ?? 30,
      });
      return;
    }
    if (qId && currentAnswer) {
      contestApi
        .saveAnswer(contestId, {
          questionId: qId,
          selectedOptions: currentAnswer.selectedOptions || [],
          textAnswer: currentAnswer.textAnswer ?? '',
          draftCode: currentAnswer.code || '',
          language: currentAnswer.language || 'python',
          isMarkedForReview: markedForReview.has(qId),
        })
        .catch(() => {});
    }
    navigateToNextQuestion();
  };

  const handleToggleReview = () => {
    if (!qId) return;
    setMarkedForReview((prev) => {
      const next = new Set(prev);
      const isCurrentlyMarked = next.has(qId);
      if (isCurrentlyMarked) {
        next.delete(qId);
      } else {
        next.add(qId);
      }
      contestApi
        .saveAnswer(contestId, {
          questionId: qId,
          selectedOptions: currentAnswer?.selectedOptions || [],
          textAnswer: currentAnswer?.textAnswer ?? '',
          draftCode: currentAnswer?.code || '',
          language: currentAnswer?.language || 'python',
          isMarkedForReview: !isCurrentlyMarked,
        })
        .catch(() => {});
      return next;
    });
  };

  const navigateToNextQuestion = () => {
    setRunResult(null);
    setSubmitCodeResult(null);
    setActiveConsoleTab('testcases');
    setSelectedCaseIdx(0);
    if (activeQuestionIdx < currentQuestions.length - 1) {
      setActiveQuestionIdx((prev) => prev + 1);
    } else if (activeSectionIdx < sections.length - 1) {
      setActiveSectionIdx((prevSec) => prevSec + 1);
      setActiveQuestionIdx(0);
    } else {
      setShowSubmitConfirm(true);
    }
  };

  const navigateToPrevQuestion = () => {
    setRunResult(null);
    setSubmitCodeResult(null);
    setActiveConsoleTab('testcases');
    setSelectedCaseIdx(0);
    if (activeQuestionIdx > 0) {
      setActiveQuestionIdx((i) => i - 1);
    } else if (activeSectionIdx > 0) {
      const prevSecIdx = activeSectionIdx - 1;
      setActiveSectionIdx(prevSecIdx);
      const prevSec = sections[prevSecIdx];
      setActiveQuestionIdx((prevSec?.questions?.length || 1) - 1);
    }
  };

  const maxSubmissions = attempt?.maxCodeSubmissions ?? attempt?.contest?.maxCodeSubmissions ?? 5;
  const currentSubmissionsUsed = submissionCounts[qId] || 0;
  const submissionsRemaining = Math.max(0, maxSubmissions - currentSubmissionsUsed);
  const isSubmissionLimitReached = currentSubmissionsUsed >= maxSubmissions;

  // Code Runner: Executes natively on Railway Backend container in ~150ms with resilient browser fallback
  const handleRunCode = async () => {
    if (!qId || !currentAnswer?.code) return;
    if (cooldownRemaining > 0) return;
    setRunningCode(true);
    setRunResult(null);
    setSubmitCodeResult(null);
    setIsConsoleCollapsed(false);
    setActiveConsoleTab('result');
    setSelectedCaseIdx(0);

    const lang = (currentAnswer.language || 'python').toLowerCase();

    // 1. Primary: Server-side execution (Native Docker container on Railway, fast and works on all mobile devices)
    try {
      const res = await contestApi.runCode(contestId, {
        questionId: qId,
        code: currentAnswer.code,
        language: lang,
        customInput: showCustomInput ? customInput : undefined,
      });
      setRunResult(res as RunResult);
      if ((res as any)?.vibeState) {
        setVibeStates((prev) => ({ ...prev, [qId]: (res as any).vibeState }));
      }
      setActiveConsoleTab('result');
      const cooldownSec = (res as any)?.cooldownSeconds ?? attempt?.codeRunCooldownSeconds ?? attempt?.contest?.codeRunCooldownSeconds ?? 5;
      setCooldownRemaining(cooldownSec);
      return;
    } catch (serverErr: any) {
      // If server returned a specific business error like cooling time active, show it directly without running fallback
      const serverErrMsg = serverErr.response?.data?.error?.message || serverErr.response?.data?.message || '';
      if (serverErrMsg.toLowerCase().includes('cooling time') || serverErrMsg.toLowerCase().includes('turned off')) {
        setRunResult({
          error: serverErrMsg,
          overallVerdict: 'COMPILE_ERROR',
        });
        setActiveConsoleTab('result');
        return;
      }

      // 2. Fallback: In-browser execution if client runner is supported
      if (isClientRunnable(lang)) {
        try {
          if (showCustomInput) {
            const clientRes = await runCodeInBrowser({
              code: currentAnswer.code,
              language: lang,
              input: customInput,
            });

            setRunResult({
              isCustomInput: true,
              input: customInput,
              stdout: clientRes.stdout,
              stderr: clientRes.stderr,
              passed: clientRes.verdict === 'PASSED',
              verdict: clientRes.verdict,
              timeMs: clientRes.timeMs,
            });
          } else {
            const sampleCases = activeQuestion?.codingConfig?.sampleTestCases || [];
            if (sampleCases.length === 0) {
              const clientRes = await runCodeInBrowser({
                code: currentAnswer.code,
                language: lang,
                input: '',
              });
              setRunResult({
                isCustomInput: true,
                input: '',
                stdout: clientRes.stdout,
                stderr: clientRes.stderr,
                passed: clientRes.verdict === 'PASSED',
                verdict: clientRes.verdict,
                timeMs: clientRes.timeMs,
              });
            } else {
              const evaluatedCases: RunCaseResult[] = [];
              let passedCount = 0;
              let firstErrorVerdict: string | null = null;

              for (let i = 0; i < sampleCases.length; i++) {
                const tc = sampleCases[i];
                const clientRes = await runCodeInBrowser({
                  code: currentAnswer.code,
                  language: lang,
                  input: tc.input || '',
                });

                const isMatch = (clientRes.stdout || '').trim() === (tc.expectedOutput || '').trim();
                const casePassed = clientRes.verdict === 'PASSED' && isMatch;
                if (casePassed) passedCount++;
                if (clientRes.verdict !== 'PASSED' && !firstErrorVerdict) {
                  firstErrorVerdict = clientRes.verdict;
                }

                evaluatedCases.push({
                  caseNumber: i,
                  input: tc.input || '',
                  expectedOutput: tc.expectedOutput || '',
                  actualOutput: clientRes.stdout,
                  stderr: clientRes.stderr,
                  verdict: clientRes.verdict !== 'PASSED' ? clientRes.verdict : isMatch ? 'PASSED' : 'FAILED',
                  passed: casePassed,
                  timeMs: clientRes.timeMs,
                });
              }

              setRunResult({
                overallVerdict: firstErrorVerdict || (passedCount === sampleCases.length ? 'PASSED' : 'FAILED'),
                passedCases: passedCount,
                totalCases: sampleCases.length,
                cases: evaluatedCases,
              });
            }
          }
          setActiveConsoleTab('result');
          setCooldownRemaining(5);
          return;
        } catch (_clientErr) {
          // If client fallback also failed, fall through to display the server error
        }
      }

      setRunResult({
        error: serverErrMsg || serverErr.message || 'Execution error',
        overallVerdict: 'COMPILE_ERROR',
      });
      setActiveConsoleTab('result');
    } finally {
      setRunningCode(false);
    }
  };

  const activeVibeState = qId ? vibeStates[qId] || null : null;
  const isVibePromptLocked = Boolean(activeVibeState?.promptLocked || activeVibeState?.debugTriggered);
  const isVibeDebugging = activeVibeState?.phase === 'debugging';
  const isVibeCompleted = activeVibeState?.phase === 'completed' || Boolean(activeVibeState?.debugPassed);
  const isVibeReadyForDebug = Boolean(activeVibeState?.preDebugPassed && !activeVibeState?.debugTriggered);
  const vibeMaxPrompts =
    Number(activeVibeState?.maxPrompts) ||
    Number(activeStageMeta?.vibeConfig?.maxPromptsPerQuestion) ||
    8;
  const vibePromptsUsed = Number(activeVibeState?.promptsUsed) || 0;
  const currentVibePrompt = qId ? vibePrompts[qId] ?? activeVibeState?.promptText ?? '' : '';

  const handleVibeGenerate = async () => {
    if (!qId || !checkIsVibeQuestion(activeQuestion) || isVibePromptLocked || isVibeCompleted) return;
    const trimmedPrompt = currentVibePrompt.trim();
    if (trimmedPrompt.length < 3) {
      setVibeError('Enter at least 3 characters describing what the code should do.');
      return;
    }
    setVibeGenerating(true);
    setVibeError(null);
    setRunResult(null);
    setSubmitCodeResult(null);
    const lang = (currentAnswer?.language || 'python').toLowerCase();
    try {
      const res = await contestApi.vibeGenerate(contestId, {
        questionId: qId,
        prompt: trimmedPrompt,
        language: lang,
      });
      setAnswers((prev) => {
        const existing = prev[qId];
        return {
          ...prev,
          [qId]: {
            ...existing,
            language: res.language || lang,
            code: res.code,
            codesByLanguage: {
              ...(existing?.codesByLanguage || {}),
              [res.language || lang]: res.code,
            },
          },
        };
      });
      if (res.vibeState) {
        setVibeStates((prev) => ({ ...prev, [qId]: res.vibeState }));
      }
      if (typeof res.cooldownSeconds === 'number' && res.cooldownSeconds > 0) {
        setVibeCooldown(res.cooldownSeconds);
      }
    } catch (err: any) {
      setVibeError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to generate code from prompt. Try again in a moment.'
      );
    } finally {
      setVibeGenerating(false);
    }
  };

  const handleVibeDebug = async () => {
    if (!qId || !checkIsVibeQuestion(activeQuestion) || !isVibeReadyForDebug) return;
    setVibeDebugging(true);
    setVibeError(null);
    setRunResult(null);
    setSubmitCodeResult(null);
    const lang = (currentAnswer?.language || 'python').toLowerCase();
    try {
      const res = await contestApi.vibeDebug(contestId, {
        questionId: qId,
        language: lang,
        code: currentAnswer?.code,
      });
      setAnswers((prev) => {
        const existing = prev[qId];
        return {
          ...prev,
          [qId]: {
            ...existing,
            language: res.language || lang,
            code: res.buggyCode,
            codesByLanguage: {
              ...(existing?.codesByLanguage || {}),
              [res.language || lang]: res.buggyCode,
            },
          },
        };
      });
      if (res.vibeState) {
        setVibeStates((prev) => ({ ...prev, [qId]: res.vibeState }));
      }
    } catch (err: any) {
      setVibeError(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Could not start Debug challenge. Make sure sample cases pass first.'
      );
    } finally {
      setVibeDebugging(false);
    }
  };

  // Code Submitter
  const handleSubmitCode = async () => {
    if (!qId || !currentAnswer?.code) return;
    if (isSubmissionLimitReached || cooldownRemaining > 0) return;
    setSubmittingCode(true);
    setSubmitCodeResult(null);
    setRunResult(null);
    setIsConsoleCollapsed(false);
    setActiveConsoleTab('result');
    setSelectedCaseIdx(0);
    try {
      const res = await contestApi.submitCode(contestId, {
        questionId: qId,
        code: currentAnswer.code,
        language: currentAnswer.language || 'python',
      });
      setSubmitCodeResult(res as CodeResult);
      if ((res as any)?.vibeState) {
        setVibeStates((prev) => ({ ...prev, [qId]: (res as any).vibeState }));
      }
      setSubmissionCounts((prev) => ({
        ...prev,
        [qId]: (prev[qId] || 0) + 1,
      }));
      setActiveConsoleTab('result');

      // No 10-second popup needed: Submit Code updates the Vibe state directly,
      // unlocking Debug after Phase 1 submit and enabling Self-Evaluation (Viva) after Debug submit.
    } catch (err: any) {
      setSubmitCodeResult({
        verdict: err.response?.data?.error?.message || err.message || 'Submission Error',
        passedCases: 0,
        totalCases: 0,
        score: 0,
      });
      setActiveConsoleTab('result');
    } finally {
      setSubmittingCode(false);
    }
  };

  // Summary stats
  const totalAnswered = useMemo(() => {
    let count = 0;
    sections.forEach((s) => {
      s.questions.forEach((q) => {
        const id = q._id || q.id || '';
        const st = getQuestionJeeStatus(id);
        if (st === 'answered' || st === 'answered_and_marked') count++;
      });
    });
    return count;
  }, [sections, answers, markedForReview]);

  const totalQuestions = useMemo(() => {
    return sections.reduce((acc, s) => acc + (s.questions?.length || 0), 0);
  }, [sections]);

  const overviewStats = useMemo(() => {
    let completed = 0;
    let skipped = 0;
    let marked = 0;
    let notVisited = 0;
    sections.forEach((s) => {
      s.questions.forEach((q) => {
        const id = q._id || q.id || '';
        const st = getQuestionJeeStatus(id);
        if (st === 'answered' || st === 'answered_and_marked') {
          completed++;
          if (st === 'answered_and_marked') marked++;
        } else if (st === 'marked_for_review') {
          marked++;
        } else if (st === 'not_answered') {
          skipped++;
        } else {
          notVisited++;
        }
      });
    });
    return {
      completed,
      skipped,
      marked,
      notVisited,
      notAnsweredTotal: skipped + notVisited + marked,
    };
  }, [sections, answers, markedForReview, visitedQuestions]);

  // Visible 8-item page window for the header quick question switcher
  const headerQuestionWindow = useMemo(() => {
    const total = currentQuestions.length;
    if (total === 0) return [];
    const windowSize = 8;
    const start = Math.floor(activeQuestionIdx / windowSize) * windowSize;
    const end = Math.min(total, start + windowSize);
    return currentQuestions.slice(start, end).map((q, offset) => ({
      q,
      idx: start + offset,
      id: q._id || q.id || String(start + offset),
    }));
  }, [currentQuestions, activeQuestionIdx]);

  if (sebAccessBlocked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-poppins">
        <div className="max-w-md w-full bg-white rounded-[10px] border-2 border-[#3760F8]/30 p-8 text-center shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="w-12 h-12 rounded-lg bg-[#EEF2FF] text-[#3760F8] flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Safe Exam Browser Required</h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            This assessment can only be attended inside <strong>Safe Exam Browser (SEB)</strong>. Download SEB from HACKPRO and launch the locked session to continue.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button size="sm" onClick={() => router.push(`/seb-setup?contestId=${encodeURIComponent(contestId)}`)}>
              Open HACKPRO SEB Setup
            </Button>
            <Button size="sm" variant="outline" onClick={() => router.push(`/contest/${contestId}`)}>
              Back to Assessment
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (isAttemptError && !stateData) {
    const errMsg =
      (attemptError as any)?.response?.data?.error?.message ||
      (attemptError as any)?.response?.data?.message ||
      'Unable to load assessment session. Please return to the assessment page and try again.';
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6 font-poppins">
        <div className="max-w-md w-full bg-white rounded-[10px] border border-slate-200/90 p-8 text-center shadow-[0_3px_12px_-2px_rgba(15,23,42,0.07),0_1px_4px_0_rgba(15,23,42,0.04)] space-y-4">
          <div className="w-12 h-12 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">Assessment Session Unavailable</h2>
          <p className="text-xs text-slate-600 leading-relaxed">{errMsg}</p>
          <Button size="sm" onClick={() => router.push(`/contest/${contestId}`)}>
            Return to Assessment Page
          </Button>
        </div>
      </div>
    );
  }

  if (isLoading || !stateData) {
    return <AttemptSkeleton />;
  }

  return (
    <div
      className={`h-screen h-[100dvh] max-h-[100dvh] min-h-[100dvh] flex flex-col bg-slate-100 font-poppins select-none overflow-hidden text-slate-900 ${
        hasActiveAlert ? 'ring-4 ring-inset ring-rose-500' : ''
      } ${proctorCfg?.enabled && proctorCfg?.blockCopyPaste ? 'proctor-no-print' : ''}`}
    >
      {/* ===================== DYNAMIC PROCTORING WATERMARK ===================== */}
      {proctorCfg?.enabled && currentUser?.name && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-[5] overflow-hidden select-none opacity-[0.045] flex flex-wrap items-center justify-around gap-12 -rotate-12 scale-125"
        >
          {Array.from({ length: 12 }).map((_, idx) => (
            <span key={idx} className="text-xs font-mono font-bold text-slate-900 whitespace-nowrap">
              {currentUser.name} &bull; {currentUser.rollNumber || currentUser.email || contestId.slice(-6)}
            </span>
          ))}
        </div>
      )}

      {/* ===================== ACTIVE BROWSER EXTENSION BLOCKER ===================== */}
      {extensionBlockReasons && extensionBlockReasons.length > 0 && !isAutoSubmitting && !examFinished && (
        <div className="fixed inset-0 z-[74] bg-slate-950/95 backdrop-blur-xl flex items-center justify-center p-6">
          <div className="bg-white border-2 border-rose-500 rounded-[10px] p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-lg flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">Active Browser Extension Detected</h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Chrome/Edge extensions are prohibited during this assessment. Turn OFF all extensions in <strong>chrome://extensions</strong> or <strong>edge://extensions</strong> and reload to continue.
            </p>
            <ul className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-left text-[11px] font-semibold text-rose-800 space-y-1">
              {extensionBlockReasons.map((r, i) => (
                <li key={i}>&bull; {r}</li>
              ))}
            </ul>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const res = detectBrowserExtensions();
                  setExtensionBlockReasons(res.detected ? res.reasons : null);
                }}
              >
                Re-Scan Browser
              </Button>
              <Button size="sm" onClick={() => window.location.reload()}>
                Reload Page
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== FOCUS / SIDE PANEL / EXTENSION SHIELD ===================== */}
      {!proctorCfg?.headerWarningOnly && focusBlurShield && !needsMediaGate && !needsFullscreenGate && !isAutoSubmitting && (
        <div className="fixed inset-0 z-[72] bg-slate-950/90 backdrop-blur-xl flex items-center justify-center p-6">
          <div className="bg-white border-2 border-rose-500 rounded-[10px] p-6 sm:p-8 max-w-md w-full text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 bg-rose-100 text-rose-600 rounded-lg flex items-center justify-center mx-auto">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-extrabold text-slate-900">Assessment Focus Required</h2>
            <p className="text-xs text-slate-600 leading-relaxed">{focusBlurShield}</p>
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-800">
              {proctorCfg?.autoSubmitOnLimit === false
                ? `Warnings: ${Math.max(1, warningCount, violationCount)} (Unlimited)`
                : `Warning #${Math.max(1, warningCount)} • Strikes: ${violationCount} / ${attempt?.contest?.proctorConfig?.maxViolations || 5}`}
            </div>
            <Button
              size="sm"
              onClick={() => {
                if (typeof window !== 'undefined') window.focus();
                setFocusBlurShield(null);
              }}
            >
              Return to Assessment Window
            </Button>
          </div>
        </div>
      )}

      {/* ===================== SCREENSHOT / SHORTCUT SHIELD ===================== */}
      {screenshotShield && (
        <div className="fixed inset-0 z-[75] bg-slate-950/95 backdrop-blur-2xl flex items-center justify-center p-6">
          <div className="bg-slate-900 border-2 border-rose-500 rounded-[10px] p-8 max-w-md w-full text-center space-y-3 shadow-2xl">
            <ShieldAlert className="w-12 h-12 text-rose-500 mx-auto animate-pulse" />
            <h2 className="text-xl font-extrabold text-white">Screenshots &amp; Printing Prohibited</h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Screen capture and Ctrl/Print shortcuts are disabled under assessment security policy. This event has been logged.
            </p>
          </div>
        </div>
      )}

      {shortcutNotice && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[70] px-4 py-2 rounded-xl bg-slate-900 text-amber-300 border border-amber-500/50 text-xs font-bold shadow-lg flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{shortcutNotice}</span>
        </div>
      )}
      {/* ===================== AUTO-SUBMIT OVERLAY ===================== */}
      {isAutoSubmitting && (
        <div className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] p-6 sm:p-8 max-w-sm w-full text-center shadow-2xl space-y-3 border border-slate-200">
            <Spinner size="lg" />
            <h2 className="text-lg font-extrabold text-slate-900">
              {disqualified ? 'Proctoring Limit Reached' : 'Time Expired'}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {disqualified
                ? 'Maximum security violations reached. Automatically saving and submitting your assessment...'
                : 'Automatically saving your responses and submitting your assessment...'}
            </p>
          </div>
        </div>
      )}

      {/* ===================== MANDATORY CAMERA & MICROPHONE GATE OVERLAY ===================== */}
      {needsMediaGate && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] p-6 sm:p-8 max-w-md w-full text-center shadow-2xl space-y-4 border-2 border-rose-500">
            <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-lg flex items-center justify-center mx-auto shadow-sm">
              <Camera className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Camera &amp; Microphone Required</h2>
              <p className="text-xs text-slate-600 leading-relaxed mt-2">
                Image and Audio proctoring are enabled for this assessment. You must turn ON and allow both your <strong>Webcam</strong> and <strong>Microphone</strong> to start or continue the test.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs font-bold">
              <div className={`px-3 py-2 rounded-xl border ${
                proctorStatus.cameraState === 'active'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}>
                Camera: {proctorStatus.cameraState === 'active' ? 'ON' : 'OFF / Denied'}
              </div>
              <div className={`px-3 py-2 rounded-xl border ${
                !requiresMicGate || proctorStatus.micState === 'active'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}>
                Mic: {!requiresMicGate ? 'Optional' : proctorStatus.micState === 'active' ? 'ON' : 'OFF / Muted'}
              </div>
            </div>
            <button
              type="button"
              onClick={retryMedia}
              className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg transition-all active:scale-95 cursor-pointer"
            >
              Enable Camera &amp; Microphone to Continue
            </button>
          </div>
        </div>
      )}

      {/* ===================== STRICT FULLSCREEN GATE OVERLAY ===================== */}
      {needsFullscreenGate && (
        <div className="fixed inset-0 z-50 bg-slate-900/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white rounded-[10px] p-6 sm:p-8 max-w-md w-full text-center shadow-2xl space-y-4 border border-slate-200">
            <div className="w-14 h-14 bg-[#EEF2FF] text-[#3760F8] rounded-lg flex items-center justify-center mx-auto shadow-sm">
              <Maximize2 className="w-8 h-8" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Fullscreen Security Required</h2>
              <p className="text-xs text-slate-600 leading-relaxed mt-2">
                This assessment enforces strict fullscreen proctoring. Exiting fullscreen mode, switching tabs, or minimizing the browser is recorded as a security violation.
              </p>
            </div>
            {(violationCount > 0 || warningCount > 0) && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs font-semibold">
                {proctorCfg?.headerWarningOnly || proctorCfg?.autoSubmitOnLimit === false
                  ? `Violation warnings logged: ${Math.max(1, warningCount, violationCount)} (Unlimited)`
                  : `Violation flags logged: ${violationCount} / ${attempt?.contest?.proctorConfig?.maxViolations || 5}`}
              </div>
            )}
            <button
              onClick={requestStrictFullscreen}
              className="w-full py-3.5 bg-[#3760F8] hover:bg-[#254EDB] text-white font-bold text-xs uppercase tracking-wider rounded-xl shadow-lg transition-all active:scale-95"
            >
              Enter Fullscreen &amp; Continue Test
            </button>
          </div>
        </div>
      )}

      {/* ===================== TOP COMMAND HEADER ===================== */}
      <header className="bg-white border-b border-[#E0E1F5] px-3 sm:px-6 py-2.5 flex items-center justify-between shrink-0 z-30 shadow-[0_1px_3px_rgba(15,23,42,0.03)] gap-2 font-poppins">
        {/* Left: HACKPRO Logo + Contest Title */}
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/logo.png"
            alt="HACKPRO"
            className="h-7 w-auto object-contain shrink-0"
          />
          <span className="hidden sm:inline-block h-4 w-px bg-[#E0E1F5] shrink-0" />
          <div className="min-w-0">
            <h1 className="font-semibold text-[#1A1B24] text-xs sm:text-sm tracking-tight truncate max-w-[130px] xs:max-w-[180px] sm:max-w-[230px]">
              {attempt?.contest?.title || 'Assessment'}
            </h1>
          </div>
        </div>

        {/* Center: Paginated Question Navigation Strip + Overview Trigger */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 font-poppins">
          <button
            type="button"
            onClick={navigateToPrevQuestion}
            disabled={activeSectionIdx === 0 && activeQuestionIdx === 0}
            title="Previous question"
            className="hidden md:flex w-8 h-8 items-center justify-center rounded-[8px] border border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] text-slate-600 shadow-[0_2px_6px_rgba(15,23,42,0.05)] disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="hidden md:flex items-center gap-1">
            {headerQuestionWindow.map(({ id, idx }) => {
              const st = getQuestionJeeStatus(id);
              const isCurrent = idx === activeQuestionIdx;
              let btnStyle = 'bg-[#F7F8FC] text-slate-700 border-[#E0E1F5] shadow-[0_1px_4px_rgba(15,23,42,0.04)] hover:bg-[#EEF2FF] hover:border-[#385DF5]/40';
              if (isCurrent) {
                btnStyle = 'bg-[#1A1B24] text-white border-[#1A1B24] shadow-[0_3px_10px_rgba(26,27,36,0.22)]';
              } else if (st === 'answered' || st === 'answered_and_marked') {
                btnStyle = 'bg-emerald-50 text-emerald-700 border-emerald-200 shadow-[0_1px_4px_rgba(16,185,129,0.1)] hover:bg-emerald-100';
              } else if (st === 'marked_for_review') {
                btnStyle = 'bg-purple-50 text-purple-700 border-purple-200 shadow-[0_1px_4px_rgba(147,51,234,0.1)] hover:bg-purple-100';
              } else if (st === 'not_answered') {
                btnStyle = 'bg-rose-50 text-rose-600 border-rose-200 shadow-[0_1px_4px_rgba(244,63,94,0.1)] hover:bg-rose-100';
              }
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveQuestionIdx(idx);
                    setRunResult(null);
                    setSubmitCodeResult(null);
                    setActiveConsoleTab('testcases');
                    setSelectedCaseIdx(0);
                  }}
                  className={`w-8 h-8 rounded-[8px] border text-xs font-semibold font-poppins tabular-nums flex items-center justify-center transition-all cursor-pointer ${btnStyle}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              if (activeQuestionIdx < currentQuestions.length - 1) {
                setActiveQuestionIdx((i) => i + 1);
                setRunResult(null);
                setSubmitCodeResult(null);
              } else if (activeSectionIdx < sections.length - 1) {
                setActiveSectionIdx((s) => s + 1);
                setActiveQuestionIdx(0);
                setRunResult(null);
                setSubmitCodeResult(null);
              }
            }}
            disabled={activeSectionIdx === sections.length - 1 && activeQuestionIdx >= currentQuestions.length - 1}
            title="Next question"
            className="hidden md:flex w-8 h-8 items-center justify-center rounded-[8px] border border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] text-slate-600 shadow-[0_2px_6px_rgba(15,23,42,0.05)] disabled:opacity-40 disabled:pointer-events-none transition-all cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {/* Overview Popover Trigger [total | GridIcon] */}
          <button
            type="button"
            onClick={() => setShowQuestionDrawer((prev) => !prev)}
            className={`h-8 px-2.5 rounded-[8px] border text-xs font-semibold font-poppins flex items-center gap-1.5 transition-all cursor-pointer ${
              showQuestionDrawer
                ? 'border-[#385DF5] bg-[#EEF2FF] text-[#385DF5] shadow-[0_2px_8px_rgba(56,93,245,0.16)]'
                : 'border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] text-[#1A1B24] shadow-[0_2px_6px_rgba(15,23,42,0.05)]'
            }`}
            title="Questions Overview"
          >
            <span className="font-semibold font-poppins tabular-nums">{totalQuestions}</span>
            <LayoutGrid className="w-3.5 h-3.5 text-slate-600" />
          </button>
        </div>

        {/* Right: Guidelines, Live Proctor Indicator, Time Left, Submit */}
        <div className="flex items-center gap-2 shrink-0">
          {attempt?.contest?.proctorConfig?.enabled && (
            <div className="hidden xl:flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#EEF2FF] text-[#254EDB] border border-[#C7D4FC] text-[11px] font-medium shadow-[0_2px_6px_rgba(56,93,245,0.08)]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  proctorStatus.cameraState === 'active'
                    ? 'bg-emerald-500 animate-pulse'
                    : proctorStatus.cameraState === 'denied'
                      ? 'bg-rose-500'
                      : 'bg-amber-500'
                }`}
              />
              <span>
                {proctorStatus.cameraState === 'active'
                  ? 'Proctor Live'
                  : proctorStatus.cameraState === 'denied'
                    ? 'Cam Denied'
                    : 'Proctored'}
              </span>
              {proctorStatus.micState === 'active' ? (
                <Mic className="w-3 h-3 text-emerald-600 ml-0.5" />
              ) : proctorStatus.micState === 'muted' || proctorStatus.micState === 'denied' ? (
                <MicOff className="w-3 h-3 text-rose-500 ml-0.5" />
              ) : null}
            </div>
          )}

          {/* Guidelines Modal Trigger */}
          <button
            type="button"
            onClick={() => setShowInstructionsModal(true)}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-[8px] border border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] text-[#1A1B24] shadow-[0_2px_6px_rgba(15,23,42,0.05)] transition-all cursor-pointer"
            title="View Assessment Guidelines"
          >
            <Lightbulb className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="hidden sm:inline">Guidelines</span>
          </button>

          {/* Clean Light-Blue Time Left Pill (Poppins) */}
          <div className="flex items-center gap-1.5 shrink-0 font-poppins">
            <span className="hidden lg:inline text-[11px] font-medium text-slate-500">
              {isChained ? `Stage ${currentStageOrder} Time:` : 'Time Left:'}
            </span>
            <div
              className={`flex items-center px-3 py-1 rounded-[8px] font-poppins tabular-nums font-semibold text-xs sm:text-[13px] tracking-wide border transition-all ${
                displayRemaining < 300
                  ? 'bg-rose-50 text-rose-700 border-rose-200 shadow-[0_2px_8px_rgba(244,63,94,0.14)] animate-pulse'
                  : 'bg-[#DCE8FF] text-[#1E3A8A] border-[#C7D4FC] shadow-[0_2px_8px_rgba(56,93,245,0.14)]'
              }`}
            >
              <span>{timerObj.hours}</span>
              <span className="mx-0.5">:</span>
              <span>{timerObj.minutes}</span>
              <span className="mx-0.5">:</span>
              <span className={displayRemaining < 300 ? 'font-bold' : ''}>{timerObj.seconds}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSubmitConfirm(true)}
            className="hidden sm:inline-flex items-center px-3.5 py-1.5 bg-[#385DF5] hover:bg-[#254EDB] text-white font-semibold text-xs rounded-[8px] shadow-[0_3px_10px_rgba(56,93,245,0.25)] transition-all cursor-pointer"
          >
            {isChained && !isFinalChainedStage ? `Submit Stage ${currentStageOrder}` : 'Submit'}
          </button>
        </div>
      </header>

      {/* ===================== SECTION TABS & STAGE STEPPER ===================== */}
      <div className="bg-[#F7F8FC] border-b border-[#E0E1F5] px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-20 overflow-x-auto font-poppins">
        <div className="flex items-center gap-2.5 overflow-x-auto py-0.5 px-0.5">
          {isChained && stageSummaries.length > 0 && (
            <div className="flex items-center gap-1.5 pr-2.5 border-r border-[#E0E1F5] shrink-0">
              {stageSummaries.map((st) => {
                const isActiveStage = Number(st.stageOrder) === currentStageOrder;
                const isPassedStage = st.status === 'passed';
                return (
                  <span
                    key={st.stageOrder}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11px] font-semibold font-poppins whitespace-nowrap border ${
                      isPassedStage
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : isActiveStage
                        ? 'bg-[#1A1B24] text-white border-[#1A1B24]'
                        : 'bg-white text-slate-400 border-[#E0E1F5]'
                    }`}
                  >
                    {isPassedStage ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : !isActiveStage ? (
                      <Lock className="w-3 h-3 text-slate-400 shrink-0" />
                    ) : null}
                    <span>S{st.stageOrder}: {st.title}</span>
                  </span>
                );
              })}
            </div>
          )}
          {sections.map((sec, sIdx) => {
            const isActive = sIdx === activeSectionIdx;
            return (
              <button
                key={sec._id || sec.id || sIdx}
                onClick={() => {
                  setActiveSectionIdx(sIdx);
                  setActiveQuestionIdx(0);
                  setRunResult(null);
                  setSubmitCodeResult(null);
                }}
                className={`flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-[8px] transition-all border whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#385DF5] text-white border-[#385DF5] shadow-[0_4px_12px_rgba(56,93,245,0.28)]'
                    : 'bg-white hover:bg-[#EEF2FF]/60 text-[#1A1B24] border-[#E0E1F5]/90 shadow-[0_2px_8px_rgba(15,23,42,0.06)]'
                }`}
              >
                <span className="max-w-[160px] sm:max-w-none truncate">{sec.title}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-[5px] font-semibold font-poppins tabular-nums ${
                    isActive ? 'bg-white/20 text-white' : 'bg-[#F1F3FA] text-slate-600'
                  }`}
                >
                  {sec.questions?.length || 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Top-Right Orange Self-Explanation (Viva) Button — Appears ONLY after Debug completes (or all tests pass on non-debug Viva) */}
        {(() => {
          const qViva = (activeQuestion as any)?.vivaConfig;
          const allPassed = checkIsVibeQuestion(activeQuestion)
            ? isVibeCompleted
            : Boolean(
                submitCodeResult &&
                  Number(submitCodeResult.totalCases) > 0 &&
                  Number(submitCodeResult.passedCases) >= Number(submitCodeResult.totalCases)
              );
          const alreadyDone = Boolean(
            qId &&
              (completedVivaIds[qId] ||
                (attempt as any)?.vivaResponses?.[qId] ||
                (attempt as any)?.attempt?.vivaResponses?.[qId])
          );
          if (!qViva?.enabled || !allPassed || alreadyDone || !qId) return null;
          return (
            <button
              type="button"
              onClick={() =>
                setActiveVivaModal({
                  questionId: qId,
                  questionTitle: activeQuestion?.title || 'Coding Challenge',
                  prompt:
                    qViva.prompt ||
                    'Explain your approach, logic, time complexity, and edge cases handled.',
                  maxDurationSeconds: Number(qViva.maxDurationSeconds) || 90,
                  codeWeightPercent: qViva.codeWeightPercent ?? 70,
                  vivaWeightPercent: qViva.vivaWeightPercent ?? 30,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-orange-500 hover:bg-orange-600 text-white font-semibold text-xs rounded-[8px] shadow-[0_3px_10px_rgba(249,115,22,0.3)] transition-all cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Mic className="w-3.5 h-3.5 shrink-0" />
              <span>Start Self-Explanation</span>
            </button>
          );
        })()}

        {/* Mobile View Toggle (Only shown for Coding Problems on Mobile) */}
        {activeQuestion?.type === 'coding' && (
          <div className="flex md:hidden items-center bg-white p-0.5 rounded-[8px] border border-[#E0E1F5] shadow-[0_2px_6px_rgba(15,23,42,0.05)] shrink-0">
            <button
              onClick={() => setMobileTab('question')}
              className={`px-2.5 py-1 rounded-[6px] text-xs font-medium transition-all cursor-pointer ${
                mobileTab === 'question' ? 'bg-[#385DF5] text-white shadow-xs' : 'text-slate-600'
              }`}
            >
              Problem
            </button>
            <button
              onClick={() => setMobileTab('answer')}
              className={`px-2.5 py-1 rounded-[6px] text-xs font-medium transition-all cursor-pointer ${
                mobileTab === 'answer' ? 'bg-[#385DF5] text-white shadow-xs' : 'text-slate-600'
              }`}
            >
              Editor
            </button>
          </div>
        )}
      </div>

      {/* ===================== REAL-TIME AUDIO / VISION / SESSION WARNINGS ===================== */}
      {(proctorStatus.audioWarning || proctorStatus.visionWarning || sessionConflictWarning || headerWarningNotice) && (
        <div
          className={`px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0 z-30 shadow-md border-b-2 ${
            proctorStatus.visionWarning || sessionConflictWarning || headerWarningNotice
              ? 'bg-rose-600 text-white border-rose-800'
              : 'bg-amber-500 text-slate-950 border-amber-700'
          }`}
        >
          <div className="flex items-center gap-3 text-xs sm:text-sm font-extrabold tracking-tight">
            {proctorStatus.audioWarning && !proctorStatus.visionWarning && !sessionConflictWarning && !headerWarningNotice ? (
              <Volume2 className="w-5 h-5 shrink-0 animate-bounce" />
            ) : (
              <ShieldAlert className="w-5 h-5 shrink-0 animate-bounce" />
            )}
            <span>
              {sessionConflictWarning ||
                headerWarningNotice ||
                proctorStatus.visionWarning ||
                proctorStatus.audioWarning}
            </span>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-auto">
            <span className="text-[11px] font-poppins tabular-nums font-bold px-2 py-0.5 rounded bg-black/20">
              {proctorCfg?.headerWarningOnly || proctorCfg?.autoSubmitOnLimit === false
                ? `Warnings: ${Math.max(1, warningCount, violationCount)} (Unlimited)`
                : violationCount > 0
                  ? `Strikes: ${violationCount} / ${attempt?.contest?.proctorConfig?.maxViolations || 5}`
                  : `Warning #${Math.max(1, warningCount)} • Strikes: 0 / ${attempt?.contest?.proctorConfig?.maxViolations || 5}`}
            </span>
            <button
              type="button"
              onClick={() => {
                clearAudioWarning();
                clearVisionWarning();
                setSessionConflictWarning(null);
                setHeaderWarningNotice(null);
              }}
              className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* ===================== STRUCTURED SPLIT WORKSPACE ===================== */}
      <div
        ref={splitContainerRef}
        className={`flex-1 min-h-0 flex flex-col ${
          problemPanelSide === 'right' ? 'md:flex-row-reverse' : 'md:flex-row'
        } overflow-hidden`}
      >
        {/* PROBLEM & VIBE STUDIO PANEL */}
        <div
          style={
            activeQuestion?.type === 'coding' && !isEditorMaximized
              ? ({ ['--split-w' as any]: `${splitWidthPct}%` } as React.CSSProperties)
              : undefined
          }
          className={`flex-col bg-white ${
            problemPanelSide === 'right' ? 'border-l' : 'border-r'
          } border-slate-200 min-h-0 overflow-hidden ${
            activeQuestion?.type === 'coding'
              ? isEditorMaximized
                ? 'hidden'
                : 'w-full md:[width:var(--split-w)] flex-1 md:flex-initial shrink-0'
              : 'flex-1 md:w-1/2'
          } ${mobileTab === 'question' ? 'flex' : 'hidden md:flex'}`}
        >
          {/* Question Sub-Header */}
          <div className="bg-white px-5 py-3.5 border-b border-[#E0E1F5] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-semibold text-sm text-[#1A1B24]">
                Question {activeQuestionIdx + 1}.
              </span>
              <button
                type="button"
                onClick={handleToggleReview}
                className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-[5px] border transition-colors cursor-pointer ${
                  markedForReview.has(qId)
                    ? 'bg-purple-50 text-purple-700 border-purple-200'
                    : 'bg-[#F7F8FC] text-slate-600 border-[#E0E1F5] hover:bg-[#EEF2FF] hover:text-[#385DF5]'
                }`}
              >
                <Bookmark className="w-3 h-3 shrink-0" />
                <span>{markedForReview.has(qId) ? 'Marked Re-visit' : 'Re-visit'}</span>
              </button>
              <span className="hidden sm:inline-block text-[11px] font-medium text-[#385DF5] bg-[#EEF2FF] border border-[#C7D4FC] px-2 py-0.5 rounded-[5px]">
                {activeQuestion?.type === 'coding' ? 'Coding' : activeQuestion?.type === 'fill_blank' ? 'Fill in the Blanks' : 'MCQ'}
              </span>
            </div>

            {/* Marks breakdown */}
            <div className="flex items-center gap-2 text-xs font-semibold shrink-0 font-poppins">
              <span className="text-[#1A1B24]">
                Marks : <span className="text-[#385DF5] font-poppins tabular-nums">{Number(activeQuestion?.marks || 1).toFixed(2)}</span>
              </span>
              {activeQuestion?.negativeMarks ? (
                <span className="text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-[4px] border border-rose-200 font-poppins tabular-nums text-[11px]">
                  -{activeQuestion.negativeMarks}
                </span>
              ) : null}
            </div>
          </div>

          {/* Question Details Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4 pb-16 sm:pb-6 bg-white">
            {!activeQuestion ? (
              <div className="py-20 text-center text-xs text-slate-400">No question selected.</div>
            ) : (
              <div className="space-y-4">
                {/* Vibe Coding & Debug Workspace (Above Question Statement for Zero-Scroll Access) */}
                {checkIsVibeQuestion(activeQuestion) && activeQuestion.type === 'coding' && (
                  <div className="rounded-[10px] border border-[#C7D4FC] bg-[#F7F9FF] shadow-[0_4px_14px_rgba(56,93,245,0.08)] font-poppins overflow-hidden">
                    <div className="px-4 py-3 bg-white/95 border-b border-[#E0E1F5] flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[#1A1B24] tracking-wide uppercase">
                          Vibe Coding &amp; Debug
                        </span>
                        {isVibeCompleted ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Completed
                          </span>
                        ) : isVibeDebugging ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                            <Bug className="w-3 h-3" />
                            Debug Mode
                          </span>
                        ) : isVibeReadyForDebug ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3" />
                            Debug Ready
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-semibold bg-[#EEF2FF] text-[#385DF5] border border-[#C7D4FC]">
                            Prompt Mode
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProblemPanelSide((s) => (s === 'left' ? 'right' : 'left'))}
                          title={problemPanelSide === 'left' ? 'Move panel to Right side of screen' : 'Move panel to Left side of screen'}
                          className="hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-[6px] border border-[#E0E1F5] bg-white hover:bg-[#EEF2FF] text-[11px] font-semibold text-slate-700 hover:text-[#385DF5] transition-colors cursor-pointer"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>{problemPanelSide === 'left' ? 'Move Right' : 'Move Left'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setVibePromptOpen((o) => !o)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] text-[11px] font-semibold text-slate-700 transition-colors cursor-pointer"
                        >
                          <span>{vibePromptOpen ? 'Hide' : 'Expand'}</span>
                          {vibePromptOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {vibePromptOpen && (
                      <div className="p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-white px-3 py-1.5 rounded-[7px] border border-[#E0E1F5]">
                          <span className="font-medium tabular-nums">
                            Prompts Used: <strong className="text-[#1A1B24]">{vibePromptsUsed} / {vibeMaxPrompts}</strong>
                          </span>
                          <span className="text-slate-500">
                            {isVibeCompleted
                              ? 'All test cases passed.'
                              : isVibePromptLocked
                              ? 'Prompt locked. Fix logical errors directly in the compiler.'
                              : 'Submit code & pass all tests to unlock Debug.'}
                          </span>
                        </div>

                        {isVibePromptLocked && !isVibeCompleted && (
                          <div className="flex items-start gap-2 p-2.5 rounded-[8px] bg-amber-50 border border-amber-200 text-xs text-amber-900">
                            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              Prompting is permanently locked in Debug mode. Fix the logical bugs manually in the compiler and run your tests.
                            </span>
                          </div>
                        )}

                        {isVibeCompleted && (() => {
                          const qViva = (activeQuestion as any)?.vivaConfig;
                          const vivaDone = Boolean(
                            qId &&
                              (completedVivaIds[qId] ||
                                (attempt as any)?.vivaResponses?.[qId] ||
                                (attempt as any)?.attempt?.vivaResponses?.[qId])
                          );
                          return (
                            <div className="flex items-start gap-2 p-2.5 rounded-[8px] bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                              <span>
                                {qViva?.enabled && !vivaDone
                                  ? 'All public and hidden test cases passed after debugging. Please attend your Self-Evaluation round next to complete this problem.'
                                  : qViva?.enabled && vivaDone
                                  ? 'All test cases passed and Self-Evaluation is completed cleanly. You may proceed to the next question or submit.'
                                  : 'All public and hidden test cases passed after debugging. Proceed when ready.'}
                              </span>
                            </div>
                          );
                        })()}

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label className="block text-[11px] font-semibold text-slate-700">
                              Prompt Input
                            </label>
                            <span className="text-[10px] font-poppins font-medium text-slate-500 tabular-nums">
                              {currentVibePrompt.length}/1000 chars
                            </span>
                          </div>
                          <textarea
                            data-vibe-prompt="true"
                            rows={4}
                            maxLength={1000}
                            disabled={isVibePromptLocked || isVibeCompleted || vibeGenerating || vibeDebugging}
                            value={currentVibePrompt}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (qId) {
                                setVibePrompts((prev) => ({ ...prev, [qId]: val }));
                              }
                              if (vibeError) setVibeError(null);
                            }}
                            placeholder="Write clear instructions (input format, logic, edge cases, output format) to generate fresh code..."
                            className={`w-full px-3.5 py-2.5 rounded-[8px] border text-[13px] font-poppins leading-relaxed focus:outline-none focus:ring-2 transition-all resize-y ${
                              isVibePromptLocked || isVibeCompleted
                                ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                                : 'bg-white text-[#1A1B24] border-[#C7D4FC] focus:border-[#385DF5] focus:ring-[#385DF5]/20'
                            }`}
                          />
                        </div>

                        {vibeError && (
                          <div className="p-2.5 rounded-[8px] bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                            {vibeError}
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
                          <button
                            type="button"
                            onClick={handleVibeGenerate}
                            disabled={
                              isVibePromptLocked ||
                              isVibeCompleted ||
                              vibeGenerating ||
                              vibeDebugging ||
                              vibeCooldown > 0 ||
                              vibePromptsUsed >= vibeMaxPrompts ||
                              !currentVibePrompt.trim()
                            }
                            className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-[8px] text-xs font-semibold transition-all font-poppins tabular-nums ${
                              isVibePromptLocked ||
                              isVibeCompleted ||
                              vibeCooldown > 0 ||
                              vibePromptsUsed >= vibeMaxPrompts ||
                              !currentVibePrompt.trim()
                                ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                                : 'bg-[#385DF5] hover:bg-[#2B4EDB] text-white shadow-xs active:scale-95 cursor-pointer'
                            }`}
                          >
                            {vibeGenerating ? (
                              <>
                                <Spinner size="sm" />
                                <span>Generating...</span>
                              </>
                            ) : vibeCooldown > 0 ? (
                              <span>Wait {vibeCooldown}s</span>
                            ) : isVibePromptLocked ? (
                              <span>Prompt Locked</span>
                            ) : (
                              <span>Vibe Coding</span>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={handleVibeDebug}
                            disabled={!isVibeReadyForDebug || vibeGenerating || vibeDebugging}
                            title={
                              isVibeCompleted
                                ? 'Debug challenge completed'
                                : isVibeDebugging
                                ? 'Debug mode is active in the compiler'
                                : isVibeReadyForDebug
                                ? 'Inject logical bugs and solve manually'
                                : 'Submit your generated code and pass all test cases to unlock Debug'
                            }
                            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[8px] text-xs font-semibold transition-all font-poppins ${
                              isVibeCompleted
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                                : isVibeDebugging
                                ? 'bg-amber-50 text-amber-700 border border-amber-200 cursor-default'
                                : isVibeReadyForDebug
                                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-xs active:scale-95 cursor-pointer'
                                : 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed'
                            }`}
                          >
                            {vibeDebugging ? (
                              <>
                                <Spinner size="sm" />
                                <span>Preparing Debug...</span>
                              </>
                            ) : (
                              <span>Debug</span>
                            )}
                          </button>

                          {isVibeCompleted &&
                            Boolean((activeQuestion as any)?.vivaConfig?.enabled) &&
                            (() => {
                              const qViva = (activeQuestion as any)?.vivaConfig;
                              const vivaDone = Boolean(
                                qId &&
                                  (completedVivaIds[qId] ||
                                    (attempt as any)?.vivaResponses?.[qId] ||
                                    (attempt as any)?.attempt?.vivaResponses?.[qId])
                              );
                              if (vivaDone) {
                                return (
                                  <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold font-poppins">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>Self-Evaluation Completed</span>
                                  </span>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!qId) return;
                                    setActiveVivaModal({
                                      questionId: qId,
                                      questionTitle: activeQuestion?.title || 'Coding Challenge',
                                      prompt:
                                        qViva.prompt ||
                                        'Explain your approach, logic, time complexity, and edge cases handled.',
                                      maxDurationSeconds: Number(qViva.maxDurationSeconds) || 90,
                                      codeWeightPercent: qViva.codeWeightPercent ?? 70,
                                      vivaWeightPercent: qViva.vivaWeightPercent ?? 30,
                                    });
                                  }}
                                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[8px] bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold shadow-xs active:scale-95 transition-all cursor-pointer font-poppins"
                                >
                                  <Mic className="w-3.5 h-3.5 shrink-0" />
                                  <span>Start Self-Evaluation</span>
                                </button>
                              );
                            })()}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeQuestion.title && activeQuestion.title !== activeQuestion.statement && (
                  <h3 className="text-sm sm:text-base font-semibold text-[#1A1B24] tracking-tight">
                    {activeQuestion.title}
                  </h3>
                )}

                <div className="text-sm text-[#1A1B24] leading-relaxed whitespace-pre-wrap">
                  {activeQuestion.statement}
                </div>

                {/* Prompt / Reference Image for Fill in the Blanks & MCQ */}
                {(() => {
                  const promptImg =
                    activeQuestion.type === 'fill_blank'
                      ? activeQuestion.fillBlankConfig?.promptImageUrl || activeQuestion.promptImageUrl
                      : activeQuestion.promptImageUrl;
                  if (!promptImg) return null;
                  const resolved = resolveMediaUrl(promptImg);
                  return (
                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2 shadow-2xs">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                        <span className="flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-[#3760F8]" />
                          {activeQuestion.type === 'fill_blank' ? 'Output Reference Image' : 'Question Reference Image'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setZoomedImageUrl(resolved)}
                          className="inline-flex items-center gap-1 text-[#3760F8] hover:underline cursor-pointer normal-case font-semibold"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>Click to Zoom</span>
                        </button>
                      </div>
                      <div
                        onClick={() => setZoomedImageUrl(resolved)}
                        className="rounded-xl overflow-hidden border border-slate-100 bg-slate-900/5 flex items-center justify-center cursor-zoom-in p-1"
                      >
                        <img
                          src={resolved}
                          alt={activeQuestion.title || 'Question reference'}
                          className="max-h-72 w-auto rounded-lg object-contain"
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Mobile-Friendly Fill in the Blanks Input */}
                {activeQuestion.type === 'fill_blank' && (
                  <div className="md:hidden pt-2 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Your Answer:
                      </span>
                      {currentAnswer?.textAnswer && currentAnswer.textAnswer.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearResponse}
                          className="text-xs text-rose-600 hover:text-rose-700 font-semibold"
                        >
                          Clear Answer
                        </button>
                      )}
                    </div>
                    <textarea
                      ref={fillBlankMobileRef}
                      data-fill-blank="true"
                      rows={4}
                      wrap="soft"
                      spellCheck={false}
                      autoComplete="off"
                      value={currentAnswer?.textAnswer ?? ''}
                      onChange={(e) => handleFillBlankChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                          e.stopPropagation();
                        }
                      }}
                      placeholder={activeQuestion.fillBlankConfig?.placeholder || 'Type your answer (press Enter for next line)...'}
                      style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                      className="select-text w-full px-4 py-3 text-sm font-mono bg-white border-2 border-slate-200 focus:border-[#3760F8] rounded-lg focus:outline-none shadow-2xs resize-y leading-relaxed"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] text-slate-500">
                        Press <strong>Enter</strong> to move to the next line.
                      </p>
                      <button
                        type="button"
                        onClick={() => insertNewLineInFillBlank(fillBlankMobileRef)}
                        className="px-2.5 py-1 rounded-lg bg-[#EEF2FF] text-[#3760F8] border border-indigo-200 text-[11px] font-bold hover:bg-[#E0E7FF] cursor-pointer shrink-0"
                      >
                        + Next Line (&crarr;)
                      </button>
                    </div>
                  </div>
                )}

                {/* Mobile-Friendly MCQ Options: Rendered directly on phones so candidates never need to switch tabs to answer */}
                {activeQuestion.type === 'mcq' && (
                  <div className="md:hidden pt-2 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                        {activeQuestion.isMultiSelect
                          ? 'Multiple Choice — Select all that apply:'
                          : 'Single Choice — Select one option:'}
                      </span>
                      {currentAnswer?.selectedOptions && currentAnswer.selectedOptions.length > 0 && (
                        <button
                          onClick={handleClearResponse}
                          className="text-xs text-rose-600 hover:text-rose-700 font-semibold"
                        >
                          Clear Choice
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {((activeQuestion.mcqOptions && activeQuestion.mcqOptions.length > 0)
                        ? activeQuestion.mcqOptions
                        : ((activeQuestion as any).options || [])
                      ).map((opt: any, oIdx: number) => {
                        const optKey = String(opt.id || opt._id || oIdx);
                        const isSelected = (currentAnswer?.selectedOptions || []).some(
                          (so: any) =>
                            String(so) === optKey ||
                            (opt.id && String(so) === String(opt.id)) ||
                            (opt._id && String(so) === String(opt._id)) ||
                            String(so) === String(oIdx)
                        );
                        const letter = String.fromCharCode(65 + oIdx);

                        return (
                          <div
                            key={optKey}
                            onClick={() => handleSelectOption(optKey)}
                            className={`flex items-center gap-3 p-3.5 rounded-lg border-2 cursor-pointer transition-all active:scale-[0.99] ${
                              isSelected
                                ? 'border-[#3760F8] bg-[#EEF2FF] shadow-xs'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div
                              className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center shrink-0 font-bold text-xs ${
                                isSelected
                                  ? 'border-[#3760F8] bg-[#3760F8] text-white'
                                  : 'border-slate-300 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {letter}
                            </div>
                            <span
                              className={`text-xs sm:text-sm flex-1 ${
                                isSelected ? 'font-bold text-slate-900' : 'font-medium text-slate-700'
                              }`}
                            >
                              {opt.text}
                            </span>
                            {isSelected && (
                              <div className="w-5 h-5 rounded-full bg-[#3760F8] text-white flex items-center justify-center shrink-0">
                                <Check className="w-3 h-3 stroke-[3]" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeQuestion.type === 'coding' && (
                  <div className="space-y-4 pt-2 text-xs font-poppins">
                    {activeQuestion.codingConfig?.inputFormat && (
                      <div className="p-4 bg-[#F7F8FC] rounded-[10px] border border-[#E0E1F5] shadow-[0_2px_8px_rgba(15,23,42,0.04)] space-y-1.5">
                        <span className="font-semibold text-[#1A1B24] uppercase text-[11px] tracking-wider block">Input Format</span>
                        <p className="text-slate-600 font-poppins tabular-nums text-xs leading-relaxed whitespace-pre-wrap">{activeQuestion.codingConfig.inputFormat}</p>
                      </div>
                    )}

                    {activeQuestion.codingConfig?.outputFormat && (
                      <div className="p-4 bg-[#F7F8FC] rounded-[10px] border border-[#E0E1F5] shadow-[0_2px_8px_rgba(15,23,42,0.04)] space-y-1.5">
                        <span className="font-semibold text-[#1A1B24] uppercase text-[11px] tracking-wider block">Output Format</span>
                        <p className="text-slate-600 font-poppins tabular-nums text-xs leading-relaxed whitespace-pre-wrap">{activeQuestion.codingConfig.outputFormat}</p>
                      </div>
                    )}

                    {activeQuestion.codingConfig?.constraints && (
                      <div className="p-4 bg-[#F7F8FC] rounded-[10px] border border-[#E0E1F5] shadow-[0_2px_8px_rgba(15,23,42,0.04)] space-y-1.5">
                        <span className="font-semibold text-[#1A1B24] uppercase text-[11px] tracking-wider block">Constraints</span>
                        <p className="text-slate-600 font-poppins tabular-nums text-xs leading-relaxed whitespace-pre-wrap">{activeQuestion.codingConfig.constraints}</p>
                      </div>
                    )}

                    {/* Clean Theme-Matched Public / Sample Test Cases */}
                    {activeQuestion.codingConfig?.sampleTestCases && activeQuestion.codingConfig.sampleTestCases.length > 0 && (
                      <div className="space-y-3.5 pt-2">
                        <div className="flex items-center gap-2">
                          <Terminal className="w-4 h-4 text-[#385DF5]" />
                          <h4 className="text-xs font-semibold text-[#1A1B24] uppercase tracking-wider font-poppins">
                            Sample Test Cases (Public)
                          </h4>
                        </div>

                        {activeQuestion.codingConfig.sampleTestCases.map((tc, idx) => (
                          <div
                            key={tc.id || idx}
                            className="rounded-[10px] border border-[#E0E1F5] overflow-hidden bg-white shadow-[0_4px_14px_rgba(15,23,42,0.05)]"
                          >
                            <div className="bg-[#F7F8FC] px-4 py-2.5 border-b border-[#E0E1F5] flex items-center justify-between text-xs">
                              <span className="font-semibold text-[#1A1B24] font-poppins tabular-nums">
                                Sample Case {idx + 1}
                              </span>
                              <span className="text-[11px] font-poppins font-medium text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-[6px] border border-emerald-200/80 shadow-[0_1px_3px_rgba(16,185,129,0.08)]">
                                Public Testcase
                              </span>
                            </div>

                            <div className="p-4 space-y-3 font-poppins">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                  <span className="font-poppins font-semibold text-[11px] text-slate-500 uppercase tracking-wider block mb-1.5">
                                    Sample Input {idx + 1}
                                  </span>
                                  <pre className="p-3.5 bg-[#F7F8FC] text-[#1A1B24] border border-[#E0E1F5] rounded-[8px] overflow-x-auto whitespace-pre-wrap text-[13px] font-poppins tabular-nums leading-relaxed min-h-[76px] shadow-[inset_0_1px_2px_rgba(15,23,42,0.03)]">
                                    {tc.input}
                                  </pre>
                                </div>

                                <div>
                                  <span className="font-poppins font-semibold text-[11px] text-[#385DF5] uppercase tracking-wider block mb-1.5">
                                    Sample Output {idx + 1}
                                  </span>
                                  <pre className="p-3.5 bg-[#EEF2FF]/75 text-[#1E3A8A] border border-[#C7D4FC] rounded-[8px] overflow-x-auto whitespace-pre-wrap text-[13px] font-poppins font-semibold tabular-nums leading-relaxed min-h-[76px] shadow-[inset_0_1px_2px_rgba(56,93,245,0.05)]">
                                    {tc.expectedOutput || (tc as any).output}
                                  </pre>
                                </div>
                              </div>

                              {tc.explanation && (
                                <div className="font-poppins text-xs text-slate-700 bg-[#F7F8FC] p-3.5 rounded-[8px] border border-[#E0E1F5] leading-relaxed">
                                  <span className="font-semibold text-[#1A1B24]">Explanation: </span>
                                  {tc.explanation}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Fallback Examples block if no sampleTestCases */}
                    {(!activeQuestion.codingConfig?.sampleTestCases || activeQuestion.codingConfig.sampleTestCases.length === 0) && activeQuestion.codingConfig?.examples && (
                      <div className="p-4 bg-[#F7F8FC] rounded-[10px] border border-[#E0E1F5] shadow-[0_2px_8px_rgba(15,23,42,0.04)] space-y-2">
                        <span className="font-semibold text-[#1A1B24] uppercase text-[11px] tracking-wider block">Sample Examples</span>
                        <pre className="text-[#1A1B24] font-poppins tabular-nums text-[13px] whitespace-pre-wrap bg-white p-3.5 rounded-[8px] border border-[#E0E1F5] leading-relaxed">
                          {activeQuestion.codingConfig.examples}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Resizable Divider Handle */}
        {activeQuestion?.type === 'coding' && !isEditorMaximized && (
          <div
            onPointerDown={(e) => {
              e.preventDefault();
              isDraggingSplitRef.current = true;
              document.body.style.cursor = 'col-resize';
              document.body.style.userSelect = 'none';
            }}
            onDoubleClick={() => setSplitWidthPct(36)}
            title="Drag left or right to resize panels (double-click to reset)"
            className="hidden md:flex w-1.5 bg-[#E0E1F5] hover:bg-[#385DF5]/40 transition-colors cursor-col-resize items-center justify-center shrink-0 select-none"
          >
            <GripVertical className="w-3 h-3 text-slate-400 pointer-events-none" />
          </div>
        )}

        {/* RIGHT / EDITOR PANEL */}
        <div
          className={`flex-col min-h-0 overflow-hidden ${
            activeQuestion?.type === 'coding'
              ? 'w-full flex-1 bg-[#0D1117]'
              : 'flex-1 md:w-1/2 bg-white'
          } ${mobileTab === 'answer' ? 'flex' : 'hidden md:flex'}`}
        >
          {activeQuestion?.type === 'mcq' ? (
            /* ================== MCQ OPTION SELECTOR ================== */
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
              <div className="bg-white px-5 py-3.5 border-b border-[#E0E1F5] flex items-center justify-between shrink-0">
                <span className="text-sm font-semibold text-[#1A1B24]">
                  Answer{' '}
                  <span className="text-xs font-normal text-slate-500 ml-1">
                    ({activeQuestion.isMultiSelect ? 'Select all that apply' : 'Select one option'})
                  </span>
                </span>
                {currentAnswer?.selectedOptions && currentAnswer.selectedOptions.length > 0 && (
                  <button
                    onClick={handleClearResponse}
                    className="text-xs text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
                  >
                    Clear Choice
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3">
                {((activeQuestion.mcqOptions && activeQuestion.mcqOptions.length > 0)
                  ? activeQuestion.mcqOptions
                  : ((activeQuestion as any).options || [])
                ).map((opt: any, oIdx: number) => {
                  const optKey = String(opt.id || opt._id || oIdx);
                  const isSelected = (currentAnswer?.selectedOptions || []).some(
                    (so: any) =>
                      String(so) === optKey ||
                      (opt.id && String(so) === String(opt.id)) ||
                      (opt._id && String(so) === String(opt._id)) ||
                      String(so) === String(oIdx)
                  );

                  return (
                    <div
                      key={optKey}
                      onClick={() => handleSelectOption(optKey)}
                      className={`flex items-center gap-3.5 px-4 py-3.5 rounded-[8px] border cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[#385DF5] bg-[#EEF2FF]/75 shadow-[0_2px_8px_rgba(56,93,245,0.08)]'
                          : 'border-[#E0E1F5] bg-white hover:border-[#385DF5]/40 hover:bg-[#F7F8FC]'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 flex items-center justify-center shrink-0 border transition-colors ${
                          activeQuestion.isMultiSelect ? 'rounded-[4px]' : 'rounded-full'
                        } ${
                          isSelected
                            ? 'border-[#385DF5] bg-[#385DF5] text-white'
                            : 'border-slate-400 bg-white'
                        }`}
                      >
                        {isSelected && (
                          activeQuestion.isMultiSelect
                            ? <Check className="w-3 h-3 stroke-[3]" />
                            : <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        )}
                      </div>
                      <span
                        className={`text-sm flex-1 leading-snug ${
                          isSelected ? 'font-medium text-[#1A1B24]' : 'font-normal text-[#1A1B24]'
                        }`}
                      >
                        {opt.text}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : activeQuestion?.type === 'fill_blank' ? (
            /* ================== FILL IN THE BLANKS ANSWER PANEL ================== */
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-white">
              <div className="bg-white px-5 py-3.5 border-b border-[#E0E1F5] flex items-center justify-between shrink-0">
                <span className="text-sm font-semibold text-[#1A1B24]">
                  Answer <span className="text-xs font-normal text-slate-500 ml-1">(Fill in the Blanks)</span>
                </span>
                {currentAnswer?.textAnswer && currentAnswer.textAnswer.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearResponse}
                    className="text-xs text-rose-600 hover:text-rose-700 font-medium cursor-pointer"
                  >
                    Clear Answer
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-6 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="p-4 rounded-[8px] bg-[#EEF2FF]/70 border border-[#C7D4FC] text-xs text-[#1E3A8A] leading-relaxed">
                    Inspect the question prompt and reference image on the left panel carefully, then enter your expected answer below. Your response is saved automatically.
                  </div>
                </div>

                <div className="bg-[#F7F8FC] border border-[#E0E1F5] rounded-[8px] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#1A1B24] block">
                      Your Answer *
                    </label>
                    <button
                      type="button"
                      onClick={() => insertNewLineInFillBlank(fillBlankDesktopRef)}
                      className="px-2.5 py-1 rounded-[6px] bg-[#EEF2FF] text-[#385DF5] border border-[#C7D4FC] text-[11px] font-semibold hover:bg-[#DCE8FF] cursor-pointer"
                    >
                      + Next Line (&crarr; Enter)
                    </button>
                  </div>
                  <textarea
                    ref={fillBlankDesktopRef}
                    data-fill-blank="true"
                    rows={6}
                    wrap="soft"
                    spellCheck={false}
                    autoComplete="off"
                    value={currentAnswer?.textAnswer ?? ''}
                    onChange={(e) => handleFillBlankChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
                        e.stopPropagation();
                      }
                    }}
                    placeholder={activeQuestion.fillBlankConfig?.placeholder || 'Type your answer here (press Enter for next line)...'}
                    style={{ userSelect: 'text', WebkitUserSelect: 'text' }}
                    className="select-text w-full px-4 py-3 text-sm font-mono bg-white border border-[#E0E1F5] focus:border-[#385DF5] rounded-[8px] focus:outline-none shadow-2xs transition-colors resize-y leading-relaxed"
                  />
                  <p className="text-[11px] text-slate-500">
                    Tip: Enter the exact output text/value without extra commentary. Press <strong>Enter</strong> (or click <strong>+ Next Line</strong>) anytime to jump straight to line 2 without filling line 1.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            /* ================== CODING IDE & TEST RUNNER ================== */
            <div className="w-full h-full flex-1 flex flex-col min-h-0 overflow-hidden bg-[#0D1117]">
              {/* Language Toolbar & Workspace Controls */}
              <div className="bg-[#161B22] px-4 py-2 border-b border-slate-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2">
                    <Code2 className="w-4 h-4 text-[#3760F8]" />
                    <span className="text-xs font-bold text-slate-200">Interactive Editor</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono hidden sm:inline-block border-l border-slate-700/80 pl-2.5">
                    {((currentAnswer?.code !== undefined
                      ? currentAnswer.code
                      : activeQuestion?.codingConfig?.starterCode?.[currentAnswer?.language || 'python'] ||
                        DEFAULT_STARTER_CODE[currentAnswer?.language || 'python'] ||
                        '').split('\n')).length} lines
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  {/* Maximize / Split View Toggle */}
                  <button
                    type="button"
                    onClick={() => setIsEditorMaximized((prev) => !prev)}
                    title={isEditorMaximized ? 'Split view (Show problem description)' : 'Maximize editor (Full screen coding)'}
                    className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 text-slate-300 hover:text-white text-xs rounded-lg hover:bg-slate-800 border border-slate-700/80 transition-colors cursor-pointer"
                  >
                    {isEditorMaximized ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5 text-blue-400" />
                        <span className="text-[11px] font-medium">Split View</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5 text-slate-400" />
                        <span className="text-[11px] font-medium">Maximize</span>
                      </>
                    )}
                  </button>
                  {/* Font Size Adjuster */}
                  <div className="hidden sm:flex items-center bg-slate-800/80 rounded-lg p-0.5 border border-slate-700/80 text-[11px] font-mono text-slate-400">
                    <button
                      type="button"
                      onClick={() => setEditorFontSize('sm')}
                      title="Font Size: Small (12px)"
                      className={`px-2 py-0.5 rounded cursor-pointer ${editorFontSize === 'sm' ? 'bg-[#3760F8] text-white font-bold' : 'hover:text-white'}`}
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorFontSize('base')}
                      title="Font Size: Normal (14px)"
                      className={`px-2 py-0.5 rounded cursor-pointer ${editorFontSize === 'base' ? 'bg-[#3760F8] text-white font-bold' : 'hover:text-white'}`}
                    >
                      A
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorFontSize('lg')}
                      title="Font Size: Large (16px)"
                      className={`px-2 py-0.5 rounded cursor-pointer ${editorFontSize === 'lg' ? 'bg-[#3760F8] text-white font-bold' : 'hover:text-white'}`}
                    >
                      A+
                    </button>
                  </div>

                  {/* Word Wrap Toggle */}
                  <button
                    type="button"
                    onClick={() => setIsWordWrap((prev) => !prev)}
                    title={isWordWrap ? 'Word Wrap is ON (Code fits inside screen)' : 'Word Wrap is OFF (Horizontal scroll)'}
                    className={`flex items-center gap-1 px-2 py-1 text-xs rounded-lg border transition-colors cursor-pointer ${
                      isWordWrap
                        ? 'bg-[#3760F8]/20 text-blue-300 border-blue-500/40 font-semibold'
                        : 'text-slate-400 hover:text-white border-transparent hover:border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <WrapText className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{isWordWrap ? 'Wrap On' : 'Wrap Off'}</span>
                  </button>

                  {checkIsVibeQuestion(activeQuestion) && (
                    <span
                      className={`hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-poppins font-semibold ${
                        isVibeCompleted
                          ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                          : isVibeDebugging
                          ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                          : 'bg-violet-950/60 text-violet-300 border-violet-500/40'
                      }`}
                    >
                      {isVibeCompleted ? (
                        <>
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Debug Solved</span>
                        </>
                      ) : isVibeDebugging ? (
                        <>
                          <Bug className="w-3 h-3" />
                          <span>Manual Debug Edit</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3 h-3" />
                          <span>AI Read-Only</span>
                        </>
                      )}
                    </span>
                  )}

                  {/* Reset Starter Code */}
                  {!checkIsVibeQuestion(activeQuestion) && (
                    <button
                      type="button"
                      onClick={() => setShowResetConfirm(true)}
                      title="Reset to starter template"
                      className="flex items-center gap-1 px-2 py-1 text-slate-400 hover:text-white text-xs rounded-lg hover:bg-slate-800 border border-transparent hover:border-slate-700 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Reset</span>
                    </button>
                  )}

                  {/* Language Selector */}
                  <div className="relative inline-flex items-center">
                    <button
                      type="button"
                      onClick={() => setIsLangOpen((prev) => !prev)}
                      className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700/80 border border-slate-700 text-white text-xs font-semibold rounded-lg pl-3 pr-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#3760F8]/40 shadow-xs transition-colors cursor-pointer"
                    >
                      <span>
                        {SUPPORTED_LANGUAGES.find((l) => l.key === (currentAnswer?.language || 'python'))?.name || 'Python'}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isLangOpen ? 'rotate-180 text-[#3760F8]' : ''}`} />
                    </button>

                    {isLangOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-40 bg-slate-800 rounded-xl border border-slate-700 shadow-xl overflow-hidden py-1 z-50">
                        {SUPPORTED_LANGUAGES.map((l) => {
                          const isSel = (currentAnswer?.language || 'python') === l.key;
                          return (
                            <button
                              key={l.key}
                              type="button"
                              onClick={() => {
                                const currentLang = currentAnswer?.language || 'python';
                                const newLang = l.key;
                                if (currentLang === newLang) {
                                  setIsLangOpen(false);
                                  return;
                                }

                                const currentCode = currentAnswer?.code;
                                const existingCodes: Record<string, string> = {
                                  ...(currentAnswer?.codesByLanguage || {}),
                                  ...(currentCode ? { [currentLang]: currentCode } : {}),
                                };

                                // Load cached code for newLang or load clean starter code for newLang
                                const codeForNewLang =
                                  existingCodes[newLang] !== undefined
                                    ? existingCodes[newLang]
                                    : activeQuestion?.codingConfig?.starterCode?.[newLang] ||
                                      DEFAULT_STARTER_CODE[newLang] ||
                                      '';

                                setAnswers((prev) => {
                                  const existing = prev[qId];
                                  return {
                                    ...prev,
                                    [qId]: {
                                      ...existing,
                                      language: newLang,
                                      code: codeForNewLang,
                                      codesByLanguage: {
                                        ...existingCodes,
                                        [newLang]: codeForNewLang,
                                      },
                                    },
                                  };
                                });
                                setIsLangOpen(false);
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs font-semibold flex items-center justify-between cursor-pointer ${
                                isSel ? 'bg-[#3760F8] text-white' : 'text-slate-300 hover:bg-slate-700 hover:text-white'
                              }`}
                            >
                              <span>{l.name}</span>
                              {isSel && <Check className="w-3.5 h-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Code Editor with Syntax Highlighting, Intelligent Indentation, and Line Numbers */}
              <CodeEditor
                key={`${qId}-${currentAnswer?.language || 'python'}`}
                value={
                  currentAnswer?.code !== undefined
                    ? currentAnswer.code
                    : activeQuestion?.codingConfig?.starterCode?.[currentAnswer?.language || 'python'] ||
                      DEFAULT_STARTER_CODE[currentAnswer?.language || 'python'] ||
                      '// Write your solution here\n'
                }
                onChange={(code) => {
                  const currentLang = currentAnswer?.language || 'python';
                  const editorKey = `${qId}:${currentLang}`;
                  lastCodeKeyRef.current = editorKey;
                  prevCodeValueRef.current = code;

                  setAnswers((prev) => {
                    const existing = prev[qId];
                    const lang = existing?.language || currentLang;
                    return {
                      ...prev,
                      [qId]: {
                        ...existing,
                        language: lang,
                        code,
                        codesByLanguage: {
                          ...(existing?.codesByLanguage || {}),
                          [lang]: code,
                        },
                      },
                    };
                  });
                }}
                language={currentAnswer?.language || 'python'}
                fontSize={editorFontSize}
                isWordWrap={isWordWrap}
                readOnly={Boolean(checkIsVibeQuestion(activeQuestion) && !isVibePromptLocked)}
                blockExternalPaste={Boolean(proctorCfg?.enabled && proctorCfg?.blockCopyPaste)}
                onBlockedPaste={(reason) => {
                  const now = Date.now();
                  if (now - lastPasteBlockAtRef.current > 2000) {
                    lastPasteBlockAtRef.current = now;
                    logViolation('paste', reason);
                  } else {
                    setShortcutNotice(reason);
                    if (shortcutTimerRef.current) clearTimeout(shortcutTimerRef.current);
                    shortcutTimerRef.current = setTimeout(() => setShortcutNotice(null), 2200);
                  }
                }}
                placeholder="# Write your program code here..."
              />

              {/* Action Controls Bar */}
              <div className="px-3 sm:px-4 py-2 bg-[#131922] border-t border-slate-800 flex items-center justify-end gap-2 shrink-0">
                {/* Right: Run Code & Submit Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsConsoleCollapsed(false);
                      handleRunCode();
                    }}
                    disabled={runningCode || submittingCode || cooldownRemaining > 0}
                    className={`inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 font-bold text-xs rounded-xl border transition-all cursor-pointer ${
                      cooldownRemaining > 0
                        ? 'bg-slate-800/60 text-slate-400 border-slate-700/60 cursor-not-allowed'
                        : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-700 shadow-xs active:scale-95 disabled:opacity-50'
                    }`}
                    title={cooldownRemaining > 0 ? `Code run cooling active. Please wait ${cooldownRemaining}s` : 'Compile and run against sample test cases'}
                  >
                    {runningCode ? (
                      <Spinner size="sm" />
                    ) : (
                      <Play className={`w-3.5 h-3.5 ${cooldownRemaining > 0 ? 'text-slate-500' : 'text-emerald-400 fill-emerald-400'}`} />
                    )}
                    <span>
                      {runningCode
                        ? 'Running...'
                        : cooldownRemaining > 0
                        ? `Run (${cooldownRemaining}s)`
                        : 'Run Code'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsConsoleCollapsed(false);
                      handleSubmitCode();
                    }}
                    disabled={runningCode || submittingCode || isSubmissionLimitReached || cooldownRemaining > 0}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-5 py-1.5 sm:py-2 font-bold text-xs rounded-xl shadow-xs transition-all ${
                      isSubmissionLimitReached || cooldownRemaining > 0
                        ? 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-75'
                        : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white active:scale-95 disabled:opacity-50 cursor-pointer'
                    }`}
                    title={
                      isSubmissionLimitReached
                        ? `Maximum submission quota reached (${maxSubmissions}/${maxSubmissions})`
                        : cooldownRemaining > 0
                        ? `Code cooldown active. Please wait ${cooldownRemaining}s`
                        : `Submit code for evaluation (${submissionsRemaining} submission(s) remaining)`
                    }
                  >
                    {submittingCode ? (
                      <Spinner size="sm" />
                    ) : (
                      <SendHorizontal className={`w-3.5 h-3.5 ${isSubmissionLimitReached || cooldownRemaining > 0 ? 'text-slate-500' : 'text-white'}`} />
                    )}
                    <span>
                      {submittingCode ? (
                        'Submitting...'
                      ) : isSubmissionLimitReached ? (
                        `Submitted (${maxSubmissions}/${maxSubmissions})`
                      ) : cooldownRemaining > 0 ? (
                        `Submit (${cooldownRemaining}s)`
                      ) : (
                        <>
                          <span className="inline sm:hidden">Submit ({submissionsRemaining})</span>
                          <span className="hidden sm:inline">Submit Code ({submissionsRemaining}/{maxSubmissions} left)</span>
                        </>
                      )}
                    </span>
                  </button>
                </div>
              </div>

              {/* ===================== HACKERRANK CONSOLE DRAWER ===================== */}
              <div className={`flex flex-col bg-[#090D16] border-t border-slate-800 text-xs transition-all duration-300 ease-in-out overflow-hidden ${
                isConsoleCollapsed
                  ? 'h-11 cursor-pointer'
                  : isConsoleExpanded
                  ? 'h-[440px] sm:h-[480px]'
                  : 'h-64 sm:h-72'
              }`}>
                {/* Drag Handle & Console Navigation Header Bar */}
                <div
                  onClick={() => {
                    if (isConsoleCollapsed) {
                      setIsConsoleCollapsed(false);
                    }
                  }}
                  onTouchStart={(e) => {
                    drawerTouchStartY.current = e.touches[0].clientY;
                  }}
                  onTouchMove={(e) => {
                    if (drawerTouchStartY.current === null) return;
                    const deltaY = e.touches[0].clientY - drawerTouchStartY.current;
                    // If user drags/swipes down by > 35px while drawer is open, push it down
                    if (deltaY > 35 && !isConsoleCollapsed) {
                      setIsConsoleCollapsed(true);
                      drawerTouchStartY.current = null;
                    }
                  }}
                  onTouchEnd={() => {
                    drawerTouchStartY.current = null;
                  }}
                  className={`bg-[#121721] px-3 sm:px-4 h-11 border-b border-slate-800 flex items-center justify-between shrink-0 select-none relative ${
                    isConsoleCollapsed ? 'cursor-pointer hover:bg-[#181f2c]' : ''
                  }`}
                  title={isConsoleCollapsed ? 'Tap to slide up test cases' : 'Swipe down to slide down test cases'}
                >
                  {/* Subtle Top Center Drag Handle Pill */}
                  <div className="absolute top-1 left-1/2 -translate-x-1/2 w-9 h-1 bg-slate-600/60 rounded-full pointer-events-none" />

                  {/* Left: Console Tabs */}
                  <div className="flex items-center gap-1 sm:gap-2 pt-0.5 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveConsoleTab('testcases');
                        setIsConsoleCollapsed(false);
                      }}
                      className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                        activeConsoleTab === 'testcases' && !isConsoleCollapsed
                          ? 'bg-slate-800 text-white shadow-2xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Terminal className="w-3.5 h-3.5 text-[#3760F8] shrink-0" />
                      <span>Test Cases</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveConsoleTab('result');
                        setIsConsoleCollapsed(false);
                      }}
                      className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1 rounded-lg font-bold text-[11px] sm:text-xs whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                        activeConsoleTab === 'result' && !isConsoleCollapsed
                          ? 'bg-slate-800 text-white shadow-2xs'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      <span>Code Result</span>
                      {(runResult || submitCodeResult) && (
                        <span className={`w-2 h-2 rounded-full shrink-0 ${
                          (runResult?.overallVerdict === 'PASSED' || submitCodeResult?.verdict === 'PASSED')
                            ? 'bg-emerald-400'
                            : 'bg-rose-400'
                        }`} />
                      )}
                    </button>
                  </div>

                  {/* Right: Drawer Size & Slide Down / Up Controls */}
                  <div className="flex items-center gap-1 sm:gap-2 pt-0.5 shrink-0">
                    {!isConsoleCollapsed && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsConsoleExpanded((prev) => !prev);
                        }}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                        title={isConsoleExpanded ? 'Switch to compact console height' : 'Expand console height'}
                      >
                        {isConsoleExpanded ? (
                          <Minimize2 className="w-3.5 h-3.5 text-slate-400" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5 text-slate-400" />
                        )}
                      </button>
                    )}

                    {/* Simple Up / Down Arrow Toggle */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsConsoleCollapsed((prev) => !prev);
                      }}
                      className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                        isConsoleCollapsed
                          ? 'text-blue-400 hover:text-white hover:bg-blue-900/50'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                      aria-label={isConsoleCollapsed ? 'Expand test cases' : 'Collapse test cases'}
                      title={isConsoleCollapsed ? 'Expand test cases' : 'Collapse test cases'}
                    >
                      {isConsoleCollapsed ? (
                        <ChevronUp className="w-4 h-4 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Console Tab Content Body */}
                <div className="flex-1 overflow-y-auto dark-scrollbar">
                  {/* TAB 1: TEST CASES & CUSTOM INPUT */}
                  {activeConsoleTab === 'testcases' && (
                    <div className="p-4 space-y-3.5 font-poppins">
                      {/* Case Selection & Custom Input Switcher Bar */}
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {((activeQuestion?.codingConfig?.sampleTestCases && activeQuestion.codingConfig.sampleTestCases.length > 0)
                          ? activeQuestion.codingConfig.sampleTestCases
                          : [{ input: '', expectedOutput: '' }]
                        ).map((tc, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setShowCustomInput(false);
                              setSelectedCaseIdx(idx);
                            }}
                            className={`px-3.5 py-1.5 rounded-[8px] text-xs font-semibold font-poppins tabular-nums transition-all cursor-pointer ${
                              !showCustomInput && selectedCaseIdx === idx
                                ? 'bg-[#385DF5] text-white shadow-[0_3px_10px_rgba(56,93,245,0.3)]'
                                : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 border border-slate-700/60'
                            }`}
                          >
                            Case {idx + 1}
                          </button>
                        ))}

                        <button
                          type="button"
                          onClick={() => setShowCustomInput(true)}
                          className={`px-3.5 py-1.5 rounded-[8px] text-xs font-semibold font-poppins transition-all cursor-pointer flex items-center gap-1 ${
                            showCustomInput
                              ? 'bg-[#385DF5] text-white shadow-[0_3px_10px_rgba(56,93,245,0.3)]'
                              : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700 border border-slate-700/60'
                          }`}
                        >
                          <span>Custom Input</span>
                        </button>
                      </div>

                      {showCustomInput ? (
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-poppins font-semibold text-slate-400 uppercase tracking-wider block">
                            Custom Stdin:
                          </label>
                          <textarea
                            rows={5}
                            value={customInput}
                            onChange={(e) => setCustomInput(e.target.value)}
                            className="w-full font-poppins tabular-nums text-xs p-3.5 rounded-[10px] bg-[#161B22] border border-slate-700/80 text-slate-100 focus:outline-none focus:border-[#385DF5] resize-none"
                            placeholder="Type custom standard input to test with..."
                          />
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {/* Selected Case Preview */}
                          {activeQuestion?.codingConfig?.sampleTestCases && activeQuestion.codingConfig.sampleTestCases[selectedCaseIdx] && (
                            <div className="p-3.5 bg-[#161B22] rounded-[10px] border border-slate-700/80">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                <div>
                                  <span className="font-poppins font-semibold text-[11px] text-slate-400 uppercase tracking-wider block mb-1.5">
                                    Input:
                                  </span>
                                  <pre className="p-3 bg-[#0D1117] text-slate-200 rounded-[8px] text-[13px] whitespace-pre-wrap border border-slate-700/70 font-poppins tabular-nums h-24 overflow-y-auto leading-relaxed">
                                    {activeQuestion.codingConfig.sampleTestCases[selectedCaseIdx].input}
                                  </pre>
                                </div>
                                <div>
                                  <span className="font-poppins font-semibold text-[11px] text-slate-400 uppercase tracking-wider block mb-1.5">
                                    Expected Output:
                                  </span>
                                  <pre className="p-3 bg-[#0D1117] text-emerald-400 rounded-[8px] text-[13px] whitespace-pre-wrap border border-slate-700/70 font-poppins font-semibold tabular-nums h-24 overflow-y-auto leading-relaxed">
                                    {activeQuestion.codingConfig.sampleTestCases[selectedCaseIdx].expectedOutput}
                                  </pre>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: CODE EXECUTION RESULTS & COMPILER MESSAGES */}
                  {activeConsoleTab === 'result' && (
                    <div>
                      {/* Loading State */}
                      {(runningCode || submittingCode) && (
                        <div className="py-5 sm:py-8 px-3 flex flex-col items-center justify-center text-center gap-2 text-slate-400">
                          <Spinner size="md" />
                          <span className="text-xs font-semibold font-sans tracking-wide text-slate-300 max-w-[280px] sm:max-w-md leading-relaxed">
                            {runningCode ? 'Compiling and executing code with HACKPRO Compiler Engine...' : 'Grading all test cases against test harness...'}
                          </span>
                        </div>
                      )}

                      {/* Not Running and Has Results */}
                      {!runningCode && !submittingCode && (
                        <div>
                          {/* Case A: Compilation or General Error */}
                          {runResult?.error && (
                            <div className="p-4 space-y-3 font-mono">
                              <div className="flex items-center gap-2 text-rose-400 bg-rose-950/60 border border-rose-800/80 px-3.5 py-2 rounded-xl font-bold text-xs font-sans">
                                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                                <span>
                                  {runResult.overallVerdict === 'RUNTIME_ERROR' ? 'Runtime Error (NZEC)' : 'Compilation / Syntax Error'}
                                </span>
                              </div>
                              <div className="space-y-1">
                                <span className="text-[10px] font-sans font-bold text-slate-400 uppercase tracking-wider block">
                                  Compiler Output &amp; Traceback:
                                </span>
                                <pre className="p-3 bg-black/90 text-rose-300 rounded-xl border border-rose-900/40 text-xs overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                                  {runResult.error}
                                </pre>
                              </div>
                            </div>
                          )}

                          {/* Case B: Custom Input Run */}
                          {!runResult?.error && runResult?.isCustomInput && (
                            <div className="p-4 space-y-3 font-poppins text-xs">
                              <div className="flex items-center justify-between bg-[#161B22] px-3 py-1.5 rounded-xl border border-slate-700/80">
                                <span className={`font-bold ${runResult.passed ? 'text-emerald-400' : 'text-amber-400'}`}>
                                  Verdict: {runResult.verdict || 'COMPLETED'}
                                </span>
                                {runResult.timeMs !== undefined && (
                                  <span className="text-slate-400 font-poppins tabular-nums text-[11px]">{runResult.timeMs} ms</span>
                                )}
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <span className="text-[10px] font-poppins font-semibold text-slate-400 uppercase tracking-wider block mb-1">Your Input:</span>
                                  <pre className="p-2.5 bg-[#0D1117] text-slate-200 rounded-lg text-xs whitespace-pre-wrap border border-slate-700/80 font-poppins tabular-nums h-20 overflow-y-auto">{runResult.input}</pre>
                                </div>
                                <div>
                                  <span className="text-[10px] font-poppins font-semibold text-slate-400 uppercase tracking-wider block mb-1">Your Output:</span>
                                  <pre className="p-2.5 bg-[#0D1117] text-emerald-400 rounded-lg text-xs whitespace-pre-wrap border border-slate-700/80 font-poppins tabular-nums h-20 overflow-y-auto">{runResult.stdout || '(No output produced)'}</pre>
                                </div>
                              </div>
                              {runResult.stderr && (
                                <div>
                                  <span className="text-[10px] font-sans font-bold text-rose-400 uppercase tracking-wider block mb-1">Standard Error:</span>
                                  <pre className="p-2.5 bg-rose-950/40 text-rose-300 rounded-lg text-[11px] whitespace-pre-wrap border border-rose-900/60">{runResult.stderr}</pre>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Case C: Sample Cases Run Result */}
                          {!runResult?.error && runResult?.cases && (
                            <div className="flex flex-col">
                              {/* Overall Status Bar */}
                              <div className="p-3 bg-slate-800/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-2 font-sans">
                                  {runResult.overallVerdict === 'PASSED' ? (
                                    <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-400 bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-800 whitespace-nowrap">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Congratulations!
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1.5 text-xs font-bold text-rose-400 bg-rose-950/60 px-2.5 py-1 rounded-lg border border-rose-800 whitespace-nowrap">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Wrong Answer
                                    </span>
                                  )}
                                  <span className="text-xs text-slate-300 font-medium">
                                    Passed {runResult.passedCases || 0} / {runResult.totalCases || 0} sample test cases
                                  </span>
                                </div>
                              </div>

                              {/* Case Tabs */}
                              <div className="flex items-center gap-1.5 px-3 py-2 bg-slate-900/70 border-b border-slate-800 overflow-x-auto">
                                {runResult.cases.map((c, cIdx) => (
                                  <button
                                    key={cIdx}
                                    type="button"
                                    onClick={() => setSelectedCaseIdx(cIdx)}
                                    className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                      selectedCaseIdx === cIdx
                                        ? 'bg-[#3760F8] text-white shadow-xs'
                                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                    }`}
                                  >
                                    <span>Case {cIdx + 1}</span>
                                    {c.passed ? (
                                      <Check className="w-3 h-3 text-emerald-300 stroke-[3]" />
                                    ) : (
                                      <X className="w-3 h-3 text-rose-300 stroke-[3]" />
                                    )}
                                  </button>
                                ))}
                              </div>

                              {/* Selected Case Breakdown - 3 Column Grid */}
                              {runResult.cases[selectedCaseIdx] && (
                                <div className="p-3.5 space-y-2.5 text-xs font-poppins">
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                    <div>
                                      <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Compiler Input:</span>
                                      <pre className="p-2.5 bg-[#0D1117] text-slate-200 rounded-lg text-xs whitespace-pre-wrap border border-slate-700/80 font-poppins tabular-nums h-24 overflow-y-auto">{runResult.cases[selectedCaseIdx].input}</pre>
                                    </div>
                                    <div>
                                      <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Your Output:</span>
                                      <pre className={`p-2.5 bg-[#0D1117] rounded-lg text-xs whitespace-pre-wrap border font-poppins tabular-nums h-24 overflow-y-auto ${runResult.cases[selectedCaseIdx].passed ? 'text-emerald-400 border-emerald-900/50' : 'text-rose-400 border-rose-900/50'}`}>
                                        {runResult.cases[selectedCaseIdx].actualOutput || '(No output produced)'}
                                      </pre>
                                    </div>
                                    <div>
                                      <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Expected Output:</span>
                                      <pre className="p-2.5 bg-[#0D1117] text-emerald-400 rounded-lg text-xs whitespace-pre-wrap border border-slate-700/80 font-semibold font-poppins tabular-nums h-24 overflow-y-auto">{runResult.cases[selectedCaseIdx].expectedOutput}</pre>
                                    </div>
                                  </div>
                                  {runResult.cases[selectedCaseIdx].stderr && (
                                    <div>
                                      <span className="font-sans font-bold text-[10px] text-rose-400 uppercase tracking-wider block mb-1">Standard Error:</span>
                                      <pre className="p-2.5 bg-rose-950/40 text-rose-300 rounded-lg text-[11px] whitespace-pre-wrap border border-rose-900/60 font-mono max-h-24 overflow-y-auto">{runResult.cases[selectedCaseIdx].stderr}</pre>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Case D: Submit Code Evaluation Result */}
                          {submitCodeResult && (
                            <div className="p-3 sm:p-3.5 space-y-3">
                              {/* Compact Responsive Status & Score Banner */}
                              <div className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs font-sans ${
                                submitCodeResult.verdict === 'PASSED'
                                  ? 'bg-emerald-950/60 border-emerald-800 text-emerald-200'
                                  : 'bg-rose-950/60 border-rose-800 text-rose-200'
                              }`}>
                                <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                                  {submitCodeResult.verdict === 'PASSED' ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                                  ) : (
                                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                                  )}
                                  <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2 min-w-0">
                                    <span className="font-bold text-xs uppercase tracking-wider leading-snug">
                                      {submitCodeResult.verdict === 'PASSED'
                                        ? 'Accepted'
                                        : submitCodeResult.verdict === 'RUNTIME_ERROR'
                                        ? 'Runtime Error (NZEC)'
                                        : submitCodeResult.verdict === 'COMPILE_ERROR'
                                        ? 'Compilation Error'
                                        : Number(submitCodeResult.totalCases) === 0 && submitCodeResult.verdict && submitCodeResult.verdict !== 'FAILED'
                                        ? submitCodeResult.verdict
                                        : 'Wrong Answer / Failed'}
                                    </span>
                                    <span className="text-[11px] text-slate-300 whitespace-nowrap">
                                      • {submitCodeResult.passedCases ?? 0} of {submitCodeResult.totalCases ?? 0} test cases passed
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Public vs Hidden Test Cases (Separated) */}
                              {submitCodeResult.cases && submitCodeResult.cases.length > 0 && (() => {
                                const publicCases = submitCodeResult.cases.filter((c) => !c.isHidden);
                                const hiddenCases = submitCodeResult.cases.filter((c) => c.isHidden);
                                const hiddenPassed = hiddenCases.filter((c) => c.passed).length;
                                const hiddenFailed = hiddenCases.length - hiddenPassed;
                                const safePublicIdx = Math.min(selectedCaseIdx, Math.max(0, publicCases.length - 1));
                                const activePublicCase = publicCases[safePublicIdx];

                                return (
                                  <div className="space-y-3">
                                    {/* Public Test Cases (1-indexed tabs + I/O breakdown) */}
                                    {publicCases.length > 0 && (
                                      <div className="space-y-2">
                                        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                                          {publicCases.map((c, cIdx) => (
                                            <button
                                              key={cIdx}
                                              type="button"
                                              onClick={() => setSelectedCaseIdx(cIdx)}
                                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                                                safePublicIdx === cIdx
                                                  ? 'bg-[#3760F8] text-white shadow-xs'
                                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                                              }`}
                                            >
                                              <span>Case {cIdx + 1}</span>
                                              {c.passed ? (
                                                <Check className="w-3 h-3 text-emerald-300 stroke-[3]" />
                                              ) : (
                                                <X className="w-3 h-3 text-rose-300 stroke-[3]" />
                                              )}
                                            </button>
                                          ))}
                                        </div>

                                        {activePublicCase && (
                                          <div className="p-3 bg-[#161B22] rounded-xl border border-slate-700/80 space-y-2 text-xs font-poppins">
                                            <div className="flex items-center justify-between text-[11px]">
                                              <span className="font-semibold text-slate-300">
                                                Sample Test Case {safePublicIdx + 1}
                                              </span>
                                              <span className={`font-semibold ${activePublicCase.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                {activePublicCase.passed ? 'Passed ✓' : activePublicCase.verdict === 'RUNTIME_ERROR' ? 'Runtime Error ✗' : 'Failed ✗'}
                                              </span>
                                            </div>
                                            <div className="space-y-2 pt-1">
                                              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                                <div>
                                                  <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Compiler Input:</span>
                                                  <pre className="p-2.5 bg-[#0D1117] text-slate-200 rounded-lg text-xs whitespace-pre-wrap font-poppins tabular-nums h-24 overflow-y-auto border border-slate-700/80">{activePublicCase.input || '(Empty)'}</pre>
                                                </div>
                                                <div>
                                                  <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Your Output:</span>
                                                  <pre className={`p-2.5 bg-[#0D1117] rounded-lg text-xs whitespace-pre-wrap font-poppins tabular-nums h-24 overflow-y-auto border border-slate-700/80 ${activePublicCase.passed ? 'text-emerald-400' : 'text-rose-400'}`}>
                                                    {activePublicCase.actualOutput || '(No output produced)'}
                                                  </pre>
                                                </div>
                                                <div>
                                                  <span className="font-poppins font-semibold text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Expected Output:</span>
                                                  <pre className="p-2.5 bg-[#0D1117] text-emerald-400 rounded-lg text-xs whitespace-pre-wrap font-semibold font-poppins tabular-nums h-24 overflow-y-auto border border-slate-700/80">{activePublicCase.expectedOutput || '(Empty)'}</pre>
                                                </div>
                                              </div>
                                              {activePublicCase.stderr && (
                                                <div>
                                                  <span className="font-sans font-bold text-[10px] text-rose-400 uppercase tracking-wider block mb-1">Standard Error (Runtime Exception Traceback):</span>
                                                  <pre className="p-2.5 bg-rose-950/40 text-rose-300 rounded-lg text-[11px] whitespace-pre-wrap border border-rose-900/60 font-mono max-h-32 overflow-y-auto">{activePublicCase.stderr}</pre>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {/* Hidden Test Cases (Separate collapsible drop-up summary) */}
                                    {hiddenCases.length > 0 && (
                                      <div className="rounded-xl border border-slate-700/80 bg-[#161B22] overflow-hidden text-xs font-poppins">
                                        {hiddenCasesExpanded && (
                                          <div className="divide-y divide-slate-800/80 border-b border-slate-700/80 max-h-48 overflow-y-auto">
                                            {hiddenCases.map((hc, hIdx) => (
                                              <div
                                                key={hIdx}
                                                className="px-3.5 py-2 flex items-center justify-between gap-2 text-[11.5px]"
                                              >
                                                <div className="flex items-center gap-2 text-slate-200 font-medium">
                                                  <Lock className="w-3 h-3 text-slate-500 shrink-0" />
                                                  <span>Hidden Test Case {hIdx + 1}</span>
                                                </div>
                                                <span
                                                  className={`inline-flex items-center gap-1 font-semibold ${
                                                    hc.passed ? 'text-emerald-400' : 'text-rose-400'
                                                  }`}
                                                >
                                                  {hc.passed ? (
                                                    <>
                                                      <Check className="w-3 h-3 stroke-[3]" />
                                                      Passed
                                                    </>
                                                  ) : (
                                                    <>
                                                      <X className="w-3 h-3 stroke-[3]" />
                                                      {hc.verdict === 'RUNTIME_ERROR' ? 'Runtime Error' : 'Failed'}
                                                    </>
                                                  )}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        )}

                                        <button
                                          type="button"
                                          onClick={() => setHiddenCasesExpanded((prev) => !prev)}
                                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-800/60 transition-colors cursor-pointer"
                                        >
                                          <div className="flex items-center gap-2 min-w-0">
                                            <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                            <span className="font-semibold text-slate-200 text-xs">
                                              Hidden Test Cases
                                            </span>
                                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-800/60 text-emerald-300 tabular-nums">
                                              {hiddenPassed} Passed
                                            </span>
                                            {hiddenFailed > 0 && (
                                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-950/70 border border-rose-800/60 text-rose-300 tabular-nums">
                                                {hiddenFailed} Failed
                                              </span>
                                            )}
                                          </div>
                                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 shrink-0">
                                            <span>{hiddenCasesExpanded ? 'Hide' : 'Details'}</span>
                                            {hiddenCasesExpanded ? (
                                              <ChevronDown className="w-3.5 h-3.5" />
                                            ) : (
                                              <ChevronUp className="w-3.5 h-3.5" />
                                            )}
                                          </span>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}

                          {/* Case E: No results yet */}
                          {!runResult && !submitCodeResult && (
                            <div className="py-12 text-center text-slate-400 text-xs font-sans">
                              <Terminal className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                              <p className="font-bold text-slate-300">No execution results yet.</p>
                              <p className="text-[11px] text-slate-500 mt-1">
                                Click &quot;Run Code&quot; to test against sample test cases, or &quot;Submit Code&quot; for complete evaluation.
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ===================== BOTTOM NAVIGATION ACTION BAR ===================== */}
      <footer className="sticky bottom-0 z-30 bg-white border-t border-[#E0E1F5] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 sm:gap-3 shrink-0 shadow-[0_-2px_10px_rgba(15,23,42,0.04)] font-poppins">
        {/* Left: Spacer (single Re-visit button is in the Question header) */}
        <div className="flex items-center gap-2" />

        {/* Right: Candidate Email + Previous / Skip / Save & Next */}
        <div className="flex items-center gap-2.5">
          {currentUser?.email && (
            <span className="hidden lg:inline text-[11px] text-slate-400 font-normal mr-1">
              Candidate: {currentUser.email}
            </span>
          )}

          <button
            type="button"
            onClick={navigateToPrevQuestion}
            disabled={activeSectionIdx === 0 && activeQuestionIdx === 0}
            className="px-3 py-1.5 text-xs font-medium rounded-[6px] border border-[#E0E1F5] bg-white hover:bg-[#F7F8FC] disabled:opacity-40 disabled:pointer-events-none text-slate-700 transition-all flex items-center gap-1 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Previous</span>
          </button>

          {activeQuestionIdx < currentQuestions.length - 1 ? (
            <button
              type="button"
              onClick={handleSaveAndNext}
              className="px-4 py-1.5 bg-[#385DF5] hover:bg-[#254EDB] text-white text-xs font-semibold rounded-[6px] shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <span>Save &amp; Next</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : activeSectionIdx < sections.length - 1 ? (
            <button
              type="button"
              onClick={handleSaveAndNext}
              className="px-4 py-1.5 bg-[#385DF5] hover:bg-[#254EDB] text-white text-xs font-semibold rounded-[6px] shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <span>Next Section</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSaveAndNext}
              className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-[6px] shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-white" />
              <span>Review &amp; Submit</span>
            </button>
          )}
        </div>
      </footer>

      {/* ===================== FLOATING QUESTIONS OVERVIEW POPOVER ===================== */}
      {showQuestionDrawer && (
        <div
          onClick={() => setShowQuestionDrawer(false)}
          className="fixed inset-0 z-50 bg-slate-900/15 backdrop-blur-[1px] flex items-start justify-center pt-16 px-4 font-poppins"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] bg-white rounded-[12px] border border-[#E0E1F5] shadow-[0_20px_50px_-12px_rgba(15,23,42,0.22)] p-5 animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#E0E1F5]">
              <div>
                <h3 className="font-semibold text-sm text-[#1A1B24]">Question&apos;s Overview</h3>
                <p className="text-[11px] text-slate-400">
                  {totalAnswered} of {totalQuestions} completed
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuestionDrawer(false)}
                className="p-1.5 rounded-[6px] text-slate-400 hover:text-[#1A1B24] hover:bg-[#F7F8FC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="py-4 space-y-4 max-h-[50vh] overflow-y-auto pr-1">
              {sections.map((sec, sIdx) => (
                <div key={sec._id || sec.id || sIdx} className="space-y-2">
                  {sections.length > 1 && (
                    <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                      {sec.title}
                    </span>
                  )}
                  <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
                    {sec.questions.map((q, qIdx) => {
                      const id = q._id || q.id || '';
                      const st = getQuestionJeeStatus(id);
                      const isCurrent = sIdx === activeSectionIdx && qIdx === activeQuestionIdx;

                      let bg = 'bg-[#F3F4F6] text-slate-700 border-[#E5E7EB] hover:bg-[#EEF2FF] hover:border-[#385DF5]/40';
                      if (isCurrent) {
                        bg = 'bg-[#1A1B24] text-white border-[#1A1B24] ring-2 ring-[#385DF5]/35';
                      } else if (st === 'answered') {
                        bg = 'bg-emerald-600 text-white border-emerald-700';
                      } else if (st === 'not_answered') {
                        bg = 'bg-rose-500 text-white border-rose-600';
                      } else if (st === 'marked_for_review') {
                        bg = 'bg-purple-600 text-white border-purple-700';
                      } else if (st === 'answered_and_marked') {
                        bg = 'bg-purple-600 text-white border-purple-700 ring-2 ring-emerald-400';
                      }

                      return (
                        <button
                          key={id || qIdx}
                          type="button"
                          onClick={() => {
                            setActiveSectionIdx(sIdx);
                            setActiveQuestionIdx(qIdx);
                            setShowQuestionDrawer(false);
                            setRunResult(null);
                            setSubmitCodeResult(null);
                            setActiveConsoleTab('testcases');
                            setSelectedCaseIdx(0);
                          }}
                          className={`h-9 rounded-[6px] font-semibold text-xs flex items-center justify-center border transition-all cursor-pointer ${bg}`}
                        >
                          {qIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Clean 2x2 Legend Matching Reference */}
            <div className="pt-3.5 border-t border-[#E0E1F5] grid grid-cols-2 gap-y-2.5 gap-x-4 text-xs">
              <div className="flex items-center gap-2 text-[#1A1B24] font-medium">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-emerald-600 inline-block shrink-0" />
                <span>Completed: {overviewStats.completed}</span>
              </div>
              <div className="flex items-center gap-2 text-[#1A1B24] font-medium">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-rose-500 inline-block shrink-0" />
                <span>Skipped / Visited: {overviewStats.skipped}</span>
              </div>
              <div className="flex items-center gap-2 text-[#1A1B24] font-medium">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#F3F4F6] border border-[#E5E7EB] inline-block shrink-0" />
                <span>Not Answered: {overviewStats.notVisited}</span>
              </div>
              <div className="flex items-center gap-2 text-[#1A1B24] font-medium">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-[#1A1B24] inline-block shrink-0" />
                <span>Current</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== GUIDELINES / INSTRUCTIONS MODAL ===================== */}
      <Modal
        open={showInstructionsModal}
        onClose={() => setShowInstructionsModal(false)}
        title="Assessment Guidelines"
      >
        <div className="space-y-4 font-poppins">
          <div className="p-3.5 rounded-[8px] bg-[#EEF2FF] border border-[#C7D4FC] text-xs text-[#1E3A8A] leading-relaxed">
            {attempt?.contest?.instructions?.trim()
              ? attempt.contest.instructions
              : 'Read all questions carefully before answering. Your responses are saved automatically as you progress. Keep your face centered inside the camera and avoid switching tabs or exiting fullscreen.'}
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-[8px] bg-[#F7F8FC] border border-[#E0E1F5]">
              <span className="text-[11px] text-slate-500 block">Total Questions</span>
              <span className="font-semibold text-[#1A1B24] text-sm">{totalQuestions}</span>
            </div>
            <div className="p-3 rounded-[8px] bg-[#F7F8FC] border border-[#E0E1F5]">
              <span className="text-[11px] text-slate-500 block">Answered So Far</span>
              <span className="font-semibold text-[#385DF5] text-sm">{totalAnswered}</span>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <Button size="sm" onClick={() => setShowInstructionsModal(false)}>
              Back to Assessment
            </Button>
          </div>
        </div>
      </Modal>

      {/* ===================== CONFIRM SUBMIT MODAL ===================== */}
      <Modal
        open={showSubmitConfirm}
        onClose={() => {
          if (!finishMutation.isPending) setShowSubmitConfirm(false);
        }}
        title={
          isChained && !isFinalChainedStage
            ? `Submit ${activeStageMeta?.title || `Stage ${currentStageOrder}`}`
            : 'Confirm Assessment Submission'
        }
      >
        <div className="space-y-4 font-poppins">
          <p className="text-xs text-slate-600">
            You have answered <span className="font-semibold text-[#385DF5] tabular-nums">{totalAnswered}</span> out of{' '}
            <span className="font-semibold text-[#1A1B24] tabular-nums">{totalQuestions}</span> questions
            {isChained ? ` in Stage ${currentStageOrder}` : ''}.
          </p>

          <div className="p-3 bg-amber-50 border border-amber-200 rounded-[8px] text-amber-800 text-xs leading-relaxed">
            {isChained && !isFinalChainedStage
              ? `Your Stage ${currentStageOrder} responses will be evaluated immediately. You need at least ${
                  activeStageMeta?.passingCriteria?.minPassValue ?? 0
                } ${
                  activeStageMeta?.passingCriteria?.metric === 'correct_count'
                    ? 'correct answers'
                    : activeStageMeta?.passingCriteria?.metric === 'percentage'
                    ? '%'
                    : 'points'
                } to unlock Stage ${currentStageOrder + 1}.`
              : 'Once submitted, your responses will be locked and sent for automatic grading. You cannot resume the exam.'}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="confirm-end-input" className="block text-xs font-medium text-[#1A1B24]">
              Type <span className="font-semibold text-rose-600">END</span> to confirm submission:
            </label>
            <input
              id="confirm-end-input"
              type="text"
              value={submitConfirmText}
              onChange={(e) => setSubmitConfirmText(e.target.value)}
              disabled={finishMutation.isPending}
              placeholder="Type END"
              autoFocus
              autoComplete="off"
              className="w-full px-3.5 py-2 text-xs font-poppins font-semibold tracking-wide bg-white border border-[#E0E1F5] focus:border-[#385DF5] rounded-[8px] focus:outline-none shadow-[0_1px_4px_rgba(15,23,42,0.04)] transition-colors disabled:opacity-60"
            />
          </div>

          <div className="flex gap-2.5 justify-end pt-2">
            <Button
              variant="outline"
              size="sm"
              disabled={finishMutation.isPending}
              onClick={() => setShowSubmitConfirm(false)}
            >
              Keep Answering
            </Button>
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 shadow-[0_3px_10px_rgba(5,150,105,0.24)] disabled:opacity-50"
              disabled={finishMutation.isPending || submitConfirmText.trim().toUpperCase() !== 'END'}
              onClick={() => {
                finishMutation.mutate(isChained && !isFinalChainedStage ? 'stage_submit' : 'user_submit');
              }}
              loading={finishMutation.isPending}
            >
              {finishMutation.isPending
                ? 'Evaluating...'
                : isChained && !isFinalChainedStage
                ? `Submit Stage ${currentStageOrder} & Check Qualification`
                : 'Confirm & Submit Assessment'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ===================== FULL-PAGE STAGE QUALIFICATION & 30-SEC WAIT SCREEN ===================== */}
      {isWaitingForNextStage && (
        <StageTransitionGate
          contestTitle={attempt?.contest?.title || 'Assessment Portal'}
          previousStageTitle={
            stageWaitScreen?.stageResult?.title ||
            stageSummaries.find((s) => Number(s.stageOrder) === Math.max(1, currentStageOrder - 1))?.title ||
            `Stage ${Math.max(1, currentStageOrder - 1)}`
          }
          previousStageOrder={
            Number(stageWaitScreen?.stageResult?.stageOrder) ||
            Math.max(1, (Number(stageWaitScreen?.nextStage?.stageOrder) || currentStageOrder) - 1)
          }
          nextStageTitle={
            stageWaitScreen?.nextStage?.title || activeStageMeta?.title || `Stage ${currentStageOrder}`
          }
          nextStageOrder={Number(stageWaitScreen?.nextStage?.stageOrder) || currentStageOrder}
          nextStageDurationMinutes={
            Number(stageWaitScreen?.nextStage?.durationMinutes || activeStageMeta?.durationMinutes) || 30
          }
          nextStageType={stageWaitScreen?.nextStage?.stageType || activeStageMeta?.stageType}
          stages={stageSummaries.map((s) => ({
            stageOrder: Number(s.stageOrder),
            title: s.title,
            durationMinutes: s.durationMinutes,
            stageType: s.stageType,
          }))}
          waitRemainingSeconds={stageWaitRemaining}
          proctorEnabled={attempt?.contest?.proctorConfig?.enabled !== false}
          fullscreenRequired={attempt?.contest?.proctorConfig?.enforceFullscreen !== false}
          error={stageWaitError}
          starting={startingNextStage}
          onStartNextStage={async () => {
            setStartingNextStage(true);
            setStageWaitError(null);
            try {
              const begun = await contestApi.beginStage(contestId);
              if (begun?.endsAt && typeof begun?.remainingSeconds === 'number') {
                const endMs = new Date(begun.endsAt).getTime();
                if (!isNaN(endMs)) {
                  serverClockOffsetRef.current = endMs - begun.remainingSeconds * 1000 - Date.now();
                }
                setRemaining(begun.remainingSeconds);
              }
              queryClient.setQueryData(['attempt-state', contestId], (prev: any) =>
                prev
                  ? {
                      ...prev,
                      stageAwaitingStart: false,
                      stageWaitingUntil: null,
                      endsAt: begun?.endsAt ?? prev.endsAt,
                      remainingSeconds:
                        typeof begun?.remainingSeconds === 'number'
                          ? begun.remainingSeconds
                          : prev.remainingSeconds,
                      attempt: prev.attempt
                        ? {
                            ...prev.attempt,
                            stageAwaitingStart: false,
                            stageWaitingUntil: null,
                            endsAt: begun?.endsAt ?? prev.attempt.endsAt,
                            remainingSeconds:
                              typeof begun?.remainingSeconds === 'number'
                                ? begun.remainingSeconds
                                : prev.attempt.remainingSeconds,
                          }
                        : prev.attempt,
                    }
                  : prev
              );
              expiredRef.current = false;
              isSubmittingRef.current = false;
              setActiveSectionIdx(0);
              setActiveQuestionIdx(0);
              setRunResult(null);
              setSubmitCodeResult(null);
              setSubmitConfirmText('');
              setStageWaitScreen(null);
              await queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
            } catch (err: any) {
              setStageWaitError(
                err?.response?.data?.error?.message ||
                  err?.message ||
                  'Could not start next round yet. Please wait for the countdown to finish.'
              );
            } finally {
              setStartingNextStage(false);
            }
          }}
        />
      )}

      {/* ===================== COMPACT 10-SECOND AUTO-TRANSITION INSTRUCTION POPUP ===================== */}
      {postSubmitCountdown && (
        <div className="fixed inset-0 z-[75] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-4 font-poppins">
          <div className="w-full max-w-sm bg-white rounded-[10px] border border-[#E0E1F5] shadow-[0_10px_28px_rgba(15,23,42,0.12)] p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-block px-2.5 py-0.5 rounded-[6px] bg-emerald-50 border border-emerald-200/80 text-emerald-700 text-[11px] font-semibold">
                Submission Saved
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] bg-[#F1F3FA] border border-[#DDE1F0] text-[#1A1B24] text-[11px] font-semibold tabular-nums">
                <Clock className="w-3 h-3 text-[#385DF5]" />
                00:{String(postSubmitCountdown.secondsLeft).padStart(2, '0')}
              </span>
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#1A1B24] tracking-tight">
                {postSubmitCountdown.title}
              </h3>
              <p className="text-xs text-[#5A5E72] leading-relaxed">
                {postSubmitCountdown.message}
              </p>
            </div>
            <div className="w-full h-1 rounded-full bg-[#EEF0FA] overflow-hidden">
              <div
                className="h-full bg-[#385DF5] rounded-full transition-all duration-700 ease-linear"
                style={{ width: `${Math.round(((10 - postSubmitCountdown.secondsLeft) / 10) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ===================== FULL-SCREEN SINGLE-TAKE VIBE VIVA PAGE ===================== */}
      {activeVivaModal && (
        <VibeVivaRecorderModal
          open={Boolean(activeVivaModal)}
          contestId={contestId}
          contestTitle={attempt?.contest?.title || 'Assessment Portal'}
          questionId={activeVivaModal.questionId}
          questionTitle={activeVivaModal.questionTitle}
          prompt={activeVivaModal.prompt}
          maxDurationSeconds={activeVivaModal.maxDurationSeconds}
          codeWeightPercent={activeVivaModal.codeWeightPercent}
          vivaWeightPercent={activeVivaModal.vivaWeightPercent}
          proctorEnabled={Boolean(attempt?.contest?.proctorConfig?.enabled)}
          violationCount={violationCount}
          maxViolations={attempt?.contest?.proctorConfig?.maxViolations || 5}
          hasNextQuestion={Boolean(
            activeQuestionIdx < (activeSection?.questions?.length || 0) - 1 ||
              activeSectionIdx < sections.length - 1
          )}
          submitLabel={
            isChained && !isFinalChainedStage ? `Submit Stage ${currentStageOrder}` : 'Submit'
          }
          onSubmitClip={(payload) => contestApi.submitVivaExplanation(payload)}
          onComplete={() => {
            setCompletedVivaIds((prev) => ({
              ...prev,
              [activeVivaModal.questionId]: true,
            }));
            queryClient.invalidateQueries({ queryKey: ['attempt-state', contestId] });
          }}
          onNextQuestion={() => {
            const finishedId = activeVivaModal.questionId;
            setCompletedVivaIds((prev) => ({ ...prev, [finishedId]: true }));
            setActiveVivaModal(null);
            // Advance directly to next question without re-triggering Viva popup
            if (activeQuestionIdx < (activeSection?.questions?.length || 0) - 1) {
              setActiveQuestionIdx(activeQuestionIdx + 1);
            } else if (activeSectionIdx < sections.length - 1) {
              setActiveSectionIdx(activeSectionIdx + 1);
              setActiveQuestionIdx(0);
            }
          }}
          onFinalSubmit={() => {
            setActiveVivaModal(null);
            setShowSubmitConfirm(true);
          }}
        />
      )}

      {/* ===================== RESET CODE CONFIRM MODAL ===================== */}
      <ConfirmDialog
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={handleResetCode}
        title="Reset Code to Template"
        message="Reset code to initial problem template? Your unsaved edits will be replaced."
        confirmLabel="Reset Code"
        danger
      />

      {/* ===================== IMAGE ZOOM MODAL ===================== */}
      {zoomedImageUrl && (
        <div
          onClick={() => setZoomedImageUrl(null)}
          className="fixed inset-0 z-[70] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setZoomedImageUrl(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Close preview"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={zoomedImageUrl}
            alt="Zoomed output preview"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-[10px] shadow-2xl object-contain bg-white p-2"
          />
        </div>
      )}

      {/* ===================== LIVE WEBCAM PROCTOR FLOATING CARD ===================== */}
      {/* Keep mounted (only hide visually during Viva) so previewVideoRef never loses its live MediaStream */}
      {attempt?.contest?.proctorConfig?.enabled &&
        attempt?.contest?.proctorConfig?.enableWebcam !== false && (
        <div
          ref={pipCardRef}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            const el = pipCardRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            pipDragRef.current = {
              startX: e.clientX,
              startY: e.clientY,
              origX: rect.left,
              origY: rect.top,
            };
          }}
          style={pipPos ? { left: pipPos.x, top: pipPos.y } : undefined}
          title="Drag to move camera anywhere on screen"
          className={`fixed z-40 select-none touch-none cursor-grab active:cursor-grabbing ${
            activeVivaModal ? 'opacity-0 pointer-events-none -left-[9999px] top-0' : ''
          } ${
            pipPos ? '' : 'bottom-[68px] left-4'
          } ${
            pipMinimized
              ? 'rounded-[8px] bg-white/95 backdrop-blur-md border border-[#E0E1F5] shadow-[0_8px_24px_rgba(15,23,42,0.14)] px-3 py-1.5 flex items-center gap-2 font-poppins'
              : 'w-32 sm:w-40 rounded-[6px] bg-slate-900 shadow-[0_12px_32px_rgba(15,23,42,0.22)] overflow-hidden group'
          }`}
        >
          {pipMinimized && (
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  proctorStatus.cameraState === 'active'
                    ? 'bg-emerald-500 animate-pulse'
                    : proctorStatus.cameraState === 'denied'
                      ? 'bg-rose-500'
                      : 'bg-amber-500'
                }`}
              />
              <Camera className="w-3.5 h-3.5 text-[#385DF5] shrink-0" />
              <span className="text-[11px] font-medium text-[#1A1B24] whitespace-nowrap">Camera</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPipMinimized(false);
                }}
                className="p-1 rounded-full hover:bg-[#EEF2FF] text-slate-500 hover:text-[#385DF5] transition-colors cursor-pointer"
                title="Show camera preview"
              >
                <Maximize2 className="w-3 h-3" />
              </button>
            </div>
          )}

          <div
            className={
              pipMinimized
                ? 'w-0 h-0 opacity-0 overflow-hidden pointer-events-none absolute'
                : 'aspect-video bg-slate-900 relative'
            }
          >
            <video
              ref={previewVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1] pointer-events-none"
            />
            {!pipMinimized && (
              <>
                <span
                  className={`absolute top-2 left-2 w-2 h-2 rounded-full ${
                    proctorStatus.cameraState === 'active'
                      ? 'bg-emerald-500 animate-pulse'
                      : proctorStatus.cameraState === 'denied'
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                  }`}
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPipMinimized(true);
                  }}
                  className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/45 hover:bg-black/70 text-white backdrop-blur-xs opacity-85 group-hover:opacity-100 transition-opacity cursor-pointer"
                  title="Minimize camera"
                >
                  <Minimize2 className="w-3 h-3" />
                </button>
              </>
            )}
            {proctorStatus.cameraState === 'denied' && !pipMinimized && (
              <div className="absolute inset-0 flex items-center justify-center p-2 text-center text-[10px] font-poppins font-medium text-rose-200 bg-slate-950/90">
                Allow webcam &amp; mic access
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== PROCTORING WARNING MODAL ===================== */}
      <Modal
        open={violationModal && !proctorCfg?.headerWarningOnly}
        onClose={() => setViolationModal(false)}
        title="STRICT PROCTORING ALERT"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3.5 p-4 bg-rose-600 border-2 border-rose-700 rounded-lg text-white shadow-md">
            <ShieldAlert className="w-7 h-7 shrink-0 animate-pulse" />
            <div>
              <p className="font-extrabold text-sm tracking-tight">Proctoring Violation Recorded</p>
              <p className="mt-1 text-xs font-semibold text-rose-50">{lastViolationReason}</p>
            </div>
          </div>
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 font-semibold flex items-center justify-between">
            <span>Recorded Violations:</span>
            <span className="font-poppins tabular-nums font-extrabold text-sm text-rose-700">
              {Math.max(1, violationCount)} / {attempt?.contest?.proctorConfig?.maxViolations || 5}
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Keep your face centered inside the webcam, maintain silence, and stay inside the exam window. Exceeding the violation limit will automatically submit your test.
          </p>
          <div className="flex justify-end pt-1">
            <Button size="sm" onClick={() => setViolationModal(false)}>
              Acknowledge &amp; Return to Test
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
