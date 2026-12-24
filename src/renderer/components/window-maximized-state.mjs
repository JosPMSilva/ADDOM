export function followWindowMaximizedState(api, onChange) {
  let active = true
  let receivedEvent = false
  const unsubscribe = api?.onMaximizedChange?.((payload) => {
    if (!active) return
    receivedEvent = true
    onChange(payload?.maximized === true)
  })
  void api?.isMaximized?.()?.then((value) => {
    if (active && !receivedEvent) onChange(value === true)
  }).catch(() => {})
  return () => {
    active = false
    unsubscribe?.()
  }
}
