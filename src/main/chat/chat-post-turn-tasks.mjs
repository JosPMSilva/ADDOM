// After an Execute turn, the Artifacts panel reloads the file revisions the turn recorded.
export function runPostTurnTasks({
  projectFolder = '',
  assistantText = '',
  turnToolResults = [],
  mode = 'execute',
  send = () => {},
} = {}) {
  const hasToolResults = Array.isArray(turnToolResults) && turnToolResults.length > 0
  if (!projectFolder || (!assistantText && !hasToolResults)) return
  if (mode === 'execute') send('artifacts:updated', { filePath: null })
}
