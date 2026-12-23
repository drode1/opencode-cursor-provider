/**
 * The `cursor.usage` RPC an OpenCode 2.x server exposes for the Cursor account
 * of its active connection. Plain JSON Schema, so callers need no SDK:
 *
 *   client.rpc(cursorUsageRpc).get({})              → UsageState
 *   client.rpc(cursorUsageRpc).get({ refresh: true }) refetches unless the
 *     snapshot is under 30 s old
 *   client.rpc(cursorUsageRpc).events.on("changed", (event) => event.data)
 *   client.rpc(cursorUsageRpc).events.on("retry", (event) => event.data)
 *
 * `UsageState` is `{ snapshot: CursorUsageSnapshot | null, error?, retryAt? }`.
 */

const usageState = {
  type: "object",
  properties: {
    snapshot: {},
    error: { type: "string" },
    retryAt: { type: "number" },
  },
  required: ["snapshot"],
} as const

export const cursorUsageRpc = {
  id: "cursor.usage",
  methods: {
    get: {
      input: {
        type: "object",
        properties: { refresh: { type: "boolean" } },
      },
      output: usageState,
    },
  },
  events: {
    changed: { schema: usageState },
    /** The provider waits `seconds` before it tries Cursor again, for example on High Load. */
    retry: {
      schema: {
        type: "object",
        properties: { sessionID: { type: "string" }, seconds: { type: "number" } },
        required: ["seconds"],
      },
    },
  },
} as const

export default cursorUsageRpc

export type { CursorUsageSnapshot, UsageLane, UsageExtra, UsagePlan } from "../usage-limits.js"
export type { UsageState } from "../usage-cache.js"
