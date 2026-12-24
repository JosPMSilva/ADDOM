// An approved plan's steps are a copy of Execute's task list, which already caps the count and
// length; the record keeps each step's text, status and a positional id.
function normalizeStatus(value = '') {
  const normalized = String(value || '').trim().toLowerCase()
  return normalized === 'completed' || normalized === 'in_progress' ? normalized : 'pending'
}

export function normalizeTasks(tasks = []) {
  return (Array.isArray(tasks) ? tasks : [])
    .map((raw) => ({ content: String(raw?.content || '').trim(), status: normalizeStatus(raw?.status) }))
    .filter((task) => task.content)
    .map((task, index) => ({ id: `task_${index + 1}`, ...task }))
}
