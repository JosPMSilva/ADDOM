function createGitApi(deps) {
  const { invokeVersioned, asTrimmedString, asOptionalRoundedNumber, asStringArray } = deps
  return {
    getHeaderStatus: (projectFolder) => invokeVersioned('git:getHeaderStatus', {
      projectFolder: String(projectFolder || '').trim(),
    }),
    getRepositoryStatus: (projectFolder) => invokeVersioned('git:getRepositoryStatus', {
      projectFolder: asTrimmedString(projectFolder),
    }),
    getFileDiff: (projectFolder, filePath, options = {}) => invokeVersioned('git:getFileDiff', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      scope: asTrimmedString(options?.scope),
    }),
    stageHunk: (projectFolder, filePath, hunkId) => invokeVersioned('git:stageHunk', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(hunkId),
    }),
    discardHunk: (projectFolder, filePath, hunkId) => invokeVersioned('git:discardHunk', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(hunkId),
    }),
    unstageHunk: (projectFolder, filePath, hunkId) => invokeVersioned('git:unstageHunk', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(hunkId),
    }),
    restoreFile: (projectFolder, filePath) => invokeVersioned('git:restoreFile', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
    }),
    stageFile: (projectFolder, filePath, payload = {}) => invokeVersioned('git:stageFile', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      previousFilePath: asTrimmedString(payload?.previousFilePath || payload?.previousPath),
    }),
    unstageFile: (projectFolder, filePath, payload = {}) => invokeVersioned('git:unstageFile', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      previousFilePath: asTrimmedString(payload?.previousFilePath || payload?.previousPath),
    }),
    keepConflictSide: (projectFolder, filePath, payload = {}) => invokeVersioned('git:keepConflictSide', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      index: Number.isInteger(payload?.index) ? payload.index : -1,
      choice: asTrimmedString(payload?.choice),
      hash: asTrimmedString(payload?.hash),
    }),
    markResolved: (projectFolder, filePath, payload = {}) => invokeVersioned('git:markResolved', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      choice: asTrimmedString(payload?.choice),
      force: payload?.force === true,
      stamp: asTrimmedString(payload?.stamp),
    }),
    listBranches: (projectFolder) => invokeVersioned('git:listBranches', {
      projectFolder: asTrimmedString(projectFolder),
    }),
    switchBranch: (projectFolder, name) => invokeVersioned('git:switchBranch', {
      projectFolder: asTrimmedString(projectFolder),
      name: typeof name === 'string' ? name : '',
    }),
    createBranch: (projectFolder, name) => invokeVersioned('git:createBranch', {
      projectFolder: asTrimmedString(projectFolder),
      name: asTrimmedString(name),
    }),
    finishOperation: (projectFolder, action, payload = {}) => invokeVersioned('git:finishOperation', {
      projectFolder: asTrimmedString(projectFolder),
      action: asTrimmedString(action),
      operationId: asTrimmedString(payload?.operationId),
      stashId: asTrimmedString(payload?.stashId),
    }),
    stageAll: (projectFolder, payload = {}) => invokeVersioned('git:stageAll', {
      projectFolder: asTrimmedString(projectFolder),
      only: asTrimmedString(payload?.only),
    }),
    setFilesStaged: (projectFolder, files = [], staged = true) => invokeVersioned('git:setFilesStaged', {
      projectFolder: asTrimmedString(projectFolder),
      files: asStringArray(files),
      staged: staged === true,
    }),
    unstageAll: (projectFolder) => invokeVersioned('git:unstageAll', {
      projectFolder: asTrimmedString(projectFolder),
    }),
    stageLines: (projectFolder, filePath, payload = {}) => invokeVersioned('git:stageLines', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(payload?.hunkId),
      startLine: asOptionalRoundedNumber(payload?.startLine),
      endLine: asOptionalRoundedNumber(payload?.endLine),
    }),
    unstageLines: (projectFolder, filePath, payload = {}) => invokeVersioned('git:unstageLines', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(payload?.hunkId),
      startLine: asOptionalRoundedNumber(payload?.startLine),
      endLine: asOptionalRoundedNumber(payload?.endLine),
    }),
    discardLines: (projectFolder, filePath, payload = {}) => invokeVersioned('git:discardLines', {
      projectFolder: asTrimmedString(projectFolder),
      filePath: asTrimmedString(filePath),
      hunkId: asTrimmedString(payload?.hunkId),
      startLine: asOptionalRoundedNumber(payload?.startLine),
      endLine: asOptionalRoundedNumber(payload?.endLine),
    }),
    commitStaged: (projectFolder, message, payload = {}) => invokeVersioned('git:commitStaged', {
      projectFolder: asTrimmedString(projectFolder),
      message: asTrimmedString(message),
      branch: asTrimmedString(payload?.branch),
    }),
  }
}

function createSkillsApi({ invokeVersioned, asTrimmedString, asPlainObject }) {
  return {
    list: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('skills:list', {
        projectFolder: asTrimmedString(source.projectFolder),
        category: asTrimmedString(source.category),
      })
    },
    categories: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('skills:categories', {
        projectFolder: asTrimmedString(source.projectFolder),
      })
    },
    // SKILL.md skills a message can name with "/".
    invocable: (projectFolder = '') => invokeVersioned('skills:invocable', {
      projectFolder: asTrimmedString(projectFolder),
    }),
    get: (skillId) => invokeVersioned('skills:get', {
      skillId: asTrimmedString(skillId),
    }),
    search: (query, payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('skills:search', {
        query: asTrimmedString(query),
        projectFolder: asTrimmedString(source.projectFolder),
        category: asTrimmedString(source.category),
      })
    },
    install: (payload = {}) => {
      const source = asPlainObject(payload)
      return invokeVersioned('skills:install', {
        skillId: asTrimmedString(source.skillId || source.id),
        providerId: asTrimmedString(source.providerId),
        model: asTrimmedString(source.model),
        name: asTrimmedString(source.name),
        projectFolder: asTrimmedString(source.projectFolder),
      })
    },
  }
}

function createPipelineApi({ invokeVersioned }) {
  return {
    list: () => invokeVersioned('pipeline:list', {}),
  }
}

function createOpenAIAssetsApi({ invokeVersioned, asTrimmedString, sanitizeOpenAIAssetPayload }) {
  return {
    listProjectAssets: (projectId) => invokeVersioned('openai-assets:list-project-assets', { projectId: asTrimmedString(projectId) }),
    ensureProjectVectorStore: (projectId) => invokeVersioned('openai-assets:ensure-project-vector-store', { projectId: asTrimmedString(projectId) }),
    uploadFiles: (payload = {}) => invokeVersioned('openai-assets:upload-files', sanitizeOpenAIAssetPayload(payload)),
    attachFilesToProjectVectorStore: (payload = {}) => invokeVersioned('openai-assets:attach-files-to-project-vector-store', sanitizeOpenAIAssetPayload(payload)),
    removeProjectAsset: (assetId) => invokeVersioned('openai-assets:remove-project-asset', { assetId: asTrimmedString(assetId) }),
    deleteProjectVectorStore: (projectId) => invokeVersioned('openai-assets:delete-project-vector-store', { projectId: asTrimmedString(projectId) }),
    syncProjectAssets: (projectId) => invokeVersioned('openai-assets:sync-project-assets', { projectId: asTrimmedString(projectId) }),
  }
}

function createOpenAIMcpApi({ invokeVersioned, asTrimmedString, asPlainObject }) {
  return {
    listServers: () => invokeVersioned('openai-mcp:list-servers'),
    saveServer: (config = {}) => invokeVersioned('openai-mcp:save-server', { ...asPlainObject(config) }),
    deleteServer: (serverId) => invokeVersioned('openai-mcp:delete-server', { serverId: asTrimmedString(serverId) }),
    setServerSecret: (serverId, secret = {}) => invokeVersioned('openai-mcp:set-server-secret', {
      serverId: asTrimmedString(serverId),
      secret: asPlainObject(secret),
    }),
    testServer: (serverId) => invokeVersioned('openai-mcp:test-server', { serverId: asTrimmedString(serverId) }),
  }
}

module.exports = {
  createGitApi,
  createSkillsApi,
  createPipelineApi,
  createOpenAIAssetsApi,
  createOpenAIMcpApi,
}
