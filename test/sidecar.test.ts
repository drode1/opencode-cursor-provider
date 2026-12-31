import { describe, expect, it } from "bun:test"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { toCursorProviderError } from "../src/errors.js"
import { newRetryBudget, reserveRetry } from "../src/retry-budget.js"
import {
  cursorCoreLimits,
  cursorCoreOfflineCode,
  cursorCoreOfflineDelay,
} from "../src/sidecar.js"

describe("Cursor Rust sidecar", () => {
  it("runs the program for every policy question, and a failed one keeps Cursor's own error", () => {
    const previous = process.env.CURSOR_PROVIDER_SIDECAR
    process.env.CURSOR_PROVIDER_SIDECAR = join(tmpdir(), "no-such-sidecar")
    try {
      expect(() => cursorCoreOfflineDelay(0, 1)).toThrow("failed to execute")
      const refused = Object.assign(new Error("connect"), { code: "ECONNABORTED" })
      const failure = toCursorProviderError(refused, { replaySafe: true })
      expect(failure).toMatchObject({ code: "ECONNABORTED", transient: true })
      expect(() => reserveRetry(newRetryBudget(), failure)).toThrow("ECONNABORTED")
    } finally {
      if (previous === undefined) delete process.env.CURSOR_PROVIDER_SIDECAR
      else process.env.CURSOR_PROVIDER_SIDECAR = previous
    }
  })

  it("returns the Rust-owned attachment and offline policy", () => {
    expect(cursorCoreLimits()).toEqual({
      maxRequestBytes: 50_000_000,
      maxAttachmentBytes: 20 * 1024 * 1024,
      maxInlineVideoBytes: 15 * 1024 * 1024,
      offlineRetryWindowMs: 3 * 60 * 60_000,
    })
    expect(cursorCoreOfflineCode("ENOTFOUND")).toBe("ENOTFOUND")
    expect(cursorCoreOfflineCode("ECONNRESET")).toBeUndefined()
    expect(cursorCoreOfflineDelay(0, 1)).toBe(500)
    expect(cursorCoreOfflineDelay(20, 1)).toBe(30_000)
  })
})
