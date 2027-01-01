// The turns automations are running right now. The few places that treat such a turn differently ask here,
// so nothing about automations has to travel through the chat payload, which a window could forge.

const turns = new Map()

export function beginAutomationTurn(threadId, turn) {
  turns.set(String(threadId), turn)
  return () => { if (turns.get(String(threadId)) === turn) turns.delete(String(threadId)) }
}

/** { turnId, automationId, runId, name, dueAt, startedAt, providerId, effort, onNeedsYou } or null. */
export function automationTurn(threadId = '', turnId = '') {
  const turn = turns.get(String(threadId || '').trim())
  return turn && (!turnId || turn.turnId === turnId) ? turn : null
}

/** The turn's settings: the automation's own effort, and no helpers, whose late results nobody would read. */
export function settingsForTurn(settings, threadId, turnId) {
  const turn = automationTurn(threadId, turnId)
  if (!turn) return settings
  const saved = settings.providerRuntimeSettings && typeof settings.providerRuntimeSettings === 'object' ? settings.providerRuntimeSettings : {}
  return {
    ...settings,
    agentSettings: { ...settings.agentSettings, enabled: false },
    providerRuntimeSettings: {
      ...saved,
      [turn.providerId]: withEffort(saved[turn.providerId], turn.effort),
    },
  }
}

function withEffort(settings, effort) {
  const next = { ...settings }
  if (effort) next.reasoningEffort = effort
  else delete next.reasoningEffort
  return next
}

/** What the run's first message says about where it came from. */
export function automationOpenerMeta(threadId, turnId) {
  const turn = automationTurn(threadId, turnId)
  return turn ? { automation: { id: turn.automationId, runId: turn.runId, name: turn.name, dueAt: turn.dueAt, startedAt: turn.startedAt } } : {}
}
