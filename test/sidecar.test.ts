import { describe, expect, it } from "bun:test"
import {
  cursorCoreCall,
  cursorCoreLimits,
  cursorCoreOfflineCode,
  cursorCoreOfflineDelay,
  resolveCursorSidecarPath,
} from "../src/sidecar.js"

describe("Cursor Rust sidecar", () => {
  it("is the installed runtime policy implementation", () => {
    const response = cursorCoreCall("ping")
    expect(response[0]).toBe("ready")
    expect(resolveCursorSidecarPath()).toContain("cursor-provider-sidecar")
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
