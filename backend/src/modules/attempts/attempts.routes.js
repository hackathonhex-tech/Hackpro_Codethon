import express, { Router } from 'express';
import { attemptsController } from './attempts.controller.js';
import { uploadAndEvaluateViva } from './vibeViva.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { attemptGuard } from '../../middleware/attemptGuard.middleware.js';
import { codeRunRateLimiter, codeSubmitRateLimiter } from '../../middleware/rateLimit.middleware.js';
import { validateBody } from '../../middleware/validate.middleware.js';
import {
  saveAnswerSchema,
  saveAnswersBatchSchema,
  runCodeSchema,
  submitCodeSchema,
  vibeGenerateSchema,
  vibeDebugSchema,
  submitContestFeedbackSchema,
} from '@codeathon/shared';
import { feedbackController } from '../feedback/feedback.controller.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

// Join contest by Batch Code
router.post(
  '/join-batch',
  asyncHandler((req, res) => attemptsController.joinByBatchCode(req, res))
);

// Get assigned contests for student dashboard
router.get(
  '/',
  asyncHandler((req, res) => attemptsController.getAssignedContests(req, res))
);

// Get single contest overview details (before starting test)
router.get(
  '/:id',
  asyncHandler((req, res) => attemptsController.getContestOverview(req, res))
);

// Start contest attempt
router.post(
  '/:id/start',
  asyncHandler((req, res) => attemptsController.startAttempt(req, res))
);

// Get contest state (questions, answers, timer)
router.get(
  '/:id/state',
  asyncHandler((req, res) => attemptsController.getAttemptState(req, res))
);

// Autosave MCQ or code answers
router.post(
  '/:id/answers',
  attemptGuard,
  validateBody(saveAnswerSchema),
  asyncHandler((req, res) => attemptsController.saveAnswer(req, res))
);

// Batched dirty autosave (cuts client write fan-out at 2,000+ concurrent users)
router.post(
  '/:id/answers/batch',
  attemptGuard,
  validateBody(saveAnswersBatchSchema),
  asyncHandler((req, res) => attemptsController.saveAnswersBatch(req, res))
);

// Test Run code against sample test cases (or custom input)
router.post(
  '/:id/run',
  attemptGuard,
  codeRunRateLimiter,
  validateBody(runCodeSchema),
  asyncHandler((req, res) => attemptsController.runCode(req, res))
);

// Submit code against all test cases (persisted & scored)
router.post(
  '/:id/submit-code',
  attemptGuard,
  codeSubmitRateLimiter,
  validateBody(submitCodeSchema),
  asyncHandler((req, res) => attemptsController.submitCode(req, res))
);

// Stage 3 Vibe Coding: generate fresh code from candidate prompt
router.post(
  '/:id/vibe/generate',
  attemptGuard,
  validateBody(vibeGenerateSchema),
  asyncHandler((req, res) => attemptsController.generateVibeCode(req, res))
);

// Stage 3 Vibe Coding: inject logical bugs into passing solution and lock prompts
router.post(
  '/:id/vibe/debug',
  attemptGuard,
  validateBody(vibeDebugSchema),
  asyncHandler((req, res) => attemptsController.triggerVibeDebug(req, res))
);

// Vibe Coding Spoken Self-Explanation (single-take upload + Groq Whisper STT + keyword/AI evaluation)
router.post(
  '/:id/viva/evaluate',
  express.raw({ type: ['video/webm', 'audio/webm', 'application/octet-stream'], limit: '35mb' }),
  asyncHandler((req, res) => uploadAndEvaluateViva(req, res))
);

// Submit current stage in a chained assessment and check qualification
router.post(
  '/:id/stages/advance',
  asyncHandler((req, res) => attemptsController.advanceStage(req, res))
);

// Begin the next unlocked chained stage after waiting period
router.post(
  '/:id/stages/begin',
  asyncHandler((req, res) => attemptsController.beginStage(req, res))
);

// Final submit attempt (locks test)
router.post(
  '/:id/finish',
  asyncHandler((req, res) => attemptsController.finishAttempt(req, res))
);

// Contest-only post-submission feedback form
router.get(
  '/:id/feedback',
  asyncHandler((req, res) => feedbackController.getMyStatus(req, res))
);

router.post(
  '/:id/feedback',
  validateBody(submitContestFeedbackSchema),
  asyncHandler((req, res) => feedbackController.submit(req, res))
);

export default router;
