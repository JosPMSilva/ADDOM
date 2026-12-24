import { useEffect, useRef, useState } from 'react'
import useChatStore from '../../store/useChatStore.js'
import { isActiveBackgroundJob } from './background-job-state.mjs'

// One poll of the foreground commands for every view that shows them (the header's Commands button
// and the Commands panel), paused while the window is hidden. Each view asks for its threads; the
// poll reads their union once, the open thread first, and hands each view its own rows.
// A view that only counts them (the header's badge) needs no poll while nothing can change them: the
// poll then runs only while a reply streams or a listed command still runs, and reads once more when
// a reply ends. An open Commands panel keeps polling.
export const COMMANDS_POLL_MS = 2_000
const PANEL_COMMANDS_CACHE_LIMIT = 32

const views = new Map()
// Bounded per-thread command cache so switching threads paints Commands on frame 1 while the
// live poll refreshes in the background.
const commandsByThreadId = new Map()
let timer = null
let inFlight = null
let lastRowsActive = false
let streamUnsubscribe = null

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

function cacheCommandsForThreads(askedIds = [], rows = []) {
  if (!Array.isArray(askedIds) || askedIds.length === 0) return
  const grouped = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = String(row?.threadId || '').trim()
    if (!id) continue
    const list = grouped.get(id)
    if (list) list.push(row)
    else grouped.set(id, [row])
  }
  for (const rawId of askedIds) {
    const id = String(rawId || '').trim()
    if (!id) continue
    commandsByThreadId.delete(id)
    commandsByThreadId.set(id, grouped.get(id) || [])
  }
  while (commandsByThreadId.size > PANEL_COMMANDS_CACHE_LIMIT) {
    commandsByThreadId.delete(commandsByThreadId.keys().next().value)
  }
}

function readCachedCommands(ids = []) {
  if (!Array.isArray(ids) || ids.length === 0) return []
  const result = []
  for (const id of ids) {
    const cached = commandsByThreadId.get(id)
    if (cached && cached.length > 0) result.push(...cached)
  }
  return result
}

function wantedThreadIds() {
  const ids = new Set()
  for (const view of views.values()) for (const id of view.ids) ids.add(id)
  return [...ids]
}

function publish(rows, askedIds = []) {
  cacheCommandsForThreads(askedIds, rows)
  lastRowsActive = rows.some((row) => isActiveBackgroundJob(row))
  for (const view of views.values()) view.receive(rows)
}

const isStreaming = () => Boolean(useChatStore.getState?.().streamingId)

// Whether the next tick reads: a view that follows the list always does; quiet views only while
// something can still change it.
export function shouldPollPanelCommands({ followers = 0, rowsActive = false, streaming = false, hidden = false } = {}) {
  if (hidden) return false
  return followers > 0 || rowsActive || streaming
}

function tick() {
  const followers = [...views.values()].filter((view) => view.follow).length
  if (shouldPollPanelCommands({ followers, rowsActive: lastRowsActive, streaming: isStreaming(), hidden: isHidden() })) refreshPanelCommands()
}

/**
 * Reads the commands now for every view. A read already running is shared; when the views asked
 * for other threads meanwhile, one more read follows it.
 */
export function refreshPanelCommands() {
  if (inFlight) {
    const asked = inFlight.ids
    const now = wantedThreadIds().join('\n')
    return now === asked ? inFlight : inFlight.then(() => refreshPanelCommands())
  }
  const ids = wantedThreadIds()
  const list = window.addom?.processes?.listCommands
  if (!ids.length || !list) {
    publish([], ids)
    return Promise.resolve()
  }
  inFlight = Promise.resolve().then(async () => {
    try {
      const read = await list(ids)
      publish(Array.isArray(read?.commands) ? read.commands : [], ids)
    } catch {
      // A failed read keeps the last lists; the next poll tries again.
    } finally {
      inFlight = null
    }
  })
  inFlight.ids = ids.join('\n')
  return inFlight
}

function onVisibilityChange() {
  if (!isHidden()) refreshPanelCommands()
}

function start() {
  timer = setInterval(tick, COMMANDS_POLL_MS)
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange)
  // A reply that starts or ends may have run commands: read once at either edge.
  streamUnsubscribe = useChatStore.subscribe?.((state, previous) => {
    if (Boolean(state.streamingId) !== Boolean(previous.streamingId) && !isHidden()) refreshPanelCommands()
  }) || null
}

function stop() {
  clearInterval(timer)
  timer = null
  streamUnsubscribe?.()
  streamUnsubscribe = null
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange)
}

/**
 * The foreground commands of these threads: running ones and the finished ones their timeline
 * recorded. The first thread is the open one.
 */
export default function usePanelCommands(threadIds = [], { follow = true, enabled = true } = {}) {
  const key = [...new Set((Array.isArray(threadIds) ? threadIds : []).map((id) => String(id || '').trim()).filter(Boolean))].join('\n')
  const [state, setState] = useState(() => {
    const initialIds = key ? key.split('\n') : []
    return { key, rows: readCachedCommands(initialIds) }
  })
  // A poll that returns the same rows does not re-render the view.
  const lastRef = useRef('[]')
  const commands = state.key === key ? state.rows : readCachedCommands(key ? key.split('\n') : [])

  useEffect(() => {
    const ids = key ? key.split('\n') : []
    const cached = readCachedCommands(ids)
    const cachedSerialized = JSON.stringify(cached)
    lastRef.current = cachedSerialized
    setState((prev) => (prev.key === key && JSON.stringify(prev.rows) === cachedSerialized ? prev : { key, rows: cached }))
    if (!enabled) return undefined
    const owned = new Set(ids)
    const token = {}
    views.set(token, {
      ids,
      follow,
      receive(rows) {
        const mine = rows.filter((row) => owned.has(String(row?.threadId || '')))
        const serialized = JSON.stringify(mine)
        if (serialized === lastRef.current) return
        lastRef.current = serialized
        setState({ key, rows: mine })
      },
    })
    if (views.size === 1) start()
    if (!isHidden()) refreshPanelCommands()
    return () => {
      views.delete(token)
      if (views.size === 0) stop()
    }
  }, [key, follow, enabled])

  return { commands, refreshCommands: refreshPanelCommands }
}
