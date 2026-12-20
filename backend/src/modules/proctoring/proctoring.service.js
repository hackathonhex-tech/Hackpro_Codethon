import { v4 as uuidv4 } from 'uuid';
import { proctorEventRepository } from './proctoring.repository.js';
import { attemptRepository } from '../attempts/attempts.repository.js';
import { contestRepository } from '../contests/contests.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { answerRepository } from '../attempts/answers.repository.js';
import { submissionRepository } from '../submissions/submissions.repository.js';
import { participantRepository } from '../participants/participants.repository.js';
import { userRepository } from '../users/users.repository.js';
import { attendanceRepository } from '../attendance/attendance.repository.js';
import { auditRepository } from '../audit/audit.repository.js';
import { attemptsService } from '../attempts/attempts.service.js';
import { ApiError } from '../../utils/ApiError.js';
import { PROCTOR_ACTION, ATTEMPT_STATUS } from '@codeathon/shared';
import { getSocketServer } from '../../sockets/index.js';
import { isR2Configured, createPresignedUploadUrl, createPresignedReadUrl } from '../../utils/r2Storage.js';

const SEVERITY_BY_TYPE = {
  multiple_faces: 'high',
  object_detected: 'high',
  multiple_login: 'high',
  camera_blocked: 'high',
  static_image: 'high',
  extension_detected: 'high',
  looking_away: 'medium',
  no_face: 'medium',
  audio_noise: 'medium',
  audio_mute: 'medium',
  tab_switch: 'medium',
  fullscreen_exit: 'medium',
  devtools_open: 'medium',
  side_panel: 'medium',
  window_blur: 'medium',
  copy: 'low',
  paste: 'low',
  cut: 'low',
  context_menu: 'low',
  text_selection: 'low',
  print_screen: 'medium',
  periodic_check: 'clean',
};

const EXT_BY_MIME = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'video/webm': 'webm',
};

// Clean checks and non-strike audio/selection nudges are recorded without triggering strike-limit auto-submit
const NON_STRIKE_TYPES = new Set(['periodic_check', 'audio_noise', 'audio_mute', 'text_selection']);

function isCleanEvent(ev) {
  return Boolean(ev && (ev.type === 'periodic_check' || ev.severity === 'clean'));
}

function sampleRandomItems(arr, limit = 30) {
  if (!Array.isArray(arr) || arr.length <= limit) return arr || [];
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, limit);
}

const REPORT_PARAMETER_DEFS = [
  { key: 'window_switch', label: 'Window Switch', types: ['tab_switch', 'window_blur', 'fullscreen_exit', 'devtools_open', 'side_panel', 'extension_detected'] },
  { key: 'multiple_face', label: 'Multiple Face Detection', types: ['multiple_faces'] },
  { key: 'multiple_login', label: 'Multiple Login', types: ['multiple_login'] },
  { key: 'device', label: 'Device / Phone', types: ['object_detected'] },
  { key: 'audio_activity', label: 'Audio / Noise', types: ['audio_noise', 'audio_mute'] },
  { key: 'camera_integrity', label: 'Camera Tamper', types: ['camera_blocked', 'static_image'] },
  { key: 'face_gaze', label: 'Face Recognition', types: ['no_face', 'looking_away'] },
];

const EVENT_FRIENDLY_LABELS = {
  tab_switch: 'Window / Tab Switch',
  window_blur: 'Window Focus Lost',
  side_panel: 'Side Panel / AI Sidebar Detected',
  fullscreen_exit: 'Fullscreen Exited',
  copy: 'Copy Attempted',
  paste: 'Paste Attempted',
  cut: 'Cut Attempted',
  context_menu: 'Right Click',
  devtools_open: 'DevTools Opened',
  print_screen: 'Print Screen',
  text_selection: 'Text Selection',
  no_face: 'No Face Detected',
  looking_away: 'Looking Away',
  multiple_faces: 'Multiple Faces',
  object_detected: 'Prohibited Object / Device',
  camera_blocked: 'Camera Blocked',
  static_image: 'Static Frame Suspected',
  audio_noise: 'Background Noise / Speech',
  audio_mute: 'Audio Mute / Disconnected',
  multiple_login: 'Multiple Login',
  extension_detected: 'Browser Extension / Script Injection',
  periodic_check: 'Verified Clean Frame',
};

function getPerformanceBand(pct) {
  if (pct >= 85) return 'Outstanding';
  if (pct >= 70) return 'Good';
  if (pct >= 55) return 'Average';
  if (pct >= 40) return 'Marginal';
  return 'Low';
}

function summarizeProctoringEvents(signedEvents = []) {
  const violationEvents = signedEvents.filter((ev) => !isCleanEvent(ev));
  const cleanCount = signedEvents.length - violationEvents.length;
  const counts = { high: 0, medium: 0, low: 0, clean: cleanCount, total: violationEvents.length };
  for (const ev of violationEvents) {
    if (ev.severity === 'high') counts.high += 1;
    else if (ev.severity === 'low') counts.low += 1;
    else counts.medium += 1;
  }

  const parameters = REPORT_PARAMETER_DEFS.map((def) => {
    const matched = violationEvents.filter((e) => def.types.includes(e.type));
    let score = 0;
    let highCount = 0;
    let mediumCount = 0;
    let lowCount = 0;
    for (const m of matched) {
      if (m.severity === 'high') {
        score += 1.25;
        highCount += 1;
      } else if (m.severity === 'low') {
        score += 0.15;
        lowCount += 1;
      } else {
        score += 0.45;
        mediumCount += 1;
      }
    }
    return {
      key: def.key,
      label: def.label,
      score: Number(Math.min(5, score).toFixed(2)),
      count: matched.length,
      highCount,
      mediumCount,
      lowCount,
    };
  });

  const rawScale = counts.high * 1.0 + counts.medium * 0.35 + counts.low * 0.1;
  const violationScale = Number(Math.min(5, rawScale).toFixed(2));
  const integrityPercentage = Math.max(0, Math.min(100, Math.round(((5 - violationScale) / 5) * 100)));
  const violationRating = violationScale > 3 ? 'High' : violationScale > 1 ? 'Medium' : 'Low';
  const violationRatingRange =
    violationRating === 'Low' ? 'Low (0 - 1)' : violationRating === 'Medium' ? 'Medium (1 - 3)' : 'High (3 - 5)';
  const violationRatingDescription =
    violationRating === 'Low'
      ? 'A low violation rating indicates the candidate attempted the assessment fairly with minimal or no malpractice indicators across window switching, multiple faces, devices, or audio/gaze telemetry.'
      : violationRating === 'Medium'
        ? 'A medium violation rating indicates moderate integrity anomalies (such as repeated gaze shifts, window switches, or sustained audio noise). Manual review of captured frames is recommended.'
        : 'A high violation rating indicates critical integrity risks (such as prohibited devices, multiple faces, camera tampering, or multiple concurrent logins) requiring strict review.';

  const alerts = [];
  const noFaceOrAway = violationEvents.filter((e) => e.type === 'no_face' || e.type === 'looking_away');
  const audioNoise = violationEvents.filter((e) => e.type === 'audio_noise');
  const audioMute = violationEvents.filter((e) => e.type === 'audio_mute');
  const multiFace = violationEvents.filter((e) => e.type === 'multiple_faces');
  const devices = violationEvents.filter((e) => e.type === 'object_detected');
  const multiLogin = violationEvents.filter((e) => e.type === 'multiple_login');

  if (noFaceOrAway.length > 0) {
    alerts.push(`Candidate's face was not in direct line of sight of the webcam during ${noFaceOrAway.length} captured check(s).`);
  }
  if (audioNoise.length > 0) {
    alerts.push(`Background noise or talking was detected around the candidate during the test (${audioNoise.length} warning(s)).`);
  }
  if (audioMute.length > 0) {
    alerts.push(`Candidate microphone was muted or disconnected during the assessment (${audioMute.length} event(s)).`);
  }
  if (multiFace.length > 0) {
    alerts.push(`Multiple faces were detected in the webcam frame (${multiFace.length} instance(s)).`);
  }
  if (devices.length > 0) {
    alerts.push(`Prohibited device or unauthorized object detected in view (${devices.length} instance(s)).`);
  }
  if (multiLogin.length > 0) {
    alerts.push(`Multiple active browser sessions / logins detected for this candidate (${multiLogin.length} event(s)).`);
  }

  return {
    severityCounts: counts,
    violationScale,
    integrityPercentage,
    violationRating,
    violationRatingRange,
    violationRatingDescription,
    violationWindowCount: violationEvents.length,
    flaggedMinutes: Number((violationEvents.length * 0.5).toFixed(1)),
    cleanSnapshotCount: cleanCount,
    violationEventCount: violationEvents.length,
    parameters,
    alerts,
  };
}

function resolveCandidateIdentity(att, usersMap, participantsMap) {
  const u = usersMap.get(String(att.userId));
  const p = participantsMap.get(String(att.userId)) || (u?.email ? participantsMap.get(u.email.toLowerCase()) : null);
  const name = u?.name || p?.name || p?.fullName || att.userName || 'Candidate';
  const email = u?.email || p?.email || '';
  const rawRoll = u?.rollNumber || p?.rollNumber || att.userRoll || att.rollNumber || '';
  const rollNumber = rawRoll ? String(rawRoll).trim().replace(/^EMP/i, '') : '—';
  return { name, email, rollNumber };
}

export class ProctoringService {
  async getUploadUrl(user, { contestId, attemptId, kind, contentType }) {
    const cleanMime = String(contentType || '').split(';')[0].trim().toLowerCase();
    const ext = EXT_BY_MIME[cleanMime];
    if (!ext) {
      throw ApiError.badRequest('Unsupported media contentType for proctoring upload.');
    }

    let resolvedAttemptId = attemptId;
    if (!resolvedAttemptId) {
      const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
      resolvedAttemptId = attempt?.id || `att_${user.userId}`;
    }

    if (!isR2Configured()) {
      return {
        mode: 'local_media',
        uploadUrl: '/api/v1/media/upload',
        key: null,
      };
    }

    const safeContest = String(contestId).replace(/[^a-zA-Z0-9_-]/g, '');
    const safeAttempt = String(resolvedAttemptId).replace(/[^a-zA-Z0-9_-]/g, '');
    const key = `proctoring/${safeContest}/${safeAttempt}/${kind}/${Date.now()}-${uuidv4().slice(0, 8)}.${ext}`;
    const signed = await createPresignedUploadUrl({ key, contentType: cleanMime, expiresIn: 120 });
    return {
      mode: 'r2',
      ...signed,
    };
  }

  async getSignedMediaUrl(key) {
    if (!key || typeof key !== 'string' || !key.startsWith('proctoring/')) {
      throw ApiError.badRequest('Invalid proctoring media key.');
    }
    if (!isR2Configured()) {
      return { url: null };
    }
    const url = await createPresignedReadUrl({ key, expiresIn: 900 });
    return { url };
  }

  async attachSignedMediaUrls(events = []) {
    if (!Array.isArray(events) || events.length === 0) return [];
    const r2Ready = isR2Configured();
    return Promise.all(
      events.map(async (ev) => {
        let evidenceUrl = ev.evidenceUrl || null;
        let clipUrl = ev.clipUrl || null;
        let clipBeforeUrl = ev.clipBeforeUrl || null;
        let clipAfterUrl = ev.clipAfterUrl || null;
        if (r2Ready) {
          if (ev.evidenceKey && !evidenceUrl) {
            try {
              evidenceUrl = await createPresignedReadUrl({ key: ev.evidenceKey, expiresIn: 900 });
            } catch (_) {}
          }
          if (ev.clipKey && !clipUrl) {
            try {
              clipUrl = await createPresignedReadUrl({ key: ev.clipKey, expiresIn: 900 });
            } catch (_) {}
          }
          if (ev.clipBeforeKey && !clipBeforeUrl) {
            try {
              clipBeforeUrl = await createPresignedReadUrl({ key: ev.clipBeforeKey, expiresIn: 900 });
            } catch (_) {}
          }
          if (ev.clipAfterKey && !clipAfterUrl) {
            try {
              clipAfterUrl = await createPresignedReadUrl({ key: ev.clipAfterKey, expiresIn: 900 });
            } catch (_) {}
          }
        }
        return {
          ...ev,
          severity: isCleanEvent(ev) ? 'clean' : (ev.severity || SEVERITY_BY_TYPE[ev.type] || 'medium'),
          evidenceUrl,
          clipUrl,
          clipBeforeUrl,
          clipAfterUrl,
        };
      })
    );
  }

  async logEvent(
    contestId,
    user,
    {
      type,
      severity,
      evidenceKey,
      evidenceUrl,
      clipKey,
      clipUrl,
      clipBeforeKey,
      clipBeforeUrl,
      clipAfterKey,
      clipAfterUrl,
      timestamp,
      details,
      attemptId,
    }
  ) {
    let attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
    if (!attempt && (attemptId || details?.attemptId)) {
      attempt = await attemptRepository.findById(attemptId || details?.attemptId);
    }
    if (!attempt) {
      // Fallback virtual attempt reference to ensure zero proctoring data loss
      attempt = { id: `att_${user.userId}_${contestId}`, status: ATTEMPT_STATUS.IN_PROGRESS };
    }
    if (attempt.status === ATTEMPT_STATUS.SUBMITTED) {
      return { ignored: true, reason: 'Attempt already submitted' };
    }

    const contest = await contestRepository.findById(contestId);
    const pConfig = contest?.proctorConfig || {};

    if (!pConfig.enabled) {
      return { recorded: false, message: 'Proctoring disabled for this contest' };
    }

    const cleanFrame = isCleanEvent({ type, severity });
    const resolvedSeverity = cleanFrame ? 'clean' : (severity || SEVERITY_BY_TYPE[type] || 'medium');

    const event = await proctorEventRepository.create({
      contestId,
      attemptId: attempt.id,
      userId: user.userId,
      userName: user.name,
      userRoll: user.rollNumber,
      type,
      severity: resolvedSeverity,
      evidenceKey: evidenceKey || null,
      evidenceUrl: evidenceUrl || null,
      clipKey: clipKey || clipAfterKey || clipBeforeKey || null,
      clipUrl: clipUrl || clipAfterUrl || clipBeforeUrl || null,
      clipBeforeKey: clipBeforeKey || null,
      clipBeforeUrl: clipBeforeUrl || null,
      clipAfterKey: clipAfterKey || null,
      clipAfterUrl: clipAfterUrl || null,
      details: details || {},
      createdAt: timestamp || new Date().toISOString(),
    });

    const allEvents = await proctorEventRepository.findByAttempt(attempt.id);
    const violationCount = allEvents.filter((e) => !isCleanEvent(e) && !NON_STRIKE_TYPES.has(e.type)).length;
    const maxViolations = pConfig.maxViolations || 5;
    const action = pConfig.violationAction || PROCTOR_ACTION.AUTO_SUBMIT;
    const shouldAutoSubmitOnLimit =
      action === PROCTOR_ACTION.AUTO_SUBMIT || pConfig.autoSubmitOnLimit !== false;

    if (cleanFrame) {
      return {
        recorded: true,
        eventId: event.id,
        severity: 'clean',
        violationCount,
        maxViolations,
        autoSubmitted: false,
      };
    }

    let autoSubmitted = false;

    if (
      !NON_STRIKE_TYPES.has(type) &&
      violationCount >= maxViolations &&
      shouldAutoSubmitOnLimit
    ) {
      try {
        await attemptsService.finishAttempt(contestId, user, 'proctor_violation_limit');
      } catch (_) {}
      autoSubmitted = true;
    }

    let signedEvidenceUrl = evidenceUrl || null;
    if (!signedEvidenceUrl && evidenceKey && isR2Configured()) {
      try {
        signedEvidenceUrl = await createPresignedReadUrl({ key: evidenceKey, expiresIn: 900 });
      } catch (_) {}
    }

    // Emit Socket.IO notification to admin monitor and student
    const io = getSocketServer();
    if (io) {
      io.to(`admin:contest:${contestId}`).emit('proctor:violation', {
        contestId,
        attemptId: attempt.id,
        eventId: event.id,
        userId: user.userId,
        userName: user.name,
        userRoll: user.rollNumber,
        type,
        severity: resolvedSeverity,
        evidenceKey: evidenceKey || null,
        evidenceUrl: signedEvidenceUrl,
        clipKey: event.clipKey,
        clipBeforeKey: event.clipBeforeKey,
        clipAfterKey: event.clipAfterKey,
        details: details || {},
        violationCount,
        maxViolations,
        autoSubmitted,
        createdAt: event.createdAt,
      });

      io.to(`attempt:${attempt.id}`).emit('proctor:violation', {
        type,
        severity: resolvedSeverity,
        violationCount,
        maxViolations,
        autoSubmitted,
      });
    }

    return {
      recorded: true,
      eventId: event.id,
      severity: resolvedSeverity,
      violationCount,
      maxViolations,
      autoSubmitted,
    };
  }

  async attachClipToEvents(user, { eventIds, clipBeforeKey, clipBeforeUrl, clipAfterKey, clipAfterUrl }) {
    const uniqueIds = Array.from(new Set((eventIds || []).map(String))).filter(Boolean);
    let updatedCount = 0;
    for (const id of uniqueIds) {
      const existing = await proctorEventRepository.findById(id);
      if (!existing || String(existing.userId) !== String(user.userId)) continue;
      const patch = {};
      if (clipBeforeKey) patch.clipBeforeKey = clipBeforeKey;
      if (clipBeforeUrl) patch.clipBeforeUrl = clipBeforeUrl;
      if (clipAfterKey) patch.clipAfterKey = clipAfterKey;
      if (clipAfterUrl) patch.clipAfterUrl = clipAfterUrl;
      if (clipAfterKey || clipBeforeKey) {
        patch.clipKey = clipAfterKey || existing.clipKey || clipBeforeKey;
      }
      if (clipAfterUrl || clipBeforeUrl) {
        patch.clipUrl = clipAfterUrl || existing.clipUrl || clipBeforeUrl;
      }
      if (Object.keys(patch).length > 0) {
        await proctorEventRepository.update(id, patch);
        updatedCount += 1;
      }
    }
    return { updatedCount };
  }

  async getFeedByContest(contestId) {
    const events = await proctorEventRepository.findByContest(contestId);
    const violationOnly = events.filter((e) => !isCleanEvent(e));
    return this.attachSignedMediaUrls(violationOnly);
  }

  async getEventsByAttempt(attemptId) {
    const events = await proctorEventRepository.findByAttempt(attemptId);
    return this.attachSignedMediaUrls(events);
  }

  async resolveMediaKeyOrUrl(key, fallbackUrl = null) {
    if (key && isR2Configured()) {
      try {
        return await createPresignedReadUrl({ key, expiresIn: 900 });
      } catch (_) {}
    }
    return fallbackUrl || null;
  }

  async resolveBaselineFaceUrl(attempt) {
    return this.resolveMediaKeyOrUrl(attempt?.baselineFaceKey, attempt?.baselineFaceUrl);
  }

  async getContestCandidateReports(contestId) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    const [attempts, allEvents, allQuestions, allUsers, allParticipants] = await Promise.all([
      attemptRepository.find({ contestId }),
      proctorEventRepository.findByContest(contestId, 5000),
      questionRepository.findByContest(contestId),
      userRepository.find({}),
      participantRepository.find({}),
    ]);

    const usersMap = new Map();
    for (const u of allUsers) usersMap.set(String(u.id || u._id), u);
    const participantsMap = new Map();
    for (const p of allParticipants) {
      participantsMap.set(String(p.id || p._id), p);
      if (p.userId) participantsMap.set(String(p.userId), p);
      if (p.email) participantsMap.set(p.email.toLowerCase(), p);
    }

    const fallbackMax = allQuestions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0) || 100;

    const eventsByAttempt = new Map();
    for (const ev of allEvents) {
      const aid = String(ev.attemptId || '');
      if (!eventsByAttempt.has(aid)) eventsByAttempt.set(aid, []);
      eventsByAttempt.get(aid).push(ev);
    }

    const activeReportAttempts = (attempts || []).filter((att) => {
      const aid = String(att.id || att._id);
      const rawEvs = eventsByAttempt.get(aid) || [];
      if (att.revokedAt && att.status !== ATTEMPT_STATUS.SUBMITTED && rawEvs.length === 0) {
        return false;
      }
      return true;
    });

    const rows = await Promise.all(
      activeReportAttempts.map(async (att) => {
        const aid = String(att.id || att._id);
        const rawAttemptEvents = eventsByAttempt.get(aid) || [];
        const signedEvents = await this.attachSignedMediaUrls(rawAttemptEvents);
        const proctorSummary = summarizeProctoringEvents(signedEvents);
        const identity = resolveCandidateIdentity(att, usersMap, participantsMap);

        const totalScore = Number(att.totalScore ?? att.finalScore ?? 0);
        const maxScore = Number(att.maxScore ?? att.metrics?.totalMarksPossible ?? fallbackMax) || 100;
        const overallPct = maxScore > 0 ? Math.min(100, Math.round((totalScore / maxScore) * 100)) : 0;
        const baselineFaceUrl = await this.resolveBaselineFaceUrl(att);
        const latestSnapshots = [
          ...signedEvents.filter((e) => e.evidenceUrl && !isCleanEvent(e)),
          ...signedEvents.filter((e) => e.evidenceUrl && isCleanEvent(e)),
        ]
          .slice(0, 4)
          .map((e) => ({
            id: e.id || e._id,
            type: e.type,
            label: EVENT_FRIENDLY_LABELS[e.type] || e.type,
            severity: isCleanEvent(e) ? 'clean' : e.severity,
            url: e.evidenceUrl,
            createdAt: e.createdAt,
          }));

        return {
          attemptId: aid,
          userId: att.userId,
          name: identity.name,
          email: identity.email,
          rollNumber: identity.rollNumber,
          status: att.status,
          startedAt: att.startedAt,
          submittedAt: att.submittedAt || null,
          completionTimeSeconds: att.completionTimeSeconds || 0,
          totalScore,
          maxScore,
          overallPct,
          overallBand: getPerformanceBand(overallPct),
          mcqScore: Number(att.mcqScore || 0),
          fillBlankScore: Number(att.fillBlankScore || 0),
          codingScore: Number(att.codingScore || 0),
          baselineFaceUrl,
          violationScale: proctorSummary.violationScale,
          violationRating: proctorSummary.violationRating,
          severityCounts: proctorSummary.severityCounts,
          latestSnapshots,
        };
      })
    );

    rows.sort((a, b) => b.totalScore - a.totalScore || (a.completionTimeSeconds || 0) - (b.completionTimeSeconds || 0));
    return {
      contestId,
      contestTitle: contest.title,
      totalCandidates: rows.length,
      reports: rows,
    };
  }

  async getCandidateReport(contestId, attemptOrUserId) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    let attempt = await attemptRepository.findById(attemptOrUserId);
    if (!attempt || String(attempt.contestId) !== String(contestId)) {
      attempt = await attemptRepository.findByContestAndUser(contestId, attemptOrUserId);
    }
    if (!attempt) {
      throw ApiError.notFound('Candidate attempt not found for this contest');
    }

    const attemptId = String(attempt.id || attempt._id);
    const [rawEvents, contestQuestions, answers, submissions, allUsers, allParticipants] = await Promise.all([
      proctorEventRepository.findByAttempt(attemptId),
      questionRepository.findByContest(contestId),
      answerRepository.findByAttempt(attemptId),
      submissionRepository.findByAttempt(attemptId),
      userRepository.find({}),
      participantRepository.find({}),
    ]);

    if (attempt.revokedAt && attempt.status !== ATTEMPT_STATUS.SUBMITTED && rawEvents.length === 0) {
      throw ApiError.notFound('This candidate submission and report were revoked.');
    }

    const usersMap = new Map();
    for (const u of allUsers) usersMap.set(String(u.id || u._id), u);
    const participantsMap = new Map();
    for (const p of allParticipants) {
      participantsMap.set(String(p.id || p._id), p);
      if (p.userId) participantsMap.set(String(p.userId), p);
      if (p.email) participantsMap.set(p.email.toLowerCase(), p);
    }
    const identity = resolveCandidateIdentity(attempt, usersMap, participantsMap);

    // Determine assigned questions
    let questions = contestQuestions;
    if (attempt.assignedQuestionIds && attempt.assignedQuestionIds.length > 0) {
      const assignedSet = new Set(attempt.assignedQuestionIds.map(String));
      questions = contestQuestions.filter((q) => assignedSet.has(String(q.id || q._id)));
    } else {
      questions = contestQuestions.filter((q) => {
        if (q.type === 'mcq' && contest.enableMcq === false) return false;
        if (q.type === 'fill_blank' && contest.enableFillBlank === false) return false;
        if (q.type === 'coding' && contest.enableCoding === false) return false;
        return true;
      });
    }

    const competencies = [];

    // 1. MCQ Competency
    const mcqQuestions = questions.filter((q) => q.type === 'mcq');
    if (mcqQuestions.length > 0) {
      const mcqMax = mcqQuestions.reduce((s, q) => s + (Number(q.marks) || 10), 0);
      let mcqAttempted = 0;
      let mcqCorrect = 0;
      for (const q of mcqQuestions) {
        const ans = answers.find((a) => String(a.questionId) === String(q.id || q._id));
        const selected = ans?.selectedOptions || [];
        if (selected.length > 0) mcqAttempted++;
        const correctIds = (q.mcqOptions || []).filter((o) => o.isCorrect).map((o) => String(o.id));
        if (selected.length > 0 && selected.length === correctIds.length && selected.every((id) => correctIds.includes(String(id)))) {
          mcqCorrect++;
        }
      }
      const mcqScore = Number(attempt.mcqScore || 0);
      const pct = mcqMax > 0 ? Math.min(100, Math.round((mcqScore / mcqMax) * 100)) : 0;
      competencies.push({
        key: 'mcq',
        label: 'Multiple Choice (MCQ)',
        description: 'Assesses technical fundamentals, reasoning, and conceptual problem-solving accuracy.',
        score: mcqScore,
        maxScore: mcqMax,
        percentage: pct,
        band: getPerformanceBand(pct),
        attempted: mcqAttempted,
        correct: mcqCorrect,
        totalQuestions: mcqQuestions.length,
      });
    }

    // 2. Fill in the Blanks Competency
    const fillQuestions = questions.filter((q) => q.type === 'fill_blank');
    if (fillQuestions.length > 0) {
      const fillMax = fillQuestions.reduce((s, q) => s + (Number(q.marks) || 10), 0);
      let fillAttempted = 0;
      let fillCorrect = 0;
      for (const q of fillQuestions) {
        const ans = answers.find((a) => String(a.questionId) === String(q.id || q._id));
        const txt = String(ans?.textAnswer || '');
        if (txt.trim().length > 0) fillAttempted++;
        const cfg = q.fillBlankConfig || {};
        const trim = cfg.trimWhitespace !== false;
        const cs = Boolean(cfg.caseSensitive);
        const norm = (v) => (cs ? (trim ? v.trim() : v) : (trim ? v.trim() : v).toLowerCase());
        const studentNorm = norm(txt);
        const accepted = Array.isArray(cfg.acceptedAnswers) ? cfg.acceptedAnswers : [];
        if (studentNorm && accepted.some((a) => norm(String(a)) === studentNorm)) {
          fillCorrect++;
        }
      }
      const fillScore = Number(attempt.fillBlankScore || 0);
      const pct = fillMax > 0 ? Math.min(100, Math.round((fillScore / fillMax) * 100)) : 0;
      competencies.push({
        key: 'fill_blank',
        label: 'Fill in the Blanks',
        description: 'Evaluates output tracing precision and direct problem comprehension.',
        score: fillScore,
        maxScore: fillMax,
        percentage: pct,
        band: getPerformanceBand(pct),
        attempted: fillAttempted,
        correct: fillCorrect,
        totalQuestions: fillQuestions.length,
      });
    }

    // 3. Per-Program Coding Competencies (Program 1, Program 2, ...)
    const codingQuestions = questions.filter((q) => q.type === 'coding');
    codingQuestions.forEach((q, idx) => {
      const qid = String(q.id || q._id);
      const qMarks = Number(q.marks) || 10;
      const qSubs = submissions
        .filter((s) => String(s.questionId) === qid)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const latest = qSubs[0];
      const pct = latest
        ? Math.min(
            100,
            Math.round(
              latest.percentage !== undefined
                ? latest.percentage
                : (latest.totalCases > 0 ? (latest.passedCases / latest.totalCases) * 100 : 0)
            )
          )
        : 0;
      const earned = Math.round((pct / 100) * qMarks);
      competencies.push({
        key: `coding_${qid}`,
        label: `Program ${idx + 1}`,
        description: q.title || `Coding Problem ${idx + 1}`,
        score: earned,
        maxScore: qMarks,
        percentage: pct,
        band: getPerformanceBand(pct),
        passedCases: latest?.passedCases ?? 0,
        totalCases: latest?.totalCases ?? (q.codingConfig?.testCases?.length || 0),
        verdict: latest?.verdict || (latest ? 'SUBMITTED' : 'NOT_ATTEMPTED'),
        language: latest?.language || null,
      });
    });

    const totalScore = Number(attempt.totalScore ?? attempt.finalScore ?? 0);
    const maxScore =
      Number(attempt.maxScore ?? attempt.metrics?.totalMarksPossible) ||
      competencies.reduce((s, c) => s + (c.maxScore || 0), 0) ||
      100;
    const overallPct = maxScore > 0 ? Math.min(100, Math.round((totalScore / maxScore) * 100)) : 0;
    const overallBand = getPerformanceBand(overallPct);

    const signedEvents = await this.attachSignedMediaUrls(rawEvents);
    const proctorSummary = summarizeProctoringEvents(signedEvents);
    const [baselineFaceUrl, baselineFaceLeftUrl, baselineFaceRightUrl] = await Promise.all([
      this.resolveBaselineFaceUrl(attempt),
      this.resolveMediaKeyOrUrl(attempt?.baselineFaceLeftKey, attempt?.baselineFaceLeftUrl),
      this.resolveMediaKeyOrUrl(attempt?.baselineFaceRightKey, attempt?.baselineFaceRightUrl),
    ]);

    // Combine ALL violation events + random sample of up to 30 clean compliant frames
    const violationEvents = signedEvents.filter((ev) => !isCleanEvent(ev));
    const cleanWithFrames = signedEvents.filter((ev) => isCleanEvent(ev) && ev.evidenceUrl);
    const sampledClean = sampleRandomItems(cleanWithFrames, 30);
    const mergedTimelineEvents = [...violationEvents, ...sampledClean].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );

    // Chronological timeline (oldest -> newest) containing both verified green snapshots & color-coded violations
    const timeline = mergedTimelineEvents.map((ev) => {
      const clean = isCleanEvent(ev);
      return {
        id: ev.id || ev._id,
        type: ev.type,
        label: EVENT_FRIENDLY_LABELS[ev.type] || ev.type,
        severity: clean ? 'clean' : ev.severity,
        isViolation: !clean,
        timestamp: ev.createdAt,
        evidenceUrl: ev.evidenceUrl,
        clipUrl: ev.clipUrl,
        clipBeforeUrl: ev.clipBeforeUrl || null,
        clipAfterUrl: ev.clipAfterUrl || ev.clipUrl || null,
        details: ev.details || {},
      };
    });

    return {
      contest: {
        id: contest.id || contest._id,
        title: contest.title,
        batchCode: contest.batchCode || '',
        durationMinutes: contest.durationMinutes || 60,
        enableMcq: Boolean(contest.enableMcq),
        enableFillBlank: Boolean(contest.enableFillBlank),
        enableCoding: contest.enableCoding !== false,
      },
      candidate: {
        attemptId,
        userId: attempt.userId,
        name: identity.name,
        email: identity.email,
        rollNumber: identity.rollNumber,
        status: attempt.status,
        startedAt: attempt.startedAt,
        submittedAt: attempt.submittedAt || null,
        completionTimeSeconds: attempt.completionTimeSeconds || 0,
        baselineFaceUrl,
        verificationPoses: {
          front: baselineFaceUrl,
          left: baselineFaceLeftUrl,
          right: baselineFaceRightUrl,
        },
      },
      overall: {
        totalScore,
        maxScore,
        percentage: overallPct,
        band: overallBand,
        summaryText:
          overallPct >= 85
            ? `${identity.name} scored ${overallPct}% (${totalScore}/${maxScore}) with Outstanding proficiency across evaluated competencies.`
            : overallPct >= 70
              ? `${identity.name} scored ${overallPct}% (${totalScore}/${maxScore}), demonstrating Good proficiency in core assessment skills.`
              : overallPct >= 55
                ? `${identity.name} scored ${overallPct}% (${totalScore}/${maxScore}) with Average overall proficiency and scope for strengthening weaker sections.`
                : `${identity.name} scored ${overallPct}% (${totalScore}/${maxScore}) (${overallBand} proficiency band).`,
      },
      competencies,
      proctoring: {
        ...proctorSummary,
        timeline,
      },
    };
  }

  async deleteCandidateReport(contestId, attemptOrUserId, adminUser = {}) {
    const contest = await contestRepository.findById(contestId);
    if (!contest) throw ApiError.notFound('Contest not found');

    let attempt = await attemptRepository.findById(attemptOrUserId);
    if (!attempt || String(attempt.contestId) !== String(contestId)) {
      attempt = await attemptRepository.findByContestAndUser(contestId, attemptOrUserId);
    }
    if (!attempt) {
      throw ApiError.notFound('Candidate attempt/report not found for this contest');
    }

    const attemptId = String(attempt.id || attempt._id);
    const userId = String(attempt.userId || '');
    const now = new Date().toISOString();

    // 1. Delete answers, code submissions, proctoring events, and attempt record
    await answerRepository.deleteMany({ attemptId });
    await submissionRepository.deleteMany({ attemptId });
    await proctorEventRepository.deleteMany({ attemptId });
    if (userId) {
      await proctorEventRepository.deleteMany({ contestId, userId });
    }
    await attemptRepository.delete(attemptId);

    // 2. Reset attendance back to Not Started / Absent (and mark manuallyResetAt so stale tokens don't restore Present)
    const contestRecords = await attendanceRepository.findByContest(contestId);
    const attRecord = contestRecords.find(
      (r) => String(r.userId) === userId || String(r.userId) === String(attempt.participantId || '')
    );
    if (attRecord) {
      await attendanceRepository.update(attRecord.id, {
        status: 'absent',
        loginStatus: 'Not logged in',
        loginTimestamp: null,
        testStartTimestamp: null,
        submitTimestamp: null,
        startedAt: null,
        submittedAt: null,
        durationMinutes: 0,
        manuallyResetAt: now,
      });
    } else if (userId) {
      await attendanceRepository.create({
        contestId,
        userId,
        status: 'absent',
        loginStatus: 'Not logged in',
        loginTimestamp: null,
        testStartTimestamp: null,
        submitTimestamp: null,
        startedAt: null,
        submittedAt: null,
        durationMinutes: 0,
        manuallyResetAt: now,
      });
    }

    await auditRepository.create({
      userId: adminUser.userId || 'admin',
      userName: adminUser.name || 'Administrator',
      action: 'CANDIDATE_REPORT_DELETED',
      details: {
        contestId,
        attemptId,
        candidateUserId: userId,
        candidateName: attempt.userName || null,
      },
      createdAt: now,
    });

    const io = getSocketServer();
    if (io) {
      io.to(`attempt:${attemptId}`).emit('attempt:revoked', {
        attemptId,
        contestId,
        userId,
        reason: 'Candidate report deleted and reset by administrator',
      });
      io.to(`admin:contest:${contestId}`).emit('attempt:revoked', {
        attemptId,
        contestId,
        userId,
        reason: 'Candidate report deleted',
      });
    }

    return { deleted: true, contestId, attemptId, userId };
  }
}

export const proctoringService = new ProctoringService();
