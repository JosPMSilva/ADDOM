const TIMELINE_USER_ACTIONS = new Set(['synthesize_direction', 'draft_plan', 'revise_plan', 'implement_plan', 'terminate_plan', 'helpers_finished', 'command_finished', 'continue_helpers'])

// Turns ADDOM starts itself when background work ends: no user row; the reason opens the turn's stream.
const ADDOM_STARTED_ACTIONS = new Set(['helpers_finished', 'command_finished'])

export function timelineActionStartedByAddom(action = '') {
  return ADDOM_STARTED_ACTIONS.has(String(action || '').trim())
}

export function normalizeTimelineUserAction(value = '') {
  const action = String(value || '').trim().toLowerCase()
  return TIMELINE_USER_ACTIONS.has(action) ? action : ''
}

const MAX_REVIEW_NOTES = 20
const MAX_REVIEW_NOTE_INSTRUCTION = 400
const MAX_REVIEW_NOTE_EXCERPT = 80

function clip(value, maxLength) {
  const normalized = String(value || '').replace(/\s+/g, ' ').trim()
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1).trimEnd()}…` : normalized
}

// The review comments a "Revise plan" action sent, or the text a "Change direction" sent, kept
// with its marker in the thread: what each asked and a short excerpt of the plan text it was attached to.
export function timelineActionKeepsNotes(action = '') {
  return action === 'revise_plan' || action === 'synthesize_direction'
}

export function normalizeTimelineReviewNotes(value = []) {
  return (Array.isArray(value) ? value : [])
    .map((note) => ({
      instruction: clip(note?.instruction, MAX_REVIEW_NOTE_INSTRUCTION),
      excerpt: clip(note?.excerpt ?? note?.blockText, MAX_REVIEW_NOTE_EXCERPT),
    }))
    .filter((note) => note.instruction)
    .slice(0, MAX_REVIEW_NOTES)
}
