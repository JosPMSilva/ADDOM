// Drives queued attempts until a condition holds. Work queued while executions run
// (a child spawned mid-turn) wakes every waiting pump, so it starts without waiting
// for a running execution to settle.
export function createManagedPump({ activeExecutions, claimNext, launch, canWaitForSlot = () => false } = {}) {
  const waiters = new Set()

  function wake() {
    for (const resolve of [...waiters]) resolve()
    waiters.clear()
  }

  async function pumpUntil(predicate) {
    while (!predicate()) {
      let claimed = false
      while (true) {
        const entry = claimNext()
        if (!entry) break
        claimed = true
        launch(entry)
      }
      if (predicate()) return
      if (activeExecutions.size > 0 || canWaitForSlot()) {
        let resolveWake = null
        const woken = new Promise((resolve) => {
          resolveWake = resolve
          waiters.add(resolve)
        })
        let timer
        const poll = canWaitForSlot() ? new Promise(resolve => { timer = setTimeout(resolve, 100) }) : new Promise(() => {})
        await Promise.race([...activeExecutions.values(), woken, poll])
        clearTimeout(timer)
        waiters.delete(resolveWake)
        continue
      }
      if (!claimed) throw new TypeError('Managed agent scheduler stalled with unfinished work')
    }
  }

  return Object.freeze({ pumpUntil, wake })
}
