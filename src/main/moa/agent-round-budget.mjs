const KIND = 'agent_round_budget'
const TIME_BUDGET_TAG = 'agent_time_budget'
const WARN_RATIO = 0.75
const budgetRow = (content, final) => ({ role: 'system', addomRuntime: { kind: KIND, ...(final ? { final: true } : {}) }, content })
const resourceRow = (content, meta = {}) => ({ role: 'system', addomRuntime: { kind: TIME_BUDGET_TAG, ...meta }, content })
const formatSeconds = (ms) => `${Math.max(1, Math.round(Number(ms || 0) / 1000))}s`

// A note added right after this run's task goes into the task's own text: the task is recorded with
// the conversation, so a follow-up replays it with the note where it was and reuses the cached
// request. A separate row there would be missing from the replay, and every row after it would be
// sent again. A note added later (a warning, the final call) stays its own row at the end.
const notesOf = history => history.flatMap(row => row.role === 'system' && row.addomRuntime ? [row.addomRuntime]
  : (Array.isArray(row.addomRuntimeNotes) ? row.addomRuntimeNotes : []))
function addNote(history, row, { first = false } = {}) {
  const last = history.at(-1)
  if (first && last?.role === 'user' && typeof last.content === 'string' && !last.addomHistory?.sourceEventId && !last.addomContext) {
    last.content = `${last.content}\n\n${row.content}`
    last.addomRuntimeNotes = [...(last.addomRuntimeNotes || []), row.addomRuntime]
    return
  }
  history.push(row)
}

export function agentRoundBudgetMessage(round, limit) {
  return round >= limit
    ? budgetRow(`Final call (${limit}/${limit}). Return your conclusions now using the evidence already collected. Do not request any further tools. State what remains unverified or unfinished; do not invent findings or claim unfinished work is complete.`, true)
    : budgetRow(`This task has ${limit} calls. The last call is reserved for written conclusions. Prioritize the assigned scope, avoid repeated exploration, and return early when you have enough evidence. Token, cost and time limits still apply.`, false)
}

// The budget is stated once and the final call is announced once, each where it
// was added: a note moved to the end on every round would change the request
// before the newest tool results, so the provider could reuse none of them.
export function appendAgentRoundBudgetMessage(history, round, limit) {
  const final = round >= limit
  const notes = notesOf(history).filter(note => note.kind === KIND)
  if (!notes.length || (final && !notes.some(note => note.final))) addNote(history, agentRoundBudgetMessage(round, limit), { first: !notes.length && !final })
}

// Append-only time and cost budget awareness: disclosed once when active and
// warned at most once at >=75% consumption so the cached prefix never shifts.
export function appendAgentTimeBudgetMessage(history, timeLimit = null, costBudget = null) {
  const hasTime = Boolean(timeLimit?.enabled && Number.isFinite(timeLimit.limit) && timeLimit.limit > 0)
  const costLimit = Number(costBudget?.maxCostUsd)
  const hasCost = Number.isFinite(costLimit) && costLimit > 0
  if (!hasTime && !hasCost) return
  const notes = notesOf(history).filter(note => note.kind === TIME_BUDGET_TAG)
  if (!notes.some(note => note.initial)) {
    const parts = []
    if (hasTime) parts.push(`Time budget: ${formatSeconds(timeLimit.limit)} total (${formatSeconds(timeLimit.remainingMs())} remaining).`)
    if (hasCost) parts.push(`Turn helper cost budget: $${costLimit.toFixed(2)}.`)
    addNote(history, resourceRow(`${parts.join(' ')} Pace work and return conclusions before the limit.`, { initial: true }), { first: true })
  }
  if (hasTime && !notes.some(note => note.warn === 'time')) {
    const elapsed = Number(timeLimit.elapsedMs?.() || 0)
    if (elapsed >= timeLimit.limit * WARN_RATIO) {
      addNote(history, resourceRow(
        `Time budget warning: ~${formatSeconds(timeLimit.remainingMs())} remaining of ${formatSeconds(timeLimit.limit)}. Wrap up verification and return your conclusions soon.`,
        { warn: 'time' },
      ))
    }
  }
  if (hasCost && typeof costBudget.spentCostUsd === 'function' && !notes.some(note => note.warn === 'cost')) {
    const spent = Number(costBudget.spentCostUsd() || 0)
    if (spent >= costLimit * WARN_RATIO) {
      addNote(history, resourceRow(
        `Cost budget warning: ~$${spent.toFixed(2)} spent of $${costLimit.toFixed(2)} turn helper budget. Wrap up and return your conclusions soon.`,
        { warn: 'cost' },
      ))
    }
  }
}
