import { cursorCoreLimits } from "./sidecar.js";
const CORE_LIMITS = cursorCoreLimits();
export const HOST_INLINE_BYTES = CORE_LIMITS.maxAttachmentBytes;
export const MAX_RUN_BYTES = CORE_LIMITS.maxRequestBytes;
export const MAX_INLINE_VIDEO_BYTES = CORE_LIMITS.maxInlineVideoBytes;
export const USER_ATTACHMENTS = "cursorUserAttachments";
export function attachmentLimits() {
    return { ...CORE_LIMITS };
}
