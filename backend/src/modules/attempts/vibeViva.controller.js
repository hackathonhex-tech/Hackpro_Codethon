import { attemptRepository } from './attempts.repository.js';
import { submissionRepository } from '../submissions/submissions.repository.js';
import { questionRepository } from '../questions/questions.repository.js';
import { proctoringService } from '../proctoring/proctoring.service.js';
import { transcribeWithGroqWhisper, evaluateVivaAnswer } from './vibeViva.service.js';
import { successResponse } from '../../utils/response.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';

export async function uploadAndEvaluateViva(req, res) {
  const contestId = String(req.params.id || '').trim();
  const questionId = String(req.query.questionId || req.headers['x-question-id'] || '').trim();
  const userId = String(req.user?.userId || req.user?.id || '').trim();
  const contentType = String(req.headers['content-type'] || 'video/webm').split(';')[0].trim() || 'video/webm';
  const fallbackTranscript = String(req.headers['x-viva-transcript'] || '').trim();
  const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);

  if (!questionId) {
    throw ApiError.badRequest('questionId is required for Viva evaluation.');
  }

  const attempt = await attemptRepository.findByContestAndUser(contestId, userId);
  if (!attempt) {
    throw ApiError.notFound('No active attempt found for this contest.');
  }

  const existingResponses = attempt.vivaResponses || {};
  if (existingResponses[questionId]) {
    throw ApiError.conflict(
      'You have already recorded and submitted your explanation for this question. Only one take is allowed.',
      'VIVA_ALREADY_RECORDED'
    );
  }

  const question = await questionRepository.findById(questionId);
  if (!question) {
    throw ApiError.notFound('Question not found.');
  }

  // 1. Upload clip to R2 (best-effort so evaluation never crashes if storage is offline)
  let mediaKey = null;
  let videoUrl = null;
  if (buffer.length > 0) {
    try {
      const uploaded = await proctoringService.uploadClipBuffer(req.user, {
        contestId,
        attemptId: String(attempt.id || attempt._id),
        contentType,
        buffer,
      });
      mediaKey = uploaded?.key || uploaded?.objectKey || null;
      videoUrl = uploaded?.url || uploaded?.mediaUrl || mediaKey;
    } catch (err) {
      logger.warn('Viva R2 clip upload failed; continuing with transcription', { message: err?.message });
    }
  }

  // 2. Transcribe with Groq Whisper (whisper-large-v3-turbo), falling back to client Web Speech transcript
  let transcript = '';
  if (buffer.length > 0) {
    try {
      transcript = await transcribeWithGroqWhisper({
        buffer,
        mimeType: contentType,
        filename: contentType.includes('audio') ? 'viva.webm' : 'viva-video.webm',
      });
    } catch (err) {
      logger.warn('Groq Whisper transcription failed; using browser transcript fallback if available', {
        message: err?.message,
      });
    }
  }
  if (!transcript && fallbackTranscript) {
    transcript = fallbackTranscript;
  }

  // 3. Evaluate with <400 input token budget across Question + Code Signature + Keywords + Transcript
  let generatedCode = attempt?.vibeStates?.[questionId]?.lastPassingCode || '';
  try {
    const subs = await submissionRepository.findByAttemptAndQuestion(
      String(attempt.id || attempt._id),
      questionId
    );
    if (Array.isArray(subs) && subs.length > 0) {
      const latest = subs[subs.length - 1];
      if (latest?.code) generatedCode = latest.code;
    }
  } catch {}

  const evaluation = await evaluateVivaAnswer({
    transcript,
    questionMarks: Number(question.marks) || 50,
    vivaConfig: question.vivaConfig || {},
    question,
    generatedCode,
  });

  const savedRecord = {
    questionId,
    mediaKey,
    videoUrl,
    ...evaluation,
  };

  await attemptRepository.update(String(attempt.id || attempt._id), {
    vivaResponses: {
      ...existingResponses,
      [questionId]: savedRecord,
    },
  });

  return successResponse(res, savedRecord, 201);
}
