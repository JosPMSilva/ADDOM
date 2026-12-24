import fs from 'node:fs/promises'
import path from 'node:path'

// Types that run, install, mount or redirect when opened, after Microsoft's list of attachments Outlook blocks.
// Source code, databases and certificates on that list still open.
export const BLOCKED_ATTACHMENT_EXTENSIONS = new Set([
  '.action', '.app', '.appcontent-ms', '.appinstaller', '.application', '.appref-ms', '.appx', '.appxbundle',
  '.bash', '.bat', '.bin', '.chm', '.cmd', '.com', '.command', '.cpl', '.csh', '.diagcab', '.dll', '.drv',
  '.exe', '.gadget', '.hlp', '.hta', '.img', '.inf', '.iso', '.jar', '.jnlp', '.js', '.jse', '.ksh',
  '.library-ms', '.lnk', '.msc', '.msi', '.msix', '.msixbundle', '.msp', '.mst', '.msu', '.ocx', '.pif',
  '.pl', '.ps1', '.ps1xml', '.psd1', '.psm1', '.pssc', '.py', '.pyc', '.pyo', '.pyw', '.pyz', '.pyzw', '.reg',
  '.run', '.scf', '.scr', '.sct', '.search-ms', '.settingcontent-ms', '.sh', '.shb', '.shs', '.sys', '.theme',
  '.url', '.vbe', '.vbs', '.vhd', '.vhdx', '.website', '.workflow', '.ws', '.wsb', '.wsc', '.wsf', '.wsh',
  '.xbap', '.xll',
])

export const BLOCKED_ATTACHMENT_MIME_TYPES = new Set([
  'application/javascript',
  'application/x-bat',
  'application/x-cmd',
  'application/x-dosexec',
  'application/x-executable',
  'application/x-msdos-program',
  'application/x-msdownload',
  'application/x-msi',
  'application/x-powershell',
  'application/x-shellscript',
  'text/javascript',
  'text/x-shellscript',
])

function normalizeAbsolutePath(value = '') {
  const raw = String(value || '').trim()
  if (!raw) return ''
  return path.resolve(raw)
}

function sameOrInside(rootPath = '', candidatePath = '') {
  const root = normalizeAbsolutePath(rootPath)
  const candidate = normalizeAbsolutePath(candidatePath)
  if (!root || !candidate) return false

  const left = process.platform === 'win32' ? root.toLowerCase() : root
  const right = process.platform === 'win32' ? candidate.toLowerCase() : candidate
  if (left === right) return true

  const rel = path.relative(root, candidate)
  if (!rel) return true
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false
  return true
}

export async function validateOpenDirectoryPath(requestedPath, allowedProjectPaths = []) {
  const raw = String(requestedPath || '').trim()
  if (!raw) return { ok: false, error: 'path_required' }

  const resolved = normalizeAbsolutePath(raw)
  // Only folders inside a project the user added open, and nothing is looked up before that check.
  const allowedRoots = Array.isArray(allowedProjectPaths)
    ? allowedProjectPaths.map((entry) => normalizeAbsolutePath(entry)).filter(Boolean)
    : []
  if (!allowedRoots.some((rootPath) => sameOrInside(rootPath, resolved))) {
    return { ok: false, error: 'path_not_allowed' }
  }

  let stat
  try {
    stat = await fs.stat(resolved)
  } catch {
    return { ok: false, error: 'path_not_found' }
  }

  if (!stat.isDirectory()) {
    return { ok: false, error: 'not_a_directory' }
  }

  // A link or junction inside a project can point anywhere, so the folder that opens is the real one, and it
  // must be inside a project's real folder too.
  let realTarget
  try {
    realTarget = await fs.realpath(resolved)
  } catch {
    return { ok: false, error: 'path_not_found' }
  }
  const realRoots = await Promise.all(allowedRoots.map((rootPath) => fs.realpath(rootPath).catch(() => '')))
  if (!realRoots.some((rootPath) => rootPath && sameOrInside(rootPath, realTarget))) {
    return { ok: false, error: 'path_not_allowed' }
  }
  return { ok: true, path: realTarget }
}

// Pages a browser shows. Only these open with the system's default app, so a project file is never run.
export const BROWSER_PAGE_EXTENSIONS = new Set(['.html', '.htm', '.svg'])

/** A web page inside a project the user added, by its real path, for the system browser. */
export async function validateOpenProjectPagePath(requestedPath, allowedProjectPaths = []) {
  const raw = String(requestedPath || '').trim()
  if (!raw) return { ok: false, error: 'path_required' }
  const resolved = normalizeAbsolutePath(raw)
  if (!BROWSER_PAGE_EXTENSIONS.has(path.extname(resolved).toLowerCase())) return { ok: false, error: 'not_a_page' }
  const allowedRoots = Array.isArray(allowedProjectPaths)
    ? allowedProjectPaths.map((entry) => normalizeAbsolutePath(entry)).filter(Boolean)
    : []
  if (!allowedRoots.some((rootPath) => sameOrInside(rootPath, resolved))) return { ok: false, error: 'path_not_allowed' }
  let realTarget
  try {
    realTarget = await fs.realpath(resolved)
    if (!(await fs.stat(realTarget)).isFile()) return { ok: false, error: 'not_a_file' }
  } catch {
    return { ok: false, error: 'path_not_found' }
  }
  // A link inside a project can point anywhere: the real file must be a page inside a real project folder too.
  if (!BROWSER_PAGE_EXTENSIONS.has(path.extname(realTarget).toLowerCase())) return { ok: false, error: 'not_a_page' }
  const realRoots = await Promise.all(allowedRoots.map((rootPath) => fs.realpath(rootPath).catch(() => '')))
  if (!realRoots.some((rootPath) => rootPath && sameOrInside(rootPath, realTarget))) return { ok: false, error: 'path_not_allowed' }
  return { ok: true, path: realTarget }
}

export function validateExternalHttpUrl(value) {
  const raw = String(value || '').trim()
  if (!raw) return { ok: false, error: 'url_required' }

  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: 'invalid_url' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'unsupported_protocol' }
  }

  return { ok: true, url: parsed.toString() }
}

export function validateAttachmentOpenRequest({ mediaType = '', extension = '' } = {}) {
  const normalizedMime = String(mediaType || '').trim().toLowerCase()
  const normalizedExtension = String(extension || '').trim().toLowerCase()

  if (normalizedMime && BLOCKED_ATTACHMENT_MIME_TYPES.has(normalizedMime)) {
    return {
      ok: false,
      error: 'blocked_mime_type',
      detail: `MIME type ${normalizedMime} is not allowed.`,
    }
  }

  if (normalizedExtension && BLOCKED_ATTACHMENT_EXTENSIONS.has(normalizedExtension)) {
    return {
      ok: false,
      error: 'blocked_extension',
      detail: `Extension ${normalizedExtension} is not allowed.`,
    }
  }

  return { ok: true }
}
