const TIMED_OUT = Symbol('timed out')

function waitWithTimeout(promise, timeoutMs) {
  const boundedMs = Math.max(1, Number(timeoutMs) || 1)
  let timer = null
  return Promise.race([
    Promise.resolve(promise),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), boundedMs)
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer)
  })
}

export function createAppQuitCoordinator({
  app,
  prepareRuntime = async () => {},
  closeResources = async () => {},
  authorizeExit = async () => true,
  timeoutMs = 7000,
} = {}) {
  if (!app || typeof app.quit !== 'function') {
    throw new Error('An Electron app with quit() is required.')
  }

  let preparationPromise = null
  let readyToExit = false
  let quitRequested = false

  const prepareForExit = () => {
    if (preparationPromise) return preparationPromise
    preparationPromise = (async () => {
      if (await authorizeExit() !== true) return false
      let preparationError = null
      let preparationSettled = true
      try {
        const outcome = await waitWithTimeout(Promise.resolve().then(() => prepareRuntime()), timeoutMs)
        preparationSettled = outcome !== TIMED_OUT && outcome?.ok !== false && !outcome?.timedOut
      } catch (error) {
        preparationError = error
        preparationSettled = false
      }

      try {
        // After a timeout, owners may still write: resources they use must stay open
        // until the process exits rather than close underneath them.
        await closeResources({ preparationSettled })
      } finally {
        readyToExit = true
      }

      if (preparationError) throw preparationError
      return true
    })().finally(() => {
      if (!readyToExit) preparationPromise = null
    })
    return preparationPromise
  }

  const handleBeforeQuit = (event) => {
    if (readyToExit) return
    event?.preventDefault?.()
    if (quitRequested) return
    quitRequested = true
    prepareForExit()
      .then((allowed) => { if (allowed) app.quit() })
      .catch(() => { if (readyToExit) app.quit() })
      .finally(() => { quitRequested = false })
  }

  return {
    handleBeforeQuit,
    prepareForExit,
    isReadyToExit: () => readyToExit,
  }
}
