export function shouldSubmitQuestionAnswer(event = {}) {
  if (event.key !== 'Enter') return false
  if (event.isComposing || event.nativeEvent?.isComposing || event.keyCode === 229) return false
  if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false
  return true
}
