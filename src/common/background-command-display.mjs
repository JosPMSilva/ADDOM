// Display-only observations. These never grant ownership or stop authority.
export function normalizeBackgroundJobProgram(value) {
  const name = String(value ?? '').trim()
  return /^[A-Za-z0-9._+-]{1,64}$/.test(name) ? name : ''
}

export function normalizeBackgroundJobPorts(value) {
  return [...new Set((Array.isArray(value) ? value : [])
    .filter((port) => Number.isInteger(port) && port > 0 && port <= 65535))].sort((a, b) => a - b).slice(0, 8)
}

export function normalizeBackgroundCommandMetadata(value = {}) {
  return { program: normalizeBackgroundJobProgram(value?.program), ports: normalizeBackgroundJobPorts(value?.ports) }
}

export function formatBackgroundCommandDisplay(value = {}) {
  const { program, ports } = normalizeBackgroundCommandMetadata(value)
  return program ? `${program}${ports.length ? ` · ${ports.map((port) => `:${port}`).join(', ')}` : ''}` : ''
}
