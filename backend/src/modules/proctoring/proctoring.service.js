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
import { isR2Configured, createPresignedUploadUrl, createPresignedReadUrl, uploadBufferToR2 } from '../../utils/r2Storage.js';
import {
  SEVERITY_BY_TYPE,
  EXT_BY_MIME,
  NON_STRIKE_TYPES,
  isCleanEvent,
  sampleRandomItems,
  EVENT_FRIENDLY_LABELS,
  getPerformanceBand,
  summarizeProctoringEvents,
  resolveCandidateIdentity,
} from './proctorAnalytics.js';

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

  async uploadClipBuffer(user, { contestId, attemptId, contentType, buffer }) {
    if (!contestId) {
      throw ApiError.badRequest('contestId is required for video clip upload.');
    }
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
      throw ApiError.badRequest('Empty video clip payload.');
    }
    if (buffer.length > 35 * 1024 * 1024) {
      throw ApiError.badRequest('Video clip exceeds 35 MB limit.');
    }
    const cleanMime = String(contentType || 'video/webm').split(';')[0].trim().toLowerCase();
    const ext = EXT_BY_MIME[cleanMime] || 'webm';

    let resolvedAttemptId = attemptId;
    if (!resolvedAttemptId) {
      const attempt = await attemptRepository.findByContestAndUser(contestId, user.userId);
      resolvedAttemptId = attempt?.id || `att_${user.userId}`;
    }

    if (!isR2Configured()) {
      throw ApiError.badRequest('Cloud R2 storage is not configured for video clip upload.');
    }

    const safeContest = String(contestId).replace(/[^a-zA-Z0-9_-]/g, '');
    const safeAttempt = String(resolvedAttemptId).replace(/[^a-zA-Z0-9_-]/g, '');
    const key = `proctoring/${safeContest}/${safeAttempt}/video_clip/${Date.now()}-${uuidv4().slice(0, 8)}.${ext}`;
    await uploadBufferToR2({ key, buffer, contentType: cleanMime });
    return { key, url: null, byteLength: buffer.length };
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
    const headerWarningOnly = Boolean(pConfig.headerWarningOnly);
    const maxViolations = headerWarningOnly ? null : (pConfig.maxViolations || 5);
    const action = pConfig.violationAction || PROCTOR_ACTION.AUTO_SUBMIT;
    const shouldAutoSubmitOnLimit =
      !headerWarningOnly &&
      pConfig.autoSubmitOnLimit !== false &&
      action === PROCTOR_ACTION.AUTO_SUBMIT;

    if (cleanFrame) {
      return {
        recorded: true,
        eventId: event.id,
        severity: 'clean',
        violationCount,
        maxViolations,
        headerWarningOnly,
        autoSubmitted: false,
      };
    }

    let autoSubmitted = false;

    if (
      !NON_STRIKE_TYPES.has(type) &&
      maxViolations !== null &&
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

  async getContestCandidateReports(contestId, query = {}) {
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

    // Build ordered chained stages metadata (empty for non-chained assessments)
    const isChained =
      contest.assessmentMode === 'chained' &&
      Array.isArray(contest.stages) &&
      contest.stages.length > 0;
    const orderedStages = isChained
      ? [...contest.stages].sort((a, b) => Number(a.stageOrder || 0) - Number(b.stageOrder || 0))
      : [];

    // Phase 1: Lightweight metadata + proctor summary (ZERO R2 signing!)
    const lightweightRows = activeReportAttempts.map((att) => {
      const aid = String(att.id || att._id);
      const rawAttemptEvents = eventsByAttempt.get(aid) || [];
      const proctorSummary = summarizeProctoringEvents(rawAttemptEvents);
      const identity = resolveCandidateIdentity(att, usersMap, participantsMap);

      const totalScore = Number(att.totalScore ?? att.finalScore ?? 0);
      const maxScore = Number(att.maxScore ?? att.metrics?.totalMarksPossible ?? fallbackMax) || 100;
      const overallPct = maxScore > 0 ? Math.min(100, Math.round((totalScore / maxScore) * 100)) : 0;

      const stageResultsArr = Array.isArray(att.stageResults) ? att.stageResults : [];
      const isSubmitted = att.status === 'submitted' || att.status === 'graded';
      const stageProgress = isChained
        ? orderedStages.map((st, idx) => {
            const orderNum = Number(st.stageOrder ?? idx + 1);
            const matched = stageResultsArr.find((r) => Number(r.stageOrder) === orderNum);
            let status = 'pending';
            if (matched) {
              status = matched.qualified ? 'passed' : 'failed';
            } else if (isSubmitted) {
              status = 'failed';
            }
            return {
              stageOrder: orderNum,
              label: st.title || st.stageName || st.questionStageCode || `Round ${orderNum}`,
              status,
            };
          })
        : [];

      return {
        att,
        rawAttemptEvents,
        row: {
          attemptId: aid,
          userId: att.userId,
          name: identity.name,
          email: identity.email,
          rollNumber: identity.rollNumber,
          status: att.status,
          startedAt: att.startedAt,
          submittedAt: att.submittedAt || null,
          completionTimeSeconds:
            Number(att.completionTimeSeconds) > 0
              ? Number(att.completionTimeSeconds)
              : att.submittedAt && att.startedAt
                ? Math.max(
                    0,
                    Math.floor(
                      (new Date(att.submittedAt).getTime() - new Date(att.startedAt).getTime()) / 1000
                    )
                  )
                : 0,
          totalScore,
          maxScore,
          overallPct,
          overallBand: getPerformanceBand(overallPct),
          mcqScore: Number(att.mcqScore || 0),
          fillBlankScore: Number(att.fillBlankScore || 0),
          codingScore: Number(att.codingScore || 0),
          isChained,
          stageProgress,
          baselineFaceUrl: null,
          violationScale: proctorSummary.violationScale,
          violationRating: proctorSummary.violationRating,
          integrityPercentage: proctorSummary.integrityPercentage,
          plagiarismStatus:
            proctorSummary.violationRating === 'High'
              ? 'Flagged'
              : proctorSummary.violationRating === 'Medium'
                ? 'Review'
                : 'Clean',
          strikeCount: proctorSummary.strikeCount,
          violationEventCount: proctorSummary.violationEventCount,
          violationCountsByType: proctorSummary.violationCountsByType,
          severityCounts: proctorSummary.severityCounts,
          latestSnapshots: [],
        },
      };
    });

    lightweightRows.sort(
      (a, b) =>
        b.row.totalScore - a.row.totalScore ||
        (a.row.completionTimeSeconds || 0) - (b.row.completionTimeSeconds || 0)
    );
    lightweightRows.forEach((entry, idx) => {
      entry.row.rank = idx + 1;
    });

    const riskCounts = {
      all: lightweightRows.length,
      High: lightweightRows.filter((e) => e.row.violationRating === 'High').length,
      Medium: lightweightRows.filter((e) => e.row.violationRating === 'Medium').length,
      Low: lightweightRows.filter((e) => e.row.violationRating === 'Low').length,
    };

    // Phase 2: Server-side risk + search filtering
    let filtered = lightweightRows;
    const riskFilter = String(query.risk || '').trim();
    if (riskFilter && riskFilter !== 'all') {
      filtered = filtered.filter((e) => e.row.violationRating === riskFilter);
    }
    const searchQ = String(query.search || '').trim().toLowerCase();
    if (searchQ) {
      filtered = filtered.filter(
        (e) =>
          String(e.row.name || '').toLowerCase().includes(searchQ) ||
          String(e.row.rollNumber || '').toLowerCase().includes(searchQ) ||
          String(e.row.email || '').toLowerCase().includes(searchQ)
      );
    }

    const totalFiltered = filtered.length;
    const isPaginated = Boolean(query.page || query.limit);
    let pageSlice = filtered;
    let pagination = {
      page: 1,
      limit: totalFiltered || 10,
      total: totalFiltered,
      totalPages: 1,
    };

    if (isPaginated) {
      const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(query.limit || '10', 10) || 10));
      const skip = (page - 1) * limit;
      pageSlice = filtered.slice(skip, skip + limit);
      pagination = {
        page,
        limit,
        total: totalFiltered,
        totalPages: Math.max(1, Math.ceil(totalFiltered / limit)),
      };
    }

    // Phase 3: Sign R2 URLs ONLY for the current page (massive speedup!)
    const skipMedia = query.includeMedia === 'false';
    const reports = await Promise.all(
      pageSlice.map(async ({ att, rawAttemptEvents, row }) => {
        if (skipMedia) return row;
        const [baselineFaceUrl, signedEvents] = await Promise.all([
          this.resolveBaselineFaceUrl(att),
          this.attachSignedMediaUrls(
            [
              ...rawAttemptEvents.filter((e) => (e.evidenceKey || e.evidenceUrl) && !isCleanEvent(e)),
              ...rawAttemptEvents.filter((e) => (e.evidenceKey || e.evidenceUrl) && isCleanEvent(e)),
            ].slice(0, 4)
          ),
        ]);
        const latestSnapshots = signedEvents.map((e) => ({
          id: e.id || e._id,
          type: e.type,
          label: EVENT_FRIENDLY_LABELS[e.type] || e.type,
          severity: isCleanEvent(e) ? 'clean' : e.severity,
          url: e.evidenceUrl,
          createdAt: e.createdAt,
        }));
        return {
          ...row,
          baselineFaceUrl,
          latestSnapshots,
        };
      })
    );

    return {
      contestId,
      contestTitle: contest.title,
      isChained,
      totalStages: orderedStages.length,
      totalCandidates: lightweightRows.length,
      riskCounts,
      pagination,
      reports,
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
        const norm = (v) => {
          const unified = String(v || '').replace(/\r\n/g, '\n');
          const trimmed = trim
            ? unified
                .split('\n')
                .map((l) => l.trim())
                .join('\n')
                .trim()
            : unified;
          return cs ? trimmed : trimmed.toLowerCase();
        };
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

    // Build Viva / Spoken Self-Explanation evaluations with playable R2 signed video URLs
    const rawVivaMap = attempt.vivaResponses && typeof attempt.vivaResponses === 'object' ? attempt.vivaResponses : {};
    const vivaEntries = Object.entries(rawVivaMap);
    const vivaEvaluations = await Promise.all(
      vivaEntries.map(async ([qId, rec]) => {
        const entry = rec || {};
        let signedVideoUrl = entry.videoUrl || null;
        if (entry.mediaKey && typeof entry.mediaKey === 'string' && isR2Configured()) {
          try {
            signedVideoUrl = await createPresignedReadUrl({ key: entry.mediaKey, expiresIn: 900 });
          } catch {}
        }
        let qTitle = `Question ${String(qId).slice(-6)}`;
        let qPrompt = '';
        try {
          const q = await questionRepository.findById(qId);
          if (q?.title) qTitle = q.title;
          if (q?.vivaConfig?.prompt) qPrompt = q.vivaConfig.prompt;
        } catch {}
        return {
          questionId: String(qId),
          questionTitle: qTitle,
          prompt: qPrompt,
          mediaKey: entry.mediaKey || null,
          videoUrl: signedVideoUrl,
          transcript: String(entry.transcript || ''),
          matchedKeywords: Array.isArray(entry.matchedKeywords) ? entry.matchedKeywords : [],
          missingKeywords: Array.isArray(entry.missingKeywords) ? entry.missingKeywords : [],
          keywordRatio: Number(entry.keywordRatio ?? 0),
          aiSemanticScore: entry.aiSemanticScore ?? null,
          vivaRatio: Number(entry.vivaRatio ?? 0),
          vivaMarksEarned: Number(entry.vivaMarksEarned ?? 0),
          maxVivaMarks: Number(entry.maxVivaMarks ?? 0),
          vivaWeightPercent: Number(entry.vivaWeightPercent ?? 30),
          reviewerNote: String(entry.reviewerNote || ''),
          evaluationMode: String(entry.evaluationMode || 'keyword_only'),
          evaluatedAt: entry.evaluatedAt || null,
        };
      })
    );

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
        completionTimeSeconds:
          Number(attempt.completionTimeSeconds) > 0
            ? Number(attempt.completionTimeSeconds)
            : attempt.submittedAt && attempt.startedAt
              ? Math.max(
                  0,
                  Math.floor(
                    (new Date(attempt.submittedAt).getTime() - new Date(attempt.startedAt).getTime()) /
                      1000
                  )
                )
              : 0,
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
      vivaEvaluations,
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
