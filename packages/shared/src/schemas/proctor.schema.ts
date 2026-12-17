import { z } from 'zod';

export const logProctorEventSchema = z.object({
  contestId: z.string().min(1),
  attemptId: z.string().optional().default(''),
  type: z.string().min(1),
  severity: z.enum(['clean', 'low', 'medium', 'high']).optional(),
  evidenceKey: z.string().optional(),
  evidenceUrl: z.string().optional(),
  clipKey: z.string().optional(),
  clipUrl: z.string().optional(),
  clipBeforeKey: z.string().optional(),
  clipBeforeUrl: z.string().optional(),
  clipAfterKey: z.string().optional(),
  clipAfterUrl: z.string().optional(),
  timestamp: z.string().optional(),
  details: z.record(z.any()).optional().default({}),
});

export const attachProctorClipSchema = z.object({
  eventIds: z.array(z.string().min(1)).min(1),
  clipBeforeKey: z.string().optional(),
  clipBeforeUrl: z.string().optional(),
  clipAfterKey: z.string().optional(),
  clipAfterUrl: z.string().optional(),
});

export const presignProctorUploadSchema = z.object({
  contestId: z.string().min(1),
  attemptId: z.string().optional().default(''),
  kind: z.enum(['baseline_face', 'snapshot', 'video_clip']),
  contentType: z.string().min(3),
});

export type LogProctorEventInput = z.infer<typeof logProctorEventSchema>;
export type AttachProctorClipInput = z.infer<typeof attachProctorClipSchema>;
export type PresignProctorUploadInput = z.infer<typeof presignProctorUploadSchema>;
