// Calls `scheduleFit` when the terminal's host changes size or comes into view, and `onShown`
// each time it comes back into view after being hidden.
export function observeTerminalViewport(hostElement, scheduleFit, onShown = null) {
  const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleFit)
  let shown = true
  const visibilityObserver = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
    // One callback can carry several entries, oldest first: the last says whether the host is in view
    // now, and any hidden one before it means it was hidden in between.
    let returned = false
    for (const entry of entries) {
      if (entry.isIntersecting && !shown) returned = true
      shown = entry.isIntersecting === true
    }
    if (!shown) return
    scheduleFit()
    if (returned) onShown?.()
  })
  sizeObserver?.observe(hostElement)
  visibilityObserver?.observe(hostElement)
  return () => {
    sizeObserver?.disconnect()
    visibilityObserver?.disconnect()
  }
}
