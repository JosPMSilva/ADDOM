// One line, the height of the thread composer's input.
export const HOME_INPUT_MIN_HEIGHT_PX = 38
const HOME_INPUT_MAX_HEIGHT_PX = 180

export function autoSizeProjectEntryInput(node) {
  if (!node) return
  if (!node.value) {
    node.style.height = `${HOME_INPUT_MIN_HEIGHT_PX}px`
    node.style.overflowY = 'hidden'
    return
  }
  node.style.height = 'auto'
  const contentHeight = node.scrollHeight
  node.style.height = `${Math.min(Math.max(contentHeight, HOME_INPUT_MIN_HEIGHT_PX), HOME_INPUT_MAX_HEIGHT_PX)}px`
  node.style.overflowY = contentHeight > HOME_INPUT_MAX_HEIGHT_PX ? 'auto' : 'hidden'
}
