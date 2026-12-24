import { normalizeApplyPatchInput } from '../tools/apply-patch-core.mjs'
import { findProtectedRemoval } from '../tools/command-tools-delete-targets.mjs'
import { classifyPathAccess } from '../tools/path-guards.mjs'
import { isInTempFolder } from '../tools/protected-paths.mjs'

// What a file tool deletes or moves away, and where: a protected place is refused in every mode, and a place
// outside the project asks each time. Only Full access exempts the system temp folder.

export function normalizeFileMutationKind(value = '') {
  if (value && typeof value === 'object') value = value.type
  const normalized = String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (!normalized) return ''
  if (normalized === 'create' || normalized === 'created' || normalized === 'add' || normalized === 'added') return 'create'
  if (
    normalized === 'modify'
    || normalized === 'modified'
    || normalized === 'update'
    || normalized === 'updated'
    || normalized === 'edit'
    || normalized === 'edited'
    || normalized === 'apply'
    || normalized === 'applied'
    || normalized === 'patch'
  ) return 'modify'
  if (normalized === 'delete' || normalized === 'deleted' || normalized === 'remove' || normalized === 'removed') return 'delete'
  if (normalized === 'rename' || normalized === 'renamed' || normalized === 'move' || normalized === 'moved') return 'rename'
  if (
    normalized === 'rollback'
    || normalized === 'rolled_back'
    || normalized === 'revert'
    || normalized === 'reverted'
  ) return 'rollback'
  return normalized
}

function extractFileToolRemovedPaths(toolName, toolInput = {}) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  if (normalizedToolName === 'delete_file') return [String(input.path || '').trim()].filter(Boolean)
  if (normalizedToolName === 'rename_file') return [String(input.old_path || '').trim()].filter(Boolean)
  if (normalizedToolName === 'apply_artifact_revision') {
    if (input.operation_type === 'delete_file') return [String(input.path || '').trim()].filter(Boolean)
    if (input.operation_type === 'move_file') return [String(input.old_path || '').trim()].filter(Boolean)
    return []
  }
  if (normalizedToolName === 'apply_patch') {
    try {
      const normalized = normalizeApplyPatchInput({ toolInput: input })
      return (Array.isArray(normalized?.operations) ? normalized.operations : [])
        .filter((entry) => ['delete_file', 'move_file'].includes(String(entry?.type || '').trim().toLowerCase()))
        .map((entry) => String(entry?.path || '').trim())
        .filter(Boolean)
    } catch {
      return []
    }
  }
  if (normalizedToolName === 'file_change') {
    return (Array.isArray(input.changes) ? input.changes : []).flatMap((change) => {
      const kind = normalizeFileMutationKind(change?.kind ?? change?.type ?? change?.action ?? change?.op ?? change?.operation ?? '')
      if (kind === 'delete') return [String(change?.path || change?.filePath || change?.targetPath || '').trim()]
      if (kind === 'rename') return [String(change?.oldPath || change?.renamedFrom || change?.previousPath || '').trim()]
      return []
    }).filter(Boolean)
  }
  return []
}

export function analyzeFileToolRemovals(toolName, toolInput, projectFolder, { permissionMode = '' } = {}) {
  const outsideRemovedPaths = []
  const protectedRemovedPaths = []
  const hints = []
  for (const removedPath of extractFileToolRemovedPaths(toolName, toolInput)) {
    try {
      const access = classifyPathAccess(projectFolder, removedPath)
      const absolutePath = String(access.absolutePath || '').trim()
      const protectedPlace = absolutePath ? findProtectedRemoval(absolutePath) : null
      if (protectedPlace) {
        protectedRemovedPaths.push(absolutePath)
        hints.push(`Deleting or moving ${absolutePath} is refused in every permission mode: it is or holds a protected place (${protectedPlace.label}).`)
      } else if ((access.escapesProjectRoot || access.escapesProjectRootViaSymlink)
        && !(permissionMode === 'full_access' && isInTempFolder(absolutePath))) {
        outsideRemovedPaths.push(absolutePath || removedPath)
      }
    } catch {
      outsideRemovedPaths.push(removedPath)
    }
  }
  if (outsideRemovedPaths.length > 0) {
    hints.push(`Deletes or moves outside the project: ${outsideRemovedPaths.join(', ')}. This asks every time, in every permission mode.`)
  }
  return { outsideRemovedPaths, protectedRemovedPaths, hints }
}
