import { Script } from 'node:vm'
import { evaluateBrowserScript } from './browser-tool-script.mjs'
import { runBrowserContextEffect } from './browser-context-host.mjs'
import { pageAddress } from './browser-tool-tabs.mjs'
import { assertApprovedBrowserDocument, withApprovedBrowserDocument } from './browser-tool-origin-binding.mjs'

// A script that outlived its budget may be spinning and blocking the tab, so the renderer is asked to stop it.
// The CDP session is attached before the script runs: attaching needs the renderer's main thread, which a
// spinning script holds. Best effort only; the caller still reports the outcome as unknown.
async function attachScriptTerminator(session, page) {
  let cdp = null
  try { cdp = await session?.context?.newCDPSession?.(page) } catch { /* the target may not accept CDP */ }
  return {
    async terminate() {
      try { await cdp?.send('Runtime.terminateExecution') } catch { /* the page may be gone */ }
    },
    async detach() {
      try { await cdp?.detach() } catch { /* already detached */ }
    },
  }
}

export function createExecuteJsAction({ assertBrowserRuntimeAllowed, ensureSessionPage, timeoutMs }) {
  return async function actionExecuteJs(_projectRoot, input, options = {}) {
    const code = String(input?.code || '').trim()
    if (!code) throw new Error('code is required for the execute_js action.')
    // Compile without executing: top-level return/await needs the function-body path.
    // Never infer that from an execution error, which can follow page side effects.
    let ordinaryScript = true
    try { new Script(code) } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
      ordinaryScript = false
    }
    await assertBrowserRuntimeAllowed(input, options)
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const executionPage = session.page
    // Recorded as a context effect; the script runs only in the document captured for the approval.
    return await runBrowserContextEffect({ session, page: executionPage, options, action: 'execute_js', target: { kind: 'none' } },
      page => withApprovedBrowserDocument(page, options.browserActionApproval, 'execute_js', async (root) => {
        let timer
        let result
        const navigation = watchMainFrameNavigation(page)
        const terminator = await attachScriptTerminator(session, executionPage)
        try {
          result = await Promise.race([
            (root || page).evaluate(evaluateBrowserScript,
              { source: code, ordinaryScript, targetOrigin: options.browserActionApproval?.targetOrigin }),
            new Promise((_, reject) => {
              timer = setTimeout(() => {
                const error = new Error('JavaScript execution timed out; the outcome is unknown and page effects may still occur. Inspect the page before deciding whether to retry.')
                error.code = 'browser_execution_uncertain'
                reject(error)
              }, timeoutMs)
            }),
          ])
        } catch (error) {
          if (error?.code === 'browser_execution_uncertain') {
            await terminator.terminate()
            throw error
          }
          // A reload or a link the script followed tears down the page it ran in, so the call
          // fails with no value. That is the page moving on, not a broken script.
          if (await navigation.happened(NAVIGATION_SETTLE_MS) && await documentReplaced(root)) {
            return `${describeNavigation(page)}, so no value came back. ${INSPECT_NEXT}`
          }
          throw error
        } finally {
          clearTimeout(timer)
          navigation.stop()
          await terminator.detach()
        }
        const value = formatScriptValue(result)
        // The script returned in the approved document; a navigation it started afterwards
        // replaces that document, which is expected rather than a retargeted action.
        if (navigation.seen() && await documentReplaced(root)) return `${value}\n\n${describeNavigation(page)}. ${INSPECT_NEXT}`
        await assertApprovedBrowserDocument(root)
        return value
      }))
  }
}

const NAVIGATION_SETTLE_MS = 300
const INSPECT_NEXT = 'Inspect the page before the next step.'

// A script that only changes the address (history.pushState, a #hash) stays in its document, and the
// browser reports that as a navigation too. Only a new document ends the script's page.
async function documentReplaced(root) {
  if (!root) return true
  try {
    await assertApprovedBrowserDocument(root)
    return false
  } catch { return true }
}

function formatScriptValue(result) {
  if (result === undefined) return 'undefined'
  if (result === null) return 'null'
  if (typeof result === 'string') return result
  try { return JSON.stringify(result, null, 2) } catch { return String(result) }
}

function describeNavigation(page) {
  let url = ''
  try { url = pageAddress(page) } catch { /* the page may be closing */ }
  const target = url ? ` to ${url}` : ''
  return `The page navigated${target} while the script ran (for example a reload or a link the script followed)`
}

// Watches the tab's main frame for a navigation during the script.
function watchMainFrameNavigation(page) {
  let seen = false
  let notify = () => {}
  const navigated = new Promise((resolve) => { notify = resolve })
  const onNavigated = (frame) => {
    let isMain = false
    try { isMain = frame === page.mainFrame() } catch { /* the page may be closing */ }
    if (!isMain) return
    seen = true
    notify()
  }
  page?.on?.('framenavigated', onNavigated)
  return {
    seen: () => seen,
    // The failed call and the navigation event can arrive in either order, so wait briefly for it.
    async happened(waitMs) {
      if (seen) return true
      let timer
      await Promise.race([navigated, new Promise((resolve) => { timer = setTimeout(resolve, waitMs) })])
      clearTimeout(timer)
      return seen
    },
    stop: () => page?.off?.('framenavigated', onNavigated),
  }
}
