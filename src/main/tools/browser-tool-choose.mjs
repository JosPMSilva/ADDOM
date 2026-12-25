import { formatBrowserElementActionResult } from './browser-action-result-facts.mjs'
import { browserElementEvidence, runBrowserContextEffect } from './browser-context-host.mjs'
import { browserInputError } from './browser-element-approval.mjs'
import { throwBrowserActionFailure } from './browser-tool-failures.mjs'
import { withApprovedBrowserElement } from './browser-tool-origin-binding.mjs'
import { sendWhenReady, waitByLooking } from './browser-tool-ready.mjs'

/**
 * Runs in the page: whether a list can take a choice now, matched as the driver matches it. A choice is
 * { value }, { label } or { either }. While waiting only 'ready' and 'gone' count; `report` gives the reason.
 */
function choiceState([node, choice, report]) {
  const list = node.tagName === 'LABEL' ? node.control || node : node
  const plain = (value) => value.trim().replace(/\s+/g, ' ')
  const labelled = (option, label) => plain(option.label) === plain(label)
  const wanted = (option) => (choice.either !== undefined ? option.value === choice.either || labelled(option, choice.either)
    : choice.value !== undefined ? option.value === choice.value : labelled(option, choice.label))
  const state = () => {
    if (!node.isConnected) return 'gone'
    // The driver says what is wrong with an element that is no list.
    if (list.tagName !== 'SELECT') return 'ready'
    const option = [...list.options].find(wanted)
    if (!option) return 'missing'
    if (list.matches(':disabled') || option.disabled || option.closest('optgroup')?.disabled) return 'disabled'
    return list.getClientRects().length && getComputedStyle(list).visibility === 'visible' ? 'ready' : 'hidden'
  }
  const now = state()
  return report || now === 'ready' || now === 'gone' ? now : null
}

const REASONS = {
  missing: (name) => `it has no option ${name}`,
  disabled: (name) => `its option ${name} is disabled, so it cannot be chosen`,
  hidden: () => 'the list is not visible, so nothing can be chosen in it',
  absent: () => 'no element matched the selector',
}

/** Waits for a choice by looking only, and says why it cannot be made when the time runs out. */
export async function waitForChoice(page, target, choice) {
  if (await waitByLooking(page, target, choiceState, choice)) return
  const found = target.element || await page.waitForSelector(target.selector, { state: 'attached', timeout: 250 }).catch(() => null)
  const frame = await found?.ownerFrame() || page
  const state = found ? await frame.evaluate(choiceState, [found, choice, true]).catch(() => 'missing') : 'absent'
  if (!target.element) await found?.dispose().catch(() => {})
  const name = JSON.stringify(String(choice.either ?? choice.value ?? choice.label).slice(0, 120))
  throw browserInputError((REASONS[state] || REASONS.missing)(name))
}

/** The select_option action: one choice in one list. */
export function createSelectOptionAction({ ensureSessionPage, refreshSessionTarget, requireSelector, failurePage, timeoutMs }) {
  return async function actionSelectOption(_projectRoot, input, options = {}) {
    const selector = requireSelector(input, 'select_option')
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const approval = options.browserActionApproval
    try {
      const choice = input?.value !== undefined ? { value: String(input.value) } : input?.label !== undefined ? { label: String(input.label) } : null
      if (!choice) throw new Error('Either value or label is required for the select_option action.')
      return await sendWhenReady({ session, page, action: 'select_option', signal: options.signal, timeoutMs }, async (list) => {
        await withApprovedBrowserElement(page, approval, 'select_option', selector, timeoutMs, async (element) => {
          await waitForChoice(page, { element, selector, signal: list.signal, timeoutMs }, choice)
          await runBrowserContextEffect({ session, page, options, action: 'select_option', target: browserElementEvidence(input, approval) },
            (bound) => list.send((limits) => (element ? element.selectOption(choice, limits) : bound.selectOption(selector, choice, limits))))
        })
        await refreshSessionTarget(session)
        return await formatBrowserElementActionResult({ action: 'select_option', input, element: approval?.element, page: session.page })
      })
    } catch (error) {
      await throwBrowserActionFailure(error, {
        action: 'select_option',
        input: { ...input, selector },
        page: failurePage(session, options, 'select_option'),
      })
    }
  }
}
