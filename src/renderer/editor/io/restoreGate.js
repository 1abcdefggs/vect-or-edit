/** The start-up file move waits for the restore, so no draft is opened with a path from before the move. */
let done;
export const draftsRestored = new Promise((resolve) => { done = resolve; });
export const markDraftsRestored = () => done();
