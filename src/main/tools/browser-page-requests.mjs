import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

const MAX_MESSAGE = 2000
const MAX_ANSWER = 10_000
// Downloads the panel still lists; the oldest finished ones leave first.
const MAX_DOWNLOADS = 20
// A page can start downloads in a loop. Past this many waiting for an answer, more are refused.
const MAX_WAITING_DOWNLOADS = 10

const clip = (value, limit) => {
  const text = String(value ?? '')
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}

function siteOf(address = '') {
  try {
    const url = new URL(String(address).replace(/^blob:/, ''))
    return ['http:', 'https:'].includes(url.protocol) ? url.host : ''
  } catch {
    return ''
  }
}

/** "report.json" beside an existing one becomes "report (1).json". `wx`-style: never replaces a file. */
async function moveWithoutReplacing(from, folder, name) {
  const { name: stem, ext } = path.parse(name)
  for (let copy = 0; copy < 1000; copy += 1) {
    const target = path.join(folder, copy ? `${stem} (${copy})${ext}` : name)
    try {
      // Holding the name first keeps two downloads that finish together apart.
      await (await fs.open(target, 'wx')).close()
    } catch (error) {
      if (error?.code === 'EEXIST') continue
      throw error
    }
    try {
      await fs.rename(from, target)
    } catch {
      try {
        // Another drive: a copy keeps the "from the internet" mark Windows put on the file.
        await fs.copyFile(from, target)
        await fs.rm(from, { force: true })
      } catch (error) {
        await fs.rm(target, { force: true }).catch(() => {})
        throw error
      }
    }
    return target
  }
  throw new Error('Too many files with this name.')
}

/**
 * What the pages of one browser wait for: a question (alert, confirm, prompt) holds its page until
 * it is answered, and a download holds in a private folder until it is accepted. The user answers
 * in the panel, the agent with its own approved action; whoever comes first settles it.
 */
export function createBrowserPageRequests({ holdFolder, downloadsFolder, onChange = () => {} } = {}) {
  let nextId = 0
  let disposed = false
  const questions = new Map()
  const downloads = new Map()
  // Pages on their way out get "No" at once, so a page asking in a loop can still be left or closed.
  const leaving = new Set()
  const waiters = new Set()

  function changed(event = {}) {
    for (const waiter of [...waiters]) waiter(event)
    onChange(event)
  }

  function settleQuestion(question, reply) {
    if (!questions.delete(question.id)) return false
    question.accepted = reply.accept === true
    // A page that was asked to be left goes on by itself when it was leaving through a link.
    question.goesOn = question.reply(reply) === true
    changed()
    return true
  }

  /** `reply({ accept, text })` releases the page. 'leave': the page has unsaved changes and stays until the answer. */
  function ask({ pageId, type, message = '', value = '', address = '', focused = false, reply }) {
    const leave = type === 'leave'
    if (disposed || (leave ? [...questions.values()].some((entry) => entry.pageId === pageId && entry.type === 'leave') : leaving.has(pageId))) {
      reply({ accept: false, text: '' })
      return null
    }
    const question = {
      id: ++nextId,
      pageId,
      type: ['confirm', 'prompt', 'leave'].includes(type) ? type : 'alert',
      message: clip(message, MAX_MESSAGE),
      value: clip(value, MAX_ANSWER),
      site: siteOf(address),
      focused: focused === true,
      reply,
    }
    questions.set(question.id, question)
    changed({ asked: question })
    return question
  }

  function answer(id, { accept = false, text } = {}) {
    const question = questions.get(id)
    if (!question) return null
    settleQuestion(question, { accept: accept === true, text: clip(text ?? question.value, MAX_ANSWER) })
    return question
  }

  // Settled downloads are kept for the panel's Downloads menu, up to the limit.
  function trimDownloads() {
    for (const [id, entry] of downloads) {
      if (downloads.size <= MAX_DOWNLOADS) return
      if (['saved', 'failed'].includes(entry.state)) downloads.delete(id)
    }
  }

  async function finish(entry, state) {
    entry.finished = true
    entry.received = entry.item.getReceivedBytes()
    if (state !== 'completed') {
      await fs.rm(entry.heldPath, { force: true }).catch(() => {})
      if (entry.state === 'refused') return
      entry.state = 'failed'
      return changed()
    }
    if (entry.state === 'refused') return void await fs.rm(entry.heldPath, { force: true }).catch(() => {})
    if (entry.state === 'saving') await place(entry)
    else changed()
  }

  async function place(entry) {
    if (entry.placing) return await entry.placing
    entry.placing = (async () => {
      try {
        entry.path = await moveWithoutReplacing(entry.heldPath, downloadsFolder(), entry.name)
        entry.name = path.basename(entry.path)
        entry.savedAt = Date.now()
        entry.state = 'saved'
      } catch {
        await fs.rm(entry.heldPath, { force: true }).catch(() => {})
        entry.state = 'failed'
      }
      changed()
    })()
    return await entry.placing
  }

  /** Takes an Electron DownloadItem inside `will-download`; false refuses it. */
  function hold(item, { address = '' } = {}) {
    if (disposed) return false
    if ([...downloads.values()].filter((entry) => entry.state === 'waiting').length >= MAX_WAITING_DOWNLOADS) return false
    const entry = {
      id: ++nextId,
      item,
      name: path.basename(item.getFilename() || 'download') || 'download',
      site: siteOf(item.getURL()) || siteOf(address),
      total: item.getTotalBytes(),
      received: 0,
      state: 'waiting',
      heldPath: path.join(holdFolder(), `${randomUUID()}.download`),
      path: '',
      savedAt: 0,
      finished: false,
      placing: null,
    }
    // A small file can arrive whole before the pause takes effect; it stays in the private folder.
    item.setSavePath(entry.heldPath)
    item.pause()
    downloads.set(entry.id, entry)
    trimDownloads()
    let shownAt = 0
    item.on('updated', () => {
      entry.received = item.getReceivedBytes()
      if (entry.state !== 'saving' || Date.now() - shownAt < 250) return
      shownAt = Date.now()
      changed()
    })
    item.once('done', (_event, state) => { void finish(entry, state).catch(() => {}) })
    changed({ download: entry })
    return true
  }

  function answerDownload(id, { accept = false } = {}) {
    const entry = downloads.get(id)
    if (!entry || entry.state !== 'waiting') return null
    if (accept === true) {
      entry.state = 'saving'
      if (entry.finished) void place(entry)
      else entry.item.resume()
    } else {
      entry.state = 'refused'
      downloads.delete(id)
      if (entry.finished) void fs.rm(entry.heldPath, { force: true }).catch(() => {})
      else entry.item.cancel()
    }
    changed()
    return entry
  }

  /** The page is being left, reloaded or closed: its question gets "No", and so do new ones until `arrive`. */
  function leave(pageId) {
    leaving.add(pageId)
    for (const question of [...questions.values()]) if (question.pageId === pageId) settleQuestion(question, { accept: false, text: '' })
  }

  /** Waits until `check()` is true, or the time is up (0: no limit) or `signal` ends it, which gives false. */
  function until(check, timeoutMs, signal = null) {
    if (check()) return Promise.resolve(true)
    return new Promise((resolve) => {
      const done = (value) => {
        waiters.delete(waiter)
        clearTimeout(timer)
        signal?.removeEventListener('abort', stop)
        resolve(value)
      }
      const waiter = () => { if (check()) done(true) }
      const stop = () => done(false)
      const timer = timeoutMs > 0 ? setTimeout(stop, timeoutMs) : null
      signal?.addEventListener('abort', stop, { once: true })
      waiters.add(waiter)
    })
  }

  function dispose() {
    disposed = true
    for (const question of [...questions.values()]) settleQuestion(question, { accept: false, text: '' })
    for (const entry of downloads.values()) {
      if (['saved', 'failed'].includes(entry.state)) continue
      entry.state = 'refused'
      if (entry.finished) void fs.rm(entry.heldPath, { force: true }).catch(() => {})
      else entry.item.cancel()
    }
    downloads.clear()
  }

  return {
    ask,
    answer,
    hold,
    answerDownload,
    dismissDownload(id) {
      if (!['saved', 'failed'].includes(downloads.get(id)?.state)) return
      downloads.delete(id)
      changed()
    },
    leave,
    arrive: (pageId) => leaving.delete(pageId),
    questionOf: (pageId) => [...questions.values()].find((question) => question.pageId === pageId) || null,
    questions: () => [...questions.values()],
    downloads: () => [...downloads.values()],
    download: (id) => downloads.get(id) || null,
    until,
    dispose,
  }
}
