let broadcast = () => {}

export function registerFileWriteProgress(send) {
  broadcast = typeof send === 'function' ? send : () => {}
}

/**
 * Tells the open windows which file a model is writing right now, for one chat turn or one agent.
 * It only describes the moment, so nothing is stored: `ended` clears it once the request is over.
 */
export function createFileWriteProgress({ threadId = '', turnId = '', runId = '', nodeId = '' } = {}) {
  let writing = false
  const send = (file) => broadcast('chat:file-write-progress', { threadId, turnId, runId, nodeId, file })
  const ended = () => {
    if (!writing) return
    writing = false
    send(null)
  }
  return {
    report(file) {
      if (!file) return ended()
      writing = true
      send({ toolKind: file.toolKind, path: file.path })
    },
    ended,
  }
}
