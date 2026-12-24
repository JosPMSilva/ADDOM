export function readExecutionReasoningSegment(turn = {}) {
  return Math.max(0, Number(turn?.executionReasoningSegment || 0) || 0)
}

export function bumpExecutionReasoningSegment(turn = {}) {
  const next = readExecutionReasoningSegment(turn) + 1
  turn.executionReasoningSegment = next
  return next
}

export function resolveExecutionReasoningMessageId({
  turnId = '',
  segment = 0,
  reasoningRole = '',
  explicitMessageId = '',
} = {}) {
  const normalizedTurnId = String(turnId || '').trim()
  const normalizedSegment = Math.max(0, Number(segment || 0) || 0)
  const explicit = String(explicitMessageId || '').trim()
  const role = String(reasoningRole || '').trim().toLowerCase()

  if (explicit.startsWith('execution_commentary:')) return explicit
  if (explicit.startsWith('execution_stage:')) return explicit
  if (role === 'stage' && normalizedTurnId) return `execution_stage:${normalizedTurnId}`

  const useSegmentedExecutionReasoning = (
    normalizedSegment > 0
    || explicit.startsWith('execution_reasoning:')
    || !explicit
  )

  if (!useSegmentedExecutionReasoning && explicit) return explicit
  if (!normalizedTurnId) return explicit || 'execution_reasoning'

  if (normalizedSegment === 0) return `execution_reasoning:${normalizedTurnId}`
  return `execution_reasoning:${normalizedTurnId}:${normalizedSegment}`
}

