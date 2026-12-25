import path from 'node:path'
import { browserInputError } from './browser-element-approval.mjs'
import { runBrowserContextEffect } from './browser-context-host.mjs'
import { holdFileWindows, takeFileWindowNote } from './browser-file-window.mjs'

/** Actions about something a page waits for, rather than about the page itself. */
export const PAGE_REQUEST_ACTIONS = new Set(['answer_dialog', 'answer_download'])

// A page that asks a question runs nothing until it is answered, so anything that reads or drives it
// would only wait. These do neither.
const WORKS_WHILE_ASKED = new Set(['answer_dialog', 'answer_download', 'launch', 'close', 'list_tabs', 'new_tab', 'switch_tab', 'close_tab', 'stop_recording'])

// Actions after which a page may ask or start a download a moment later.
const MAY_CAUSE_REQUEST = new Set(['click', 'double_click', 'right_click', 'drag', 'press', 'type', 'fill_form', 'select_option', 'upload_file',
  'execute_js', 'navigate', 'open_file', 'answer_dialog'])
const SETTLE_MS = 200
// After a question opens, the action that caused it gets this long to finish its own result.
const FINISH_MS = 400
const SAVE_WAIT_MS = 30_000

const targetIds = new WeakMap()

/** Learns which native page each tab is, as it opens: a page that already asks may answer nothing more. */
export function trackPageTargets(context) {
  const note = async (page) => {
    const cdp = await context.newCDPSession(page)
    const { targetInfo } = await cdp.send('Target.getTargetInfo')
    targetIds.set(page, String(targetInfo?.targetId || ''))
    await cdp.detach()
  }
  const track = (page) => {
    void note(page).catch(() => {})
    // A page that refuses to be left stays, and the panel asks. Told so, the driver stops waiting for the next page.
    page.on('dialog', (dialog) => { void dialog.dismiss().catch(() => {}) })
  }
  for (const page of context.pages()) track(page)
  context.on('page', track)
}

/** The question the page waits on, or null. */
export function questionOnPage(session, page = session?.page) {
  const native = session?.native
  if (!native?.requests || !page) return null
  const targetId = targetIds.get(page)
  // A page asking before its tab was identified is shown rather than left waiting unseen.
  return targetId ? native.questionFor(targetId) : native.requests.questions()[0] || null
}

export function pageTargetId(page) {
  return targetIds.get(page) || ''
}

/** An effect that makes its page ask a question has happened, though the page answers nothing more. */
/** The code of an input that was not sent because its page asked a question first. */
export const PAGE_ASKED_FIRST = 'browser_page_asked_first'

export async function untilPageAsks(session, page, effect) {
  const requests = session?.native?.requests
  if (!requests) return await effect
  // Only a question the effect brought up counts, not one its page already waited on.
  const before = questionOnPage(session, page)?.id
  const asks = () => {
    const question = questionOnPage(session, page)
    return Boolean(question) && question.id !== before
  }
  const stop = new AbortController()
  try {
    return await Promise.race([
      effect,
      requests.until(asks, 0, stop.signal).then(() => undefined),
    ])
  } finally {
    stop.abort()
    Promise.resolve(effect).catch(() => {})
  }
}

export function formatDownloadSize(bytes = 0) {
  const value = Number(bytes) || 0
  if (value <= 0) return 'size unknown'
  if (value < 1024) return `${value} bytes`
  return value < 1024 * 1024 ? `${Math.round(value / 1024)} KB` : `${(value / 1024 / 1024).toFixed(1)} MB`
}

function questionText(question) {
  if (question.type === 'leave') {
    return 'The page has unsaved changes and asks before it is left, so it is still open. answer_dialog with accept true leaves it and loses them, accept false stays. The user can also answer in the browser panel.'
  }
  const how = question.type === 'alert' ? 'accept true closes it'
    : question.type === 'prompt' ? `accept true with text answers it${question.value ? ` (the page suggests ${JSON.stringify(question.value)})` : ''}, accept false cancels`
      : 'accept true means OK, accept false means Cancel'
  return `The page shows ${question.type === 'alert' ? 'a message' : 'a question'} and waits: ${JSON.stringify(question.message)} Nothing else on it runs until it is answered with answer_dialog: ${how}. `
    + 'The user can also answer it in the browser panel.'
}

function downloadText(entry) {
  return `The page started a download: ${JSON.stringify(entry.name)} (${formatDownloadSize(entry.total)}${entry.site ? `, from ${entry.site}` : ''}). Nothing is saved yet. `
    + `answer_download with download_id ${entry.id} and accept true saves it in the user's Downloads folder; accept false drops it.`
}

function blockedByQuestion(question) {
  return browserInputError(`${questionText(question)} This action did not run.`)
}

/** Refuses an action the waiting page could not answer, before it asks the user for approval. */
export function assertPageNotAsking(session, page, action) {
  const question = WORKS_WHILE_ASKED.has(action) ? null : questionOnPage(session, page)
  if (question) throw blockedByQuestion(question)
}

/** What an answer_dialog or answer_download call is about; the approval names it and the action checks it. */
export function requestedPageAnswer(session, input = {}) {
  const action = String(input.action || '').trim().toLowerCase()
  if (typeof input.accept !== 'boolean') throw browserInputError(`accept is required for the ${action} action: true or false`)
  if (action === 'answer_dialog') {
    const question = questionOnPage(session)
    if (!question) throw browserInputError('No page question is waiting: the user may have answered it already')
    return { kind: 'question', id: question.id, type: question.type, message: question.message, accept: input.accept,
      ...(question.type === 'prompt' && input.accept ? { text: String(input.text ?? question.value) } : {}) }
  }
  const waiting = (session?.native?.requests?.downloads() || []).filter((entry) => entry.state === 'waiting')
  if (!waiting.length) {
    const last = session.native?.requests?.downloads?.().filter((entry) => entry.state === 'saved').at(-1)
    if (last && input.accept) return { kind: 'download', id: last.id, name: last.name, bytes: 0, site: last.site || '', accept: true, savedTo: last.path }
    throw browserInputError('No download is waiting: the user may have answered it already')
  }
  if (input.download_id === undefined && waiting.length > 1) {
    throw browserInputError(`Several downloads wait, so download_id is required: ${waiting.map((entry) => `${entry.id} (${entry.name})`).join(', ')}`)
  }
  const entry = input.download_id === undefined ? waiting[0] : waiting.find((item) => item.id === Number(input.download_id))
  if (!entry) throw browserInputError(`No waiting download has download_id ${input.download_id}. Waiting: ${waiting.map((item) => `${item.id} (${item.name})`).join(', ')}`)
  return { kind: 'download', id: entry.id, name: entry.name, bytes: Math.max(0, Number(entry.total) || 0), site: entry.site, accept: input.accept }
}

const savedPdfHint = (entry) => (/\.pdf$/i.test(entry.path) ? '. open_file with this path opens it' : '')

/** A PDF this browser saved, by the path its result gave; the only file outside the project that opens. */
export function savedPdfDownload(session, requested) {
  const wanted = path.resolve(String(requested || ''))
  return session?.native?.requests?.downloads?.().find((entry) => entry.state === 'saved' && entry.path && /\.pdf$/i.test(entry.path)
    && path.relative(path.resolve(entry.path), wanted) === '') || null
}

function approvedAnswer(session, input, approval) {
  const answer = requestedPageAnswer(session, input)
  const approved = approval?.pageRequest
  if (approval && (approval.action !== input.action || !approved || ['kind', 'id', 'accept', 'text'].some((key) => approved[key] !== answer[key]))) {
    throw new Error('What the page waits for changed after approval. Request a new approval.')
  }
  return answer
}

export function createPageRequestActions({ getExistingSession, refreshSessionTarget }) {
  async function sessionOf(options) {
    const session = await getExistingSession(options)
    if (!session) throw new Error('The browser is not open.')
    return session
  }
  return {
    answer_dialog: async (_projectRoot, input, options = {}) => {
      const session = await sessionOf(options)
      const answer = approvedAnswer(session, { ...input, action: 'answer_dialog' }, options.browserActionApproval)
      const question = questionOnPage(session)
      await runBrowserContextEffect({ session, options, action: 'answer_dialog', target: { kind: 'none' } }, () => {
        if (!session.native.requests.answer(answer.id, answer)) throw new Error('The question was answered before this action ran; nothing was done.')
      })
      await refreshSessionTarget(session)
      if (answer.type === 'leave') {
        if (!answer.accept) return 'Stayed on the page; nothing was lost.'
        return question?.goesOn ? 'Left the page; it follows its link now. Read the page to see where it went.' : 'The page may be left now. Repeat the action that leaves it.'
      }
      const verb = answer.type === 'alert' ? 'Closed the message' : answer.accept ? 'Answered OK to' : 'Cancelled'
      return `${verb} ${JSON.stringify(answer.message)}${answer.text !== undefined ? ` with ${JSON.stringify(answer.text)}` : ''}. The page runs again; read it to see what changed.`
    },
    answer_download: async (_projectRoot, input, options = {}) => {
      const session = await sessionOf(options)
      const answer = approvedAnswer(session, { ...input, action: 'answer_download' }, options.browserActionApproval)
      if (answer.savedTo) return `Already saved ${JSON.stringify(answer.name)} to ${answer.savedTo}${savedPdfHint({ path: answer.savedTo })}`
      const { requests } = session.native
      const entry = requests.download(answer.id)
      await runBrowserContextEffect({ session, options, action: 'answer_download', target: { kind: 'none' } }, () => {
        if (!requests.answerDownload(answer.id, answer)) throw new Error('The download was answered before this action ran; nothing was done.')
      })
      if (!answer.accept) return `Dropped the download ${JSON.stringify(answer.name)}; nothing was saved.`
      await requests.until(() => entry.state !== 'saving', SAVE_WAIT_MS)
      if (entry.state === 'saved') return `Saved ${JSON.stringify(entry.name)} (${formatDownloadSize(entry.received)}) to ${entry.path}${savedPdfHint(entry)}`
      if (entry.state === 'saving') return `Still downloading ${JSON.stringify(entry.name)} (${formatDownloadSize(entry.received)} so far); the browser panel shows when it is saved.`
      throw new Error(`The download ${JSON.stringify(entry.name)} failed; nothing was saved.`)
    },
  }
}

// Each waiting download is told once; an open question is told until it is answered.
function takeRequestNotes(session) {
  const requests = session?.native?.requests
  if (!requests) return ''
  if (!session.toldDownloads) session.toldDownloads = new Set()
  const fresh = requests.downloads().filter((entry) => entry.state === 'waiting' && !session.toldDownloads.has(entry.id))
  for (const entry of fresh) session.toldDownloads.add(entry.id)
  const question = questionOnPage(session)
  const printed = session.native.takePrintRequest?.() ? 'The page asked to print. No print dialog was opened and nothing was printed; screenshot with print shows the printed page.' : ''
  return [question ? questionText(question) : '', printed, takeFileWindowNote(session.page), ...fresh.map(downloadText)].filter(Boolean).join('\n')
}

const hasNews = (session) => Boolean(questionOnPage(session))
  || (session?.native?.requests?.downloads() || []).some((entry) => entry.state === 'waiting' && !session.toldDownloads?.has(entry.id))

/**
 * Runs one browser action, returning as soon as its page asks a question instead of waiting for a
 * page that cannot answer, and adds what the page now waits for to the result.
 */
export async function runWithPageRequests({ action, getSession, events, key, run }) {
  const current = getSession()
  if (current) assertPageNotAsking(current, current.page, action)
  const before = questionOnPage(current)?.id
  let off = () => {}
  const asked = new Promise((resolve) => {
    const check = (event) => {
      const question = event?.key === key ? questionOnPage(getSession()) : null
      if (question && question.id !== before) resolve('asked')
    }
    events.on('page-requests', check)
    off = () => events.off('page-requests', check)
  })
  const act = current?.native && MAY_CAUSE_REQUEST.has(action) ? () => holdFileWindows(current.tabs || [], run) : run
  const running = current?.native?.holdPrints ? current.native.holdPrints(act) : act()
  let result
  try {
    result = action === 'answer_dialog' ? await running : await Promise.race([
      running,
      asked.then(() => new Promise((resolve) => setTimeout(resolve, FINISH_MS))).then(() => undefined),
    ])
    // No result yet: the action went out, and its page now waits for an answer.
    if (result === undefined) result = `${action} went out.`
    const session = getSession()
    if (session?.native?.requests && MAY_CAUSE_REQUEST.has(action)) await session.native.requests.until(() => hasNews(session), SETTLE_MS)
  } catch (error) {
    // The question that kept an input from being sent is what the model has to answer next.
    if (error?.code === PAGE_ASKED_FIRST) throw Object.assign(error, { message: [error.message, takeRequestNotes(getSession())].filter(Boolean).join('\n') })
    // An address that is a file loads no page: the load ends and the download starts.
    if (action !== 'navigate' || !/ERR_ABORTED|Download is starting/i.test(String(error?.message || ''))) throw error
    const session = getSession()
    if (!await session?.native?.requests?.until(() => hasNews(session), SETTLE_MS)) throw error
    result = questionOnPage(session)?.type === 'leave' ? 'The address was not opened yet.' : 'The address is a file, so no page was loaded.'
  } finally {
    off()
    Promise.resolve(running).catch(() => {})
  }
  const notes = takeRequestNotes(getSession())
  if (!notes) return result
  if (typeof result === 'string') return `${result}\n${notes}`
  return typeof result?.result === 'string' ? { ...result, result: `${result.result}\n${notes}` } : result
}
