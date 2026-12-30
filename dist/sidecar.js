import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const PROTOCOL = "v1";
const MAX_OUTPUT_BYTES = 64 * 1024;
export class CursorCoreRetryExhaustedError extends Error {
    attempts;
    category;
    reason;
    state;
    constructor(attempts, category, reason, state) {
        super(`Cursor Rust sidecar refused retry ${attempts} (${reason})`);
        this.attempts = attempts;
        this.category = category;
        this.reason = reason;
        this.state = state;
        this.name = "CursorCoreRetryExhaustedError";
    }
}
function executableName() {
    return process.platform === "win32" ? "cursor-provider-sidecar.exe" : "cursor-provider-sidecar";
}
export function resolveCursorSidecarPath() {
    const configured = process.env.CURSOR_PROVIDER_SIDECAR?.trim();
    if (configured)
        return configured;
    const moduleDirectory = dirname(fileURLToPath(import.meta.url));
    const executable = executableName();
    const packaged = join(moduleDirectory, "..", "dist", "sidecar", `${process.platform}-${process.arch}`, executable);
    if (existsSync(packaged))
        return packaged;
    const localDebug = join(moduleDirectory, "..", "rust", "cursor-provider-core", "target", "debug", executable);
    if (existsSync(localDebug))
        return localDebug;
    throw new Error("Cursor provider Rust sidecar is unavailable; install a package containing the platform binary");
}
function encode(value) {
    return Buffer.from(value, "utf8").toString("base64");
}
function decode(value) {
    return Buffer.from(value, "base64").toString("utf8");
}
function optionalText(value) {
    return value === undefined ? "-" : encode(value);
}
function parseRawResponse(output) {
    const lines = output.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length !== 1)
        throw new Error("Cursor Rust sidecar returned an invalid response");
    const fields = lines[0].split("\t");
    if (fields[0] !== PROTOCOL)
        throw new Error("Cursor Rust sidecar returned an unsupported protocol");
    return fields;
}
function callRaw(command, fields = []) {
    const request = [PROTOCOL, command, ...fields].join("\t") + "\n";
    let output;
    try {
        output = execFileSync(resolveCursorSidecarPath(), [], {
            input: request,
            encoding: "utf8",
            maxBuffer: MAX_OUTPUT_BYTES,
            timeout: 2_000,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
        });
    }
    catch (error) {
        throw new Error("Cursor Rust sidecar failed to execute", { cause: error });
    }
    const response = parseRawResponse(output);
    if (response[1] === "error") {
        throw new Error(decode(response[2] ?? "") || "Cursor Rust sidecar rejected the request");
    }
    if (response[1] !== "ok" || response[2] !== command) {
        throw new Error("Cursor Rust sidecar returned an invalid response status");
    }
    return response.slice(3);
}
export function cursorCoreCall(command, fields = []) {
    return callRaw(command, fields);
}
let cachedLimits;
export function cursorCoreLimits() {
    if (cachedLimits)
        return cachedLimits;
    const response = callRaw("limits");
    if (response.length !== 4)
        throw new Error("Cursor Rust sidecar returned invalid limits");
    const values = response.map((value) => Number(value));
    if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
        throw new Error("Cursor Rust sidecar returned non-integer limits");
    }
    cachedLimits = {
        maxRequestBytes: values[0],
        maxAttachmentBytes: values[1],
        maxInlineVideoBytes: values[2],
        offlineRetryWindowMs: values[3],
    };
    return cachedLimits;
}
export function cursorCoreRetryCategory(origin, code) {
    const response = callRaw("retry-category", [origin, optionalText(code)]);
    if (response.length !== 1 || (response[0] !== "server" && response[0] !== "transport")) {
        throw new Error("Cursor Rust sidecar returned invalid retry category");
    }
    return response[0];
}
export function cursorCoreOfflineCode(code) {
    const response = callRaw("offline-code", [encode(code)]);
    if (response.length !== 1)
        throw new Error("Cursor Rust sidecar returned invalid offline code");
    if (response[0] === "-")
        return undefined;
    return decode(response[0]);
}
export function cursorCoreOfflineDelay(attempt, random) {
    const response = callRaw("offline-delay", [String(attempt), String(random)]);
    const value = Number(response[0]);
    if (response.length !== 1 || !Number.isSafeInteger(value) || value < 1) {
        throw new Error("Cursor Rust sidecar returned invalid offline delay");
    }
    return value;
}
export function cursorCoreReserveRetry(input) {
    const fields = [
        String(input.server),
        String(input.transport),
        String(input.retries),
        input.stallStartedAt === undefined ? "-" : String(input.stallStartedAt),
        input.origin,
        optionalText(input.code),
        input.maxAttempts === undefined ? "-" : String(input.maxAttempts),
        input.endless ? "1" : "0",
        String(input.now),
    ];
    const response = parseRawResponse(runRaw("retry-reserve", fields));
    if (response[1] === "retry-exhausted") {
        if (response.length !== 9)
            throw new Error("Cursor Rust sidecar returned invalid retry exhaustion");
        const attempts = Number(response[2]);
        const category = response[3];
        const reason = response[4];
        const state = parseRetryState(response.slice(5));
        if (!Number.isSafeInteger(attempts) || (category !== "server" && category !== "transport")
            || (reason !== "category-limit" && reason !== "attempt-limit" && reason !== "stall-window")) {
            throw new Error("Cursor Rust sidecar returned invalid retry exhaustion fields");
        }
        throw new CursorCoreRetryExhaustedError(attempts, category, reason, state);
    }
    if (response[1] !== "ok" || response[2] !== "retry-reserve") {
        throw new Error("Cursor Rust sidecar returned invalid retry reserve status");
    }
    return parseRetryState(response.slice(3));
}
function runRaw(command, fields) {
    const request = [PROTOCOL, command, ...fields].join("\t") + "\n";
    try {
        return execFileSync(resolveCursorSidecarPath(), [], {
            input: request,
            encoding: "utf8",
            maxBuffer: MAX_OUTPUT_BYTES,
            timeout: 2_000,
            windowsHide: true,
            stdio: ["pipe", "pipe", "pipe"],
        });
    }
    catch (error) {
        throw new Error("Cursor Rust sidecar failed to execute", { cause: error });
    }
}
function parseRetryState(fields) {
    if (fields.length !== 4)
        throw new Error("Cursor Rust sidecar returned invalid retry state");
    const values = fields.slice(0, 3).map((value) => Number(value));
    if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) {
        throw new Error("Cursor Rust sidecar returned invalid retry counters");
    }
    const stallStartedAt = fields[3] === "-" ? undefined : Number(fields[3]);
    if (stallStartedAt !== undefined && (!Number.isSafeInteger(stallStartedAt) || stallStartedAt < 0)) {
        throw new Error("Cursor Rust sidecar returned invalid stall timestamp");
    }
    return { server: values[0], transport: values[1], retries: values[2], ...(stallStartedAt === undefined ? {} : { stallStartedAt }) };
}
