// A job recovered after a relaunch keeps no command or reason of its own: its tool call has them.
// Each job's input is read once and kept, newest use last; past `limit` jobs the least recently
// listed one is dropped and read again if it comes back.
export const RECOVERED_JOB_INPUT_LIMIT = 200

export function createRecoveredJobInputs({ readInput, limit = RECOVERED_JOB_INPUT_LIMIT } = {}) {
  const inputs = new Map()

  function inputFor(job) {
    if (inputs.has(job.id)) {
      const input = inputs.get(job.id)
      inputs.delete(job.id)
      inputs.set(job.id, input)
      return input
    }
    let input = null
    try { input = readInput({ threadId: job.threadId, toolCallId: job.toolCallId }) } catch { input = null }
    inputs.set(job.id, input)
    if (inputs.size > limit) inputs.delete(inputs.keys().next().value)
    return input
  }

  function withRecordedInput(job) {
    if (!job.recovered || !job.toolCallId || !job.threadId) return job
    const input = inputFor(job)
    if (!input) return job
    return { ...job, command: input.command || job.command, commandPreview: input.command || job.commandPreview, reason: job.reason || input.reason }
  }

  return { withRecordedInput, size: () => inputs.size }
}
