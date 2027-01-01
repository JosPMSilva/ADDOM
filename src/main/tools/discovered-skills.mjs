import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { findBuiltinSkill } from './builtin-skills.mjs'

// User, project and installed SKILL.md skills, the open standard Claude Code, Codex and opencode share:
// each skill is a folder with a SKILL.md whose frontmatter gives its name and description. Only those
// two fields reach the prompt; the body is read on demand with read_file.

const MAX_SKILLS_PER_ROOT = 200
const FRONTMATTER_READ_BYTES = 8 * 1024
const MAX_NAME_LENGTH = 64
const MAX_DESCRIPTION_LENGTH = 1024
// Over budget, descriptions are first cut to this length before any is dropped.
const SHORT_DESCRIPTION_LENGTH = 250
// The listing's share of the context window, at about 4 characters per token.
const LISTING_WINDOW_SHARE = 0.01
const CHARS_PER_TOKEN = 4
const DEFAULT_WINDOW_TOKENS = 128_000

const parsedSkillFiles = new Map()

function isDirectory(target) {
  try { return fs.statSync(target).isDirectory() } catch { return false }
}

function fileSignature(file) {
  try {
    const stat = fs.statSync(file)
    return stat.isFile() ? `${stat.mtimeMs}:${stat.size}` : ''
  } catch { return '' }
}

// The project folder, then each parent up to the repository root (the nearest folder with .git).
// Without a repository only the project folder itself is searched.
function projectSearchFolders(projectFolder = '') {
  const start = String(projectFolder || '').trim()
  if (!start) return []
  const folders = []
  let current = path.resolve(start)
  for (;;) {
    folders.push(current)
    if (fs.existsSync(path.join(current, '.git'))) return folders
    const parent = path.dirname(current)
    if (parent === current) return [folders[0]]
    current = parent
  }
}

/**
 * Skill roots, highest priority first. installedSkillsDir is where ADDOM installs skills
 * (resolveInstalledSkillsDir in local-skill-tools.mjs).
 */
export function resolveSkillRoots({ projectFolder = '', homeDir = os.homedir(), installedSkillsDir = '' } = {}) {
  const roots = []
  for (const folder of projectSearchFolders(projectFolder)) {
    roots.push({ dir: path.join(folder, '.agents', 'skills'), source: 'project' })
    roots.push({ dir: path.join(folder, '.claude', 'skills'), source: 'project' })
  }
  const home = String(homeDir || '').trim()
  if (home) roots.push({ dir: path.join(home, '.agents', 'skills'), source: 'user' })
  const installed = String(installedSkillsDir || '').trim()
  if (installed) roots.push({ dir: installed, source: 'installed' })
  return roots
}

function unquote(value = '') {
  const text = String(value).trim()
  return text.length >= 2 && (text[0] === '"' || text[0] === "'") && text.at(-1) === text[0] ? text.slice(1, -1) : text
}

// The YAML subset skill files use: `key: value`, quoted values, and folded or literal blocks (`>`, `|`).
export function parseSkillFrontmatter(text = '') {
  const lines = String(text).replace(/^\uFEFF/u, '').split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return null
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (end < 0) return null
  const fields = {}
  for (let index = 1; index < end; index += 1) {
    const match = lines[index].match(/^([A-Za-z0-9_-]+):(.*)$/)
    if (!match) continue
    const [, key, rawValue] = match
    const value = rawValue.trim()
    if (/^[>|][+-]?$/.test(value)) {
      const block = []
      while (index + 1 < end && (/^\s/.test(lines[index + 1]) || !lines[index + 1].trim())) block.push(lines[++index].trim())
      fields[key] = block.filter(Boolean).join(value[0] === '>' ? ' ' : '\n')
    } else {
      fields[key] = unquote(value)
    }
  }
  return fields
}

function readSkillFile(file) {
  const signature = fileSignature(file)
  if (!signature) return null
  const cached = parsedSkillFiles.get(file)
  if (cached?.signature === signature) return cached.fields
  let fields = null
  try {
    const handle = fs.openSync(file, 'r')
    try {
      const buffer = Buffer.alloc(FRONTMATTER_READ_BYTES)
      const read = fs.readSync(handle, buffer, 0, buffer.length, 0)
      fields = parseSkillFrontmatter(buffer.subarray(0, read).toString('utf8'))
    } finally { fs.closeSync(handle) }
  } catch { fields = null }
  parsedSkillFiles.set(file, { signature, fields })
  return fields
}

function skillFromFolder(dir, source) {
  const file = path.join(dir, 'SKILL.md')
  const fields = readSkillFile(file)
  if (!fields) return null
  const name = String(fields.name || path.basename(dir)).trim()
  const description = String(fields.description || '').replace(/\s+/g, ' ').trim()
  if (!name || name.length > MAX_NAME_LENGTH || /[\s/\\]/.test(name) || !description) return null
  // The skill's author keeps it for the user: a model learns of it only once the user names it.
  const userOnly = String(fields['disable-model-invocation']).trim().toLowerCase() === 'true'
  return { name, description: description.slice(0, MAX_DESCRIPTION_LENGTH), path: file, dir, source, ...(userOnly ? { userOnly } : {}) }
}

function skillsInRoot({ dir, source }) {
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  return entries
    // Dot folders hold a runtime's own system skills (such as .system), not the user's.
    .filter(entry => !entry.name.startsWith('.') && (entry.isDirectory() || entry.isSymbolicLink()))
    .map(entry => entry.name).sort().slice(0, MAX_SKILLS_PER_ROOT)
    .map(name => path.join(dir, name))
    .filter(isDirectory)
    .map(folder => skillFromFolder(folder, source))
    .filter(Boolean)
}

/** True when a text names the skill as the "/" menu writes it: "/name" as a word of its own. */
export function namesSkill(text = '', name = '') {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\s)/${escaped}(?=$|[\\s.,;:!?)])`, 'iu').test(String(text))
}

/**
 * The skills to list, highest priority first: one per name, never one named like an ADDOM skill.
 * A skill only the user may start is listed when readUserText() names it; includeUserOnly lists them all.
 */
export function discoverSkills({ includeUserOnly = false, readUserText = () => '', ...options } = {}) {
  const seen = new Set()
  const skills = []
  for (const root of resolveSkillRoots(options)) {
    for (const skill of skillsInRoot(root)) {
      const key = skill.name.toLowerCase()
      if (seen.has(key) || findBuiltinSkill(key)) continue
      seen.add(key)
      skills.push(skill)
    }
  }
  if (includeUserOnly || !skills.some(skill => skill.userOnly)) return skills
  const userText = readUserText()
  return skills.filter(skill => !skill.userOnly || namesSkill(userText, skill.name))
}

/** The listing's budget in characters: 1% of the route's context window. */
export function skillListingBudgetChars(contextWindowTokens = 0) {
  const tokens = Number(contextWindowTokens) > 0 ? Number(contextWindowTokens) : DEFAULT_WINDOW_TOKENS
  return Math.floor(tokens * LISTING_WINDOW_SHARE * CHARS_PER_TOKEN)
}

function shorten(text, limit) {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text
}

/**
 * One line per skill, ADDOM's own first. Over budget, descriptions are shortened, then dropped from the
 * lowest-priority skill up; names and paths always stay, so every skill can still be found and read.
 */
export function formatSkillListingLines({ builtinSkills = [], discoveredSkills = [], budgetChars = Infinity } = {}) {
  const entries = [
    ...builtinSkills.map(skill => ({ head: `- ${skill.name} (${skill.path})`, description: skill.description })),
    ...discoveredSkills.map(skill => ({ head: `- ${skill.name} [${skill.source}] (${skill.path})`, description: skill.description })),
  ]
  const render = () => entries.map(entry => (entry.description ? `${entry.head}: ${entry.description}` : entry.head))
  const size = () => render().reduce((total, line) => total + line.length + 1, 0)
  if (size() > budgetChars) {
    for (const entry of entries) entry.description = shorten(entry.description, SHORT_DESCRIPTION_LENGTH)
  }
  // ADDOM's own skills keep their descriptions: they say when to read them.
  for (let index = entries.length - 1; index >= builtinSkills.length && size() > budgetChars; index -= 1) {
    entries[index].description = ''
  }
  return render()
}
