import { isComposingKey } from './composing-key.mjs'

export function shouldSubmitQuestionAnswer(event = {}) {
  if (event.key !== 'Enter') return false
  if (isComposingKey(event)) return false
  if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
  return true
}
