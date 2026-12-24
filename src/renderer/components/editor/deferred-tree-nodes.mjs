/**
 * Helpers for file-tree folders the main process leaves collapsed (dependency or build
 * output, or folders beyond the eager listing budget). They load one level on expand.
 */

export function findTreeNode(tree = [], nodePath = '') {
  const target = String(nodePath || '')
  if (!target) return null
  let level = Array.isArray(tree) ? tree : []
  while (level.length > 0) {
    const match = level.find((node) => node?.path === target || target.startsWith(`${node?.path}/`))
    if (!match) return null
    if (match.path === target) return match
    level = Array.isArray(match.children) ? match.children : []
  }
  return null
}

/** Returns a new tree with `patch` merged into the node at `nodePath`; untouched branches keep identity. */
export function patchTreeNode(tree = [], nodePath = '', patch = {}) {
  const target = String(nodePath || '')
  let changed = false
  const visit = (nodes) => nodes.map((node) => {
    if (node?.path === target) {
      changed = true
      return { ...node, ...patch }
    }
    if (node?.type === 'dir' && Array.isArray(node.children) && target.startsWith(`${node.path}/`)) {
      const children = visit(node.children)
      return children === node.children ? node : { ...node, children }
    }
    return node
  })
  const next = visit(Array.isArray(tree) ? tree : [])
  return changed ? next : tree
}

/** Trailing marker for entries a very wide folder did not list. */
export function isOmittedEntriesNode(node = null) {
  return node?.type === 'omitted'
}

export function isDeferredTreeNode(node = null) {
  return node?.type === 'dir' && node?.deferred === true
}

/** Expanded folders that came back collapsed after a full tree refresh. */
export function collectExpandedDeferredPaths(tree = [], expandedDirs = new Set()) {
  const paths = []
  for (const dirPath of expandedDirs || []) {
    if (isDeferredTreeNode(findTreeNode(tree, dirPath))) paths.push(dirPath)
  }
  // Parents first so a nested expanded folder is found once its parent has loaded.
  return paths.sort((left, right) => left.split('/').length - right.split('/').length)
}
