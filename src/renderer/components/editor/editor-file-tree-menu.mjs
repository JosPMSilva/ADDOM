// Context menu entries for a row in the editor file tree. A '-' entry is a separator.
export const FILE_TREE_MENU_SEPARATOR = '-'

export function buildFileTreeMenuItems(node = {}) {
  const lead = node?.type === 'dir'
    ? ['create_file', 'create_directory']
    : (node?.isText ? ['open'] : ['open', 'open_external'])
  return [...lead, FILE_TREE_MENU_SEPARATOR, 'reveal', 'copy_path', 'copy_relative_path',
    FILE_TREE_MENU_SEPARATOR, 'rename', 'delete']
}

export const FILE_TREE_MENU_LABEL_KEYS = Object.freeze({
  open: 'core:editorBrowser.open',
  open_external: 'core:composerReferences.openExternal',
  create_file: 'core:editorBrowser.newFile',
  create_directory: 'core:editorBrowser.newFolder',
  reveal: 'core:editorBrowser.revealInExplorer',
  copy_path: 'core:editorBrowser.copyPath',
  copy_relative_path: 'core:editorBrowser.copyRelativePath',
  rename: 'core:editorBrowser.rename',
  delete: 'core:editorBrowser.delete',
})

export const FILE_TREE_MENU_ICONS = Object.freeze({
  open: 'file',
  open_external: 'arrow-square-out',
  create_file: 'file-plus',
  create_directory: 'folder-plus',
  reveal: 'folder-open',
  copy_path: 'copy',
  copy_relative_path: 'path',
  rename: 'pencil-simple',
  delete: 'trash',
})

// Where a new file or folder starts: in the folder of the given tree row, as a path prefix.
export function newEntryFolderPrefix(node = null) {
  const path = String(node?.path || '')
  const folder = node?.type === 'dir' ? path : path.replace(/[^/]*$/, '').replace(/\/$/, '')
  return folder ? `${folder}/` : ''
}

// Absolute path for "Copy path", written with the project folder's own separator.
export function resolveFileTreeAbsolutePath(projectFolder = '', relativePath = '') {
  const root = String(projectFolder || '').replace(/[\\/]+$/, '')
  const relative = String(relativePath || '').replace(/^[\\/]+/, '')
  if (!root) return relative
  const separator = root.includes('\\') || /^[a-z]:/i.test(root) ? '\\' : '/'
  const join = (value) => value.replace(/[\\/]+/g, separator)
  return relative ? `${join(root)}${separator}${join(relative)}` : join(root)
}
