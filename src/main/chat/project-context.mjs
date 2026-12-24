import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { getDb } from '../memory/db.mjs'
import { APPLICATION_NOTICE_KIND } from '../../common/chat/turn-user-message.mjs'
import { PROJECT_CONTEXT_HEADER, PROJECT_CONTEXT_UPDATE_HEADER } from '../api-clients/provider-turn-context.mjs'

// The instruction files the user keeps for ADDOM: a global ADDOM.md in ADDOM's data folder, and the
// project's shared AGENTS.md and private ADDOM.md. A thread reads them once per context epoch (its
// first request, then each compaction) into a baseline row that stays the same until the next
// epoch, so the system prompt, the provider's cache and the OpenAI response chain are untouched by a
// change mid-thread. A change is sent once as its own recorded notice, after the request that saw it.

export const PROJECT_CONTEXT_UPDATE_KIND = 'project_context_update'
// A file above 4 MiB is refused with a notice, never cut.
export const PROJECT_CONTEXT_MAX_FILE_BYTES = 4 * 1024 * 1024
export const PROJECT_CONTEXT_WARN_LINES = 200
const WARN_LINES = PROJECT_CONTEXT_WARN_LINES
// The share of the room before compaction the files may take. Above it the user is warned, and a change
// replaces the baseline instead of being appended: each notice carries a whole file, so large files
// would otherwise pile up copies until the next compaction.
export const PROJECT_CONTEXT_ROOM_SHARE = 0.1
const ROOM_SHARE = PROJECT_CONTEXT_ROOM_SHARE

// Baseline order: broad to specific, so the most specific file is read last.
const SOURCES = Object.freeze([
  { key: 'global', file: 'ADDOM.md', label: 'global ADDOM.md (all projects, private)', root: 'userData' },
  { key: 'agents', file: 'AGENTS.md', label: 'AGENTS.md (this project, shared)', root: 'project' },
  { key: 'project', file: 'ADDOM.md', label: 'ADDOM.md (this project, private)', root: 'project' },
])
const labelOf = key => SOURCES.find(source => source.key === key)?.label || key

export const PROJECT_CONTEXT_KEYS = Object.freeze(SOURCES.map(source => source.key))

// Where one instruction file lives: the loader, the path rule, update_instructions and the panel all ask here.
export function instructionFilePath(key, { projectFolder = '', userDataPath = '' } = {}) {
  const source = SOURCES.find(entry => entry.key === key)
  const folder = String((source?.root === 'userData' ? userDataPath : projectFolder) || '').trim()
  return source && folder ? path.join(folder, source.file) : ''
}

// Whether a path is one of the project's instruction files (AGENTS.md, ADDOM.md), however it is spelled:
// case-insensitive, and through the project folder's real path.
export function isProjectInstructionFilePath(projectFolder, candidates = []) {
  const folder = String(projectFolder || '').trim()
  if (!folder) return false
  const roots = new Set([path.resolve(folder)])
  try { roots.add(fs.realpathSync.native(folder)) } catch { /* the folder as given */ }
  const targets = new Set([...roots].flatMap(rootPath => SOURCES.filter(source => source.root === 'project')
    .map(source => path.join(rootPath, source.file).toLowerCase())))
  return candidates.some(candidate => candidate && targets.has(path.resolve(String(candidate)).toLowerCase()))
}

export const projectContextHash = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 32)
const hashText = projectContextHash

// The revision of each file this thread's model has seen: set at each turn start (the baseline plus the
// notice it just got), advanced by its own update_instructions writes. Kept in memory: after a restart the
// next turn start sets it again.
const seenByThread = new Map()
export function projectContextSeen(threadId) {
  return seenByThread.get(String(threadId || '')) || null
}
export function noteProjectContextSeen(threadId, key, hash) {
  const id = String(threadId || '')
  if (!id) return
  seenByThread.set(id, { ...(seenByThread.get(id) || {}), [key]: hash ?? null })
}

export const isProjectContextRow = row => row?.addomHistory?.projectContextBaseline === true

const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b

// One instruction file as it is on disk: ok (with its text), absent, too_large or error. In a project a
// link is followed only to a file in the same folder's real path, so a link to a file elsewhere (a cloned
// repository's AGENTS.md pointing at a secret) is refused before any byte is read. The global file lives
// in ADDOM's own data folder, which no repository can plant a link in, so it may link anywhere (a dotfiles
// folder). Every reader uses this: the loader, the helpers, the panel and update_instructions.
export async function readInstructionFileText(filePath, { linksAnywhere = false } = {}) {
  try {
    const [realFile, realFolder] = await Promise.all([fs.promises.realpath(filePath), fs.promises.realpath(path.dirname(filePath))])
    if (!linksAnywhere && !samePath(path.dirname(realFile), realFolder)) return { status: 'error', error: 'links_outside_folder' }
    const stat = await fs.promises.stat(realFile)
    if (!stat.isFile()) return { status: 'absent' }
    if (stat.size > PROJECT_CONTEXT_MAX_FILE_BYTES) return { status: 'too_large', bytes: stat.size }
    const text = await fs.promises.readFile(realFile, 'utf8')
    return { status: 'ok', text, hash: hashText(text) }
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { status: 'absent' }
    return { status: 'error', error: String(error?.code || error?.message || error) }
  }
}

async function readSource(source, folder) {
  return { key: source.key, ...await readInstructionFileText(path.join(folder, source.file), { linksAnywhere: source.root === 'userData' }) }
}

// Every source as it is on disk now: ok (with its text), absent, too_large or error.
export async function readProjectContextSources({ projectFolder = '', userDataPath = '' } = {}) {
  const folders = { project: String(projectFolder || '').trim(), userData: String(userDataPath || '').trim() }
  return Promise.all(SOURCES.map(source => folders[source.root]
    ? readSource(source, folders[source.root]) : { key: source.key, status: 'absent' }))
}

const fileBlock = (key, text) => [`--- begin ${labelOf(key)} ---`, text, `--- end ${labelOf(key)} ---`].join('\n')

export function formatProjectContextBaseline(sources = {}) {
  const present = SOURCES.filter(source => typeof sources[source.key]?.text === 'string')
  if (!present.length) return ''
  return [
    PROJECT_CONTEXT_HEADER,
    'The user keeps these instruction files for ADDOM. They are the user\'s standing guidance for this work. '
      + 'Where they disagree, this project\'s ADDOM.md comes before AGENTS.md, and AGENTS.md before the global ADDOM.md; '
      + 'what the user says in this conversation comes before all of them. ADDOM\'s permissions still decide which actions run. '
      + `A later ${PROJECT_CONTEXT_UPDATE_HEADER} replaces the text of the file it names.`,
    ...present.map(source => fileBlock(source.key, sources[source.key].text)),
  ].join('\n\n')
}

export function formatProjectContextUpdate(changes = []) {
  return [
    PROJECT_CONTEXT_UPDATE_HEADER,
    'ADDOM noticed a change to the user\'s instruction files since they were last sent. This is not a new request from the user.',
    ...changes.map(change => typeof change.text === 'string'
      ? `This replaces the earlier text of ${labelOf(change.key)}:\n\n${fileBlock(change.key, change.text)}`
      : `${labelOf(change.key)} was removed. Its earlier text no longer applies.`),
  ].join('\n\n')
}

// The thread's baseline: one row per thread (thread_project_context), replaced at each new epoch.

export function loadThreadProjectContext(threadId, db = getDb()) {
  if (!threadId) return null
  const row = db.prepare('SELECT epoch_id, scope_key, sources_json FROM thread_project_context WHERE thread_id = ?').get(threadId)
  if (!row) return null
  const data = JSON.parse(row.sources_json)
  return { epochId: row.epoch_id, scopeKey: row.scope_key, sources: data.sources || {}, projectFolder: data.projectFolder || '',
    userDataPath: data.userDataPath || '', announce: data.announce === true, generation: Number(data.generation) || 0,
    latest: data.latest && typeof data.latest === 'object' ? data.latest : null }
}

export function saveThreadProjectContext(threadId, state, db = getDb()) {
  if (!threadId) return
  db.prepare(`INSERT INTO thread_project_context (thread_id, epoch_id, scope_key, sources_json, updated_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(thread_id) DO UPDATE SET epoch_id = excluded.epoch_id,
    scope_key = excluded.scope_key, sources_json = excluded.sources_json, updated_at = excluded.updated_at`)
    .run(threadId, state.epochId, state.scopeKey, JSON.stringify({ sources: state.sources, projectFolder: state.projectFolder || '',
      userDataPath: state.userDataPath || '', announce: state.announce === true, generation: Number(state.generation) || 0,
      ...(state.latest ? { latest: state.latest } : {}) }), Date.now())
}

export function deleteThreadProjectContext(threadIds = [], db = getDb()) {
  const ids = threadIds.map(id => String(id || '').trim()).filter(Boolean)
  if (!ids.length) return 0
  return Number(db.prepare(`DELETE FROM thread_project_context WHERE thread_id IN (${ids.map(() => '?').join(',')})`)
    .run(...ids).changes || 0)
}

// What the model was last given for each file: the baseline, then each update row of this epoch still in
// the history, in order. A rewind that drops an update row drops it here too, so the change is sent again.
export function lastSentProjectContext(baselineSources = {}, history = [], epochId = '') {
  const hashes = Object.fromEntries(Object.entries(baselineSources).map(([key, value]) => [key, value?.hash || null]))
  for (const row of history) {
    const update = row?.addomHistory?.projectContext
    if (!update || update.epochId !== epochId) continue
    Object.assign(hashes, update.sources)
  }
  return hashes
}

// The baseline a notice was sent against: its epoch, its generation and its files. A notice from before a
// baseline was replaced (a new epoch, or a crowded baseline replaced) no longer counts as sent; the
// generation keeps it so when a later baseline happens to have the same files again.
const baselineKey = state => `${state.epochId}|${Number(state.generation) || 0}|${hashText(JSON.stringify(Object.entries(state.sources)
  .map(([key, value]) => [key, value?.hash || null]).sort()))}`

const baselineFromRead = read => Object.fromEntries(read
  .filter(source => source.status === 'ok').map(source => [source.key, { hash: source.hash, text: source.text }]))

function readNotices(read) {
  return read.filter(source => source.status === 'error' || source.status === 'too_large').map(source => ({
    type: 'warning',
    text: source.status === 'too_large'
      ? `ADDOM did not load ${labelOf(source.key)}: it is ${Math.ceil(source.bytes / 1024 / 1024)} MiB, above the 4 MiB limit. Make it smaller to use it.`
      : source.error === 'links_outside_folder'
        ? `ADDOM did not load ${labelOf(source.key)}: it is a link to a file outside its folder. Replace the link with the file itself to use it.`
        : `ADDOM could not read ${labelOf(source.key)} (${source.error}). It keeps the last text it read, and tries again next turn.`,
    meta: { noticeType: 'project_context_unreadable', source: source.key, reason: source.status,
      dedupeKey: `project-context:${source.key}:${source.status}` },
  }))
}

function sizeNotices(sources, baselineText, roomTokens, estimateTokens) {
  const notices = []
  for (const [key, value] of Object.entries(sources)) {
    const lines = value.text.split('\n').length
    if (lines > WARN_LINES) notices.push({ type: 'info', text: `${labelOf(key)} has ${lines} lines. Files above ${WARN_LINES} lines cost more on every request and are followed less reliably.`,
      meta: { noticeType: 'project_context_size', source: key, dedupeKey: `project-context-lines:${key}` } })
  }
  const tokens = estimateTokens(baselineText)
  if (roomTokens > 0 && tokens > roomTokens * ROOM_SHARE) {
    notices.push({ type: 'warning', text: `The instruction files take about ${tokens} tokens, ${Math.round(tokens / roomTokens * 100)}% of the space before this thread compacts. Each edit to them now resends them whole.`,
      meta: { noticeType: 'project_context_size', source: 'all', dedupeKey: 'project-context-share' } })
  }
  return notices
}

// The baseline row after the host instructions, with every earlier baseline and notice left out.
function placeBaseline(rows, baselineText) {
  const lead = rows.findIndex(row => !['system', 'developer'].includes(row?.role) || row?.addomHistory?.hostInstructions !== true)
  const at = lead < 0 ? rows.length : lead
  return baselineText
    ? [...rows.slice(0, at), { role: 'system', content: baselineText, addomHistory: { hostInstructions: true, projectContextBaseline: true } }, ...rows.slice(at)]
    : rows
}

// What a file that cannot be read now falls back to: the text this thread was last given for it (its
// latest change, not just the baseline), or nothing when its deletion was the last thing sent.
function keptUnreadable(read, stored) {
  if (!stored) return {}
  const last = stored.latest || stored.sources || {}
  return Object.fromEntries(read.filter(source => ['error', 'too_large'].includes(source.status) && last[source.key])
    .map(source => [source.key, last[source.key]]))
}

// The latest readable text of each file after this read: what the model has once this turn's change is sent.
function latestAfter(read, previous = {}) {
  const latest = { ...previous }
  for (const source of read) {
    if (source.status === 'ok') latest[source.key] = { hash: source.hash, text: source.text }
    if (source.status === 'absent') delete latest[source.key]
  }
  return latest
}

const withoutProjectContext = rows => rows.filter(row => !isProjectContextRow(row) && !row?.addomHistory?.projectContext)

// The baseline a compaction commits with: the files as they are now, read from the folders this thread's
// turns use. Nothing is stored until the checkpoint is committed: `save` then keys it to the checkpoint,
// so the next turn starts on it without reading again, and shows any size warning. Null for a thread
// that has no project context yet.
export async function prepareCheckpointProjectContext({ threadId = '', db } = {}) {
  const stored = threadId ? loadThreadProjectContext(threadId, db) : null
  if (!stored?.projectFolder && !stored?.userDataPath) return null
  const read = await readProjectContextSources({ projectFolder: stored.projectFolder, userDataPath: stored.userDataPath })
  const sources = { ...keptUnreadable(read, stored), ...baselineFromRead(read) }
  const text = formatProjectContextBaseline(sources)
  // A changed baseline is announced by the next turn start, which applies its own size line.
  const announce = text !== formatProjectContextBaseline(stored.sources)
  return {
    text,
    previousText: formatProjectContextBaseline(stored.sources),
    place: rows => placeBaseline(withoutProjectContext(rows), text),
    withoutNotices: rows => rows.filter(row => !row?.addomHistory?.projectContext),
    save: epochId => saveThreadProjectContext(threadId, { epochId, scopeKey: stored.scopeKey, sources,
      projectFolder: stored.projectFolder, userDataPath: stored.userDataPath, announce, generation: (stored.generation || 0) + 1,
      latest: sources }, db),
  }
}

// A helper's baseline row: the files as they are when its run starts, read from the original project
// (a helper's working copy lacks git-ignored files such as ADDOM.md). Unchanged files give the same
// bytes, so a continued helper keeps its cache; nothing is stored. Null when there are no files.
export async function readProjectContextBaselineRow({ projectFolder = '', userDataPath = '' } = {}) {
  const read = await readProjectContextSources({ projectFolder, userDataPath })
  const text = formatProjectContextBaseline(baselineFromRead(read))
  return text ? { role: 'system', content: text, addomHistory: { hostInstructions: true, projectContextBaseline: true } } : null
}

// Places this thread's project context in a turn's history. `history` starts with the host instructions.
// Returns the new history, the update to record (if a file changed), and the notices to show.
export async function applyProjectContext(history, { threadId = '', turnId = '', projectFolder = '', userDataPath = '',
  epochId = '', roomTokens = 0, estimateTokens = text => Math.ceil(text.length / 4), db } = {}) {
  let rows = history.filter(row => !isProjectContextRow(row))
  const read = await readProjectContextSources({ projectFolder, userDataPath })
  // After this turn start the model has every readable file as it is now; one it cannot read keeps its last revision.
  if (threadId) {
    const previous = seenByThread.get(String(threadId)) || {}
    seenByThread.set(String(threadId), Object.fromEntries(read.map(source => [source.key,
      source.status === 'ok' ? source.hash : source.status === 'absent' ? null : previous[source.key] ?? null])))
  }
  const notices = readNotices(read)
  const scopeKey = `${path.resolve(projectFolder || '.')}|${path.resolve(userDataPath || '.')}`
  const stored = threadId ? loadThreadProjectContext(threadId, db) : null
  let state = stored
  let rebased = false
  const changed = state ? read.filter(source => (source.status === 'ok' && state.sources[source.key]?.hash !== source.hash)
    || (source.status === 'absent' && state.sources[source.key])) : []
  // Over the line counts the baseline plus the changed text, so a file that grows past it is caught too.
  const crowded = changed.length > 0 && roomTokens > 0 && estimateTokens(formatProjectContextBaseline(state.sources))
    + changed.reduce((sum, source) => sum + estimateTokens(source.text || ''), 0) > roomTokens * ROOM_SHARE
  if (!state || state.epochId !== epochId || state.scopeKey !== scopeKey || crowded) {
    // A file that cannot be read now keeps the text this thread last had for it.
    const sources = { ...(stored?.scopeKey === scopeKey ? keptUnreadable(read, stored) : {}), ...baselineFromRead(read) }
    state = { epochId, scopeKey, sources, projectFolder, userDataPath, generation: (stored?.generation || 0) + 1, latest: sources }
    if (threadId) saveThreadProjectContext(threadId, state, db)
    rebased = true
  }
  const baselineText = formatProjectContextBaseline(state.sources)
  // A baseline a compaction stored is announced by the first turn that uses it.
  if (rebased || state.announce) notices.push(...sizeNotices(state.sources, baselineText, roomTokens, estimateTokens))
  if (!rebased && state.announce && threadId) saveThreadProjectContext(threadId, { ...state, announce: false }, db)
  // A notice sent against an earlier baseline would contradict the current one: it is left out.
  const key = baselineKey(state)
  rows = withoutStaleProjectContextNotices(rows, key)
  const placed = placeBaseline(rows, baselineText)
  if (rebased) return { history: placed, update: null, notices, baselineKey: key }
  const sent = lastSentProjectContext(state.sources, placed, baselineKey(state))
  const changes = []
  for (const source of read) {
    if (source.status === 'ok' && sent[source.key] !== source.hash) changes.push({ key: source.key, hash: source.hash, text: source.text })
    if (source.status === 'absent' && sent[source.key]) changes.push({ key: source.key, hash: null })
  }
  if (!changes.length) return { history: placed, update: null, notices, baselineKey: key }
  // The change is sent with this turn: it is now the text a later re-base keeps for a file it cannot read.
  if (threadId) saveThreadProjectContext(threadId, { ...state, announce: false, latest: latestAfter(read, state.latest || state.sources) }, db)
  const update = {
    content: formatProjectContextUpdate(changes),
    projectContext: { epochId: baselineKey(state), sources: Object.fromEntries(changes.map(change => [change.key, change.hash])) },
    turnId,
  }
  return { history: placed, update, notices, baselineKey: key }
}

// The key of the baseline this thread is on now, or null before its first turn.
export function currentProjectContextKey(threadId, db) {
  const state = threadId ? loadThreadProjectContext(threadId, db) : null
  return state ? baselineKey(state) : null
}

// Rows restored after placement (a checkpoint's recorded tail) can bring back a notice sent against an
// earlier baseline: it contradicts the current one, so it is left out.
export function withoutStaleProjectContextNotices(rows, baselineKey) {
  return rows.filter(row => !row?.addomHistory?.projectContext || row.addomHistory.projectContext.epochId === baselineKey)
}

// The row an update is sent and replayed as: an ADDOM notice in the user role, never a request or a
// turn opener, and never a system row (a late system row changes the OpenAI system prompt hash).
export function projectContextUpdateRow({ content, projectContext, turnId, sourceEventId }) {
  return { role: 'user', content, addomHistory: { kind: APPLICATION_NOTICE_KIND, projectContext,
    ...(turnId ? { turnId } : {}), ...(Number(sourceEventId) > 0 ? { sourceEventId: Number(sourceEventId) } : {}) } }
}
