import { z } from 'zod';
export const updateSiteSettingsSchema = z.object({
    tempUploadEnabled: z.boolean().optional(),
    tempUploadAllowAllCreatedRoles: z.boolean().optional(),
    tempUploadAllowedRoleIds: z.array(z.string().trim().min(1).max(120)).optional(),
    tempUploadAllowRoleDownload: z.boolean().optional(),
    tempUploadMaxFileSizeMb: z.coerce.number().int().min(1).max(250).optional(),
    tempUploadRetentionDays: z.coerce.number().int().min(1).max(90).optional(),
});
export const presignTempUploadSchema = z.object({
    filename: z.string().trim().min(1).max(255),
    relativePath: z.string().trim().max(600).optional(),
    folderName: z.string().trim().max(255).optional(),
    folderGroupId: z.string().trim().max(100).optional(),
    contentType: z.string().trim().max(200).optional().default('application/octet-stream'),
    sizeBytes: z.coerce.number().int().min(0).max(250 * 1024 * 1024),
    note: z.string().trim().max(500).optional(),
    contestId: z.string().trim().max(100).optional(),
});
export const confirmTempUploadSchema = z.object({
    uploadId: z.string().trim().min(1).max(120),
    key: z.string().trim().min(1).max(700),
    storageMode: z.enum(['r2', 'local']).default('r2'),
    filename: z.string().trim().min(1).max(255),
    relativePath: z.string().trim().max(600).optional(),
    folderName: z.string().trim().max(255).optional(),
    folderGroupId: z.string().trim().max(100).optional(),
    contentType: z.string().trim().max(200).optional().default('application/octet-stream'),
    sizeBytes: z.coerce.number().int().min(0).max(250 * 1024 * 1024),
    note: z.string().trim().max(500).optional(),
    contestId: z.string().trim().max(100).optional(),
});
