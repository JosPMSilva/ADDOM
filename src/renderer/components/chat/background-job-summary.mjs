import { normalizeBackgroundCommandMetadata } from '../../../common/background-command-display.mjs'

function text(value) {
  return String(value ?? '').trim()
}

/**
 * One line describing a local background job: its command when ADDOM still has it, otherwise the
 * program it runs (a job recovered after a restart keeps no command text), plus listening ports.
 */
export function formatBackgroundJobSummary(t, job = {}) {
  const { program, ports } = normalizeBackgroundCommandMetadata(job)
  const base = job.recovered === true
    ? (program
      ? t('core:backgroundJobs.recoveredProgram', { program, defaultValue: 'Recovered: {{program}}' })
      : t('core:backgroundJobs.recoveredUnknown', { defaultValue: 'Recovered background command' }))
    : text(job.commandPreview) || text(job.command) || program
  // A port the command line already shows (python -m http.server 8765) isn't repeated after it.
  const newPorts = ports.filter(port => !new RegExp(`(^|\\D)${port}(\\D|$)`).test(base))
  const portText = newPorts.length > 0
    ? t('core:backgroundJobs.listeningPorts', { ports: newPorts.join(', '), defaultValue: 'port {{ports}}' })
    : ''
  return [base, portText].filter(Boolean).join(' · ')
}
