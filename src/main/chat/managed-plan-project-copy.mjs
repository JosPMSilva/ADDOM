import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { renameWithRetry } from '../tools/rename-with-retry.mjs'

// Every managed plan is also saved in its project, under a folder Git ignores until the user decides otherwise.
export const COPY_DIR_PARTS = Object.freeze(['.addom', 'plans'])
const COPY_PATH_PATTERN = /^\.addom\/plans\/[^/\\]+\.md$/
const COPY_GITIGNORE = '# Plans saved by ADDOM. Delete this file to track them in Git.\n*\n'
const MAX_TITLE_LENGTH = 120
const MAX_SLUG_LENGTH = 60

function plainHeadingText(value = '') {
  return String(value || '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The plan's title is the first level-one heading the model wrote, outside code blocks. */
export function planDocumentTitle(content = '') {
  let fenced = false
  for (const line of String(content || '').split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced
    if (fenced) continue
    const heading = line.match(/^#\s+(.+?)\s*#*\s*$/)
    if (heading) return plainHeadingText(heading[1]).slice(0, MAX_TITLE_LENGTH)
  }
  return ''
}

function slugify(title = '') {
  const slug = String(title || '')
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/^-+|-+$/g, '')
  return slug || 'plan'
}

function localDate(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function usableProjectRoot(projectRoot = '') {
  const raw = String(projectRoot || '').trim()
  if (!raw || !path.isAbsolute(raw)) return ''
  try {
    return fs.statSync(raw).isDirectory() ? fs.realpathSync.native(raw) : ''
  } catch {
    return ''
  }
}

function copyAbsolutePath(projectRoot, relativePath) {
  return path.join(projectRoot, ...relativePath.split('/'))
}

export function normalizePlanDocumentFields(raw = null) {
  if (!raw || typeof raw !== 'object') return {}
  const title = plainHeadingText(raw.title).slice(0, MAX_TITLE_LENGTH)
  const projectCopyPath = String(raw.projectCopyPath || '').trim()
  return {
    ...(title ? { title } : {}),
    ...(COPY_PATH_PATTERN.test(projectCopyPath) ? { projectCopyPath } : {}),
  }
}

function copyText(content = '') {
  return `${String(content || '').trim()}\n`
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8')
  } catch {
    return null
  }
}

function textHash(text) {
  return text === null ? '' : crypto.createHash('sha256').update(text).digest('hex')
}

// Beside the managed plan, a small record keeps the fingerprint of the copy last written, so a copy left behind
// by a failed revision is still recognised as the plan's own and updated in place.
function writtenCopyRecordPath(managedFilePath = '') {
  return /\.md$/i.test(managedFilePath) ? managedFilePath.replace(/\.md$/i, '.copy-sha256') : ''
}

function readWrittenCopyHash(recordPath = '') {
  const hash = String((recordPath ? readText(recordPath) : '') || '').trim()
  return /^[a-f0-9]{64}$/.test(hash) ? hash : ''
}

function recordWrittenCopy(recordPath = '', text = '') {
  if (!recordPath) return
  const temporary = `${recordPath}.${process.pid}.${crypto.randomUUID()}.tmp`
  try {
    fs.writeFileSync(temporary, `${textHash(text)}\n`, 'utf8')
    renameWithRetry(temporary, recordPath)
  } catch {
    // Without the record, the copy is still recognised while it holds the plan's previous or current content.
  } finally {
    fs.rmSync(temporary, { force: true })
  }
}

// A plan only replaces a file that still holds one of its own versions; any other file belongs to someone else.
function freeOrOwned(filePath, owned) {
  const existing = fs.lstatSync(filePath, { throwIfNoEntry: false })
  if (!existing) return true
  return existing.isFile() && owned.includes(textHash(readText(filePath)))
}

/**
 * Names a plan document from its content. A plan keeps the project copy name it got at its first write while
 * that file is free or still holds the plan, so revisions update one file; otherwise it takes a free
 * `YYYY-MM-DD-<title>.md` name.
 */
export function planDocumentFields({ projectRoot = '', content = '', previous = null, now = new Date(), owned = [] } = {}) {
  const title = planDocumentTitle(content)
  const named = (projectCopyPath = '') => ({ ...(title ? { title } : {}), ...(projectCopyPath ? { projectCopyPath } : {}) })
  const kept = normalizePlanDocumentFields(previous).projectCopyPath
  const root = usableProjectRoot(projectRoot)
  if (!root) return named(kept)
  const base = `${localDate(now)}-${slugify(title)}`
  const candidate = (attempt) => [...COPY_DIR_PARTS, `${base}${attempt === 1 ? '' : `-${attempt}`}.md`].join('/')
  // The copy is optional: a folder that is missing, linked or unreadable is never probed and never stops the
  // plan from being written. The writer checks the folder again before it creates anything.
  try {
    if (!copyFolderInsideProject(root)) return named(kept || candidate(1))
    if (kept && freeOrOwned(copyAbsolutePath(root, kept), owned)) return named(kept)
    for (let attempt = 1; attempt <= 99; attempt += 1) {
      if (!fs.lstatSync(copyAbsolutePath(root, candidate(attempt)), { throwIfNoEntry: false })) return named(candidate(attempt))
    }
    return named()
  } catch {
    return named(kept || candidate(1))
  }
}

/**
 * Names the copy of a plan about to be written and returns how to write it once the managed plan is committed.
 * A copy is the plan's own while it holds the content last written to it, the plan's current file (read before
 * it is replaced) or the new content.
 */
export function prepareProjectPlanCopy({ projectRoot = '', content = '', previous = null, managedFilePath = '', now } = {}) {
  const recordPath = writtenCopyRecordPath(managedFilePath)
  const previousContent = managedFilePath ? readText(managedFilePath) : null
  const owned = [
    textHash(copyText(content)),
    ...(previousContent === null ? [] : [textHash(copyText(previousContent))]),
    readWrittenCopyHash(recordPath),
  ].filter(Boolean)
  return {
    fields: planDocumentFields({ projectRoot, content, previous, now, owned }),
    write: (document) => writeProjectPlanCopy(projectRoot, document, content, { owned, recordPath }),
  }
}

/** Where the plan's project copy lives, or null when the plan has none or its project folder is gone. */
export function resolveProjectPlanCopy(projectRoot = '', document = null) {
  const relativePath = normalizePlanDocumentFields(document).projectCopyPath
  const root = usableProjectRoot(projectRoot)
  if (!relativePath || !root) return null
  return { root, relativePath, filePath: copyAbsolutePath(root, relativePath) }
}

// Each folder on the way to the copy must be a real folder inside the project. A link is refused before
// anything is created through it, so a link out of the project never gains a folder.
function copyFolderInsideProject(root, { create = false } = {}) {
  let folder = root
  for (const part of COPY_DIR_PARTS) {
    folder = path.join(folder, part)
    let existing = fs.lstatSync(folder, { throwIfNoEntry: false })
    if (!existing && create) {
      fs.mkdirSync(folder)
      existing = fs.lstatSync(folder)
    }
    if (!existing?.isDirectory()) return ''
  }
  return path.relative(root, fs.realpathSync.native(folder)) === path.join(...COPY_DIR_PARTS) ? folder : ''
}

/** Writes the project copy after the managed plan is committed. A failure leaves the managed plan intact. */
export function writeProjectPlanCopy(projectRoot = '', document = null, content = '', { owned = [], recordPath = '' } = {}) {
  const target = resolveProjectPlanCopy(projectRoot, document)
  if (!target) return { ok: false, error: 'plan_copy_unavailable' }
  const text = copyText(content)
  const written = () => {
    recordWrittenCopy(recordPath, text)
    return { ok: true, filePath: target.filePath, relativePath: target.relativePath }
  }
  try {
    const folder = copyFolderInsideProject(target.root, { create: true })
    if (!folder) return { ok: false, error: 'plan_copy_outside_project' }
    const ignoreFile = path.join(folder, '.gitignore')
    if (!fs.existsSync(ignoreFile)) fs.writeFileSync(ignoreFile, COPY_GITIGNORE, { encoding: 'utf8', flag: 'wx' })
    const existing = fs.lstatSync(target.filePath, { throwIfNoEntry: false })
    if (!existing) {
      // A new copy never replaces a file that appeared after its name was chosen.
      fs.writeFileSync(target.filePath, text, { encoding: 'utf8', flag: 'wx' })
      return written()
    }
    if (!existing.isFile()) return { ok: false, error: 'plan_copy_target_unsafe' }
    if (![textHash(text), ...owned].includes(textHash(readText(target.filePath)))) return { ok: false, error: 'plan_copy_target_changed' }
    const temporary = `${target.filePath}.${process.pid}.${crypto.randomUUID()}.tmp`
    try {
      fs.writeFileSync(temporary, text, 'utf8')
      renameWithRetry(temporary, target.filePath)
    } finally {
      fs.rmSync(temporary, { force: true })
    }
    return written()
  } catch {
    return { ok: false, error: 'plan_copy_failed' }
  }
}

/** A copy counts as saved only while it holds the plan's current content, so a stale or edited copy does not. */
export function projectPlanCopySaved(projectRoot = '', document = null, content = '') {
  const target = resolveProjectPlanCopy(projectRoot, document)
  if (!target) return false
  try {
    if (!copyFolderInsideProject(target.root)) return false
    const existing = fs.lstatSync(target.filePath, { throwIfNoEntry: false })
    return existing?.isFile() === true && readText(target.filePath) === copyText(content)
  } catch {
    return false
  }
}
