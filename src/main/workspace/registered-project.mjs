import path from 'node:path'
import { listProjectPaths } from './workspace-store.mjs'

export function isRegisteredProjectPath(project = '', listProjectsImpl = listProjectPaths) {
  const rawCandidate = String(project || '').trim()
  if (!rawCandidate || typeof listProjectsImpl !== 'function') return false
  const candidate = path.resolve(rawCandidate)
  const normalizedCandidate = process.platform === 'win32' ? candidate.toLowerCase() : candidate
  return listProjectsImpl().some((entry) => {
    const rawConfigured = String(entry?.path || '').trim()
    if (!rawConfigured) return false
    const configured = path.resolve(rawConfigured)
    const normalizedConfigured = process.platform === 'win32' ? configured.toLowerCase() : configured
    return normalizedConfigured === normalizedCandidate
  })
}
