// Suggestions for the composer's "@" picker: functions, classes and types by name.
// git finds lines that look like a definition in the files the picker lists; each file's outline then
// says which of them are symbols and where they end. Nothing is indexed ahead.
import fs from 'node:fs'
import { extractFileOutline } from '../tools/file-outline.mjs'
import { runGitInCwd } from '../tools/git-tools-runtime.mjs'

const QUERY = /^[\p{L}_$][\p{L}\p{N}_$]{2,63}$/u
const DEFINITION_WORDS = 'function\\*?|class|const|let|var|interface|type|enum|struct|trait|impl|record|module|def|fn|func|fun|object|protocol'
// A function with no such word, as in C, Java or C# or a class method: its name, its arguments, then "{",
// or the end of the line when a type stands before the name. The outline drops the calls that look alike.
const TYPE_WORDS = '[A-Za-z_][][A-Za-z0-9_<>,.*&:?]*[[:space:]]+[*&]*'
const MAX_FILES = 24
const MAX_RESULTS = 12
const MAX_FILE_BYTES = 1024 * 1024
const TEST_PATH = /(^|\/)(tests?|__tests__|specs?)\/|[._-](test|spec)\.[^/]+$/i

/** Exact name, then prefix, then anywhere in it. */
function nameRank(name, needle) {
  const lower = name.toLowerCase()
  if (lower === needle) return 0
  if (lower.startsWith(needle)) return 1
  return lower.includes(needle) ? 2 : 3
}

function byRank(a, b) {
  return a.rank - b.rank || a.test - b.test || a.name.length - b.name.length
    || a.path.localeCompare(b.path) || a.startLine - b.startLine
}

// `path NUL line NUL match` per line; each file keeps the best name it matched.
function filesWithDefinitions(stdout, needle) {
  const files = new Map()
  for (const row of String(stdout || '').split('\n')) {
    const [filePath, , match] = row.split('\0')
    if (!match) continue
    // A match that goes on into the arguments has the name before them; the others end with it.
    const name = (/[{)]\s*$/.test(match) ? match.slice(0, match.indexOf('(')) : match).trim().split(/[\s*&]+/).pop()
    const candidate = { path: filePath, name, rank: nameRank(name, needle), test: Number(TEST_PATH.test(filePath)), startLine: 0 }
    const known = files.get(filePath)
    if (!known || byRank(candidate, known) < 0) files.set(filePath, candidate)
  }
  return [...files.values()].sort(byRank).slice(0, MAX_FILES).map((file) => file.path)
}

async function symbolsInFile(project, filePath, safePath, needle) {
  let absolute = ''
  // Git follows a linked folder; what it holds outside the project is not offered.
  try { absolute = safePath(project, filePath) } catch { return [] }
  const stat = await fs.promises.stat(absolute).catch(() => null)
  if (!stat?.isFile() || stat.size > MAX_FILE_BYTES) return []
  const text = await fs.promises.readFile(absolute, 'utf8').catch(() => '')
  return extractFileOutline(text, filePath).symbols
    .filter((symbol) => symbol.name.toLowerCase().includes(needle))
    .map((symbol) => ({
      path: filePath, name: symbol.name, startLine: symbol.startLine, endLine: Math.max(symbol.startLine, symbol.endLine || 0),
      rank: nameRank(symbol.name, needle), test: Number(TEST_PATH.test(filePath)),
    }))
}

export async function suggestProjectSymbols(project, rawQuery, safePath) {
  const query = String(rawQuery || '')
  if (!QUERY.test(query)) return { ok: true, symbols: [] }
  const root = safePath(project, '.')
  const name = query.replace(/\$/g, '\\$')
  const word = `[A-Za-z0-9_$]*${name}[A-Za-z0-9_$]*`
  const patterns = [
    `(${DEFINITION_WORDS})[[:space:]]+(\\([^)]*\\)[[:space:]]*)?${word}`,
    `^[[:space:]]*(${TYPE_WORDS})*${word}[[:space:]]*\\([^;]*\\{[[:space:]]*$`,
    `^[[:space:]]*(${TYPE_WORDS})+${word}[[:space:]]*\\([^;{]*\\)[[:space:]]*$`,
  ]
  const search = (scope) => runGitInCwd(root, ['grep', ...scope, '-z', '-n', '-o', '-i', '-I', '-E', ...patterns.flatMap((pattern) => ['-e', pattern])], 'grep',
    { protocolOutput: true, allowedExitCodes: [0, 1] }).catch(() => null)
  // Outside a repository git still searches the folder, by the same ignore files.
  let found = await search(['--untracked'])
  if (!found?.ok) found = await search(['--no-index', '--exclude-standard'])
  if (!found?.ok) return { ok: true, symbols: [] }
  const needle = query.toLowerCase()
  const files = filesWithDefinitions(found.stdout, needle)
  const symbols = (await Promise.all(files.map((filePath) => symbolsInFile(project, filePath, safePath, needle)))).flat()
  return {
    ok: true,
    symbols: symbols.sort(byRank).slice(0, MAX_RESULTS)
      .map(({ path, name: symbolName, startLine, endLine }) => ({ path, name: symbolName, startLine, endLine })),
  }
}
