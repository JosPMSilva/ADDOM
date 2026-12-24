export function buildRoleModelOptions(models = [], selectedModel = '', search = '') {
  const rows = Array.isArray(models) ? models : []
  const selected = String(selectedModel || '').trim()
  const options = !selected || rows.some((row) => row.id === selected)
    ? rows : [{ id: selected, label: selected, group: 'Custom' }, ...rows]
  const query = String(search || '').trim().toLowerCase()
  if (!query) return options
  return options.filter((row) => row.id === selected
    || [row.id, row.label, row.group].join(' ').toLowerCase().includes(query))
}
