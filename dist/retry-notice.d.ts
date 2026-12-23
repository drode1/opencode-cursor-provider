export type RetryNotice = {
    readonly sessionID?: string;
    readonly seconds: number;
};
export type RetryNoticeListener = (notice: RetryNotice) => void;
/** Shorter pauses are not worth telling the user about. */
export declare const RETRY_NOTICE_MIN_MS = 3000;
export declare function onRetryNotice(listener: RetryNoticeListener): () => void;
/** The provider is about to wait `delayMs` before trying Cursor again. */
export declare function notifyRetry(sessionID: string | undefined, delayMs: number): void;
