export type RetryNotice = { readonly sessionID?: string; readonly seconds: number }
export type RetryNoticeListener = (notice: RetryNotice) => void

/** Shorter pauses are not worth telling the user about. */
export const RETRY_NOTICE_MIN_MS = 3_000

// Shared across module copies, like the host-interrupt listeners.
const LISTENERS = Symbol.for("cursor-opencode-provider.retry-notice-listeners")
const globals = globalThis as typeof globalThis & { [LISTENERS]?: Set<RetryNoticeListener> }
const listeners = globals[LISTENERS] ??= new Set()

export function onRetryNotice(listener: RetryNoticeListener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The provider is about to wait `delayMs` before trying Cursor again. */
export function notifyRetry(sessionID: string | undefined, delayMs: number): void {
  if (delayMs < RETRY_NOTICE_MIN_MS) return
  const notice = { ...(sessionID ? { sessionID } : {}), seconds: Math.round(delayMs / 1_000) }
  for (const listener of listeners) listener(notice)
}
