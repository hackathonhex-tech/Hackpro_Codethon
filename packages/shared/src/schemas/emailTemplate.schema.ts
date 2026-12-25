import { z } from 'zod';

export const createEmailTemplateSchema = z.object({
  templateId: z
    .string()
    .min(2, 'Template ID must be at least 2 characters')
    .max(50, 'Template ID must be at most 50 characters')
    .transform((v) => v.trim().toUpperCase()),
  subject: z.string().min(2, 'Email subject is required'),
  content: z.string().min(5, 'Email content is required'),
});

export const updateEmailTemplateSchema = createEmailTemplateSchema.partial();

export type CreateEmailTemplateInput = z.infer<typeof createEmailTemplateSchema>;
export type UpdateEmailTemplateInput = z.infer<typeof updateEmailTemplateSchema>;
