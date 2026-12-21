import { z } from 'zod';
export declare const updateSiteSettingsSchema: z.ZodObject<{
    tempUploadEnabled: z.ZodOptional<z.ZodBoolean>;
    tempUploadAllowAllCreatedRoles: z.ZodOptional<z.ZodBoolean>;
    tempUploadAllowedRoleIds: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
    tempUploadAllowRoleDownload: z.ZodOptional<z.ZodBoolean>;
    tempUploadMaxFileSizeMb: z.ZodOptional<z.ZodNumber>;
    tempUploadRetentionDays: z.ZodOptional<z.ZodNumber>;
}, "strip", z.ZodTypeAny, {
    tempUploadEnabled?: boolean | undefined;
    tempUploadAllowAllCreatedRoles?: boolean | undefined;
    tempUploadAllowedRoleIds?: string[] | undefined;
    tempUploadAllowRoleDownload?: boolean | undefined;
    tempUploadMaxFileSizeMb?: number | undefined;
    tempUploadRetentionDays?: number | undefined;
}, {
    tempUploadEnabled?: boolean | undefined;
    tempUploadAllowAllCreatedRoles?: boolean | undefined;
    tempUploadAllowedRoleIds?: string[] | undefined;
    tempUploadAllowRoleDownload?: boolean | undefined;
    tempUploadMaxFileSizeMb?: number | undefined;
    tempUploadRetentionDays?: number | undefined;
}>;
export declare const presignTempUploadSchema: z.ZodObject<{
    filename: z.ZodString;
    relativePath: z.ZodOptional<z.ZodString>;
    folderName: z.ZodOptional<z.ZodString>;
    folderGroupId: z.ZodOptional<z.ZodString>;
    contentType: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    sizeBytes: z.ZodNumber;
    note: z.ZodOptional<z.ZodString>;
    contestId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    contentType: string;
    filename: string;
    sizeBytes: number;
    contestId?: string | undefined;
    note?: string | undefined;
    relativePath?: string | undefined;
    folderName?: string | undefined;
    folderGroupId?: string | undefined;
}, {
    filename: string;
    sizeBytes: number;
    contestId?: string | undefined;
    contentType?: string | undefined;
    note?: string | undefined;
    relativePath?: string | undefined;
    folderName?: string | undefined;
    folderGroupId?: string | undefined;
}>;
export declare const confirmTempUploadSchema: z.ZodObject<{
    uploadId: z.ZodString;
    key: z.ZodString;
    storageMode: z.ZodDefault<z.ZodEnum<["r2", "local"]>>;
    filename: z.ZodString;
    relativePath: z.ZodOptional<z.ZodString>;
    folderName: z.ZodOptional<z.ZodString>;
    folderGroupId: z.ZodOptional<z.ZodString>;
    contentType: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    sizeBytes: z.ZodNumber;
    note: z.ZodOptional<z.ZodString>;
    contestId: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    contentType: string;
    filename: string;
    sizeBytes: number;
    uploadId: string;
    key: string;
    storageMode: "r2" | "local";
    contestId?: string | undefined;
    note?: string | undefined;
    relativePath?: string | undefined;
    folderName?: string | undefined;
    folderGroupId?: string | undefined;
}, {
    filename: string;
    sizeBytes: number;
    uploadId: string;
    key: string;
    contestId?: string | undefined;
    contentType?: string | undefined;
    note?: string | undefined;
    relativePath?: string | undefined;
    folderName?: string | undefined;
    folderGroupId?: string | undefined;
    storageMode?: "r2" | "local" | undefined;
}>;
//# sourceMappingURL=tempUpload.schema.d.ts.map