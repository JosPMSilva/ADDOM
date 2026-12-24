import { syncBuiltinESMExports } from 'node:module'

export const flushClockJobs = () => new Promise(resolve => setImmediate(resolve))

export function enableControlledClock(t, now = Date.now()) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  // Synchronize named timer bindings before importing a clock-scoped fixture.
  // Callbacks captured at module initialization must be loaded inside this scope.
  syncBuiltinESMExports()
  // Native AbortSignal timers otherwise keep running on wall time.
  t.mock.method(AbortSignal, 'timeout', ms => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms).unref?.()
    return controller.signal
  })
  t.after(() => {
    t.mock.timers.reset()
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })
}
