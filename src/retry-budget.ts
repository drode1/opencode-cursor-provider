import { CursorRetryExhaustedError, type CursorProviderError } from "./errors.js"
import { processShared } from "./process-shared.js"
import {
  CursorCoreRetryExhaustedError,
  cursorCoreReserveRetry,
  cursorCoreRetryCategory,
} from "./sidecar.js"

/** Plain data shared by the plugin and SDK copies, for one logical user turn. */
export type RetryBudget = {
  server: number
  transport: number
  retries: number
  stallStartedAt?: number
}

const budgets = () => processShared("run-retry-budgets.v1", () => new Map<string, Map<string, RetryBudget>>())
const MAX_SESSIONS = 1_024
const MAX_TURNS_PER_SESSION = 16

export function newRetryBudget(): RetryBudget {
  return { server: 0, transport: 0, retries: 0 }
}

/**
 * A host retry or tool continuation must not mint a fresh retry allowance. The
 * turn key covers the prompt up to its last user message (`retryTurnKey`), so
 * tool steps keep it, and so does a host retry: OpenCode 2.5.1 cuts a failed
 * reply back to its last tool result that ran, adding no message of its own.
 */
export function turnRetryBudget(sessionKey: string | undefined, turnKey: string): RetryBudget {
  if (!sessionKey) return newRetryBudget()
  const sessions = budgets()
  const turns = sessions.get(sessionKey) ?? new Map<string, RetryBudget>()
  sessions.delete(sessionKey)
  sessions.set(sessionKey, turns)
  const budget = turns.get(turnKey) ?? newRetryBudget()
  turns.delete(turnKey)
  turns.set(turnKey, budget)
  // Abandoned host retries and ephemeral helpers never reach turn_ended.
  // Bound their lookup records; live recovery loops retain their budget object.
  while (turns.size > MAX_TURNS_PER_SESSION) turns.delete(turns.keys().next().value!)
  while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!)
  return budget
}

export function forgetRetryBudget(sessionKey: string | undefined, budget?: RetryBudget): void {
  if (!sessionKey) return
  const sessions = budgets()
  const turns = sessions.get(sessionKey)
  if (!turns) return
  if (!budget) sessions.delete(sessionKey)
  else {
    for (const [key, value] of turns) if (value === budget) turns.delete(key)
    if (turns.size === 0) sessions.delete(sessionKey)
  }
}

export function endlessRetriesEnabled(): boolean {
  return process.env.CURSOR_ENDLESS_RETRIES === "1" || process.env.CURSOR_ENDLESS_RETRIES === "true"
}

/** CLI's incomplete-stream error is explicitly transport; an idle deadline is server. */
export function retryCategory(failure: CursorProviderError): "server" | "transport" {
  return cursorCoreRetryCategory(failure.origin, failure.code)
}

/** Reserve one retry before either reopening locally or handing it to OpenCode. */
export function reserveRetry(budget: RetryBudget, failure: CursorProviderError, maxAttempts?: number, now = Date.now()): void {
  try {
    const next = cursorCoreReserveRetry({
      server: budget.server,
      transport: budget.transport,
      retries: budget.retries,
      stallStartedAt: budget.stallStartedAt,
      origin: failure.origin,
      code: failure.code,
      maxAttempts,
      endless: endlessRetriesEnabled(),
      now,
    })
    budget.server = next.server
    budget.transport = next.transport
    budget.retries = next.retries
    budget.stallStartedAt = next.stallStartedAt
  } catch (error) {
    // Without the policy program no retry can be allowed, and the user needs Cursor's own failure.
    if (!(error instanceof CursorCoreRetryExhaustedError)) throw new CursorRetryExhaustedError(budget.retries + 1, failure)
    budget.server = error.state.server
    budget.transport = error.state.transport
    budget.retries = error.state.retries
    budget.stallStartedAt = error.state.stallStartedAt
    throw new CursorRetryExhaustedError(error.attempts, failure)
  }
}

export function resetRetryBudgetsForTests(): void {
  budgets().clear()
}
