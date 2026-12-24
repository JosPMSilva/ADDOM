// Where an opened agent is shown: in the side panel beside the chat, or in the chat's place.
export const AGENT_PLACEMENT_PANEL = 'panel'
export const AGENT_PLACEMENT_MAIN = 'main'

export function normalizeAgentPlacement(value) {
  return value === AGENT_PLACEMENT_MAIN ? AGENT_PLACEMENT_MAIN : AGENT_PLACEMENT_PANEL
}

/** Unsent messages by agent; an emptied one is dropped. */
export function writeConversationDraft(drafts = {}, key = '', next = '') {
  if (!key) return drafts
  const current = drafts[key] || ''
  const value = String((typeof next === 'function' ? next(current) : next) ?? '')
  if (value === current) return drafts
  const rest = { ...drafts }
  delete rest[key]
  return value ? { ...rest, [key]: value } : rest
}
