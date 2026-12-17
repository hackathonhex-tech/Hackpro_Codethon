import { z } from 'zod';
export declare const logProctorEventSchema: z.ZodObject<{
    contestId: z.ZodString;
    attemptId: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    type: z.ZodString;
    severity: z.ZodOptional<z.ZodEnum<["clean", "low", "medium", "high"]>>;
    evidenceKey: z.ZodOptional<z.ZodString>;
    evidenceUrl: z.ZodOptional<z.ZodString>;
    clipKey: z.ZodOptional<z.ZodString>;
    clipUrl: z.ZodOptional<z.ZodString>;
    clipBeforeKey: z.ZodOptional<z.ZodString>;
    clipBeforeUrl: z.ZodOptional<z.ZodString>;
    clipAfterKey: z.ZodOptional<z.ZodString>;
    clipAfterUrl: z.ZodOptional<z.ZodString>;
    timestamp: z.ZodOptional<z.ZodString>;
    details: z.ZodDefault<z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodAny>>>;
}, "strip", z.ZodTypeAny, {
    type: string;
    contestId: string;
    attemptId: string;
    details: Record<string, any>;
    severity?: "clean" | "low" | "medium" | "high" | undefined;
    evidenceKey?: string | undefined;
    evidenceUrl?: string | undefined;
    clipKey?: string | undefined;
    clipUrl?: string | undefined;
    clipBeforeKey?: string | undefined;
    clipBeforeUrl?: string | undefined;
    clipAfterKey?: string | undefined;
    clipAfterUrl?: string | undefined;
    timestamp?: string | undefined;
}, {
    type: string;
    contestId: string;
    attemptId?: string | undefined;
    severity?: "clean" | "low" | "medium" | "high" | undefined;
    evidenceKey?: string | undefined;
    evidenceUrl?: string | undefined;
    clipKey?: string | undefined;
    clipUrl?: string | undefined;
    clipBeforeKey?: string | undefined;
    clipBeforeUrl?: string | undefined;
    clipAfterKey?: string | undefined;
    clipAfterUrl?: string | undefined;
    timestamp?: string | undefined;
    details?: Record<string, any> | undefined;
}>;
export declare const attachProctorClipSchema: z.ZodObject<{
    eventIds: z.ZodArray<z.ZodString, "many">;
    clipBeforeKey: z.ZodOptional<z.ZodString>;
    clipBeforeUrl: z.ZodOptional<z.ZodString>;
    clipAfterKey: z.ZodOptional<z.ZodString>;
    clipAfterUrl: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    eventIds: string[];
    clipBeforeKey?: string | undefined;
    clipBeforeUrl?: string | undefined;
    clipAfterKey?: string | undefined;
    clipAfterUrl?: string | undefined;
}, {
    eventIds: string[];
    clipBeforeKey?: string | undefined;
    clipBeforeUrl?: string | undefined;
    clipAfterKey?: string | undefined;
    clipAfterUrl?: string | undefined;
}>;
export declare const presignProctorUploadSchema: z.ZodObject<{
    contestId: z.ZodString;
    attemptId: z.ZodDefault<z.ZodOptional<z.ZodString>>;
    kind: z.ZodEnum<["baseline_face", "snapshot", "video_clip"]>;
    contentType: z.ZodString;
}, "strip", z.ZodTypeAny, {
    contestId: string;
    attemptId: string;
    kind: "baseline_face" | "snapshot" | "video_clip";
    contentType: string;
}, {
    contestId: string;
    kind: "baseline_face" | "snapshot" | "video_clip";
    contentType: string;
    attemptId?: string | undefined;
}>;
export type LogProctorEventInput = z.infer<typeof logProctorEventSchema>;
export type AttachProctorClipInput = z.infer<typeof attachProctorClipSchema>;
export type PresignProctorUploadInput = z.infer<typeof presignProctorUploadSchema>;
//# sourceMappingURL=proctor.schema.d.ts.map