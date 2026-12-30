/**
 * The `cursor.usage` RPC an OpenCode 2.x server exposes for the Cursor account
 * of its active connection. Plain JSON Schema, so callers need no SDK:
 *
 *   client.rpc(cursorUsageRpc).get({})              → UsageState
 *   client.rpc(cursorUsageRpc).get({ refresh: true }) refetches unless the
 *     snapshot is under 30 s old
 *   client.rpc(cursorUsageRpc).setEnabled({ enabled: false }) hides usage in
 *     every TUI and desktop window, as `/cursor-usage` does; with
 *     `ifUnset: true` only while no choice was ever saved on that server
 *   client.rpc(cursorUsageRpc).events.on("changed", (event) => event.data)
 *     follows changes until the connection ends; the TUI's `ctx.data.on` with
 *     `rpc.cursor.usage.changed` keeps going after a reconnect
 *   client.rpc(cursorUsageRpc).events.on("retry", (event) => event.data)
 *
 * `UsageState` is `{ snapshot: CursorUsageSnapshot | null, error?, retryAt?, disabled? }`;
 * `disabled: true` while usage is hidden, when nothing is fetched.
 */
const usageState = {
    type: "object",
    properties: {
        snapshot: {},
        error: { type: "string" },
        retryAt: { type: "number" },
        disabled: { type: "boolean" },
    },
    required: ["snapshot"],
};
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
        setEnabled: {
            input: {
                type: "object",
                properties: {
                    enabled: { type: "boolean" },
                    ifUnset: { type: "boolean" },
                },
                required: ["enabled"],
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
};
export default cursorUsageRpc;
