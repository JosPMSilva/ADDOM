import path from 'node:path'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { getUserDataPath } from '../platform/electron-app.mjs'

export function resolveManagedPlanStorageRoot(userDataPath = '') {
  return path.resolve(String(userDataPath || getUserDataPath()).trim(), 'managed-plans')
}

export function isManagedPlanStoragePath(filePath = '', { userDataPath = '' } = {}) {
  const candidate = String(filePath || '').trim()
  if (!candidate) return false
  const root = resolveManagedPlanStorageRoot(userDataPath)
  const absolute = path.resolve(candidate)
  const relative = path.relative(root, absolute)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export function isCurrentThreadPlanDocument(filePath = '', { projectFolder = '', threadId = '', userDataPath = '' } = {}) {
  if (!filePath || !projectFolder || !String(threadId).trim()) return false
  const hash = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 24)
  try {
    const root = fs.realpathSync.native(resolveManagedPlanStorageRoot(userDataPath))
    const scope = path.join(root, `${hash(path.resolve(projectFolder))}-${hash(String(threadId).trim())}`)
    const actual = fs.realpathSync.native(path.resolve(filePath))
    const relative = path.relative(scope, actual)
    return !path.isAbsolute(relative) && /^[a-z0-9_.-]+\.md$/i.test(relative) && fs.statSync(actual).isFile()
  } catch { return false }
}
