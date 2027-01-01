function createFileApi({ invokeVersioned, subVersioned }) {
  return {
    listTree: (project) => invokeVersioned('file:listTree', { project }),
    listDirectory: (project, dirPath) => invokeVersioned('file:listDirectory', { project, dirPath }),
    findProjectFiles: (project, query = '') => invokeVersioned('file:findProjectFiles', { project, query }),
    searchProjectText: (project, query) => invokeVersioned('file:searchProjectText', { project, query }),
    // The composer's "@" picker: ranked project files and folders, ignored files left out.
    // filesOnly: files without folders, for the editor's quick open.
    suggestReferences: (project, query = '', options = {}) => invokeVersioned('file:suggestReferences', {
      project, query, filesOnly: options?.filesOnly === true,
    }),
    // Functions, classes and types by name, for the same picker.
    suggestSymbols: (project, query = '') => invokeVersioned('file:suggestSymbols', { project, query }),
    mutateEntry: (project, { action, filePath, newPath } = {}) => invokeVersioned('file:mutateEntry', {
      project, action, filePath, ...(newPath === undefined ? {} : { newPath }),
    }),
    readFile: (project, filePath) => invokeVersioned('file:readFile', { project, filePath }),
    embedMockupFiles: (project, html, threadId = '') => invokeVersioned('file:embedMockupFiles', { project, html, threadId }),
    // With lines { startLine, endLine }, only those lines of a text file.
    readAttachment: (project, filePath, lines = null) => invokeVersioned('file:readAttachment', {
      project, filePath, ...(lines ? { lines: { startLine: lines.startLine, endLine: lines.endLine } } : {}),
    }),
    openExternal: (project, filePath) => invokeVersioned('file:openExternal', { project, filePath }),
    revealEntry: (project, filePath) => invokeVersioned('file:revealEntry', { project, filePath }),
    saveFile: (project, filePath, content, encoding = '', expectedDiskRevision = '') => invokeVersioned('file:saveFile', {
      project,
      filePath,
      content,
      encoding,
      expectedDiskRevision,
    }),
    onTreeChanged: (cb) => subVersioned('file:tree-changed', cb),
    onExternalChange: (cb) => subVersioned('file:external-change', cb),
    onWatcherStatus: (cb) => subVersioned('file:watcher-status', cb),
  }
}

function createEditorApi({ invokeVersioned, asPlainObject }) {
  return {
    service: {
      syncDocument: (payload = {}) => invokeVersioned(
        'editor:service:sync-document',
        { ...asPlainObject(payload) },
      ),
      request: (payload = {}) => invokeVersioned(
        'editor:service:request',
        { ...asPlainObject(payload) },
      ),
      refreshRuntime: (payload = {}) => invokeVersioned(
        'editor:service:refresh-runtime',
        { ...asPlainObject(payload) },
      ),
    },
    requestInlineCompletion: (payload = {}) => invokeVersioned(
      'editor:request-inline-completion',
      { ...asPlainObject(payload) },
    ),
  }
}

module.exports = {
  createFileApi,
  createEditorApi,
}
