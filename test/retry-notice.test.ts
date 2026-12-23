import { describe, expect, it } from "bun:test"
import { notifyRetry, onRetryNotice, type RetryNotice } from "../src/retry-notice.js"

describe("retry notice", () => {
  it("tells listeners about long pauses only, until they unsubscribe", () => {
    const seen: RetryNotice[] = []
    const stop = onRetryNotice((notice) => seen.push(notice))
    notifyRetry("ses", 500)
    notifyRetry("ses", 30_000)
    notifyRetry(undefined, 4_400)
    stop()
    notifyRetry("ses", 30_000)
    expect(seen).toEqual([{ sessionID: "ses", seconds: 30 }, { seconds: 4 }])
  })
})
