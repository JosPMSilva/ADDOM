import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Places no command may delete or move away in any permission mode, Full access included: drive and volume
// roots, the users folder, profile roots and their top-level folders, system folders and ADDOM's own data folder.
// A target that is one of them, or contains one, is protected. Paths inside them (one document, one project) are not.

// /tmp is the system temp folder, not a protected place: its contents follow the temp rule.
const SYSTEM_FOLDERS = {
  darwin: ['/Applications', '/Library', '/System', '/Users', '/Volumes', '/bin', '/cores', '/etc', '/opt', '/private',
    '/sbin', '/usr', '/var'],
  posix: ['/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/lib32', '/lib64', '/libx32', '/media', '/mnt', '/opt',
    '/proc', '/root', '/run', '/sbin', '/snap', '/srv', '/sys', '/usr', '/var'],
}
// Profile folders, relative to the home folder.
const HOME_FOLDERS = {
  win32: ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Favorites', 'Contacts', 'Links',
    'Saved Games', 'Searches', 'OneDrive', '.ssh', '.config', 'AppData', 'AppData/Roaming', 'AppData/Local',
    'AppData/LocalLow'],
  darwin: ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Movies', 'Public', 'Library',
    'Library/Application Support', 'Library/Preferences', 'Library/Keychains', '.ssh', '.gnupg', '.config', '.local',
    '.local/share'],
  posix: ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Public', 'Templates', '.ssh', '.gnupg',
    '.config', '.local', '.local/share'],
}
const WINDOWS_SYSTEM_VARIABLES = ['SystemRoot', 'windir', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432', 'ProgramData',
  'ALLUSERSPROFILE', 'PUBLIC', 'APPDATA', 'LOCALAPPDATA', 'OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']
// Mount folders whose children are volumes: /mnt/c, /Volumes/Data, /media/<user>/<disk>, /run/media/<user>/<disk>.
const VOLUME_PARENTS = [['/mnt', 1], ['/Volumes', 1], ['/media', 2], ['/run/media', 2]]
// A last path segment that matches everything in its folder: *, *.*, .*, **.
const MATCH_ALL_SEGMENT = /^[*.?]*\*[*.?]*$/
const GLOB_CHARS = /[*?[]/

const pathFor = (platform) => (platform === 'win32' ? path.win32 : path.posix)
const caseInsensitive = (platform) => platform === 'win32' || platform === 'darwin'

function envValue(env, name, platform) {
  if (!env) return undefined
  if (platform !== 'win32') return env[name]
  const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : env[key]
}

/**
 * The folders that make up the protected set, for one platform and user. `realpath` adds the resolved form of each
 * folder that exists (redirected Documents, a linked home), so a link to a protected place is caught too.
 */
export function buildProtectedPlaces({
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  userDataPath = '',
  realpath = platform === process.platform ? realpathIfExists : null,
} = {}) {
  const p = pathFor(platform)
  const places = []
  const add = (value, label) => {
    const text = String(value || '').trim()
    if (!text || !p.isAbsolute(text)) return
    places.push({ path: p.resolve(text), label })
  }
  const home = String(homedir || '').trim()
  if (home) {
    add(home, 'home folder')
    add(p.dirname(p.resolve(home)), 'users folder')
    for (const folder of HOME_FOLDERS[platform] || HOME_FOLDERS.posix) add(p.join(home, folder), 'profile folder')
  }
  if (platform === 'win32') {
    add(envValue(env, 'USERPROFILE', platform), 'home folder')
    for (const name of WINDOWS_SYSTEM_VARIABLES) add(envValue(env, name, platform), 'system folder')
    const systemDrive = String(envValue(env, 'SystemDrive', platform) || 'C:').replace(/[\\/]+$/, '')
    for (const folder of ['Windows', 'Program Files', 'Program Files (x86)', 'ProgramData', 'Users']) {
      add(`${systemDrive}\\${folder}`, folder === 'Users' ? 'users folder' : 'system folder')
    }
  } else {
    for (const folder of SYSTEM_FOLDERS[platform] || SYSTEM_FOLDERS.posix) {
      add(folder, folder === (platform === 'darwin' ? '/Users' : '/home') ? 'users folder' : 'system folder')
    }
    for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME']) add(envValue(env, name, platform), 'profile folder')
  }
  add(userDataPath, "ADDOM's data folder")
  if (typeof realpath === 'function') {
    for (const place of [...places]) {
      const real = realpath(place.path)
      if (real && real !== place.path) places.push({ path: real, label: place.label })
    }
  }
  return places
}

function realpathIfExists(target) {
  try {
    return typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(target) : fs.realpathSync(target)
  } catch {
    return ''
  }
}

// The resolved form of the nearest existing ancestor, plus the rest of the path: follows links and junctions.
function realTargetPath(target, platform) {
  if (platform !== process.platform) return ''
  const p = pathFor(platform)
  let current = target
  while (true) {
    const real = realpathIfExists(current)
    if (real) {
      const rest = p.relative(current, target)
      return rest ? p.resolve(real, rest) : real
    }
    const parent = p.dirname(current)
    if (parent === current) return ''
    current = parent
  }
}

/** Canonical target through its nearest existing ancestor, including a selected project or temp-folder alias. */
export function canonicalRemovalPath(target, platform = process.platform) {
  if (!target) return target
  return realTargetPath(target, platform) || target
}

/**
 * One spelling per place: device prefixes (\\?\, \\.\, \\localhost\c$), trailing dots, spaces and stream
 * suffixes that Windows ignores, and case on Windows and macOS.
 */
export function normalizeProtectedPath(value, platform = process.platform) {
  const p = pathFor(platform)
  let text = String(value || '').trim()
  if (!text) return ''
  if (platform === 'win32') {
    text = text.replace(/\//g, '\\')
      .replace(/^\\\\[?.]\\UNC\\/i, '\\\\')
      .replace(/^\\\\[?.]\\/, '')
      .replace(/^\\\\[^\\]+\\([a-z])\$(?=\\|$)/i, '$1:')
    if (/^[a-z]:$/i.test(text)) text += '\\'
    text = text.split('\\').map((segment, index) => (index === 0 ? segment : segment.replace(/:.*$/, '').replace(/[. ]+$/, ''))).join('\\')
  }
  if (!p.isAbsolute(text)) return ''
  const resolved = p.resolve(text)
  return caseInsensitive(platform) ? resolved.toLowerCase() : resolved
}

function isWithin(child, parent, p) {
  const rel = p.relative(parent, child)
  return rel === '' || (!!rel && !rel.startsWith('..') && !p.isAbsolute(rel))
}

function volumeRootLabel(target, platform) {
  const p = pathFor(platform)
  if (platform === 'win32') {
    if (/^[a-z]:\\$/i.test(target)) return 'drive root'
    if (/^\\\\[^\\]+\\[^\\]+\\?$/.test(target)) return 'network share root'
    return ''
  }
  if (target === '/') return 'filesystem root'
  for (const [parent, depth] of VOLUME_PARENTS) {
    const key = caseInsensitive(platform) ? parent.toLowerCase() : parent
    const rel = p.relative(key, target)
    if (rel && !rel.startsWith('..') && rel.split('/').length <= depth) return 'volume root'
  }
  return ''
}

function globSegmentPattern(segment, platform) {
  const body = segment.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^')
  try {
    return new RegExp(`^${body}$`, caseInsensitive(platform) ? 'i' : '')
  } catch {
    return null
  }
}

const MAX_GLOB_FOLDERS = 1000
const MAX_GLOB_PATHS = 1000

/**
 * Existing wildcard matches, resolved through links, so a wildcard that crosses a link is judged where it lands.
 * Entries of a folder reached without crossing a link share its place, so one of them stands for the rest; links
 * and everything under them are resolved one by one. The walk is bounded by folders read; past the bound, or when
 * a folder cannot be read, the selection is unresolved and asks.
 */
export function resolveRemovalGlobPaths(base, glob, platform = process.platform) {
  if (platform !== process.platform || !glob?.length) return { paths: [], unresolved: false }
  const p = pathFor(platform)
  const fold = (value) => (caseInsensitive(platform) ? value.toLowerCase() : value)
  const paths = new Set()
  const visited = new Set()
  const represented = new Set()
  let folders = 0
  let unresolved = false
  const add = (value) => {
    if (paths.size >= MAX_GLOB_PATHS) unresolved = true
    else paths.add(value)
  }
  const walk = (lexical, index, linked) => {
    if (unresolved) return
    const folder = canonicalRemovalPath(lexical, platform)
    const viaLink = linked || fold(folder) !== fold(lexical)
    if (index === glob.length) { add(folder); return }
    const key = `${fold(folder)}:${index}`
    if (visited.has(key)) return
    visited.add(key)
    if (++folders > MAX_GLOB_FOLDERS) { unresolved = true; return }
    if (glob[index] === '**') walk(folder, index + 1, viaLink)
    let entries
    let pattern
    try {
      pattern = globSegmentPattern(glob[index], platform)
      if (!pattern) { unresolved = true; return }
      entries = fs.readdirSync(folder, { withFileTypes: true })
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error?.code)) unresolved = true
      return
    }
    const last = index === glob.length - 1
    for (const entry of entries) {
      if (unresolved) return
      if (glob[index] !== '**' && !pattern.test(entry.name)) continue
      const target = p.join(folder, entry.name)
      const link = entry.isSymbolicLink()
      if (glob[index] === '**') {
        if (entry.isDirectory() || link) walk(target, index, viaLink)
      } else if (!last) walk(target, index + 1, viaLink)
      else if (link) add(canonicalRemovalPath(target, platform))
      else if (viaLink) add(target)
      else if (!represented.has(folder)) { represented.add(folder); add(target) }
    }
  }
  walk(base, 0, false)
  return { paths: [...paths], unresolved }
}

// True when glob segments under `base` match `place` or one of its ancestors below `base`.
function globReaches(base, glob, place, p, platform) {
  if (!isWithin(place, base, p) || place === base) return false
  const parts = p.relative(base, place).split(p.sep)
  const patterns = glob.map((segment) => (segment === '**' ? null : globSegmentPattern(segment, platform)))
  const memo = new Map()
  const matches = (at, index) => {
    if (at === glob.length) return true
    const key = at * (parts.length + 1) + index
    if (memo.has(key)) return memo.get(key)
    let result
    if (glob[at] === '**') result = matches(at + 1, index) || (index < parts.length && matches(at, index + 1))
    else result = index < parts.length && (!patterns[at] || patterns[at].test(parts[index])) && matches(at + 1, index + 1)
    memo.set(key, result)
    return result
  }
  return matches(0, 0)
}

function otherProfilePlaces(form, places, p, platform) {
  const profiles = []
  for (const place of places.filter(entry => entry.label === 'users folder')) {
    const key = normalizeProtectedPath(place.path, platform)
    if (!key || !isWithin(form, key, p) || form === key) continue
    const profile = p.join(key, p.relative(key, form).split(p.sep)[0])
    profiles.push({ path: profile, label: 'home folder' })
    for (const folder of HOME_FOLDERS[platform] || HOME_FOLDERS.posix) {
      profiles.push({ path: p.join(profile, folder), label: 'profile folder' })
    }
  }
  return profiles
}

/**
 * The protected place an absolute target is or contains, or null. `places` comes from buildProtectedPlaces. With
 * `glob` (the wildcard segments under the target folder), the target is what the glob matches there.
 * Other people's profile roots (a direct child of the users folder) count as well.
 */
export function findProtectedPlace(target, { platform = process.platform, places = [], glob = null } = {}) {
  const p = pathFor(platform)
  const forms = [normalizeProtectedPath(target, platform)]
  const real = forms[0] ? realTargetPath(forms[0], platform) : ''
  if (real) forms.push(normalizeProtectedPath(real, platform))
  const segments = Array.isArray(glob) && glob.length > 0 ? glob : null
  const matchAll = !!segments && segments.every((segment) => MATCH_ALL_SEGMENT.test(segment))
  for (const form of forms.filter(Boolean)) {
    const volume = volumeRootLabel(form, platform)
    if (volume && (!segments || matchAll)) return { target: form, place: form, label: volume }
    for (const place of [...places, ...otherProfilePlaces(form, places, p, platform)]) {
      const key = normalizeProtectedPath(place.path, platform)
      if (!key) continue
      const reached = segments ? (matchAll && key === form) || globReaches(form, segments, key, p, platform) : isWithin(key, form, p)
      if (reached) return { target: form, place: key, label: place.label }
      const usersFolder = place.label === 'users folder'
      if (usersFolder && (segments ? isWithin(key, form, p) : p.dirname(form) === key)) {
        return { target: form, place: segments ? key : form, label: segments ? place.label : 'home folder' }
      }
    }
  }
  return null
}

/**
 * Expands the variables a path token may use, in any shell's syntax: %VAR%, $env:VAR, ${env:VAR}, $VAR, ${VAR},
 * $HOME and a leading ~. Returns null when the token uses a variable, subexpression or substitution that cannot be
 * known before the command runs.
 */
export function expandPathVariables(token, {
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
  cwd = '',
} = {}) {
  let text = String(token ?? '')
  // !NAME! is cmd's delayed expansion (cmd /v:on): known only when the command runs.
  if (/\$\(|`|\$\{?[@*#?!$-]|\[[\w.]+\]::|%~|![A-Za-z_][\w()]*!/.test(text)) return null
  const lookup = (name) => {
    const upper = name.toUpperCase()
    if (upper === 'HOME' || (platform === 'win32' && upper === 'USERPROFILE' && !envValue(env, name, platform))) return homedir
    if (upper === 'PWD' || upper === 'CD') return cwd || undefined
    return envValue(env, name, platform)
  }
  let unknown = false
  const replace = (match, name) => {
    const value = lookup(name)
    if (value === undefined || value === '') unknown = true
    return value ?? match
  }
  text = text.replace(/%([A-Za-z_][\w()]*)%/g, replace)
    .replace(/\$\{env:([A-Za-z_][\w()]*)\}|\$env:([A-Za-z_]\w*(?:\(x86\))?)/gi, (match, a, b) => replace(match, a || b))
    .replace(/\$\{([A-Za-z_]\w*)\}|\$([A-Za-z_]\w*)/g, (match, a, b) => replace(match, a || b))
  if (unknown) return null
  if (/^~(?=$|[\\/])/.test(text)) text = String(homedir || '') + text.slice(1)
  else if (/^~[^\\/]/.test(text)) return null
  return text
}

/**
 * Resolves a delete or move target token to an absolute path. A glob resolves to the folder it starts in, with its
 * wildcard segments in `glob` (rm -rf ~/* gives the home folder and ['*']). Returns null when the target cannot be
 * known before the command runs.
 */
export function resolveTargetPath(token, { platform = process.platform, env = process.env, homedir = os.homedir(), cwd = '' } = {}) {
  const p = pathFor(platform)
  const expanded = expandPathVariables(token, { platform, env, homedir, cwd })
  if (expanded === null) return null
  // A \\?\ or \\.\ path names a drive (\\?\C:\x), a share (\\?\UNC\...) or a volume or device (\\?\Volume{...},
  // \\.\GLOBALROOT\...). Only the first two are paths ADDOM can place; the others are not known.
  const devicePrefix = platform === 'win32' ? expanded.match(/^[\\/]{2}[?.][\\/](?:UNC[\\/])?/i) : null
  if (devicePrefix && !/UNC/i.test(devicePrefix[0]) && !/^[a-z]:(?:[\\/]|$)/i.test(expanded.slice(devicePrefix[0].length))) return null
  let text = platform === 'win32' ? expanded.replace(/^[\\/]{2}[?.][\\/](?:UNC[\\/])?/i, (prefix) => (/UNC/i.test(prefix) ? '\\\\' : '')) : expanded
  let glob = null
  if (GLOB_CHARS.test(text)) {
    const separator = platform === 'win32' ? '\\' : '/'
    const segments = text.split(platform === 'win32' ? /[\\/]/ : '/')
    const globIndex = segments.findIndex((segment) => GLOB_CHARS.test(segment))
    glob = segments.slice(globIndex).filter(Boolean)
    text = segments.slice(0, globIndex).join(separator)
    if (!text) text = globIndex === 1 && segments[0] === '' ? separator : '.'
    else if (platform === 'win32' && /^[a-z]:$/i.test(text)) text += separator
  }
  if (platform === 'win32' && /^[a-z]:(?![\\/])/i.test(text)) return null
  if (!p.isAbsolute(text) && !cwd) return null
  return { path: p.resolve(cwd || '.', text), glob }
}

/** True when the target lies in the system temp folder (not the folder itself). */
export function isInTempFolder(target, { platform = process.platform, tmpdir = os.tmpdir() } = {}) {
  const p = pathFor(platform)
  const key = normalizeProtectedPath(canonicalRemovalPath(tmpdir, platform), platform)
  const form = normalizeProtectedPath(canonicalRemovalPath(target, platform), platform)
  return !!key && !!form && form !== key && isWithin(form, key, p)
}
