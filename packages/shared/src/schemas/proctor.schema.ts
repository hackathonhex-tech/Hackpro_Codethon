import { z } from 'zod';

export const logProctorEventSchema = z.object({
  contestId: z.string().min(1),
  attemptId: z.string().optional().default(''),
  type: z.string().min(1),
  severity: z.enum(['low', 'medium', 'high']).optional(),
  evidenceKey: z.string().optional(),
  evidenceUrl: z.string().optional(),
  clipKey: z.string().optional(),
  clipUrl: z.string().optional(),
  timestamp: z.string().optional(),
  details: z.record(z.any()).optional().default({}),
});

export const presignProctorUploadSchema = z.object({
  contestId: z.string().min(1),
  attemptId: z.string().optional().default(''),
  kind: z.enum(['baseline_face', 'snapshot', 'video_clip']),
  contentType: z.string().min(3),
});

export type LogProctorEventInput = z.infer<typeof logProctorEventSchema>;
export type PresignProctorUploadInput = z.infer<typeof presignProctorUploadSchema>;
