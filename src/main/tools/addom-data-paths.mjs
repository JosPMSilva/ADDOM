import fs from 'node:fs'
import path from 'node:path'

import { getElectronApp, getUserDataPath } from '../platform/electron-app.mjs'
import { resolvePathSpelling, resolveRealPathFromNearestExistingAncestor } from './path-guards.mjs'
import { normalizeProtectedPath } from './protected-paths.mjs'

// ADDOM's data folder holds the vault, account tokens and the memory database. The vault is encrypted for the
// signed-in user, so any process of that user can decrypt it: an agent that can read the folder holds the keys.
// Agent tools refuse it in every permission mode, before any approval, and an approval cannot lift it.
// ADDOM's own code reaches the folder directly and is not affected.
export const ADDOM_DATA_PROTECTED_MESSAGE = "ADDOM's data folder is protected; agent tools cannot read or change it."
export const ADDOM_DATA_PROTECTED_REASON = 'addom_data_protected'

// Managed agents work in project copies kept under the data folder; those copies are project files.
const AGENT_WORKSPACE_FOLDERS = ['agent-workspaces']
// Read-only grants that already carry their own scope checks: the current thread's plan documents and attachment
// copies, and the skills ADDOM installs (listed on every route). Nothing here holds keys or tokens.
const READ_GRANT_FOLDERS = ['managed-plans', 'attachment-agent-mirrors', 'openai-local/codex-home/skills']
const READ_TOOL_NAMES = new Set(['read_file', 'file_outline', 'grep_file', 'list_directory'])
// show_file may show the user the current thread's own attachment copies; the tool itself checks the thread.
const SHOW_GRANT_FOLDERS = ['attachment-agent-mirrors']
// Other profiles of this app next to the app-data folder (installed and development builds).
const SIBLING_PROFILE_NAMES = ['addom', 'addom-dev']

const pathApi = process.platform === 'win32' ? path.win32 : path.posix

function isWithin(child, parent) {
  const rel = pathApi.relative(parent, child)
  return rel === '' || (!!rel && rel !== '..' && !rel.startsWith(`..${pathApi.sep}`) && !pathApi.isAbsolute(rel))
}

function withinAny(form, roots) {
  return roots.some((root) => isWithin(form, root))
}

// Every spelling of one place: as written, through links and junctions, and with 8.3 names expanded. Device
// prefixes (\\?\, \\.\, \\localhost\c$) and case on Windows and macOS are folded by normalizeProtectedPath.
export function addomDataPathForms(value) {
  const lexical = normalizeProtectedPath(value)
  if (!lexical) return []
  const forms = new Set([lexical])
  for (const resolve of [resolveRealPathFromNearestExistingAncestor, resolvePathSpelling]) {
    try {
      const form = normalizeProtectedPath(resolve(lexical))
      if (form) forms.add(form)
    } catch {
      // An unreadable ancestor leaves the written form, which is still compared.
    }
  }
  return [...forms]
}

function defaultDataFolders() {
  const folders = []
  try { folders.push(getUserDataPath()) } catch { /* No data folder outside Electron and tests. */ }
  const app = getElectronApp()
  if (app) {
    try {
      const appData = app.getPath('appData')
      for (const name of SIBLING_PROFILE_NAMES) folders.push(path.join(appData, name))
    } catch { /* The current profile is still protected. */ }
  }
  return folders
}

/**
 * The protected folders as plain strings, so a file-tools worker can receive them. `userDataPath` replaces the
 * running profile (tests); sibling profiles are added only for the running Electron app.
 */
export function resolveAddomDataGuard({ userDataPath = '' } = {}) {
  const folders = userDataPath ? [userDataPath] : defaultDataFolders()
  const current = String(folders[0] || '').trim()
  const collect = (values) => [...new Set(values.filter(Boolean).flatMap((value) => addomDataPathForms(value)))]
  // Resolve the profile itself, but never a grant's child root. A redirected export/workspace
  // folder must not turn its destination (vault or account data) into a trusted grant.
  const grants = (names) => current ? [...new Set(addomDataPathForms(current).flatMap((root) =>
    names.map((name) => normalizeProtectedPath(path.join(root, ...name.split('/'))))))] : []
  return {
    roots: collect(folders.map((folder) => String(folder || '').trim())),
    exempt: grants(AGENT_WORKSPACE_FOLDERS),
    readGrants: grants(READ_GRANT_FOLDERS),
    showGrants: grants(SHOW_GRANT_FOLDERS),
  }
}

function formsAreProtected(forms, guard, toolName) {
  const inside = forms.filter((form) => withinAny(form, guard.roots))
  if (inside.length === 0) return false
  const grantRoots = READ_TOOL_NAMES.has(toolName) ? guard.readGrants
    : toolName === 'show_file' ? guard.showGrants || [] : []
  return !inside.every((form) => withinAny(form, guard.exempt) || withinAny(form, grantRoots))
}

/** True when an absolute target lies in a protected data folder, judged by every spelling it resolves to. */
export function isAddomDataPath(absolutePath, { guard = resolveAddomDataGuard(), toolName = '' } = {}) {
  if (!guard?.roots?.length) return false
  return formsAreProtected(addomDataPathForms(absolutePath), guard, String(toolName || '').trim().toLowerCase())
}

/** True when any spelling of `absolutePath` lies inside ADDOM's attachment-mirror grant tree. */
export function isAddomAttachmentMirrorPath(absolutePath, { guard = resolveAddomDataGuard() } = {}) {
  if (!guard?.showGrants?.length) return false
  return addomDataPathForms(absolutePath).some((form) => withinAny(form, guard.showGrants))
}

/**
 * Turns an approval policy into the data-folder refusal: denied in every mode, before any prompt, and not lifted
 * by a grant, a remembered rule or an approval click. Returns the policy unchanged when `refused` is false.
 */
export function applyAddomDataRefusal(policy, refused) {
  if (!refused || !policy || typeof policy !== 'object') return policy
  const rest = { ...policy }
  for (const grant of ['managedPlanDocumentRead', 'currentThreadAttachmentRead', 'trustedSkillRead', 'confirmEachTime']) {
    delete rest[grant]
  }
  return {
    ...rest,
    policyDecision: 'deny',
    denyReason: ADDOM_DATA_PROTECTED_REASON,
    hardRefusal: true,
    reasons: [ADDOM_DATA_PROTECTED_REASON],
    hints: [ADDOM_DATA_PROTECTED_MESSAGE],
  }
}

export function createAddomDataProtectedError() {
  const error = new Error(ADDOM_DATA_PROTECTED_MESSAGE)
  error.code = ADDOM_DATA_PROTECTED_REASON
  return error
}

function realpathOrSelf(value) {
  try {
    return typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(value) : fs.realpathSync(value)
  } catch {
    return value
  }
}

/**
 * For directory walks that do not follow links: true when an entry under `rootPath` is in a protected folder.
 * Entries are judged as written and as placed under the walk root's resolved path, without touching the disk.
 */
export function createAddomDataEntryFilter(rootPath, { guard = null, toolName = '' } = {}) {
  if (!guard?.roots?.length) return () => false
  const root = pathApi.resolve(String(rootPath || '.'))
  const realRoot = realpathOrSelf(root)
  const name = String(toolName || '').trim().toLowerCase()
  return (fullPath) => {
    const forms = [normalizeProtectedPath(fullPath)]
    const rel = pathApi.relative(root, fullPath)
    if (realRoot !== root && isWithin(fullPath, root)) {
      forms.push(normalizeProtectedPath(pathApi.join(realRoot, rel)))
    }
    return formsAreProtected(forms.filter(Boolean), guard, name)
  }
}
