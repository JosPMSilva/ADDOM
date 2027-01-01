/**
 * True for a key press that belongs to an input method, as when Enter confirms a Japanese word.
 * React's keyboard events do not carry `isComposing`; the browser's own event does. 229 is the key
 * code browsers report for a press the input method has taken.
 */
export function isComposingKey(event = {}) {
  return Boolean(event?.isComposing || event?.nativeEvent?.isComposing || event?.keyCode === 229)
}
