import crypto from 'node:crypto'
import os from 'node:os'
import { getUserDataPath } from '../platform/electron-app.mjs'

const CAPTURE_KEYS = new Set(['contextEvidence', 'assistantNativeCapture', 'modelHistorySnapshot'])
const sha256 = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')

function pathPattern(value) {
  return String(value || '').split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
}

// A tool capture is hash-covered, so it is never edited in place: its neutral message is rewritten
// and hashed again only when the old hash held, and its native provider parts travel verbatim or
// not at all. Left behind, they are named so the import can disclose the loss.
function portableCapture(value, rewrite) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return rewrite(value)
  const { message, messageHash, native, ...rest } = value
  const next = rewrite(rest)
  if (message !== undefined) next.message = rewrite(message)
  if (messageHash !== undefined) {
    next.messageHash = messageHash === sha256(message) ? sha256(next.message) : messageHash
  }
  if (native !== undefined) {
    if (JSON.stringify(rewrite(native)) === JSON.stringify(native)) next.native = native
    else {
      next.nativeOmitted = 'local_paths'
      if (next.nativeReasoning) next.nativeReasoning = { version: 1, state: 'not_portable' }
    }
  }
  return next
}

// Portable transcripts retain project-relative targets, never runtime directories.
// Attachment bytes remain intact; only their event references are rewritten.
export function makeThreadExportPortable(payload, { projectPath = '', userDataPath = getUserDataPath(), homePath = os.homedir() } = {}) {
  const roots = [
    [projectPath, ''], [userDataPath, '[local]'], [homePath, '[local]'],
  ].filter(([root]) => root).sort(([a], [b]) => b.length - a.length)
  const mirrorPattern = new RegExp(`${pathPattern(userDataPath)}[\\\\/]attachment-agent-mirrors[\\\\/]projects[\\\\/][^\\\\/]+[\\\\/]threads[\\\\/][^\\\\/]+[\\\\/]files[\\\\/]([^\\\\/;"'\\r\\n]+)`, 'gi')
  const rewrite = (value) => {
    if (typeof value === 'string') {
      if (/^\s*[[{"]/.test(value)) {
        try {
          const decoded = JSON.parse(value)
          const rewritten = rewrite(decoded)
          if (JSON.stringify(decoded) !== JSON.stringify(rewritten)) return JSON.stringify(rewritten)
        } catch { /* Ordinary transcript text may begin with JSON punctuation. */ }
      }
      if (projectPath) {
        const projectPrefix = new RegExp(`^(?:file:\\/\\/\\/)?${pathPattern(projectPath)}[\\\\/]+`, 'i')
        if (projectPrefix.test(value)) return value.replace(projectPrefix, '').replaceAll('\\', '/')
      }
      let result = value.replace(mirrorPattern, (_match, name) => `attachments/${name}`)
      for (const [root, replacement] of roots) {
        result = result.replace(new RegExp(`${pathPattern(root)}(?=[\\\\/]|$)`, 'gi'), replacement)
      }
      if (projectPath && new RegExp(`^${pathPattern(projectPath)}[\\\\/]`, 'i').test(value)) return result.replace(/^[\\/]+/, '').replaceAll('\\', '/')
      return result
    }
    if (Array.isArray(value)) return value.map(rewrite)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value)
      .map(([key, child]) => [key, key === 'data' || key === 'dataChunks' ? child
        : CAPTURE_KEYS.has(key) ? portableCapture(child, rewrite) : rewrite(child)]))
  }
  return rewrite(payload)
}
