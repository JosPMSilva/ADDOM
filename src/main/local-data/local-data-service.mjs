import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { getElectronApp, getUserDataPath } from '../platform/electron-app.mjs'
import { closeDb } from '../memory/db.mjs'
import { getAttachmentCacheRoot } from '../attachments/attachment-cache.mjs'
import { listConfiguredProviders } from '../vault.mjs'
import { updateBrowserUserSettings } from '../tools/browser-user-settings.mjs'

const require = createRequire(import.meta.url)
const VAULT_FILE_NAME = 'vault.json'
const SETTINGS_FILE_NAME = 'settings.json'
const SETTINGS_SECURITY_AUDIT_FILE_NAME = 'settings-security-audit.json'
const MEMORY_DB_FILE_BASENAME = 'memory.db'
const ATTACHMENT_TEMP_DIR_NAME = 'addom-attachments'
let packageMetadataCache = null

// Entries Chromium and Electron own in the profile folder. They are in use while ADDOM runs and
// their data is cleared through the session (clearElectronSessionStorage); the downloaded browser
// for the browser pane is a program, not data. Everything else in the profile is ADDOM's and a
// reset deletes it, including folders added later.
const RUNTIME_OWNED_PROFILE_ENTRIES = new Set([
  'blob_storage', 'cache', 'code cache', 'crashpad', 'databases', 'dawncache', 'dawngraphitecache',
  'dawnwebgpucache', 'declarative_performance_observer.db', 'declarative_performance_observer.db-journal',
  'devtoolsactiveport', 'dips', 'dips-journal', 'dips-wal', 'extension state', 'gpucache',
  'gpupersistentcache', 'grshadercache', 'indexeddb', 'local state', 'local storage', 'lockfile',
  'network', 'partitions', 'platform notifications', 'preferences', 'service worker', 'session storage',
  'shadercache', 'shared dictionary', 'sharedstorage', 'singletoncookie', 'singletonlock',
  'singletonsocket', 'transportsecurity', 'trust tokens', 'videodecodestats', 'webstorage',
  'playwright-browsers',
])

function resolveProfileKind() {
  if (process.env.NODE_ENV === 'test') return 'test'
  const app = getElectronApp()
  if (!app) return 'test'
  const isDev = process.env.ADDOM_DEV === '1' || (!app.isPackaged && process.env.ADDOM_DEV !== '0')
  return isDev ? 'dev' : 'packaged'
}

function resolveTempAttachmentPath(overridePath = '') {
  const value = String(overridePath || '').trim()
  if (value) return path.resolve(value)
  return path.join(os.tmpdir(), ATTACHMENT_TEMP_DIR_NAME)
}

function readPackageMetadata() {
  if (packageMetadataCache) return packageMetadataCache
  try {
    packageMetadataCache = require('../../../package.json')
  } catch {
    packageMetadataCache = {}
  }
  return packageMetadataCache
}

function resolveKnownProfileRoots(userDataPath = '') {
  const currentUserDataPath = String(userDataPath || getUserDataPath()).trim()
  if (!currentUserDataPath) return []

  const roots = new Set([path.resolve(currentUserDataPath)])
  const parentDir = path.dirname(currentUserDataPath)
  const currentBaseName = String(path.basename(currentUserDataPath) || '').trim()
  const packageMetadata = readPackageMetadata()
  const packageName = String(packageMetadata?.name || '').trim()
  const productName = String(packageMetadata?.productName || packageMetadata?.build?.productName || '').trim()
  const baseNames = new Set(
    [currentBaseName, packageName, productName]
      .map((value) => String(value || '').trim())
      .filter(Boolean),
  )

  for (const baseName of Array.from(baseNames)) {
    const normalizedBaseName = baseName.replace(/-dev$/i, '')
    if (normalizedBaseName) {
      baseNames.add(normalizedBaseName)
      baseNames.add(`${normalizedBaseName}-dev`)
    }
  }

  for (const baseName of baseNames) {
    roots.add(path.resolve(parentDir, baseName))
  }

  return Array.from(roots)
}

function resolveVaultTempFilePaths(vaultFilePath = '') {
  const normalizedPath = String(vaultFilePath || '').trim()
  if (!normalizedPath) return []
  const vaultDir = path.dirname(normalizedPath)
  const vaultBase = path.basename(normalizedPath)
  try {
    return fs.readdirSync(vaultDir)
      .filter((name) => name.startsWith(`${vaultBase}.`) && name.endsWith('.tmp'))
      .map((name) => path.join(vaultDir, name))
  } catch {
    return []
  }
}

function pathExists(targetPath = '') {
  const normalizedPath = String(targetPath || '').trim()
  if (!normalizedPath) return false
  try {
    return fs.existsSync(normalizedPath)
  } catch {
    return false
  }
}

function directoryHasEntries(targetPath = '') {
  const normalizedPath = String(targetPath || '').trim()
  if (!normalizedPath) return false
  try {
    const stat = fs.statSync(normalizedPath)
    if (!stat.isDirectory()) return false
    return fs.readdirSync(normalizedPath).length > 0
  } catch {
    return false
  }
}

function removeOwnedPath(targetPath = '') {
  const normalizedPath = String(targetPath || '').trim()
  if (!normalizedPath || !pathExists(normalizedPath)) return false
  try {
    fs.rmSync(normalizedPath, { recursive: true, force: true })
    return true
  } catch {
    return false
  }
}

function resolveLocalDataPaths({ tempAttachmentPath = '' } = {}) {
  const userDataPath = getUserDataPath()
  const vaultFilePath = path.join(userDataPath, VAULT_FILE_NAME)
  return {
    userDataPath,
    vaultFilePath,
    vaultTempFilePaths: resolveVaultTempFilePaths(vaultFilePath),
    settingsFilePath: path.join(userDataPath, SETTINGS_FILE_NAME),
    settingsSecurityAuditFilePath: path.join(userDataPath, SETTINGS_SECURITY_AUDIT_FILE_NAME),
    memoryDbPath: path.join(userDataPath, MEMORY_DB_FILE_BASENAME),
    memoryWalPath: path.join(userDataPath, `${MEMORY_DB_FILE_BASENAME}-wal`),
    memoryShmPath: path.join(userDataPath, `${MEMORY_DB_FILE_BASENAME}-shm`),
    attachmentCacheRoot: getAttachmentCacheRoot(),
    tempAttachmentPath: resolveTempAttachmentPath(tempAttachmentPath),
  }
}

function resolveProfileDataPresence(profileRoot = '') {
  const normalizedProfileRoot = String(profileRoot || '').trim()
  if (!normalizedProfileRoot) {
    return {
      workspaceDataPresent: false,
      settingsPresent: false,
      vaultPresent: false,
      anyDataPresent: false,
    }
  }

  const vaultPresent = (
    pathExists(path.join(normalizedProfileRoot, VAULT_FILE_NAME))
    || resolveVaultTempFilePaths(path.join(normalizedProfileRoot, VAULT_FILE_NAME)).length > 0
  )
  const settingsPresent = (
    pathExists(path.join(normalizedProfileRoot, SETTINGS_FILE_NAME))
    || pathExists(path.join(normalizedProfileRoot, SETTINGS_SECURITY_AUDIT_FILE_NAME))
  )
  const workspaceDataPresent = (
    pathExists(path.join(normalizedProfileRoot, MEMORY_DB_FILE_BASENAME))
    || pathExists(path.join(normalizedProfileRoot, `${MEMORY_DB_FILE_BASENAME}-wal`))
    || pathExists(path.join(normalizedProfileRoot, `${MEMORY_DB_FILE_BASENAME}-shm`))
  )

  return {
    workspaceDataPresent,
    settingsPresent,
    vaultPresent,
    anyDataPresent: !!(workspaceDataPresent || settingsPresent || vaultPresent),
  }
}

async function clearElectronSessionStorage(electronSession = null) {
  if (!electronSession || typeof electronSession !== 'object') return
  try {
    if (typeof electronSession.clearStorageData === 'function') {
      await electronSession.clearStorageData({
        storages: [
          'appcache',
          'cookies',
          'filesystem',
          'indexdb',
          'localstorage',
          'serviceworkers',
          'shadercache',
          'websql',
        ],
      })
    }
  } catch {
    // Best-effort only.
  }
  try {
    if (typeof electronSession.clearCache === 'function') {
      await electronSession.clearCache()
    }
  } catch {
    // Best-effort only.
  }
}

export function resolveLocalDataSummary({ tempAttachmentPath = '' } = {}) {
  const paths = resolveLocalDataPaths({ tempAttachmentPath })
  const configuredProviderCount = Object.keys(listConfiguredProviders()).length
  const currentProfileRoot = path.resolve(paths.userDataPath)
  const otherKnownProfileDataPresent = resolveKnownProfileRoots(paths.userDataPath)
    .map((profileRoot) => path.resolve(profileRoot))
    .filter((profileRoot) => profileRoot !== currentProfileRoot)
    .some((profileRoot) => resolveProfileDataPresence(profileRoot).anyDataPresent)
  return {
    profileKind: resolveProfileKind(),
    userDataPath: paths.userDataPath,
    tempAttachmentPath: paths.tempAttachmentPath,
    configuredProviderCount,
    workspaceDataPresent: (
      pathExists(paths.memoryDbPath)
      || pathExists(paths.memoryWalPath)
      || pathExists(paths.memoryShmPath)
    ),
    settingsPresent: (
      pathExists(paths.settingsFilePath)
      || pathExists(paths.settingsSecurityAuditFilePath)
    ),
    attachmentCachePresent: directoryHasEntries(paths.attachmentCacheRoot),
    otherKnownProfileDataPresent,
  }
}

export function deleteAllApiKeys() {
  const paths = resolveLocalDataPaths()
  let deletedFiles = 0

  for (const profileRoot of resolveKnownProfileRoots(paths.userDataPath)) {
    const vaultFilePath = path.join(profileRoot, VAULT_FILE_NAME)
    if (removeOwnedPath(vaultFilePath)) deletedFiles += 1
    for (const tempPath of resolveVaultTempFilePaths(vaultFilePath)) {
      if (removeOwnedPath(tempPath)) deletedFiles += 1
    }
  }

  return {
    ok: true,
    deletedFiles,
  }
}

export async function resetCurrentProfileAndRestart({
  electronSession = null,
  tempAttachmentPath = '',
  beforeReset = null,
  appOverride = null,
} = {}) {
  const paths = resolveLocalDataPaths({ tempAttachmentPath })
  const app = appOverride || getElectronApp()

  try {
    if (typeof beforeReset === 'function') {
      if (await beforeReset() === false) return { ok: false, reason: 'quit_cancelled' }
    } else {
      closeDb()
    }
  } catch {
    return { ok: false, reason: 'quit_preparation_failed' }
  }

  let deletedFiles = 0
  let deletedDirectories = 0
  const profileEntries = (() => {
    try { return fs.readdirSync(paths.userDataPath, { withFileTypes: true }) } catch { return [] }
  })()
  const targets = [
    ...profileEntries
      .filter((entry) => !RUNTIME_OWNED_PROFILE_ENTRIES.has(entry.name.toLowerCase()))
      .map((entry) => ({ target: path.join(paths.userDataPath, entry.name), directory: entry.isDirectory() })),
    // Kept outside the profile folder.
    { target: paths.attachmentCacheRoot, directory: true },
    { target: paths.tempAttachmentPath, directory: true },
  ]
  for (const { target, directory } of targets) {
    if (!removeOwnedPath(target)) continue
    if (directory) deletedDirectories += 1
    else deletedFiles += 1
  }

  await clearElectronSessionStorage(electronSession)
  updateBrowserUserSettings({})

  if (app && typeof app.relaunch === 'function') {
    try {
      app.relaunch()
    } catch {
      // Best-effort only.
    }
  }
  if (app && typeof app.exit === 'function') {
    app.exit(0)
  }

  return {
    ok: true,
    deletedFiles,
    deletedDirectories,
  }
}
