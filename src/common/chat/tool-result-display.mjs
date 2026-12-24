function normalizeToolName(value = '') {
  return String(value || '').trim().toLowerCase()
}

const PLAN_MUTATION_TOOL_NAMES = new Set([
  'plan_document_write',
  'plan_direction_update',
  'plan_direction_finalize',
  'plan_implement',
  'plan_drop',
])

// Plan tools return internal `event` payloads for lifecycle projection, and plan_document_write
// returns `document.content` so the plan_document_ready ledger event keeps the written text.
// Neither the model nor the step card needs those echoed back in tool_result (echoing a full
// plan document doubles every plan write in context). Keep savedCopyPath first for row labels.
export function compactPlanToolResult(toolName = '', result = null) {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result
  const normalizedToolName = normalizeToolName(toolName)
  if (!PLAN_MUTATION_TOOL_NAMES.has(normalizedToolName)) return result

  const { event, ...withoutEvent } = result
  void event
  if (normalizedToolName !== 'plan_document_write') return withoutEvent

  const compact = { ...withoutEvent }
  if (compact.plan && typeof compact.plan === 'object' && !Array.isArray(compact.plan)) {
    const { direction, ...compactPlan } = compact.plan
    void direction
    compact.plan = compactPlan
  }
  if (compact.document && typeof compact.document === 'object' && !Array.isArray(compact.document)) {
    const { content, ...compactDoc } = compact.document
    compact.document = typeof content === 'string'
      ? {
          ...compactDoc,
          contentChars: content.length,
          contentLines: content ? content.split(/\r?\n/).length : 0,
        }
      : compactDoc
  }
  return compact
}

function stringifyStructured(value) {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value ?? null, null, 2)
  } catch {
    return String(value ?? '')
  }
}

function formatQuestionResult(result = {}) {
  const header = String(result?.header || '').trim()
  const question = String(result?.question || '').trim()
  const options = Array.isArray(result?.options)
    ? result.options
      .map((option) => {
        const label = String(option?.label || '').trim()
        const description = String(option?.description || '').trim()
        if (!label) return ''
        return description ? `- ${label}: ${description}` : `- ${label}`
      })
      .filter(Boolean)
    : []
  return [
    header ? (/[?:.!…]$/u.test(header) ? header : `${header}:`) : 'Question:',
    question || 'The model needs user clarification before proceeding.',
    options.length > 0 ? options.join('\n') : '',
  ].filter(Boolean).join('\n')
}

export function formatToolResultForDisplay(toolName = '', result = null) {
  if (typeof result === 'string') return result
  if (result == null) return ''
  if (typeof result !== 'object') return String(result)

  const normalizedToolName = normalizeToolName(toolName)
  if (
    (normalizedToolName === 'task_list_write'
      || normalizedToolName === 'plan_read')
    && typeof result.summary === 'string'
  ) {
    return String(result.summary || '').trim()
  }
  if (normalizedToolName === 'question_user') {
    return formatQuestionResult(result)
  }
  if (typeof result.message === 'string' && result.message.trim()) {
    return result.message.trim()
  }
  if (typeof result.summary === 'string' && result.summary.trim()) {
    return result.summary.trim()
  }
  // The plan state line is for the model; the card shows the result itself.
  const withoutState = typeof result.addomState === 'string'
    ? (({ addomState, ...rest }) => {
        void addomState
        return rest
      })(result)
    : result
  return stringifyStructured(compactPlanToolResult(normalizedToolName, withoutState))
}
