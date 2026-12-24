import path from 'node:path'
import { savedPdfDownload } from './browser-tool-requests.mjs'
import { activateSessionTab, findSessionTab, formatSessionTabs, tabIdOf, reuseOrOpenSessionTab } from './browser-tool-tabs.mjs'
import { runBrowserContextEffect } from './browser-context-host.mjs'
import { refreshSessionTarget } from './browser-tool-policy.mjs'
import { resolveBrowserFile } from './browser-file-server.mjs'

export function createBrowserTabActions({ ensureSessionPage, getExistingSession, sessionWithSavedTabs,
  openBrowserFile, closeBrowserToolTab, restoredTabHint }) {
  return {
    list_tabs: async (projectRoot, _input, options = {}) => {
      const session = await getExistingSession(options) || await sessionWithSavedTabs(projectRoot, options)
      return session ? formatSessionTabs(session) : 'The browser is not open.'
    },
    new_tab: async (projectRoot, _input, options = {}) => {
      const existing = await getExistingSession(options)
      const session = existing || await ensureSessionPage(options, { projectRoot })
      const page = await runBrowserContextEffect({ session, options, action: 'new_tab', target: { kind: 'none' } },
        () => existing ? reuseOrOpenSessionTab(session) : session.page)
      await refreshSessionTarget(session)
      return `Tab ${tabIdOf(page)} is open and empty; browser actions now use it. Use navigate to load a page.\n${formatSessionTabs(session)}`
    },
    switch_tab: async (projectRoot, input = {}, options = {}) => {
      const session = await getExistingSession(options) || await sessionWithSavedTabs(projectRoot, options)
      if (!session) throw new Error('The browser is not open.')
      if (input.tab === undefined) throw new Error('tab is required for switch_tab.')
      const destination = findSessionTab(session, input.tab)
      await runBrowserContextEffect({ session, options, action: 'switch_tab', target: { kind: 'tab', id: input.tab } },
        () => activateSessionTab(session, destination))
      await refreshSessionTarget(session)
      // The agent's switch loads nothing: a restored page waits for an approved navigate.
      return `${formatSessionTabs(session)}${restoredTabHint(session)}`
    },
    open_file: async (projectRoot, input = {}, options = {}) => {
      const session = await ensureSessionPage(options, { projectRoot })
      const saved = savedPdfDownload(session, input.path)
      const root = saved ? path.dirname(saved.path) : projectRoot
      const relative = await resolveBrowserFile(root, saved ? path.basename(saved.path) : input.path)
      const url = await runBrowserContextEffect({ session, options, action: 'open_file', target: { kind: 'project_file', path: relative } },
        page => openBrowserFile(session, root, relative, { single: Boolean(saved), page }))
      const title = await session.page.title().catch(() => '')
      return `Opened ${url}${title ? `\nTitle: ${title}` : ''}${saved ? '' : '\nOther files in the project open from this address too.'} The page reloads when a file it loaded changes.`
    },
    close_tab: async (_projectRoot, input = {}, options = {}) => {
      const session = await getExistingSession(options)
      if (!session) return 'The browser is not open.'
      const id = input.tab === undefined ? tabIdOf(session.page) : input.tab
      findSessionTab(session, id)
      const { closedBrowser } = await runBrowserContextEffect({ session, options, action: 'close_tab', target: { kind: 'tab', id } },
        () => closeBrowserToolTab(session, id, { source: 'agent' }))
      if (closedBrowser) return `Closed tab ${id}, the last one, so the browser closed.`
      await refreshSessionTarget(session)
      session.pageNotice = ''
      return `Closed tab ${id}.\n${formatSessionTabs(session)}`
    },
  }

}

// Actions about the browser itself, not one page: a tab number means nothing to them.
const BROWSER_WIDE_ACTIONS = new Set(['launch', 'close', 'list_tabs', 'new_tab', 'set_viewport', 'start_recording', 'stop_recording', 'answer_download'])

const PAGE_SIZE_KEYS = ['width', 'height', 'preset']

// Arguments that do not fit the action are applied the way the model meant
// them, and the result says so, instead of costing a refused round: a tab given
// to a browser-wide action is dropped, and a page size given to another action
// is set with set_viewport before it runs.
export function normalizeBrowserActionArguments(toolInput = {}) {
  const input = { ...(toolInput && typeof toolInput === 'object' ? toolInput : {}) }
  const action = String(input.action || '').trim().toLowerCase()
  const notes = []
  if (input.tab !== undefined && BROWSER_WIDE_ACTIONS.has(action)) {
    notes.push(`Tab ${input.tab} not used: ${action} acts on the whole browser.`)
    delete input.tab
  }
  const sizeKeys = action === 'set_viewport' ? [] : PAGE_SIZE_KEYS.filter(key => input[key] !== undefined)
  const size = sizeKeys.length ? Object.fromEntries(sizeKeys.map(key => [key, input[key]])) : null
  for (const key of sizeKeys) delete input[key]
  return { input, notes, size }
}

export function withNamedTab(run, { getExistingSession, sessionWithSavedTabs, restoredTabHint }) {
  return async (projectRoot, rawInput, options = {}) => {
    const { input: toolInput, notes, size } = normalizeBrowserActionArguments(rawInput)
    if (size) notes.push(String(await run(projectRoot, { action: 'set_viewport', ...size }, options)).split('\n')[0])
    const lead = notes.length ? `${notes.join('\n')}\n` : ''
    const result = await runOnNamedTab(projectRoot, toolInput, options)
    if (!lead) return result
    if (typeof result === 'string') return `${lead}${result}`
    if (result?.__browserScreenshot && typeof result.result === 'string') return { ...result, result: `${lead}${result.result}` }
    return result
  }

  async function runOnNamedTab(projectRoot, toolInput, options) {
    const action = String(toolInput?.action || '').trim().toLowerCase()
    const refuse = message => { throw new Error(`browser_action(${action}) failed: ${message}`) }
    const named = toolInput?.tab !== undefined && action !== 'switch_tab' && action !== 'close_tab'
    if (!named) return await run(projectRoot, toolInput, options)
    const session = await getExistingSession(options) || await sessionWithSavedTabs(projectRoot, options)
    if (!session) refuse('The browser is not open.')
    let destination
    try { destination = findSessionTab(session, toolInput.tab) } catch (error) { refuse(error.message) }
    let switched = `Target tab ${tabIdOf(destination)}.\n`
    if (destination !== session.page) {
      await runBrowserContextEffect({ session, options, action: 'switch_tab', target: { kind: 'tab', id: toolInput.tab } },
        () => activateSessionTab(session, destination))
      await refreshSessionTarget(session)
      switched = `Switched to tab ${tabIdOf(destination)}.${restoredTabHint(session)}
`
    }
    const result = await run(projectRoot, toolInput, options)
    if (typeof result === 'string') return `${switched}${result}`
    if (result?.__browserScreenshot && typeof result.result === 'string') return { ...result, result: `${switched}${result.result}` }
    return result
  }
}
