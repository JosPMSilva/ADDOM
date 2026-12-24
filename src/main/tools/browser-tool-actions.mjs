import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { readBoundCaptureFacts, settleCaptureFacts, describeCaptureFacts } from './browser-capture-facts.mjs'
import { formatBrowserElementActionResult, formatBrowserPageIdentity } from './browser-action-result-facts.mjs'
import { createExecuteJsAction } from './browser-tool-execute-js.mjs'
import { clickPlace, createPointerActions } from './browser-tool-pointer.mjs'
import { createPressAction } from './browser-tool-press.mjs'
import { capturePrintedPage } from './browser-tool-print.mjs'
import { TIMED_CAPTURE_ACTIONS, withTimedCapture } from './browser-tool-timed-capture.mjs'
import { BROWSER_VIEWPORT_FIT, BROWSER_VIEWPORT_PRESET_IDS, findBrowserViewportPreset } from '../../common/browser-viewports.mjs'
import { parseAndValidateHttpUrl } from '../utils/ssrf-guard.mjs'
import {
  buildDomAccessibilitySnapshot,
  buildDomInspectionSnapshot,
  normalizeBrowserElementSummary,
  normalizeBrowserPageInspection,
} from './browser-tool-inspect.mjs'
import {
  formatConsoleDiagnostics,
  formatNetworkDiagnostics,
} from './browser-tool-diagnostics.mjs'
import { emulateBrowserConditions } from './browser-emulation.mjs'
import { throwBrowserActionFailure } from './browser-tool-failures.mjs'
import { firstCssSelector, formatElementSummary } from './browser-element-summary.mjs'
import { readElementText } from './browser-element-text.mjs'
import { browserElementLookupError, browserInputError, browserPoint, selectorRequired } from './browser-element-approval.mjs'
import { isPdfPage, scrollPdf, typeIntoPdf } from './browser-tool-pdf.mjs'
import { capturePdfForm, pdfBoxesResult } from './browser-pdf-form.mjs'
import { createFillForm } from './browser-tool-fill.mjs'
import {
  captureFrameClip,
  clipScreenshotRegion,
  FULL_PAGE_LAZY_BUDGET_MS,
  hideCaptureOverlaps,
  preparePageForCapture,
  loadLazyPageContent,
  narrowCaptureNote,
  readCaptureBounds,
  resolveScreenshotTarget,
  restoreCaptureOverlaps,
  restorePageAfterCapture,
  screenshotModelImage,
  settleCaptureFrame,
} from './browser-screenshot-image.mjs'
import { startSessionRecording, stopSessionRecording } from './browser-tool-recording.mjs'
import { runBrowserContextEffect, browserElementEvidence } from './browser-context-host.mjs'
import { questionOnPage } from './browser-tool-requests.mjs'
import { findUploadField, hiddenFieldNote } from './browser-file-window.mjs'
import { attachFileFromDisk, MAX_INLINE_UPLOAD_BYTES, resolveBrowserUploadFile } from './browser-tool-upload.mjs'
import { assertApprovedBrowserDocument, assertBrowserDocumentIdentity, withApprovedBrowserDocument, withApprovedBrowserElement } from './browser-tool-origin-binding.mjs'

const INSPECT_ELEMENT_LIMIT = 100
const FIND_ELEMENT_LIMIT = 50
const LIST_OPTIONS_LIMIT = 100
const DIAGNOSTIC_LIMIT = 100
const FILMED_CAPTURE_ERROR = 'This tab is being recorded, and capturing more than its visible page would show in the video. Capture the visible page, or take this screenshot before start_recording or after stop_recording.'
export function createBrowserActionHandlers({
  clipText,
  constants,
  closeBrowserTool,
  getExistingSession,
  getScreenshotDir,
  ensureDirectory,
  ensureSession,
  ensureSessionPage,
  refreshSessionTarget,
  setSessionViewport,
  fitSessionViewport,
  revealSession,
  prepareRecording,
  onRecordingStarted,
  onRecordingStopped,
  assertBrowserRuntimeAllowed,
  buildBrowserNavigationPolicy,
  evaluateBrowserNavigationRequestPolicy,
  withSessionNavigationPolicy,
} = {}) {
  const {
    VIEWPORT_WIDTH,
    VIEWPORT_HEIGHT,
    NAVIGATION_TIMEOUT_MS,
    ELEMENT_TIMEOUT_MS,
    MAX_TEXT_CHARS,
    SCREENSHOT_JPEG_QUALITY,
  } = constants

  function requireSelector(input = {}, action = '') {
    const selector = String(input?.selector || '').trim()
    if (!selector) throw new Error(`selector is required for the ${action} action.`)
    return selector
  }
  function failurePage(session, options, action) {
    return options.browserActionApproval ? {
      evaluate: (fn, arg) => withApprovedBrowserDocument(session.page, options.browserActionApproval, action, (root) => root.evaluate(fn, arg)),
    } : session.page
  }

  function normalizeLimit(value, max, defaultValue = max) {
    return Math.min(max, Math.max(1, Number(value) || defaultValue))
  }

  function assertValidInspectionSelector(snapshot = {}) {
    if (!snapshot?.selectorError) return snapshot
    throw new Error(`Invalid CSS selector: ${snapshot.selectorError}. Use a CSS selector such as a[href*="/p/"] or [data-testid="item"], or call find_elements with mode text, label or role.`)
  }

  function formatInspectionResult(inspection = {}, { heading = 'Browser inspection' } = {}) {
    const lines = [
      heading,
      `URL: ${inspection.url || '(unknown)'}`,
      `Title: ${inspection.title || '(untitled)'}`,
      `Elements returned: ${inspection.elements.length} of ${inspection.elementCount}`,
    ]
    if (inspection.elements.length === 0) {
      lines.push('No matching elements found.')
    } else {
      lines.push('', ...inspection.elements.map(formatElementSummary))
    }
    return clipText(lines.join('\n'), MAX_TEXT_CHARS)
  }

  async function actionLaunch(_projectRoot, input, options = {}) {
    const session = await ensureSession(options, {
      headless: input?.headless === true,
      projectRoot: options.projectRoot,
      userDataPath: options.userDataPath,
      browserRoot: options.browserRoot,
      resourcesPath: options.resourcesPath,
      allowSystemBrowserFallback: options.allowSystemBrowserFallback !== false,
      onRuntimeInstall: options.onRuntimeInstall,
    })
    await refreshSessionTarget(session)
    if (input?.headless !== true) revealSession?.(session.key)
    // The panel fits a shown page to its own box, as a browser tab does, until set_viewport
    // chooses a size, so the size asked for at launch is not the size the page has.
    if (session.native && input?.headless !== true) {
      return "Browser launched (shown in the ADDOM browser panel). The page takes the panel's size unless set_viewport sets one; each screenshot reports the size it was taken at."
    }
    const viewport = session.viewport || { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT }
    return `Browser launched (${input?.headless === true ? 'headless mode' : 'shown in the ADDOM browser panel'}, viewport: ${viewport.width}x${viewport.height}).`
  }

  async function actionSetViewport(_projectRoot, input, options = {}) {
    const requested = String(input?.preset || '').trim()
    const preset = findBrowserViewportPreset(requested)
    const fit = requested.toLowerCase() === BROWSER_VIEWPORT_FIT
    if (requested && !preset && !fit) {
      throw new Error(`Unknown viewport preset "${requested}". Use ${BROWSER_VIEWPORT_PRESET_IDS.join(', ')}, or width and height.`)
    }
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    if (fit) {
      return await fitSessionViewport(session)
        ? 'Viewport set to fit the browser panel: the page takes the panel\'s size and follows it as it resizes; each screenshot reports the size it was taken at.'
        : `Viewport set to fit the browser panel. The panel is not showing, so the page keeps ${session.viewport?.width || VIEWPORT_WIDTH}x${session.viewport?.height || VIEWPORT_HEIGHT} until it does.`
    }
    const viewport = await setSessionViewport(session, preset || { width: input?.width, height: input?.height })
    return `Viewport set to ${viewport.width}x${viewport.height}${preset ? ` (${preset.id})` : ''}. The browser panel shows the page at this size.`
  }

  async function actionInspect(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const limit = normalizeLimit(input?.limit, INSPECT_ELEMENT_LIMIT)
    const boxes = session.native?.pdfLayout ? await withApprovedBrowserDocument(page, options.browserActionApproval, 'inspect',
      () => pdfBoxesResult(session, page, isPdfPage, { limit: input?.limit && limit })) : ''
    if (boxes) return boxes
    const snapshot = assertValidInspectionSelector(await withApprovedBrowserDocument(page, options.browserActionApproval, 'inspect', (root) => (
      (root || page).evaluate(buildDomInspectionSnapshot, {
        selector: String(input?.selector || '').trim(),
        includeHidden: input?.include_hidden === true || input?.includeHidden === true,
        limit: Math.max(limit, 200),
      })
    )))
    const inspection = normalizeBrowserPageInspection(snapshot, { limit })
    return formatInspectionResult(inspection)
  }

  async function actionFindElements(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const mode = String(input?.mode || 'auto').trim().toLowerCase()
    const query = String(input?.query ?? input?.text ?? input?.name ?? input?.role ?? input?.selector ?? '').trim()
    if (!query) throw new Error('query is required for the find_elements action.')
    const selector = mode === 'selector' ? String(input?.selector || input?.query || '').trim() : ''
    const limit = normalizeLimit(input?.limit, FIND_ELEMENT_LIMIT)
    const boxes = session.native?.pdfLayout ? await withApprovedBrowserDocument(page, options.browserActionApproval, 'find_elements',
      () => pdfBoxesResult(session, page, isPdfPage, { query, limit })) : ''
    if (boxes) return boxes
    const snapshot = assertValidInspectionSelector(await withApprovedBrowserDocument(page, options.browserActionApproval, 'find_elements', (root) => (root || page).evaluate(buildDomInspectionSnapshot, {
      selector,
      includeHidden: input?.include_hidden === true || input?.includeHidden === true,
      limit: 500,
      match: mode === 'selector' ? null : { mode, needle: query },
    })))
    const inspection = normalizeBrowserPageInspection(snapshot, { limit })
    return formatInspectionResult(inspection, { heading: `Browser element matches for "${query}"` })
  }

  async function actionListOptions(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    return await withApprovedBrowserDocument(session.page, options.browserActionApproval, 'list_options', async (root) => {
      const evaluator = root || session.page
      let selector = String(input?.selector || '').trim()
      if (!selector && input?.element_index !== undefined) {
        const elementIndex = Number(input.element_index)
        const snapshot = await evaluator.evaluate(buildDomInspectionSnapshot, { includeHidden: true, limit: 500 })
        const rawElement = (Array.isArray(snapshot.elements) ? snapshot.elements : []).find((entry) => Number(entry?.index) === elementIndex)
        if (!rawElement) throw new Error(`No inspected element found for element_index ${input.element_index}.`)
        const element = normalizeBrowserElementSummary(rawElement, elementIndex)
        if (element.tag !== 'select') throw new Error(`Element ${input.element_index} is <${element.tag || 'unknown'}>, not <select>.`)
        selector = firstCssSelector(element)
        if (!selector) throw new Error(`Element ${input.element_index} does not have a usable CSS selector. Re-run inspect with a selector or use the select element's selector directly.`)
      }
      if (!selector) throw new Error('selector or element_index is required for the list_options action.')
      const limit = normalizeLimit(input?.limit, LIST_OPTIONS_LIMIT)
      const result = await evaluator.evaluate((input, boundOptions = null) => {
        if (boundOptions) {
          if (input.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
          input = boundOptions
        }
        const { sel, max } = input
        const select = document.querySelector(sel)
        if (!select) return { found: false, tag: '', options: [] }
        if (!(select instanceof HTMLSelectElement)) {
          return { found: true, tag: select.tagName.toLowerCase(), options: [] }
        }
        return {
          found: true,
          tag: 'select',
          multiple: select.multiple === true,
          options: Array.from(select.options).slice(0, max).map((option, index) => ({
            index,
            value: option.value,
            label: option.label || option.textContent || '',
            disabled: option.disabled === true,
            selected: option.selected === true,
          })),
          total: select.options.length,
        }
      }, { sel: selector, max: limit })
      if (!result?.found) throw new Error(`No element matches selector "${selector}".`)
      if (result.tag !== 'select') throw new Error(`Selector "${selector}" matches <${result.tag || 'unknown'}>, not <select>.`)
      const optionsList = Array.isArray(result.options) ? result.options : []
      const lines = [
        `Options for ${selector}${result.multiple ? ' (multiple)' : ''}`,
        `Options returned: ${optionsList.length} of ${Number(result.total || optionsList.length)}`,
        ...optionsList.map((option) => `${option.index + 1}. value=${JSON.stringify(String(option.value ?? ''))} label=${JSON.stringify(String(option.label || option.value || ''))}${option.disabled ? ' disabled' : ''}${option.selected ? ' selected' : ''}`),
      ]
      return clipText(lines.join('\n'), MAX_TEXT_CHARS)
    })
  }

  async function actionConsoleMessages(_projectRoot, input, options = {}) {
    const session = await getExistingSession(options)
    if (!session) return 'No active browser session.'
    return await withApprovedBrowserDocument(session.page, options.browserActionApproval, 'console_messages', async (root) => {
      await assertApprovedBrowserDocument(root)
      const result = formatConsoleDiagnostics(session, {
        level: input?.level,
        limit: normalizeLimit(input?.limit, DIAGNOSTIC_LIMIT),
    })
    await assertApprovedBrowserDocument(root)
    return result
    })
  }

  async function actionNetworkErrors(_projectRoot, input, options = {}) {
    const session = await getExistingSession(options)
    if (!session) return 'No active browser session.'
    return await withApprovedBrowserDocument(session.page, options.browserActionApproval, 'network_errors', async (root) => {
      await assertApprovedBrowserDocument(root)
      const result = formatNetworkDiagnostics(session, {
        status: input?.status,
        type: input?.type || input?.resource_type,
        limit: normalizeLimit(input?.limit, DIAGNOSTIC_LIMIT),
    })
    await assertApprovedBrowserDocument(root)
    return result
    })
  }

  async function actionNavigate(_projectRoot, input, options = {}) {
    const url = String(input?.url || '').trim()
    if (!url) throw new Error('url is required for the navigate action.')
    const approvalContext = await assertBrowserRuntimeAllowed(input, options)
    const approval = options.browserActionApproval
    if (approval && (approval.action !== 'navigate' || approval.targetOrigin !== approvalContext.targetOrigin)) {
      throw new Error('Browser navigation origin changed after approval. Request a new approval.')
    }
    const navigationPolicy = {
      ...buildBrowserNavigationPolicy(approvalContext),
      targetUrl: String(url || '').trim(),
      ...(approval ? { enforceOrigin: true, normalizedTargetOrigin: String(approval.targetOrigin).toLowerCase() } : {}),
    }
    const session = await ensureSessionPage(options, {
      projectRoot: options.projectRoot,
    })
    const parsed = parseAndValidateHttpUrl(url)
    await withSessionNavigationPolicy(session, navigationPolicy, async () => {
      try {
        await runBrowserContextEffect({ session, options, action: 'navigate', target: { kind: 'origin', origin: parsed.origin } }, page => page.goto(parsed.toString(), {
          waitUntil: 'domcontentloaded',
          timeout: NAVIGATION_TIMEOUT_MS,
        }))
      } catch (error) {
        // The page now shows Chromium's error document; record that so the next action's approval
        // matches the page instead of the origin that was just refused.
        await refreshSessionTarget(session).catch(() => {})
        if (session.lastNavigationBlock?.message) {
          throw new Error(`${session.lastNavigationBlock.message} The browser is still open; navigate to that address directly to request approval for it.`)
        }
        throw error
      }
    })
    await refreshSessionTarget(session)
    if (questionOnPage(session)?.type === 'leave') return 'The address was not opened yet.'
    const finalDecision = await evaluateBrowserNavigationRequestPolicy(
      navigationPolicy,
      session.page.url(),
    )
    if (!finalDecision.allowed) {
      throw new Error(String(finalDecision.message || 'Blocked browser navigation target after load.'))
    }
    const title = await session.page.title().catch(() => '')
    return `Navigated to: ${session.page.url()}${title ? `\nTitle: ${title}` : ''}`
  }

  async function actionScreenshot(_projectRoot, input, options = {}) {
    const target = resolveScreenshotTarget(input)
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    if (target.kind === 'print') return await capturePrintedPage({ session, target, options, dir: await ensureDirectory(getScreenshotDir()) })
    const drawn = options.pdfPicture ? await capturePdfForm({ session, options, dir: await ensureDirectory(getScreenshotDir()) }) : null
    if (drawn) return drawn
    const filmed = session.recording?.page === page
    if (filmed && target.kind === 'full_page') throw new Error(FILMED_CAPTURE_ERROR)
    const { png, captureFacts, pixelRatio, area, hiddenOverlaps, lazyPending } = await withApprovedBrowserDocument(page, options.browserActionApproval, 'screenshot', async (root) => {
      const onPage = (fn, arg) => root ? root.evaluate(fn, arg) : page.evaluate(fn, arg)
      let element = null
      let hiddenOverlaps = 0
      let prepared = false
      try {
        if (target.kind === 'element') {
          element = await (root || page).waitForSelector(target.selector, { state: 'visible', timeout: ELEMENT_TIMEOUT_MS })
            .catch(error => { throw browserElementLookupError(error, target.selector, ELEMENT_TIMEOUT_MS) })
          if (!element) throw browserElementLookupError({ code: 'browser_element_not_found' }, target.selector, ELEMENT_TIMEOUT_MS)
          // Scroll first, so the facts read around the capture describe the page as captured.
          await element.scrollIntoViewIfNeeded({ timeout: ELEMENT_TIMEOUT_MS }).catch(() => {})
        }
        const lazy = target.kind === 'full_page'
          ? await Promise.resolve().then(() => onPage(loadLazyPageContent, FULL_PAGE_LAZY_BUDGET_MS)).catch(() => null)
          : null
        if (!filmed && (element || target.kind === 'full_page')) {
          prepared = await Promise.resolve().then(() => (element ? element.evaluate(preparePageForCapture, true) : onPage(preparePageForCapture))).catch(() => false) === true
        }
        // Capture only once the page is drawn at its emulated size, and never ask for more of it
        // than is laid out: a fixed size drawn scaled into a smaller view repeats otherwise.
        const frame = await settleCaptureFrame(page, onPage)
        // An element or region capture reports only the text inside it.
        let bounds = element ? await Promise.resolve().then(() => element.evaluate(readCaptureBounds)).catch(() => null) : null
        // Chromium grows the page to capture what is out of view, and the video would show that.
        if (filmed && bounds && frame && (bounds.left < 0 || bounds.top < 0 || bounds.right > frame.width || bounds.bottom > frame.height)) throw new Error(FILMED_CAPTURE_ERROR)
        let before = await readBoundCaptureFacts(page, root, bounds)
        let clip = captureFrameClip(target.kind, frame)
        if (target.kind === 'region') {
          clip = clipScreenshotRegion(target.region, before?.viewport)
          if (!clip) throw new Error('region lies outside the visible page; nothing was captured. Scroll to it first, or use full_page.')
          bounds = { left: clip.x, top: clip.y, right: clip.x + clip.width, bottom: clip.y + clip.height }
          before = await readBoundCaptureFacts(page, root, bounds)
        }
        const ratio = Number(await onPage(() => globalThis.devicePixelRatio).catch(() => 1)) || 1
        if (element) hiddenOverlaps = Number(await Promise.resolve().then(() => element.evaluate(hideCaptureOverlaps)).catch(() => 0)) || 0
        options.onCapture?.()
        const captured = element
          ? await element.screenshot({ type: 'png', timeout: ELEMENT_TIMEOUT_MS })
              .finally(() => hiddenOverlaps && Promise.resolve().then(() => onPage(restoreCaptureOverlaps)).catch(() => {}))
          : await page.screenshot({ type: 'png', fullPage: target.kind === 'full_page' && !clip, ...(clip ? { clip } : {}) })
        // Validate the captured document before persisting or returning its image or facts.
        await assertApprovedBrowserDocument(root)
        const after = await readBoundCaptureFacts(page, root, bounds)
        await assertApprovedBrowserDocument(root)
        return {
          png: captured,
          captureFacts: settleCaptureFacts(before, after),
          pixelRatio: ratio,
          area: clip,
          hiddenOverlaps,
          lazyPending: Number(lazy?.pending) || 0,
        }
      } finally {
        if (prepared) await Promise.resolve().then(() => onPage(restorePageAfterCapture)).catch(() => {})
        await element?.dispose?.().catch(() => {})
      }
    })
    const model = await screenshotModelImage(png, { pixelRatio, quality: SCREENSHOT_JPEG_QUALITY })
    const dir = await ensureDirectory(getScreenshotDir())
    const filepath = path.join(dir, `screenshot-${Date.now()}.png`)
    await fs.writeFile(filepath, png)
    // The size the page had at capture, measured on the page; the stored one may lag a resize.
    const measured = captureFacts.viewport?.width > 0 && captureFacts.viewport?.height > 0 ? captureFacts.viewport : null
    const shot = measured || { width: session.viewport?.width || VIEWPORT_WIDTH, height: session.viewport?.height || VIEWPORT_HEIGHT }
    const what = {
      viewport: `visible page ${shot.width}x${shot.height}`,
      element: `element ${JSON.stringify(target.selector)}${hiddenOverlaps ? `, ${hiddenOverlaps} fixed or sticky element(s) over it hidden for the capture` : ''}`,
      region: area ? `region x=${area.x} y=${area.y} ${area.width}x${area.height} of the visible page` : 'region',
      full_page: `full page${lazyPending ? `, ${lazyPending} image(s) still loading` : ''}`,
    }[target.kind]
    const sizes = model.size
      ? `your copy ${model.size.width}x${model.size.height} JPEG ${SCREENSHOT_JPEG_QUALITY}%; file ${model.source.width}x${model.source.height} PNG`
      : 'PNG'
    const shrunk = model.size && model.source && model.size.width * Math.max(1, pixelRatio) < model.source.width - 1
      ? ' Your copy is scaled down; for detail, capture a selector or region.' : ''
    const narrow = await isPdfPage(page) ? ' In a PDF, inspect gives a sharper picture, with a number on each form box.' : narrowCaptureNote({ width: shot.width, fit: session.viewportFit === true, kind: target.kind })
    return {
      __browserScreenshot: true,
      result: `Screenshot captured (${what}; ${sizes}, ${Math.round(png.length / 1024)}KB). Saved to: ${filepath}
${formatBrowserPageIdentity(captureFacts.page, 'Page in capture')}
${describeCaptureFacts(captureFacts)}
To show it to the user, call show_file with this path; do not copy it into the project.${shrunk}${narrow}`,
      ...(captureFacts.page ? { page: captureFacts.page } : {}),
      captureFacts,
      toolResultMedia: { type: 'image', data: model.buffer.toString('base64'), mediaType: model.mediaType },
      filepath,
    }
  }

  const actionPress = createPressAction({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs: ELEMENT_TIMEOUT_MS })
  const actionExecuteJs = createExecuteJsAction({ assertBrowserRuntimeAllowed, ensureSessionPage, timeoutMs: constants.JS_EXECUTION_TIMEOUT_MS })

  const pointer = createPointerActions({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs: ELEMENT_TIMEOUT_MS })

  async function actionClick(projectRoot, input, options = {}) {
    if (browserPoint(input)) return await pointer.click_point(projectRoot, input, options)
    const selector = requireSelector(input, 'click')
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const clickedPage = session.page
    // Only a click that went out can have closed the tab; a tab closed before that is a failure.
    let dispatched = false
    try {
      await withApprovedBrowserElement(clickedPage, options.browserActionApproval, 'click', selector, ELEMENT_TIMEOUT_MS, async (element) => {
        const tagName = element ? await element.evaluate((node) => node.tagName)
          : typeof session.page.$eval === 'function' ? await session.page.$eval(selector, (node) => node.tagName).catch(() => '') : ''
        if (String(tagName || '').toLowerCase() === 'option') throw new Error('Cannot click native <option> elements directly.')
        const place = element ? await clickPlace(element, ELEMENT_TIMEOUT_MS) : {}
        await runBrowserContextEffect({ session, page: clickedPage, options, action: 'click',
          target: browserElementEvidence(input, options.browserActionApproval) }, page => {
          if (page.isClosed?.()) throw new Error('The tab closed before the click; nothing was clicked.')
          dispatched = true
          return element ? element.click({ ...place, timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }) : page.click(selector, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal })
        })
      })
      await refreshSessionTarget(session)
      return await formatBrowserElementActionResult({ action: 'click', input, element: options.browserActionApproval?.element, page: session.page })
    } catch (error) {
      // A click that closes its tab (window.close) did what it was asked to do.
      if (dispatched && clickedPage?.isClosed?.()) return await formatBrowserElementActionResult({ action: 'click', input,
        element: options.browserActionApproval?.element, closed: true })
      await throwBrowserActionFailure(error, {
        action: 'click',
        input: { ...input, selector },
        page: failurePage(session, options, 'click'),
      })
    }
  }

  async function actionType(_projectRoot, input, options = {}) {
    const selector = String(input?.selector || '').trim()
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const text = String(input?.text ?? '')
    const page = session.page
    if (!selector && !await isPdfPage(page)) throw browserInputError(selectorRequired('type'))
    try {
      if (!selector) return await typeIntoPdf({ session, page, text, options })
      await withApprovedBrowserElement(page, options.browserActionApproval, 'type', selector, ELEMENT_TIMEOUT_MS, async (element) => {
        await runBrowserContextEffect({ session, page, options, action: 'type',
          target: browserElementEvidence(input, options.browserActionApproval) }, bound => element
          ? element.fill(text, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }) : bound.fill(selector, text, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }))
      })
      await refreshSessionTarget(session)
      return await formatBrowserElementActionResult({ action: 'type', input, element: options.browserActionApproval?.element, page: session.page })
    } catch (error) {
      await throwBrowserActionFailure(error, {
        action: 'type',
        input: { ...input, selector },
        page: failurePage(session, options, 'type'),
      })
    }
  }

  async function approvedUploadBytes(upload, approval) {
    const handle = await fs.open(upload.realPath, 'r')
    try {
      const stat = await handle.stat()
      if (stat.size !== approval.size || stat.mtimeMs !== approval.modifiedAtMs) throw new Error('The upload file changed after approval. Request a new upload approval.')
      const buffer = await handle.readFile()
      if (createHash('sha256').update(buffer).digest('hex') !== approval.sha256) throw new Error('The upload file changed after approval. Request a new upload approval.')
      return { name: path.basename(upload.absolutePath), mimeType: '', buffer }
    } finally { await handle.close() }
  }

  async function assertUploadUnchanged(projectRoot, input, upload) {
    const current = await resolveBrowserUploadFile(projectRoot, input)
    if (['realPath', 'size', 'modifiedAtMs', 'sha256'].some((key) => current[key] !== upload[key])) {
      throw new Error('The file or upload destination changed after approval. Request a new upload approval.')
    }
  }

  async function actionUploadFile(projectRoot, input, options = {}) {
    const upload = await resolveBrowserUploadFile(projectRoot, input)
    const approval = options.browserFileUploadApproval
    if (!approval || ['absolutePath', 'realPath', 'selector', 'size', 'modifiedAtMs', 'sha256'].some((key) => approval[key] !== upload[key])) {
      throw new Error('upload_file requires approval for this exact project file and selector. Request a new upload approval if the file changed.')
    }
    const context = await assertBrowserRuntimeAllowed(input, options)
    const session = await ensureSessionPage(options, { projectRoot })
    if (context.targetOrigin !== approval.targetOrigin) throw new Error('The upload destination changed after approval. Request a new upload approval.')
    const page = session.page
    await assertBrowserDocumentIdentity(page, approval.documentIdentity, { required: true })
    const inline = upload.size <= MAX_INLINE_UPLOAD_BYTES
    const file = inline ? await approvedUploadBytes(upload, approval) : null
    let element
    try {
      // Bind the file input to this document before the final origin check. A later
      // navigation detaches this handle instead of finding a target on another page.
      element = await findUploadField(page, upload.selector)
      if (inline) await assertUploadUnchanged(projectRoot, input, upload)
      if (new URL(page.url()).origin !== approval.targetOrigin) throw new Error('The file or upload destination changed after approval. Request a new upload approval.')
      const hiddenNote = upload.selector ? await hiddenFieldNote(page, element) : ''
      const relPath = path.relative(projectRoot, upload.absolutePath).split(path.sep).join('/')
      await runBrowserContextEffect({ session, page, options, action: 'upload_file', target: { kind: 'project_file', path: relPath } },
        () => (inline ? element.setInputFiles(file, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }) : attachFileFromDisk(element, upload.absolutePath, async () => {
          await assertUploadUnchanged(projectRoot, input, upload)
          if (new URL(page.url()).origin !== approval.targetOrigin) throw new Error('The file or upload destination changed after approval. Request a new upload approval.')
        }, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal })))
      await refreshSessionTarget(session)
      return `Selected project file ${input.path} for upload to ${approval.targetOrigin} using ${upload.selector || 'its file field'}. The page controls submission.${hiddenNote}`
    } catch (error) {
      await throwBrowserActionFailure(error, { action: 'upload_file', input, page })
    } finally { await element?.dispose?.().catch(() => {}) }
  }

  async function actionReadText(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const selector = String(input?.selector || '').trim()
    let text = ''
    if (selector) {
      text = await withApprovedBrowserElement(page, options.browserActionApproval, 'read_text', selector, ELEMENT_TIMEOUT_MS,
        (element) => element ? readElementText(element, selector) : page.innerText(selector, { timeout: ELEMENT_TIMEOUT_MS }))
    } else {
      text = await withApprovedBrowserDocument(page, options.browserActionApproval, 'read_text', (root) => root
        ? root.evaluate((node) => {
          if (node.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
          return document.body?.innerText || ''
        })
        : page.evaluate(() => document.body?.innerText || ''))
    }
    return clipText(text)
  }

  async function actionClose(_projectRoot, _input, options = {}) {
    const videoPath = await closeBrowserTool(options)
    return videoPath ? `Browser closed. Video recording saved to: ${videoPath}` : 'Browser closed.'
  }

  async function actionScroll(_projectRoot, input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const selector = String(input?.selector || '').trim()
    session.noteAgentInput?.()
    const direction = String(input?.direction || 'down').trim().toLowerCase() === 'up' ? 'up' : 'down'
    const amount = Math.max(0, Number(input?.amount) || 500)
    if (selector) {
      await withApprovedBrowserElement(session.page, options.browserActionApproval, 'scroll', selector, ELEMENT_TIMEOUT_MS, (element) => element
        ? element.evaluate((node) => node.scrollIntoView({ behavior: 'smooth', block: 'center' }))
        : session.page.evaluate((sel) => { document.querySelector(sel)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, selector))
      return `Scrolled element "${selector}" into view.`
    }
    const delta = direction === 'up' ? -amount : amount
    if (await isPdfPage(session.page)) return await scrollPdf({ page: session.page, delta, options })
    const currentY = await withApprovedBrowserDocument(session.page, options.browserActionApproval, 'scroll', async (root) => {
      if (root) return await root.evaluate((node, value) => {
        if (node.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
        window.scrollBy(0, value)
        return window.scrollY
      }, delta)
      await session.page.evaluate((value) => window.scrollBy(0, value), delta)
      return await session.page.evaluate(() => window.scrollY)
    })
    return `Scrolled ${direction} by ${amount}px. Current scroll position: ${currentY}px.`
  }

  async function actionWaitFor(_projectRoot, input, options = {}) {
    const selector = requireSelector(input, 'wait_for')
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const timeoutMs = Math.min(30_000, Math.max(1000, Number(input?.timeout_ms) || ELEMENT_TIMEOUT_MS))
    try {
      await withApprovedBrowserElement(session.page, options.browserActionApproval, 'wait_for', selector, timeoutMs,
        (element) => element ? undefined : session.page.waitForSelector(selector, { state: 'visible', timeout: timeoutMs }))
      return `Element "${selector}" is now visible.`
    } catch (error) {
      await throwBrowserActionFailure(error, {
        action: 'wait_for',
        input: { ...input, selector },
        page: failurePage(session, options, 'wait_for'),
      })
    }
  }

  async function actionGetPageInfo(_projectRoot, _input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const info = await withApprovedBrowserDocument(page, options.browserActionApproval, 'get_page_info', (root) => (root || page).evaluate((node) => {
      if (node && node.ownerDocument !== document) throw new Error('The approved browser document changed. Request a new approval.')
      const metas = {}
      for (const meta of document.querySelectorAll('meta[name], meta[property]')) {
        const key = meta.getAttribute('name') || meta.getAttribute('property') || ''
        const content = meta.getAttribute('content') || ''
        // Tokens and credentials in head metadata are not page description. Same rule as form values.
        const sensitive = /csrf|xsrf|token|secret|nonce|api[-_ ]?key|passw|credential|session|signature|auth(?:orization|entication)?(?![a-z])/i
        if (key && content && !sensitive.test(key)) metas[key] = content
      }
      return {
        url: window.location.href,
        title: document.title,
        metas,
        bodyLength: document.body?.innerText?.length || 0,
      }
    }))
    const lines = [`URL: ${info.url}`, `Title: ${info.title}`]
    for (const [key, value] of Object.entries(info.metas || {}).slice(0, 20)) {
      lines.push(`${key}: ${value}`)
    }
    lines.push(`Body text length: ${Number(info.bodyLength || 0)} chars`)
    return lines.join('\n')
  }

  async function actionSelectOption(_projectRoot, input, options = {}) {
    const selector = requireSelector(input, 'select_option')
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const select = choice => withApprovedBrowserElement(page, options.browserActionApproval, 'select_option', selector, ELEMENT_TIMEOUT_MS,
      element => runBrowserContextEffect({ session, page, options, action: 'select_option',
        target: browserElementEvidence(input, options.browserActionApproval) }, bound => element
        ? element.selectOption(choice, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }) : bound.selectOption(selector, choice, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal })))
    try {
      if (input?.value !== undefined) {
        await select({ value: String(input.value) })
      } else if (input?.label !== undefined) {
        await select({ label: String(input.label) })
      } else throw new Error('Either value or label is required for the select_option action.')
      await refreshSessionTarget(session)
      return await formatBrowserElementActionResult({ action: 'select_option', input, element: options.browserActionApproval?.element, page: session.page })
    } catch (error) {
      await throwBrowserActionFailure(error, {
        action: 'select_option',
        input: { ...input, selector },
        page: failurePage(session, options, 'select_option'),
      })
    }
  }

  async function actionHover(_projectRoot, input, options = {}) {
    const selector = requireSelector(input, 'hover')
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    try {
      await withApprovedBrowserElement(session.page, options.browserActionApproval, 'hover', selector, ELEMENT_TIMEOUT_MS,
        (element) => element ? element.hover({ timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }) : session.page.hover(selector, { timeout: ELEMENT_TIMEOUT_MS, signal: options.signal }))
      return `Hovered over element: ${selector}`
    } catch (error) {
      await throwBrowserActionFailure(error, {
        action: 'hover',
        input: { ...input, selector },
        page: failurePage(session, options, 'hover'),
      })
    }
  }

  async function actionStartRecording(projectRoot, input, options = {}) {
    if ((await getExistingSession(options))?.isRecording) throw new Error('A recording is already running. Call stop_recording first.')
    const session = await ensureSessionPage(options, { projectRoot })
    try {
      await startSessionRecording(session, {
        name: input?.name,
        // The panel's own Fit size is not a choice for the video; a size set with set_viewport is.
        viewport: { width: VIEWPORT_WIDTH, height: VIEWPORT_HEIGHT },
        prepare: () => prepareRecording(session, options),
        onStarted: onRecordingStarted,
      })
    } catch (error) {
      onRecordingStopped?.(session)
      throw error
    }
    return `Video recording started for this tab at ${session.viewport.width}x${session.viewport.height}. The page keeps this size until stop_recording, which returns the video's path.`
  }

  async function actionStopRecording(_projectRoot, _input, options = {}) {
    const session = await getExistingSession(options)
    if (!session?.isRecording) return 'No active recording to stop.'
    const videoPath = await stopSessionRecording(session)
    onRecordingStopped?.(session)
    return videoPath
      ? `Recording stopped. Video saved to: ${videoPath}\nTo show it to the user, call show_file with this path; do not copy it into the project.`
      : 'Recording stopped (no video: the recorded tab had closed).'
  }

  async function actionAccessibilityTree(_projectRoot, _input, options = {}) {
    const session = await ensureSessionPage(options, { projectRoot: options.projectRoot })
    const page = session.page
    const snapshot = await withApprovedBrowserDocument(page, options.browserActionApproval, 'accessibility_tree', async (root) => {
      if (typeof page.accessibility?.snapshot === 'function') {
        const tree = await page.accessibility.snapshot(root ? { root } : undefined)
        await assertApprovedBrowserDocument(root)
        return tree
      }
      return root ? await root.evaluate(buildDomAccessibilitySnapshot)
        : await page.evaluate(buildDomAccessibilitySnapshot).catch(() => null)
    })
    if (!snapshot) return '(empty accessibility tree)'

    const lines = []
    const walk = (node, depth = 0) => {
      if (!node || lines.length >= 200) return
      const indent = '  '.repeat(depth)
      const parts = [`[${String(node.role || 'unknown')}]`]
      if (node.name) parts.push(String(node.name))
      if (node.valueRedacted) parts.push('= [redacted]')
      else if (node.value && node.value !== node.name) parts.push(`= ${String(node.value)}`)
      if (node.disabled === true) parts.push('(disabled)')
      if (node.checked === true) parts.push('(checked)')
      lines.push(`${indent}${parts.join(' ')}`)
      const children = Array.isArray(node.children) ? node.children : []
      for (const child of children) {
        walk(child, depth + 1)
        if (lines.length >= 200) break
      }
    }
    walk(snapshot, 0)
    return clipText(lines.join('\n'), MAX_TEXT_CHARS, '[Accessibility tree truncated - exceeded 12,000 character limit]')
  }

  const handlers = {
    launch: actionLaunch,
    set_viewport: actionSetViewport,
    emulate: async (_projectRoot, input, options = {}) => await emulateBrowserConditions(
      await ensureSessionPage(options, { projectRoot: options.projectRoot }), input),
    inspect: actionInspect,
    find_elements: actionFindElements,
    list_options: actionListOptions,
    console_messages: actionConsoleMessages,
    network_errors: actionNetworkErrors,
    navigate: actionNavigate,
    screenshot: actionScreenshot,
    execute_js: actionExecuteJs,
    click: actionClick,
    double_click: pointer.double_click,
    right_click: pointer.right_click,
    drag: pointer.drag,
    type: actionType,
    fill_form: createFillForm({ ensureSessionPage, refreshSessionTarget, failurePage, timeoutMs: ELEMENT_TIMEOUT_MS }),
    upload_file: actionUploadFile,
    read_text: actionReadText,
    close: actionClose,
    scroll: actionScroll,
    wait_for: actionWaitFor,
    get_page_info: actionGetPageInfo,
    press: actionPress,
    select_option: actionSelectOption,
    hover: actionHover,
    start_recording: actionStartRecording,
    stop_recording: actionStopRecording,
    accessibility_tree: actionAccessibilityTree,
  }
  for (const action of [...TIMED_CAPTURE_ACTIONS, 'inspect']) handlers[action] = withTimedCapture(handlers[action], { action, screenshot: actionScreenshot, getExistingSession })
  return handlers
}
