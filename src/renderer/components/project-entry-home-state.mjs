// What the launch screen offers, from what is already known: the setup steps still to do, or a
// thread to go back to. Pure, so the choices can be tested without the renderer.

export function resolveMostRecentProject(projects = []) {
  let recent = null
  for (const project of Array.isArray(projects) ? projects : []) {
    if (!project?.id) continue
    if (!recent || Number(project.lastWorkedAt || 0) > Number(recent.lastWorkedAt || 0)) recent = project
  }
  return recent
}

// Projects by last work, newest first.
export function projectsByRecentWork(projects = []) {
  return (Array.isArray(projects) ? projects : [])
    .filter((project) => project?.id)
    .sort((left, right) => Number(right.lastWorkedAt || 0) - Number(left.lastWorkedAt || 0))
}

export function filterProjectsByName(projects = [], query = '') {
  const needle = String(query || '').trim().toLocaleLowerCase()
  if (!needle) return projects
  return projects.filter((project) => String(project?.name || '').toLocaleLowerCase().includes(needle))
}

function threadHasContent(thread) {
  return Boolean(String(thread?.previewText || '').trim()) || thread?.hasPrompt === true
}

// The project's open thread when it has messages, else its latest thread with messages.
export function pickResumeThread(project = null, threads = []) {
  const rows = (Array.isArray(threads) ? threads : []).filter((thread) => thread?.id && !thread.archived && !thread.quietAutomationRun && threadHasContent(thread))
  if (!project?.id || rows.length === 0) return null
  const active = rows.find((thread) => thread.id === project.activeThreadId)
  if (active) return active
  return rows.reduce((latest, thread) => (resumeTimestamp(thread) > resumeTimestamp(latest) ? thread : latest))
}

export function resumeTimestamp(thread = null) {
  return Number(thread?.lastEventAt || 0) || Number(thread?.updatedAt || 0)
}

// The two setup steps for first use: connect a model, then open a project folder.
// Each is 'done', 'active' (the one to do now) or 'upcoming'; only one step is active.
export function resolveSetupSteps({ usableProviderCount = 0, hasProjects = false } = {}) {
  const model = usableProviderCount > 0 ? 'done' : 'active'
  const folder = hasProjects ? 'done' : model === 'done' ? 'active' : 'upcoming'
  const remaining = [model, folder].filter((step) => step !== 'done').length
  return { model, folder, remaining }
}

// Up to two provider names, then a count of the rest.
export function summarizeReadyProviders(names = [], formatList = (items) => items.join(', ')) {
  const clean = (Array.isArray(names) ? names : []).map((name) => String(name || '').trim()).filter(Boolean)
  if (clean.length === 0) return ''
  const shown = formatList(clean.slice(0, 2))
  return clean.length > 2 ? `${shown} +${clean.length - 2}` : shown
}
