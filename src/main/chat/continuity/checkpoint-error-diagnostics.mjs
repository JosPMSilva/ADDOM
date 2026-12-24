const HOST_ERRORS = new Set(['Context checkpoint not found in this thread', 'Context checkpoint row cannot be read',
  'Context checkpoint format is unknown',
  'Unexpected context source receipt', 'Invalid context source coverage', 'Incomplete context source coverage',
  'Context source checksum mismatch'])

// Do not log arbitrary thrown text: database triggers and adapters can embed
// source bodies in their messages. Only host validation paths are safe to echo.
export function checkpointErrorDiagnostics(error, reason) {
  const name = ['Error', 'TypeError', 'RangeError', 'SqliteError'].includes(error?.name) ? error.name : 'Error'
  const code = /^SQLITE_[A-Z_]+$/.test(error?.code || '') ? error.code : null
  const raw = typeof error?.message === 'string' ? error.message : ''
  const hostPath = /^Canonical root event payload\.timeline\.meta\.summaryUsage(?:\.[a-zA-Z]+|\[\d+\])+ must be JSON-compatible$/
  const message = HOST_ERRORS.has(raw) || hostPath.test(raw) ? raw
    : code ? `SQLite checkpoint operation failed (${code}).`
      : 'Checkpoint operation failed; untrusted error text omitted.'
  const diagnostics = { checkpointError: { name, code, message } }
  console.error('[context-checkpoint]', { reason, ...diagnostics })
  return diagnostics
}
