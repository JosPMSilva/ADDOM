function createAppApi({ invokeVersioned, sendVersioned, subVersioned, requireNonEmptyString }) {
  return {
    openLegalDocument: (documentId) => invokeVersioned('app:openLegalDocument', requireNonEmptyString(documentId, 'documentId')),
    onPrepareQuit: (cb) => subVersioned('app:prepare-quit', cb),
    replyQuitDecision: (requestId, decision = {}) => sendVersioned('app:quit-decision', { requestId, allow: decision.allow === true, needsAttention: decision.needsAttention === true }),
    startupReady: () => sendVersioned('app:startup-ready'),
    onSecondInstance: (cb) => subVersioned('app:second-instance', cb),
    onRendererRecovered: (cb) => subVersioned('app:renderer-recovered', cb),
  }
}

function createWindowApi({ invokeVersioned, sendVersioned, subVersioned }) {
  return {
    minimize: () => sendVersioned('window:minimize'),
    maximize: () => sendVersioned('window:maximize'),
    isMaximized: () => invokeVersioned('window:is-maximized'),
    onMaximizedChange: (cb) => subVersioned('window:maximized-changed', cb),
    close: () => sendVersioned('window:close'),
    notify: ({ id, title, body } = {}) => sendVersioned('window:notify', { id, title, body }),
    dismissNotification: (id) => sendVersioned('window:dismiss-notification', { id }),
    onNotificationClick: (cb) => subVersioned('window:notification-clicked', cb),
  }
}

function createDialogApi({ invokeVersioned }) {
  return {
    openFolder: (options = {}) => invokeVersioned('dialog:openFolder', {
      title: typeof options?.title === 'string' ? options.title.trim().slice(0, 120) : '',
    }),
    openFiles: (options = {}) => invokeVersioned('dialog:openFiles', {
      title: typeof options?.title === 'string' ? options.title.trim().slice(0, 120) : '',
    }),
  }
}

function createShellApi(deps) {
  const { invokeVersioned, requireNonEmptyString, normalizeHttpUrl } = deps
  return {
    openPath: (p) => invokeVersioned('shell:openPath', requireNonEmptyString(p, 'path')),
    openExternal: (url) => invokeVersioned('shell:openExternal', normalizeHttpUrl(url)),
    openProjectPage: (p) => invokeVersioned('shell:openProjectPage', requireNonEmptyString(p, 'path')),
  }
}

function createClipboardApi({ invokeVersioned, asString }) {
  return {
    readText: () => invokeVersioned('clipboard:readText'),
    writeText: (value = '') => invokeVersioned('clipboard:writeText', asString(value)),
  }
}

function createUpdaterApi({ invokeVersioned, subVersioned, normalizeUpdateInstallPreflight }) {
  return {
    getState: () => invokeVersioned('updater:getState'),
    checkForUpdates: () => invokeVersioned('updater:checkForUpdates'),
    downloadUpdate: () => invokeVersioned('updater:downloadUpdate'),
    refreshInstallReadiness: (preflight) => invokeVersioned(
      'updater:refreshInstallReadiness',
      typeof normalizeUpdateInstallPreflight === 'function'
        ? normalizeUpdateInstallPreflight(preflight)
        : null,
    ),
    installUpdate: (preflight) => invokeVersioned(
      'updater:installUpdate',
      typeof normalizeUpdateInstallPreflight === 'function'
        ? normalizeUpdateInstallPreflight(preflight)
        : null,
    ),
    onStateChanged: (cb) => subVersioned('updater:state-changed', cb),
  }
}

function createSettingsApi({ invokeVersioned, subVersioned }) {
  return {
    get: () => invokeVersioned('settings:get'),
    set: (patch) => invokeVersioned('settings:set', { patch }),
    setProviderAuthMethod: (providerId, authMethod) => invokeVersioned('provider-auth:set-method', { providerId, authMethod }),
    setProviderRuntimeSettings: (providerId, runtimeSettings) => invokeVersioned('provider-runtime-settings:set', { providerId, runtimeSettings }),
    setMoaRoles: (moaRoles) => invokeVersioned('moa-roles:set', { moaRoles: Array.isArray(moaRoles) ? moaRoles : [] }),
    setMoaAgentLimits: (limits) => invokeVersioned('moa-agent-limits:set', limits && typeof limits === 'object' ? limits : {}),
    exportTheme: (name = '', options = {}) => invokeVersioned('settings:export-theme', {
      name: String(name || ''),
      title: String(options?.title || ''),
    }),
    importTheme: (options = {}) => invokeVersioned('settings:import-theme', { title: String(options?.title || '') }),
    onUpdated: (cb) => subVersioned('settings:updated', cb),
    takeStartupNotices: () => invokeVersioned('startup-notices:take'),
    openNoticeFile: (source) => invokeVersioned('startup-notices:open-file', { source: String(source || '') }),
    acceptSecurityChange: (source) => invokeVersioned('startup-notices:accept-security', { source: String(source || '') }),
  }
}

function createLocalDataApi({ invokeVersioned }) {
  return {
    getSummary: () => invokeVersioned('local-data:get-summary'),
    deleteApiKeys: () => invokeVersioned('local-data:delete-api-keys'),
    resetAllAndRestart: () => invokeVersioned('local-data:reset-all-and-restart'),
  }
}

module.exports = {
  createAppApi,
  createWindowApi,
  createDialogApi,
  createShellApi,
  createClipboardApi,
  createUpdaterApi,
  createSettingsApi,
  createLocalDataApi,
}
