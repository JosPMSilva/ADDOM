import { formatBrowserPageIdentity, readPageIdentity } from './browser-action-result-facts.mjs'
import { runBrowserContextEffect } from './browser-context-host.mjs'
import { browserInputError, browserPoint, describeBrowserApprovalElement, describeBrowserFormField } from './browser-element-approval.mjs'
import { waitForChoice } from './browser-tool-choose.mjs'
import { elementState, waitByLooking } from './browser-tool-ready.mjs'
import { throwBrowserActionFailure } from './browser-tool-failures.mjs'
import { withApprovedBrowserDocument } from './browser-tool-origin-binding.mjs'
import { fillPdfForm, pdfBoxName, pdfBoxOf, readPdfForm } from './browser-pdf-form.mjs'
import { fillPdfFields, isPdfPage, pdfHands } from './browser-tool-pdf.mjs'

const NOT_PLAIN = 'is not a plain form field. Buttons, file fields, passwords, codes and payment cards take their own click or type'
const hasText = (field) => typeof field.text === 'string'
const selectorOf = (field) => String(field.selector || '').trim()
const nameOf = (field) => (selectorOf(field) || (({ x, y }) => `(${Math.round(x)}, ${Math.round(y)})`)(browserPoint(field))).slice(0, 120)

const shown = (field) => (selectorOf(field) ? `(${nameOf(field)})` : nameOf(field))

/** The fields of one fill, checked for what this kind of tab can use: box numbers or points in a PDF, selectors elsewhere. */
export function fillFieldsOf(input, { pdf }) {
  const fields = Array.isArray(input?.fields) ? input.fields : []
  const wrong = fields.findIndex((field) => (pdf ? !browserPoint(field) && !/^#\d+$/.test(selectorOf(field)) : !selectorOf(field)))
  if (wrong >= 0) {
    throw browserInputError(`field ${wrong + 1} needs ${pdf ? 'a box number from inspect, like "#12", or x and y' : 'a selector; inspect lists them'}`)
  }
  return fields
}

/** Runs in the page: how a field is filled in. A label stands for its control. */
function fieldKind(node) {
  const field = node.tagName === 'LABEL' ? node.control || node : node
  if (field.tagName === 'SELECT') return 'list'
  return field.tagName === 'INPUT' && ['checkbox', 'radio'].includes(field.type) ? 'box' : 'text'
}

async function findField(root, page, field, number, timeout) {
  const element = await (root || page).waitForSelector(selectorOf(field), { state: 'attached', timeout })
    .catch(() => null)
  if (!element) throw browserInputError(`field ${number}: no element matched ${JSON.stringify(nameOf(field))}`)
  return element
}

async function readField(page, element, field, number) {
  const form = await describeBrowserFormField(element, hasText(field) ? 'type' : 'click')
  if (!form) throw browserInputError(`field ${number} ${shown(field)} ${NOT_PLAIN}`)
  const kind = await element.evaluate(fieldKind)
  if (kind === 'box' && hasText(field)) throw browserInputError(`field ${number} ${shown(field)} is a checkbox or option: leave its text out and it is ticked`)
  if (kind !== 'box' && !hasText(field)) throw browserInputError(`field ${number} ${shown(field)} needs text`)
  return { form, kind }
}

const TURN_STOPPED = 'the turn was stopped'
const CHANGED = 'its name or role changed after approval. Inspect the form and fill it in again'
const boxName = (form, field) => {
  const box = form && pdfBoxOf(form, field)
  return box ? box.label || pdfBoxName(box) : nameOf(field)
}
const describeField = async (page, element, field, timeout) => (
  await describeBrowserApprovalElement(page, element, selectorOf(field), timeout) || { role: '', name: nameOf(field) })

/** What an approval shows: the one form all fields belong to, and each field's own name. */
export async function describeFillFields(session, page, input, timeout) {
  if (await isPdfPage(page)) {
    const fields = fillFieldsOf(input, { pdf: true })
    const form = await readPdfForm(session, page)
    return { pdf: true, form: '', fields: fields.map((field) => ({ role: '', name: boxName(form, field) })) }
  }
  let form = ''
  const fields = []
  for (const [index, field] of fillFieldsOf(input, { pdf: false }).entries()) {
    const element = await findField(null, page, field, index + 1, timeout)
    try {
      const found = await readField(page, element, field, index + 1)
      if (form && found.form !== form) throw browserInputError(`field ${index + 1} ${shown(field)} belongs to another form. Fill one form at a time`)
      form = found.form
      fields.push(await describeField(page, element, field, timeout))
    } finally { await element.dispose().catch(() => {}) }
  }
  return { form, fields }
}

async function fillWebFields({ page, root, fields, approval, timeout, signal }) {
  const done = []
  for (const [index, field] of fields.entries()) {
    let element = null
    try {
      signal?.throwIfAborted()
      element = await findField(root, page, field, index + 1, timeout)
      const { form, kind } = await readField(page, element, field, index + 1)
      if (approval?.form && form !== approval.form) throw new Error('it now belongs to another form')
      signal?.throwIfAborted()
      await element.waitForElementState(kind === 'text' ? 'editable' : 'enabled', { timeout, signal })
      const approved = approval?.fields?.[index]
      if (approved) {
        const now = await describeField(page, element, field, timeout)
        if (now.role !== approved.role || now.name !== approved.name) throw new Error(CHANGED)
      }
      // Waiting only looks: a try of the driver's that Stop or a question interrupts could still go through.
      if (kind === 'list') await waitForChoice(page, { element, signal, timeoutMs: timeout }, { either: field.text })
      else await waitByLooking(page, { element, signal, timeoutMs: timeout }, elementState, { kind: kind === 'box' ? 'click' : 'text' })
      signal?.throwIfAborted()
      if (kind === 'list') await element.selectOption(field.text, { timeout, signal })
      else if (kind === 'box') await element.check({ timeout, signal })
      else await element.fill(field.text, { timeout, signal })
      // A page can reshape or refuse what it is given; its answer is worth more than what was sent.
      const value = kind === 'text' ? await element.evaluate((node) => (typeof node.value === 'string' ? node.value : null)).catch(() => null) : null
      done.push(value !== null && value !== field.text.replace(/\r\n?/g, '\n') ? `now reads ${JSON.stringify(value.slice(0, 120))}` : '')
    } catch (error) {
      return { done, stopped: signal?.aborted ? TURN_STOPPED : String(error?.message || error).split('\n')[0].slice(0, 240) }
    } finally { await element?.dispose().catch(() => {}) }
  }
  return { done, stopped: '' }
}

export function createFillForm({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs }) {
  return async (_projectRoot, input, options = {}) => {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const { page } = session
    const approval = options.browserActionApproval
    const pdf = await isPdfPage(page)
    const fields = fillFieldsOf(input, { pdf })
    // Filling in goes on behind a question the page asks, so that question ends it as Stop does.
    const asked = new AbortController()
    const signal = options.signal ? AbortSignal.any([options.signal, asked.signal]) : asked.signal
    const interrupted = async () => {
      asked.abort()
      await refreshSessionTarget(session)
      return 'The page asked a question while the form was being filled in, so the fields after that one were not tried. Answer it, then inspect the form to see what it holds.'
    }
    try {
      const form = pdf ? await readPdfForm(session, page) : null
      if (form) {
        if (approval?.fields?.some(({ name }, index) => name !== boxName(form, fields[index]))) throw browserInputError(`nothing was filled in: a box of this form is not the one approved, ${CHANGED}`)
        const result = await withApprovedBrowserDocument(page, approval, 'fill_form', () => (
          runBrowserContextEffect({ session, page, options, action: 'fill_form', target: { kind: 'none' } }, (bound) => (
            fillPdfForm({ session, page, bound, form, fields, signal, ...pdfHands(session, page, bound, signal) })))))
        if (!result) return await interrupted()
        await refreshSessionTarget(session)
        return result
      }
      if (pdf && fields.some((field) => !browserPoint(field))) throw browserInputError('this PDF has no boxes that can be read. inspect says what it is')
      const outcome = await withApprovedBrowserDocument(page, approval, 'fill_form', (root) => (
        runBrowserContextEffect({ session, page, options, action: 'fill_form', target: { kind: 'none' } }, (bound) => (pdf
          ? fillPdfFields({ session, page, bound, fields, signal })
          : fillWebFields({ page: bound, root, fields, approval, timeout: timeoutMs, signal })))))
      if (!outcome) return await interrupted()
      const { done, missed = [], stopped } = outcome
      const filled = done.length - missed.length
      if (!filled) {
        throw browserInputError(missed.length ? 'nothing was filled in: none of the points is in a field. Take a screenshot and aim inside the shaded boxes'
          : `nothing was filled in. Field 1 ${shown(fields[0])}: ${stopped}`)
      }
      await refreshSessionTarget(session)
      const notes = done.map((note, index) => (note ? `\nField ${index + 1} ${shown(fields[index])} ${note}.` : '')).join('')
      const rest = fields.length - done.length - 1
      const end = stopped ? `\nStopped at field ${done.length + 1} ${shown(fields[done.length])}: ${stopped}.${rest ? ` The ${rest} after it were not tried.` : ''}` : ''
      return `Filled in ${filled} of ${fields.length} fields.${notes}${end}\n${formatBrowserPageIdentity(await readPageIdentity(session.page))}`
        + (pdf ? '\nADDOM cannot read them back. Check each one in a screenshot.' : '')
    } catch (error) {
      if (error?.code === 'browser_invalid_input') throw error
      await throwBrowserActionFailure(error, { action: 'fill_form', input, page: failurePage(session, options, 'fill_form') })
    }
  }
}
