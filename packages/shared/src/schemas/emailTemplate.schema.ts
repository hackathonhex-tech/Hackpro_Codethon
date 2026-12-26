import { z } from 'zod';

export const createEmailTemplateSchema = z.object({
  templateId: z
    .string()
    .min(2, 'Template ID must be at least 2 characters')
    .max(50, 'Template ID must be at most 50 characters')
    .transform((v) => v.trim().toUpperCase()),
  subject: z.string().min(2, 'Email subject is required'),
  content: z.string().min(5, 'Email content is required'),
  companyName: z.string().max(160).optional().default(''),
  assessmentDate: z.string().max(100).optional().default(''),
  startTime: z.string().max(80).optional().default(''),
  endTime: z.string().max(80).optional().default(''),
  durationText: z.string().max(80).optional().default(''),
  supportedOs: z.string().max(200).optional().default(''),
  sebGuideUrl: z.string().max(500).optional().default(''),
  sebDownloadUrl: z.string().max(500).optional().default(''),
  supportEmail: z.string().max(160).optional().default(''),
  supportPhone: z.string().max(80).optional().default(''),
  supportUrl: z.string().max(500).optional().default(''),
  companyWebsite: z.string().max(500).optional().default(''),
});

export const updateEmailTemplateSchema = createEmailTemplateSchema.partial();

export type CreateEmailTemplateInput = z.infer<typeof createEmailTemplateSchema>;
export type UpdateEmailTemplateInput = z.infer<typeof updateEmailTemplateSchema>;
