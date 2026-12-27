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
/**
 * Neutral contract between plugins of one process; whichever loads first
 * creates it. `providers` lists providers that continue from a summary another
 * plugin supplied. `requests` lists compaction requests (inbox IDs) for which a
 * plugin holds a summary, so a provider need not pay for its own.
 */
export declare const SUPPLIED_SUMMARIES: unique symbol;
export type SuppliedSummaries = {
    providers: Set<string>;
    requests: Set<string>;
};
export declare function suppliedSummaries(): SuppliedSummaries;
/** OpenCode records a foreground compaction as running before it calls the hook, and a background one not at all. */
export declare function runningCompactionID(messages: readonly unknown[] | undefined): string | undefined;
export declare const MAX_COMPACTION_ANSWERS = 256;
export declare function rememberCompactionAnswer(sessionID: string, compactionID: string, summary?: string): void;
/**
 * Compare the finished compaction with Cursor's answer and report a rewrite
 * when the host kept another summary. Repeated calls are safe: the rewrite is
 * keyed by the compaction's ID. The answer stays while the compaction runs,
 * the history is unreadable or the rewrite could not be saved.
 */
export declare function settleCompactionAnswer(sessionID: string, readMessages: () => Promise<readonly unknown[] | undefined>, noteRewrite: (compactionID: string) => Promise<void>): Promise<void>;
export declare function resetSuppliedSummariesForTests(): void;
