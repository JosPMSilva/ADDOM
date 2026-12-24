import { createAbortError } from '../utils/abort-error.mjs'

// SDK result promises can remain pending after a broken connection, even after
// their request signal aborts. Own settlement and detach the listener on either path.
export function awaitProviderStreamResult(promise, signal = null) {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener('abort', onAbort)
    function onAbort() {
      cleanup()
      reject(signal.reason || createAbortError())
    }
    Promise.resolve(promise).then(
      (value) => {
        cleanup()
        resolve(value)
      },
      (error) => {
        cleanup()
        reject(error)
      },
    )
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}
