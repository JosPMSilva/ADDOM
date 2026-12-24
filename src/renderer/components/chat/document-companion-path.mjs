import { create } from 'zustand'
import { resolveDocumentCompanionReferencePath } from './evidence-file-navigation.mjs'

/**
 * Where each open document lives, by its panel key. The document view writes it once it knows
 * (a plan's project copy, or the file itself); the dock header reads it, so the path sits in the
 * title's hover card and the tab menu instead of taking a row above the document.
 */
export const useDocumentCompanionPathStore = create((set) => ({
  paths: {},
  setPath: (viewKey, path) => set((state) => {
    const key = String(viewKey || '')
    const value = String(path || '').trim()
    if (!key || (state.paths[key] || '') === value) return state
    const paths = { ...state.paths }
    if (value) paths[key] = value
    else delete paths[key]
    return { paths }
  }),
}))

/**
 * What a document's hover card shows: its name, and below it the file it lives in, led by the path's
 * own separator (`\plan.md`) so it reads as the end of a path. The copy button copies the full path.
 */
export function documentHoverText(label = '', path = '') {
  const full = String(path || '').trim()
  const name = full.split(/[\\/]/).filter(Boolean).pop() || ''
  const sep = full.includes('\\') ? '\\' : '/'
  return [String(label || '').trim(), name ? `${sep}${name}` : ''].filter(Boolean).join('\n')
}

function isAbsolutePath(value = '') {
  return /^(?:[a-zA-Z]:[\\/]|[\\/])/.test(value)
}

// Joins a project-relative path onto its folder with the folder's own separator, so the result
// pastes straight into the file manager or a shell.
function joinProjectPath(root = '', relative = '') {
  const folder = String(root || '').trim()
  const rel = String(relative || '').trim().replace(/^\.[\\/]/, '')
  if (!rel || isAbsolutePath(rel) || !folder) return rel
  const sep = folder.includes('\\') ? '\\' : '/'
  return `${folder.replace(/[\\/]+$/, '')}${sep}${rel.replace(/[\\/]+/g, sep)}`
}

/**
 * The full path a document's header shows and copies. A plan shows its copy in the project, where
 * it can be found again, and its managed file only when it has no copy; any other document shows
 * its own file inside its project folder.
 */
export function resolveDocumentShownPath(view = {}, document = null, projectPath = '') {
  if (String(view?.sourceKind || '') === 'managed_plan') {
    const copy = String(document?.projectCopyPath || '').trim()
    return copy ? joinProjectPath(view?.projectRoot, copy) : String(document?.filePath || '').trim()
  }
  return joinProjectPath(projectPath, resolveDocumentCompanionReferencePath(view) || view?.filePath)
}
