import { cursorCoreLimits } from "./sidecar.js";
export const USER_ATTACHMENTS = "cursorUserAttachments";
export function attachmentLimits() {
    return { ...cursorCoreLimits() };
}
