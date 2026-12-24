// Suggestions for the composer's "@" picker: project files and folders, ranked.
// In a git work tree the list is what git sees (tracked plus untracked, minus ignored), so build
// output, caches and other ignored folders stay out; elsewhere the bounded project walk is used.
import fs from 'node:fs'
import path from 'node:path'
import { COPY_DIR_PARTS } from '../chat/managed-plan-project-copy.mjs'
import { runGitInCwd } from '../tools/git-tools-runtime.mjs'
import { collectAllProjectFiles } from './file-project-browser.mjs'

const INDEX_TTL_MS = 10_000
const MAX_RESULTS = 50
const MAX_QUERY_CHARS = 512
const PLANS_FOLDER = COPY_DIR_PARTS.join('/')

const indexes = new Map()

function key(rootAbs) {
  return process.platform === 'win32' ? rootAbs.toLowerCase() : rootAbs
}

// ADDOM keeps saved plans out of git with its own .gitignore; they stay pickable here.
async function savedPlanFiles(rootAbs) {
  const entries = await fs.promises.readdir(path.join(rootAbs, PLANS_FOLDER), { withFileTypes: true }).catch(() => [])
  return entries.filter((entry) => entry.isFile() && entry.name !== '.gitignore').map((entry) => `${PLANS_FOLDER}/${entry.name}`)
}

const gitPaths = (result) => String(result?.stdout || '').split('\0').filter(Boolean)

async function listFiles(rootAbs, project, safePath) {
  const run = (args) => runGitInCwd(rootAbs, ['ls-files', ...args, '-z'], 'ls-files', { protocolOutput: true }).catch(() => null)
  const [listed, deleted] = await Promise.all([run(['--cached', '--others', '--exclude-standard']), run(['--deleted'])])
  if (listed?.ok) {
    // The index still lists tracked files deleted from disk; they are not there to open or attach.
    const gone = new Set(deleted?.ok ? gitPaths(deleted) : [])
    const files = [...gitPaths(listed).filter((filePath) => !gone.has(filePath)), ...await savedPlanFiles(rootAbs)]
    return { files: [...new Set(files)], truncated: false }
  }
  const walked = await collectAllProjectFiles(project, safePath)
  return { files: walked.allFiles, truncated: walked.truncated }
}

function buildIndex({ files, truncated }) {
  const directories = new Set()
  for (const filePath of files) {
    const parts = filePath.split('/')
    for (let end = 1; end < parts.length; end += 1) directories.add(`${parts.slice(0, end).join('/')}/`)
  }
  const entries = [
    ...[...directories].map((path) => ({ path, kind: 'directory' })),
    ...files.map((path) => ({ path, kind: 'file' })),
  ]
  return { entries, directories, truncated }
}

// One listing per project, reused for INDEX_TTL_MS so typing does not re-run git on every key.
function readIndex(project, safePath, now = Date.now()) {
  const rootAbs = safePath(project, '.')
  const cached = indexes.get(key(rootAbs))
  if (cached && cached.expiresAt > now) return cached.promise
  const promise = listFiles(rootAbs, project, safePath).then(buildIndex)
  indexes.set(key(rootAbs), { promise, expiresAt: now + INDEX_TTL_MS })
  promise.catch(() => indexes.delete(key(rootAbs)))
  return promise
}

function entryName(entry) {
  const trimmed = entry.kind === 'directory' ? entry.path.slice(0, -1) : entry.path
  return trimmed.slice(trimmed.lastIndexOf('/') + 1)
}

// A word starts the text, follows a separator, or is a capital after a lowercase letter or digit (ChatPanel).
function isWordStart(text, index) {
  if (index === 0 || /[/._\-\s]/.test(text[index - 1])) return true
  const character = text[index]
  const before = text[index - 1]
  return character !== character.toLowerCase() && /[\p{Ll}\p{Nd}]/u.test(before)
}

// The query's letters in order, each one either right after the previous match or at a word start,
// so "cpc" finds ChatPanelComposer but "plan" does not find letters scattered through a path.
function subsequenceScore(text, query) {
  const lower = text.toLowerCase()
  let previous = -1
  let score = 0
  for (const character of query) {
    if (previous >= 0 && lower[previous + 1] === character) {
      previous += 1
      score += 2
      continue
    }
    // A separator typed in the query ("council.mjs", "cli/events") matches wherever it is next.
    const separator = /[/._\-\s]/.test(character)
    let found = -1
    for (let index = previous + 1; index < lower.length; index += 1) {
      if (lower[index] === character && (separator || isWordStart(text, index))) { found = index; break }
    }
    if (found === -1) return null
    previous = found
    score += 1
  }
  return score
}

// Name matches beat path matches; exact, then prefix, then substring, then letters in order.
// The query arrives lowercased; matching reads the original case for word starts.
export function scoreReference(entry, query) {
  const originalName = entryName(entry)
  const name = originalName.toLowerCase()
  const path = entry.path.toLowerCase()
  if (name === query) return 1000
  if (name.startsWith(query)) return 900
  if (name.includes(query)) return 800
  if (path.startsWith(query)) return 700
  if (path.includes(query)) return 600
  const inName = subsequenceScore(originalName, query)
  if (inName !== null) return 300 + Math.min(inName, 200)
  const inPath = subsequenceScore(entry.path, query)
  return inPath === null ? null : Math.min(inPath, 200)
}

// A test shares its source file's name, and the source is the one usually meant.
function isTestFile(entry) {
  return entry.kind === 'file' && /(^|\/)(tests?|__tests__|specs?)\/|[._-](test|spec)\.[^/]+$/i.test(entry.path)
}

function depth(entry) {
  return entry.path.split('/').filter(Boolean).length
}

function byFolderThenName(a, b) {
  if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
  return a.path.localeCompare(b.path)
}

function childrenOf(entries, folder) {
  return entries.filter((entry) => {
    if (!entry.path.startsWith(folder) || entry.path === folder) return false
    const rest = entry.path.slice(folder.length)
    return entry.kind === 'directory' ? rest.indexOf('/') === rest.length - 1 : !rest.includes('/')
  }).sort(byFolderThenName)
}

// filesOnly serves the editor's quick open, which opens files: no folders, and an empty query
// lists the shallowest files first.
export function suggestFromIndex(index, rawQuery = '', { filesOnly = false } = {}) {
  const query = String(rawQuery || '').replace(/\\/g, '/').replace(/^\.\//, '').slice(0, MAX_QUERY_CHARS)
  const entries = filesOnly ? index.entries.filter((entry) => entry.kind === 'file') : index.entries
  if (filesOnly && !query) {
    return [...entries].sort((a, b) => depth(a) - depth(b) || a.path.localeCompare(b.path)).slice(0, MAX_RESULTS)
  }
  // Bare "@": the top level, folders first. "@src/": what is in that folder.
  if (!query) return childrenOf(entries, '').slice(0, MAX_RESULTS)
  if (!filesOnly && query.endsWith('/') && index.directories.has(query)) return childrenOf(entries, query).slice(0, MAX_RESULTS)
  const needle = query.toLowerCase()
  const ranked = []
  for (const entry of entries) {
    const score = scoreReference(entry, needle)
    if (score !== null) ranked.push({ entry, score, test: isTestFile(entry) })
  }
  ranked.sort((a, b) => b.score - a.score
    || a.test - b.test
    || depth(a.entry) - depth(b.entry)
    || a.entry.path.length - b.entry.path.length
    || a.entry.path.localeCompare(b.entry.path))
  return ranked.slice(0, MAX_RESULTS).map(({ entry }) => entry)
}

export async function suggestProjectReferences(project, query, safePath, { filesOnly = false } = {}) {
  const index = await readIndex(project, safePath)
  return { ok: true, entries: suggestFromIndex(index, query, { filesOnly }), truncated: index.truncated }
}

export function clearProjectReferenceIndex() {
  indexes.clear()
}
