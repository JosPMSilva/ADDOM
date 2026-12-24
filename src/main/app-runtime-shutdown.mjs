import { shutdownManagedAgentRuntimeIfActive } from './agents/managed-agent-runtime-singleton.mjs'
import { persistBackgroundCommandsForShutdown } from './tools/command-tools-background.mjs'
import { disposeForegroundJobSupervisor } from './tools/windows-foreground-job-supervisor.mjs'
import { stopAllBackgroundHelpers } from './chat/background-helper-runs.mjs'

export async function prepareAppRuntimeShutdown(chatRunRegistry = null) {
  const results = await Promise.allSettled([
    persistBackgroundCommandsForShutdown(),
    chatRunRegistry?.interruptAndWait({}, { reason: 'Application quit.' }),
    stopAllBackgroundHelpers(),
    shutdownManagedAgentRuntimeIfActive('application_quit'),
  ])
  if (process.platform === 'win32') {
    await disposeForegroundJobSupervisor({ keepRunningLeftovers: true }).catch(() => {})
  }
  return {
    ok: results.every(result => result.status === 'fulfilled'
      && result.value?.ok !== false && !result.value?.timedOut),
    results,
  }
}
