import { getSettings } from '../settings.mjs'
import { createAutomationRunner } from './automation-runner.mjs'
import * as store from './automation-store.mjs'

const QUIT_WAIT_MS = 3000
let runner = null
let notifyWindow = () => {}

export const automationRunner = () => runner
export const automationsChanged = () => notifyWindow()

/** Sets automations up. They start once the window is there and the key store has been read. */
export function registerAutomations({ turns, keysReady, onWake, send }) {
  const onChange = () => send('automations:changed', {})
  notifyWindow = onChange
  runner = createAutomationRunner({
    store, turns, onChange, dailyLimitMs: () => getSettings().automationDailyLimitHours * 60 * 60 * 1000,
    onEnded: ({ automation, run, paused }) => send('automations:ended', { automation, run, paused }),
    onMissed: ({ automation, run }) => send('automations:ended', { automation, run, paused: false }),
  })
  let started = false
  return {
    runner,
    onChange,
    async start() {
      if (started) return
      started = true
      await keysReady()
      await runner.start()
      onWake(() => { void runner.check() })
    },
  }
}

/** Quitting stops the running one, with its commands, before anything else is put away. */
export async function closeAutomations() {
  if (!runner) return
  let timer = null
  await Promise.race([runner.close(), new Promise((resolve) => { timer = setTimeout(resolve, QUIT_WAIT_MS) })])
  clearTimeout(timer)
}
