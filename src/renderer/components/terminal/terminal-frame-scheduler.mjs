// Runs the callback once on the next animation frame, or on the next tick where frames are unavailable.
// Scheduling again before it runs replaces the pending run.
export function createAnimationFrameScheduler(callback) {
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    let frameId = 0
    return {
      schedule() {
        if (frameId) window.cancelAnimationFrame(frameId)
        frameId = window.requestAnimationFrame(() => {
          frameId = 0
          callback()
        })
      },
      cancel() {
        if (!frameId) return
        window.cancelAnimationFrame(frameId)
        frameId = 0
      },
    }
  }

  let timeoutId = null
  return {
    schedule() {
      if (timeoutId !== null) clearTimeout(timeoutId)
      timeoutId = setTimeout(() => {
        timeoutId = null
        callback()
      }, 0)
    },
    cancel() {
      if (timeoutId === null) return
      clearTimeout(timeoutId)
      timeoutId = null
    },
  }
}
