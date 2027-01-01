/** Shorter pauses are not worth telling the user about. */
export const RETRY_NOTICE_MIN_MS = 3_000;
// Shared across module copies, like the host-interrupt listeners.
const LISTENERS = Symbol.for("cursor-opencode-provider.retry-notice-listeners");
const globals = globalThis;
const listeners = globals[LISTENERS] ??= new Set();
export function onRetryNotice(listener) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
/** The provider is about to wait `delayMs` before trying Cursor again. */
export function notifyRetry(sessionID, delayMs) {
    if (delayMs < RETRY_NOTICE_MIN_MS)
        return;
    const notice = { ...(sessionID ? { sessionID } : {}), seconds: Math.round(delayMs / 1_000) };
    for (const listener of listeners)
        listener(notice);
}
