import { z } from 'zod';
export declare const createEmailTemplateSchema: z.ZodObject<{
    templateId: z.ZodEffects<z.ZodString, string, string>;
    subject: z.ZodString;
    content: z.ZodString;
}, "strip", z.ZodTypeAny, {
    templateId: string;
    subject: string;
    content: string;
}, {
    templateId: string;
    subject: string;
    content: string;
}>;
export declare const updateEmailTemplateSchema: z.ZodObject<{
    templateId: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    subject: z.ZodOptional<z.ZodString>;
    content: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    templateId?: string | undefined;
    subject?: string | undefined;
    content?: string | undefined;
}, {
    templateId?: string | undefined;
    subject?: string | undefined;
    content?: string | undefined;
}>;
export type CreateEmailTemplateInput = z.infer<typeof createEmailTemplateSchema>;
export type UpdateEmailTemplateInput = z.infer<typeof updateEmailTemplateSchema>;
//# sourceMappingURL=emailTemplate.schema.d.ts.map