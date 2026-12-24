import {
  describeNativeImageForHistory,
  normalizeGeneratedArtifacts,
  redactProviderToolOutput,
  stageGeneratedArtifactsFromProviderOutput,
} from './generated-artifact-contract.mjs'
import { commitProjectedTimelineEvent } from './canonical-root-event-writer.mjs'
import { isNativeFileChangeAlreadyRecorded, trackNativeFileChanges } from './native-file-change-tracking.mjs'
export { hasProviderGeneratedArtifacts } from './generated-artifact-contract.mjs'

export function createProviderGeneratedArtifactRuntime({
  projectId = '',
  threadId = '',
  turnId = '',
  round = 0,
  providerId = '',
  model = '',
  send = () => {},
  persistTimelineEvent = () => {},
  projectFolder = '',
  fileRevisionContext = null,
} = {}) {
  // One slot per output, filled when its staging settles, so images keep the order they were made in.
  const slots = []
  const pendingTasks = []
  let hostedImageGenerated = false

  // The provider's own file edits get revisions and change lines like ADDOM's file tools.
  // Tracked here, synchronously, so the file is read before any later edit can land.
  const trackNativeFileEdits = (outputPayload = {}) => {
    if (outputPayload.toolName !== 'file_change') return
    const fileChanges = trackNativeFileChanges({
      output: outputPayload.output, projectFolder, threadId, turnId, fileRevisionContext,
      sendArtifactsUpdated: (filePath) => send('artifacts:updated', { filePath }),
    })
    const now = Date.now()
    for (const fileChange of fileChanges) {
      const payload = {
        threadId, turnId, stepId: String(outputPayload.toolCallId || ''), round,
        startedAt: now, finishedAt: now, durationMs: 0, ...fileChange,
      }
      const added = Number(fileChange.addedLines || 0) || 0
      const removed = Number(fileChange.removedLines || 0) || 0
      commitProjectedTimelineEvent({
        persistTimelineEvent, send, kind: 'file_change',
        options: { role: 'assistant', content: `File changed: ${fileChange.filePath} (+${added} / -${removed})`, meta: payload },
        channel: 'chat:file-change', payload,
      })
    }
  }

  const handleProviderToolOutput = (outputPayload = {}) => {
    if (outputPayload.toolName === 'image_generation') hostedImageGenerated = true
    // The provider also reports some edits made by ADDOM's own file tools. Those already have
    // their change line and revision, so the report is dropped instead of saved a second time.
    // Checked before tracking: once a native edit is tracked it matches its revision too.
    if (outputPayload.toolName === 'file_change'
      && isNativeFileChangeAlreadyRecorded({ output: outputPayload.output, projectFolder })) return
    trackNativeFileEdits(outputPayload)
    const slot = { artifacts: [], historyNote: '' }
    slots.push(slot)
    const task = (async () => {
      let staged = { artifacts: [], errors: [] }
      try {
        staged = await stageGeneratedArtifactsFromProviderOutput({
          projectId,
          threadId,
          turnId,
          providerToolOutput: outputPayload,
        })
      } catch (error) {
        staged = {
          artifacts: [],
          errors: [{ error: 'generated_artifact_stage_failed' }],
        }
        console.warn('[generated-artifact] failed to cache provider output:', error?.message || error)
      }
      if (staged.errors.length > 0) {
        console.info('[generated-artifact] provider output was retained without a cached preview', {
          providerId: String(providerId || ''),
          toolName: String(outputPayload?.toolName || ''),
          errorCodes: staged.errors.map((entry) => String(entry?.error || '')).filter(Boolean),
        })
      }
      slot.artifacts = staged.artifacts
      slot.historyNote = describeNativeImageForHistory(outputPayload, {
        artifacts: staged.artifacts,
        fileName: staged.artifacts[0]?.fileName || '',
        error: staged.errors[0]?.error || '',
      })
      const fileFailure = outputPayload?.toolName === 'file_change' ? outputPayload.output?.failure : null
      if (fileFailure) slot.historyNote = `[Native file change not applied: ${String(fileFailure.message || fileFailure.code).slice(0, 1200)}]`
      const payload = {
        threadId,
        turnId,
        round,
        providerId: String(providerId || ''),
        model: String(model || ''),
        ...redactProviderToolOutput(outputPayload),
        ...(staged.artifacts.length > 0 ? { generatedArtifacts: staged.artifacts } : {}),
      }
      commitProjectedTimelineEvent({
        persistTimelineEvent, send, kind: 'provider_tool_output',
        options: {
          role: 'assistant',
          content: String(fileFailure?.message || outputPayload.toolName || 'Provider tool output'),
          meta: payload,
        },
        channel: 'chat:provider-tool-output', payload,
      })
    })()
    pendingTasks.push(task)
  }

  return {
    handleProviderToolOutput,
    hasHostedImageGeneration: () => hostedImageGenerated,
    async settle() {
      await Promise.allSettled(pendingTasks)
    },
    snapshot() {
      return normalizeGeneratedArtifacts(slots.flatMap((slot) => slot.artifacts))
    },
    historyText() {
      return slots.map((slot) => slot.historyNote).filter(Boolean).join('\n')
    },
  }
}
