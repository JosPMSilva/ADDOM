import { questionOnPage } from './browser-tool-requests.mjs'

// Notes for the agent on what the user answered in the panel; model-facing, so English.
function note(session, text) {
  session.pageNotice = session.pageNotice ? `${session.pageNotice}\n${text}` : text
}

/** What the panel shows for a thread's browser: the question of the tab in use, and its downloads. */
export function browserPreviewRequestsState(session) {
  const question = questionOnPage(session)
  return {
    question: question ? {
      id: question.id,
      type: question.type,
      message: question.message,
      value: question.value,
      site: question.site,
      focused: question.focused,
    } : null,
    downloads: (session?.native?.requests?.downloads() || []).filter((entry) => entry.state !== 'refused').map((entry) => ({
      id: entry.id,
      name: entry.name,
      site: entry.site,
      state: entry.state,
      total: Math.max(0, Number(entry.total) || 0),
      received: Math.max(0, Number(entry.received) || 0),
      savedAt: entry.savedAt,
    })),
  }
}

/** The user's answer in the panel. An answer that comes after someone else's does nothing. */
export function answerBrowserPreviewRequest(session, { action, requestId, text } = {}, { showItem = () => {} } = {}) {
  const requests = session?.native?.requests
  if (!requests) return
  const accept = action === 'accept'
  const download = requests.download(requestId)
  if (action === 'show') {
    if (download?.state === 'saved') showItem(download.path)
  } else if (action === 'dismiss') {
    requests.dismissDownload(requestId)
  } else if (!accept && action !== 'decline') {
    throw new Error('browser_preview_request_action')
  } else if (download) {
    if (!requests.answerDownload(requestId, { accept })) return
    note(session, accept ? `The user is saving the download ${JSON.stringify(download.name)} in their Downloads folder.`
      : `The user declined the download ${JSON.stringify(download.name)}; nothing was saved.`)
  } else {
    const question = requests.answer(requestId, { accept, text })
    if (!question) return
    if (question.type === 'leave') note(session, accept ? `The user chose to leave the page with unsaved changes.${question.goesOn ? '' : ' Repeat the navigation if you started it.'}` : 'The user chose to stay on the page with unsaved changes.')
    else if (question.type !== 'alert') note(session, `The user answered the page's question ${JSON.stringify(question.message)} with ${accept ? 'OK' : 'Cancel'}.`)
    // The keyboard goes back to the page it came from.
    if (question.focused) session.native.focus()
  }
}
