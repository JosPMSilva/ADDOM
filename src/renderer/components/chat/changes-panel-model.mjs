import { buildTimelineTurnIndex } from './chat-panel-helpers.mjs'
import { readDisplayedLineTotals, resolvePreviewRevisionPair } from './turn-file-changes.mjs'

function userTurnId(message = null) {
  return String(message?.streamMeta?.turnId || message?.id || '').trim()
}

function firstLine(value = '') {
  return String(value || '').split('\n').map((line) => line.trim()).find(Boolean) || ''
}

function lastTurnState(activities = []) {
  for (let index = activities.length - 1; index >= 0; index -= 1) {
    const value = String(activities[index]?.turnState || activities[index]?.status || '').trim().toLowerCase()
    if (value) return value
  }
  return ''
}

/**
 * The thread's turns that changed files, oldest first. Each row carries its turn's id and
 * state, so actions on it work the same whether one turn or all turns are shown.
 */
export function buildThreadChangeTurns(timeline = []) {
  const entries = Array.isArray(timeline) ? timeline : []
  const { activitiesByTurn, fileChangesByTurn } = buildTimelineTurnIndex(entries)
  const requestByTurn = new Map()
  for (const entry of entries) {
    if (entry?.kind !== 'message' || entry?.message?.role !== 'user') continue
    const turnId = userTurnId(entry.message)
    if (turnId && !requestByTurn.has(turnId)) {
      requestByTurn.set(turnId, {
        label: firstLine(entry.message.content),
        createdAt: Number(entry.message.createdAt || entry.createdAt || 0) || 0,
      })
    }
  }
  const turns = []
  for (const [turnId, fileRows] of fileChangesByTurn.entries()) {
    if (!Array.isArray(fileRows) || fileRows.length === 0) continue
    const activities = activitiesByTurn.get(turnId) || []
    const turnState = lastTurnState(activities)
    const request = requestByTurn.get(turnId) || null
    const rows = fileRows.map((row) => ({ ...row, turnId, turnState }))
    turns.push({
      turnId,
      label: request?.label || '',
      createdAt: request?.createdAt || Number(activities[0]?.createdAt || 0) || 0,
      turnState,
      rows,
      ...summarizeChangeRows(rows),
    })
  }
  return turns
}

// Only tool entries and user messages shape the change list. Streamed reply text changes the
// timeline many times a second without touching them, so a reader keeps its last list (the same
// object) until one of those entries changes.
function changeInputs(entries = []) {
  return entries.filter((entry) => (entry?.kind === 'tool' && entry?.activity)
    || (entry?.kind === 'message' && entry?.message?.role === 'user'))
}

export function createThreadChangeTurnsReader() {
  let lastInputs = null
  let lastTurns = []
  return (timeline = []) => {
    const inputs = changeInputs(Array.isArray(timeline) ? timeline : [])
    const same = lastInputs && inputs.length === lastInputs.length && inputs.every((entry, index) => entry === lastInputs[index])
    if (same) return lastTurns
    lastInputs = inputs
    lastTurns = buildThreadChangeTurns(inputs)
    return lastTurns
  }
}

export function summarizeChangeRows(rows = []) {
  let added = 0
  let removed = 0
  const files = new Set()
  for (const row of Array.isArray(rows) ? rows : []) {
    const totals = readDisplayedLineTotals(row?.fileChange || {})
    added += totals.addedLines
    removed += totals.removedLines
    const filePath = String(row?.fileChange?.filePath || '').trim()
    if (filePath) files.add(filePath)
  }
  return { fileCount: files.size, added, removed }
}

/** All turns: one entry per file, its changes oldest first, with totals across turns. */
/**
 * One row that spans a file's changes across turns: the file before its first change in the
 * thread against the file after its last. Null when the two ends cannot be paired safely
 * (a diff from mismatched sources would show the wrong lines).
 */
export function buildNetFileChangeRow(filePath = '', changes = []) {
  const list = Array.isArray(changes) ? changes : []
  if (list.length < 2) return null
  const firstChange = list[0]?.row?.fileChange || {}
  const lastChange = list[list.length - 1]?.row?.fileChange || {}
  const first = resolvePreviewRevisionPair(firstChange)
  const last = resolvePreviewRevisionPair(lastChange)
  const created = String(firstChange.turnBaselineChangeType || firstChange.changeType || '').trim().toLowerCase() === 'created'
  const beforeContent = created ? '' : first.beforeContent
  const inline = typeof beforeContent === 'string' && typeof last.afterContent === 'string'
  const byRevision = (created || Boolean(first.beforeRevId)) && Boolean(last.afterRevId)
  if (!inline && !byRevision) return null
  const fileChange = {
    filePath,
    changeType: created ? 'created' : 'modified',
    turnBaselineChangeType: created ? 'created' : 'modified',
    turnBaselinePrevRevId: created ? '' : first.beforeRevId,
    prevRevId: created ? '' : first.beforeRevId,
    newRevId: last.afterRevId,
    contentBytes: Math.max(Number(firstChange.contentBytes || 0) || 0, Number(lastChange.contentBytes || 0) || 0),
  }
  if (inline) {
    fileChange.turnBaselineContent = beforeContent
    fileChange.newContent = last.afterContent
  }
  return { key: `net:${filePath}`, fileChange }
}

export function groupChangeRowsByFile(turns = []) {
  const byPath = new Map()
  for (const turn of Array.isArray(turns) ? turns : []) {
    for (const row of turn.rows || []) {
      const filePath = String(row?.fileChange?.filePath || '').trim()
      if (!filePath) continue
      if (!byPath.has(filePath)) byPath.set(filePath, { filePath, changes: [] })
      byPath.get(filePath).changes.push({ turn, row })
    }
  }
  return Array.from(byPath.values()).map((file) => {
    const { added, removed } = summarizeChangeRows(file.changes.map((change) => change.row))
    return {
      ...file,
      added,
      removed,
      turnCount: new Set(file.changes.map((change) => change.turn.turnId)).size,
      net: buildNetFileChangeRow(file.filePath, file.changes),
    }
  })
}

/** The turn "This turn" shows: the requested one when it changed files, else the latest that did. */
export function resolveChangesTurn(turns = [], turnId = '') {
  const list = Array.isArray(turns) ? turns : []
  const requested = String(turnId || '').trim()
  return list.find((turn) => turn.turnId === requested) || list[list.length - 1] || null
}

export function splitChangePath(filePath = '') {
  const value = String(filePath || '').trim().replace(/\\/g, '/')
  const index = value.lastIndexOf('/')
  return index < 0 ? { name: value, folder: '' } : { name: value.slice(index + 1), folder: value.slice(0, index) }
}

/** True when any of these turns ran before today, so every time in the panel names its day. */
export function turnTimesNeedDay(turns = [], now = Date.now()) {
  const today = new Date(now).toDateString()
  return turns.some((turn) => {
    const at = Number(turn?.createdAt || 0)
    return at > 0 && new Date(at).toDateString() !== today
  })
}

/**
 * One format for every turn in the panel: the time alone while all turns ran today, day and time
 * as soon as one did not. Two-digit hours keep "00:05" from reading like a duration.
 */
/** The day alone ("Dec 11"), for a place that sets it apart from the time. */
export function formatTurnDay(value, { locale } = {}) {
  const at = Number(value || 0)
  if (!at) return ''
  try {
    return new Date(at).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

export function formatTurnTime(value, { withDay = false, locale } = {}) {
  const at = Number(value || 0)
  if (!at) return ''
  try {
    const date = new Date(at)
    return withDay
      ? date.toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}
