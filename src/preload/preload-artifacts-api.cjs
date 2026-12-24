function createArtifactsApi(deps) {
  const {
    invokeVersioned,
    subVersioned,
    asTrimmedString,
    asPlainObject,
    asStringArray,
  } = deps

  return {
    listFiles: (project, options = {}) => invokeVersioned('artifacts:listFiles', {
      project: asTrimmedString(project),
      threadId: asTrimmedString(asPlainObject(options).threadId),
    }),
    listRevisions: (project, filePath) => invokeVersioned('artifacts:listRevisions', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
    }),
    getRevision: (id, project = '', filePath = '') => invokeVersioned('artifacts:getRevision', {
      id: asTrimmedString(id),
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
    }),
    changedOnDisk: (project, filePath) => invokeVersioned('artifacts:changedOnDisk', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
    }),
    getLatestForFiles: (project, filePaths = []) => invokeVersioned('artifacts:getLatestForFiles', {
      project: asTrimmedString(project),
      filePaths: asStringArray(filePaths),
    }),
    rollback: (project, filePath, revId) => invokeVersioned('artifacts:rollback', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
      revId: asTrimmedString(revId),
    }),
    applyToDisk: (project, filePath, revId) => invokeVersioned('artifacts:applyToDisk', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
      revId: asTrimmedString(revId),
    }),
    undoFileChange: (project, fileChange = {}) => {
      const source = asPlainObject(fileChange)
      return invokeVersioned('artifacts:undoFileChange', {
        project: asTrimmedString(project),
        filePath: asTrimmedString(source.filePath),
        newRevId: asTrimmedString(source.newRevId),
        prevRevId: asTrimmedString(source.prevRevId),
        changeType: asTrimmedString(source.changeType),
      })
    },
    undoTurnFileChanges: (project, changes = []) => invokeVersioned('artifacts:undoTurnFileChanges', { project, changes }),
    deleteFile: (project, filePath) => invokeVersioned('artifacts:deleteFile', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
    }),
    deleteRevision: (project, filePath, id) => invokeVersioned('artifacts:deleteRevision', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(filePath),
      id: asTrimmedString(id),
    }),
    requestMergeProposal: (project, opts = {}) => invokeVersioned('artifacts:requestMergeProposal', {
      project: asTrimmedString(project),
      conflictBaseRevId: asTrimmedString(opts.conflictBaseRevId),
      conflictActualRevId: asTrimmedString(opts.conflictActualRevId),
      newRevId: asTrimmedString(opts.newRevId),
      filePath: asTrimmedString(opts.filePath),
      providerId: asTrimmedString(opts.providerId),
      model: asTrimmedString(opts.model),
    }),
    applyMergeResolution: (project, opts = {}) => invokeVersioned('artifacts:applyMergeResolution', {
      project: asTrimmedString(project),
      filePath: asTrimmedString(opts.filePath),
      mergedContent: typeof opts.mergedContent === 'string' ? opts.mergedContent : '',
      conflictId: asTrimmedString(opts.conflictId),
      conflictBaseRevId: asTrimmedString(opts.conflictBaseRevId),
      conflictActualRevId: asTrimmedString(opts.conflictActualRevId),
      newRevId: asTrimmedString(opts.newRevId),
    }),
    onUpdated: (cb) => subVersioned('artifacts:updated', cb),
  }
}

module.exports = {
  createArtifactsApi,
}
