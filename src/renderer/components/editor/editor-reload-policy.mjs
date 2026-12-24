import { normalizeFsPath } from './editor-panel-state-helpers.mjs'

// Notifications about files ADDOM itself wrote never justify replacing a buffer that holds unsaved edits:
// a dirty tab is flagged for the user's decision instead of being overwritten.

export function planArtifactUpdateReload(payload = {}, projectFolder = '') {
  const filePath = String(payload?.filePath || '').trim().split('\\').join('/')
  const activeProject = normalizeFsPath(projectFolder)
  if (!filePath || !activeProject) return null
  const eventProject = normalizeFsPath(payload?.projectPath || '')
  if (eventProject && eventProject !== activeProject) return null
  return {
    filePath,
    options: { force: false, markExternalOnDirty: true, source: 'artifact' },
  }
}

export function planEditorSaveReload(payload = {}, projectFolder = '') {
  const filePath = String(payload?.filePath || '').trim()
  const source = String(payload?.source || '').trim().toLowerCase()
  if (!filePath || source !== 'editor-save') return null
  const activeProject = normalizeFsPath(projectFolder)
  const eventProject = normalizeFsPath(payload?.projectPath || '')
  if (!activeProject || (eventProject && eventProject !== activeProject)) return null
  return { filePath, options: { force: false } }
}
