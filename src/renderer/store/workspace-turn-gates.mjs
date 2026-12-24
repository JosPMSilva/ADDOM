// Why the open thread cannot take a new turn yet, read from the workspace store. Every surface that starts a
// turn (send, answers, plan actions, the helper wake) waits on the same reasons.

/** The open project's folder is gone (moved, or a drive not attached) until the user locates it. */
export const selectFolderMissing = (state) => Boolean(state.activeProjectId && state.missingProjectIds?.[state.activeProjectId])

/** The open thread's history failed to load; Retry loads it again. */
export const selectThreadLoadFailed = (state) => Boolean(state.activeThreadId) && state.failedTimelineThreadId === state.activeThreadId

/** The open thread's history is loading, or failed to load. */
export const selectThreadNotLoaded = (state) => Boolean(state.loadingTimeline) || selectThreadLoadFailed(state)

/** Any reason the open thread takes no new turn now. */
export const selectTurnsBlocked = (state) => selectFolderMissing(state) || selectThreadNotLoaded(state)
