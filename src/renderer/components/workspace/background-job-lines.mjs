export const BACKGROUND_JOB_LIST_LIMIT = 4
export const BACKGROUND_JOB_PREVIEW_CHARS = 80

function identity(_key, options = {}) {
  return String(options.defaultValue || '').replace(/\{\{(\w+)\}\}/g, (_match, name) => String(options[name] ?? ''))
}

function commandLine(job, t) {
  const program = String(job?.program || '').trim()
    || t('core:backgroundJobsNotice.unknownProgram', { defaultValue: 'command' })
  const command = String(job?.command || job?.commandPreview || '').trim()
  const preview = command.length > BACKGROUND_JOB_PREVIEW_CHARS
    ? `${command.slice(0, BACKGROUND_JOB_PREVIEW_CHARS)}…`
    : command
  // "node: node -e …" says the program twice; show the command alone when it starts with it.
  if (preview && preview.toLowerCase().startsWith(`${program.toLowerCase()} `)) return preview
  return preview ? `${program}: ${preview}` : program
}

// A literal command preview (a string, shown in monospace), or the model's stated reason with the
// command under it, as the Commands panel names a job: { text, plain: true, command }.
function jobItem(job, t) {
  const line = commandLine(job, t)
  const reason = String(job?.reason || '').trim()
  return reason ? { text: reason, plain: true, command: line } : line
}

// The line that stands for the commands past the cap, in prose.
function moreNote(count, threads, t) {
  const text = threads > 0
    ? t('core:backgroundJobsNotice.moreInThreads', {
      defaultValue: '{{count}} more in {{others}} other threads. See them all in the Commands panel.', count, others: threads,
    })
    : t('core:backgroundJobsNotice.more', { defaultValue: '{{count}} more. See them all in the Commands panel.', count })
  return { text, plain: true, note: true }
}

/** Job items, capped, with a note counting the rest. */
export function formatBackgroundJobItems(jobs = [], { t = identity, limit = BACKGROUND_JOB_LIST_LIMIT } = {}) {
  const rows = Array.isArray(jobs) ? jobs : []
  const shown = rows.slice(0, Math.max(1, limit)).map((job) => jobItem(job, t))
  const hidden = rows.length - shown.length
  if (hidden > 0) shown.push(moreNote(hidden, 0, t))
  return shown
}

function threadHeading(job) {
  // Titles are often a first prompt ending in punctuation; drop it before the separator.
  const title = String(job?.threadTitle || '').trim().replace(/[.:;,!?…\s]+$/u, '')
  const clipped = title.length > 60 ? `${title.slice(0, 60)}…` : title
  return [clipped, String(job?.projectName || '').trim()].filter(Boolean).join(' · ')
}

/**
 * The quit dialog's sections: the newest jobs up to the cap, grouped under "thread · project" when
 * they come from more than one thread, then a note for the rest that counts the threads not shown.
 */
export function backgroundJobQuitSections(jobs = [], { t = identity, limit = BACKGROUND_JOB_LIST_LIMIT } = {}) {
  const rows = Array.isArray(jobs) ? jobs : []
  const threadOf = (job) => String(job?.threadId || '')
  const shown = rows.slice(0, Math.max(1, limit))
  const hidden = rows.slice(shown.length)
  const grouped = new Set(rows.map(threadOf)).size > 1
  const sections = []
  if (!grouped) {
    if (shown.length > 0) sections.push({ items: shown.map((job) => jobItem(job, t)) })
  } else {
    const byThread = new Map()
    for (const job of shown) {
      if (!byThread.has(threadOf(job))) {
        const section = { heading: threadHeading(job), group: true, items: [] }
        byThread.set(threadOf(job), section)
        sections.push(section)
      }
      byThread.get(threadOf(job)).items.push(jobItem(job, t))
    }
  }
  if (hidden.length > 0) {
    const shownThreads = new Set(shown.map(threadOf))
    const otherThreads = grouped ? new Set(hidden.map(threadOf).filter((id) => id && !shownThreads.has(id))).size : 0
    sections.push({ items: [moreNote(hidden.length, otherThreads, t)] })
  }
  return sections
}

/** Structured dialog details keep command text separate from translated prose. */
export function backgroundJobsDialogDetails(jobs, t = identity, willStop = true) {
  const rows = Array.isArray(jobs) ? jobs : []
  const section = (jobs, heading) => ({ heading, items: formatBackgroundJobItems(jobs, { t }) })
  return { detailSections: (willStop ? [
    section(rows.filter((job) => job?.canStop !== false), t('core:workspaceDisposal.backgroundJobsWillStop', { defaultValue: 'These background commands will be stopped:' })),
    section(rows.filter((job) => job?.canStop === false), t('core:workspaceDisposal.backgroundJobsKeepRunning', { defaultValue: 'ADDOM cannot stop these, so they will keep running:' })),
  ] : [section(rows, t('core:workspaceDisposal.backgroundJobsStillRunning', { defaultValue: 'Still running:' }))]).filter((section) => section.items.length > 0) }
}
