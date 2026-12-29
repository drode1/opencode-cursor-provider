/**
 * Compactions on a Cursor model whose summary comes from another plugin.
 *
 * OpenCode keeps the last `event.result` of its `compaction` hooks, so a plugin
 * can replace Cursor's own summary before this plugin's hook ran, or after it.
 * Cursor's conversation then still holds the old history. The outcome is
 * therefore read back from the host's history, not guessed in the hook: when
 * the completed compaction holds another text than Cursor's, the next turn
 * rebuilds the conversation from host history.
 */
import { processShared } from "../process-shared.js";
/**
 * Neutral contract between plugins of one process; whichever loads first
 * creates it. `providers` lists providers that continue from a summary another
 * plugin supplied. `requests` lists compaction requests (inbox IDs) for which a
 * plugin holds a summary, so a provider need not pay for its own.
 */
export const SUPPLIED_SUMMARIES = Symbol.for("opencode.host.supplied-summaries");
export function suppliedSummaries() {
    const registry = globalThis;
    return registry[SUPPLIED_SUMMARIES] ??= { providers: new Set(), requests: new Set() };
}
function compactions(messages) {
    return (messages ?? []).filter((item) => {
        const message = item;
        return message?.type === "compaction" && typeof message.id === "string";
    });
}
/** OpenCode records a foreground compaction as running before it calls the hook, and a background one not at all. */
export function runningCompactionID(messages) {
    return compactions(messages).filter((message) => message.status === "running").at(-1)?.id;
}
const answers = processShared("compaction-answers.v1", () => new Map());
export const MAX_COMPACTION_ANSWERS = 256;
export function rememberCompactionAnswer(sessionID, compactionID, summary) {
    answers.delete(sessionID);
    answers.set(sessionID, { compactionID, ...(summary === undefined ? {} : { summary }) });
    for (const oldest of answers.keys()) {
        if (answers.size <= MAX_COMPACTION_ANSWERS)
            break;
        answers.delete(oldest);
    }
}
/**
 * Compare the finished compaction with Cursor's answer and report a rewrite
 * when the host kept another summary. Repeated calls are safe: the rewrite is
 * keyed by the compaction's ID. The answer stays while the compaction runs,
 * the history is unreadable or the rewrite could not be saved.
 */
export async function settleCompactionAnswer(sessionID, readMessages, noteRewrite) {
    const answer = answers.get(sessionID);
    if (!answer)
        return;
    const messages = await readMessages();
    if (!messages)
        return;
    const finished = compactions(messages).filter((message) => message.id === answer.compactionID).at(-1);
    if (finished?.status === "running")
        return;
    if (finished?.status === "completed" && finished.summary !== answer.summary)
        await noteRewrite(answer.compactionID);
    if (answers.get(sessionID) === answer)
        answers.delete(sessionID);
}
export function resetSuppliedSummariesForTests() {
    answers.clear();
    delete globalThis[SUPPLIED_SUMMARIES];
}
