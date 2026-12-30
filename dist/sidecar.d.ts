export type CursorCoreLimits = {
    maxRequestBytes: number;
    maxAttachmentBytes: number;
    maxInlineVideoBytes: number;
    offlineRetryWindowMs: number;
};
export type CursorCoreRetryState = {
    server: number;
    transport: number;
    retries: number;
    stallStartedAt?: number;
};
export declare class CursorCoreRetryExhaustedError extends Error {
    readonly attempts: number;
    readonly category: "server" | "transport";
    readonly reason: "category-limit" | "attempt-limit" | "stall-window";
    readonly state: CursorCoreRetryState;
    constructor(attempts: number, category: "server" | "transport", reason: "category-limit" | "attempt-limit" | "stall-window", state: CursorCoreRetryState);
}
export declare function resolveCursorSidecarPath(): string;
export declare function cursorCoreCall(command: string, fields?: string[]): string[];
export declare function cursorCoreLimits(): CursorCoreLimits;
export declare function cursorCoreRetryCategory(origin: string, code?: string): "server" | "transport";
export declare function cursorCoreOfflineCode(code: string): string | undefined;
export declare function cursorCoreOfflineDelay(attempt: number, random: number): number;
export declare function cursorCoreReserveRetry(input: {
    server: number;
    transport: number;
    retries: number;
    stallStartedAt?: number;
    origin: string;
    code?: string;
    maxAttempts?: number;
    endless: boolean;
    now: number;
}): CursorCoreRetryState;
