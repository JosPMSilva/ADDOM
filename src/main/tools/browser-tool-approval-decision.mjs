import { resolveUploadField } from './browser-file-window.mjs'
import { resolveBrowserUploadFile } from './browser-tool-upload.mjs'
import { describeBrowserPoint } from './browser-tool-pointer.mjs'
import { TIMED_CAPTURE_ACTIONS, timedCaptureDelay } from './browser-tool-timed-capture.mjs'
import { browserPoint, describeBrowserFormField } from './browser-element-approval.mjs'
import { describeFillFields } from './browser-tool-fill.mjs'
import { formatDownloadSize } from './browser-tool-requests.mjs'
import { withApprovedBrowserElement, describeBrowserApprovalElement, browserDocumentIdentity } from './browser-tool-origin-binding.mjs'

// Turns the resolved target of a browser action into its approval decision.
export async function decideBrowserActionApproval({ action, toolInput = {}, options = {}, context = null, session = null, activePage = null, pageRequest = null, elementTimeoutMs }) {
  const targetClass = String(context?.targetClass || 'blocked').trim() || 'blocked'
  // Every approval of an action on an open page names that tab and document, execute_js and uploads included.
  // A page waiting for an answer runs no script to identify it; its question or download stands for it.
  const documentIdentity = activePage && !pageRequest ? await browserDocumentIdentity(activePage) : null
  const hints = []
  if (targetClass === 'blocked' && context?.reason === 'blocked_site') {
    hints.push('The user blocked this site in Browser settings. Do not try to reach it another way.')
  } else if (targetClass === 'blocked' && context?.reason === 'ended_file_address') {
    hints.push('This address served files to a browser session that has closed. Use open_file to open the file again.')
  } else if (targetClass === 'blocked') {
    hints.push('This target is blocked because it resolves to a metadata, link-local, or otherwise unsafe non-public address.')
  } else if (targetClass === 'private_network') {
    hints.push('This target is on localhost or a private network. Approval covers this action; an ordinary action can also be allowed for this turn on the same origin.')
  }

  if (action === 'upload_file') {
    const upload = await resolveBrowserUploadFile(options.projectRoot, toolInput)
    if (activePage) await resolveUploadField(activePage, upload.selector)
    const allowedTarget = targetClass === 'private_network' || targetClass === 'public_network'
    return {
      action, targetClass,
      targetOrigin: String(context?.targetOrigin || ''),
      targetHost: String(context?.targetHost || ''),
      resolvedAddresses: Array.isArray(context?.resolvedAddresses) ? context.resolvedAddresses : [],
      approvalClass: 'browser_file_upload',
      policyDecision: allowedTarget ? 'prompt' : 'deny',
      ...(documentIdentity ? { documentIdentity } : {}),
      upload,
      hints: [
        ...hints,
        `File: ${upload.absolutePath} (${upload.size} bytes).`,
        `Destination: ${String(context?.targetOrigin || '(no active http(s) page)')}. ${upload.selector ? `Selector: ${upload.selector}` : 'Field: the one the page asked to fill, or its only file field'}.`,
        'Selecting this file exposes its contents to the active page, which may transmit it immediately. Approve only files intended for this destination.',
        ...(!allowedTarget ? ['upload_file requires an active allowed http(s) page.'] : []),
      ],
      reason: allowedTarget ? 'file_upload_disclosure' : 'missing_or_blocked_upload_target',
    }
  }

  // The file comes from the page and lands in the user's own folder. Dropping it, or one the user already saved, needs nothing.
  if (action === 'answer_download') {
    const asks = pageRequest.accept && !pageRequest.savedTo
    return {
      action, targetClass, pageRequest,
      targetOrigin: String(context?.targetOrigin || 'about:blank'),
      targetHost: String(context?.targetHost || ''),
      resolvedAddresses: [],
      approvalClass: asks ? 'browser_download' : '',
      policyDecision: asks ? 'prompt' : 'approve',
      hints: asks ? [`File: ${pageRequest.name} (${formatDownloadSize(pageRequest.bytes)})${pageRequest.site ? ` from ${pageRequest.site}` : ''}. It is saved in the Downloads folder.`] : [],
      reason: 'browser_download',
    }
  }

  if (action === 'execute_js') {
    if (targetClass === 'none') {
      return {
        action,
        targetClass,
        targetOrigin: String(context?.targetOrigin || 'about:blank'),
        targetHost: '',
        resolvedAddresses: [],
        approvalClass: '',
        policyDecision: 'deny',
        hints: ['execute_js requires an active http(s) page.'],
        reason: 'missing_active_page',
      }
    }
    return {
      action,
      targetClass,
      targetOrigin: String(context?.targetOrigin || ''),
      targetHost: String(context?.targetHost || ''),
      resolvedAddresses: Array.isArray(context?.resolvedAddresses) ? context.resolvedAddresses : [],
      approvalClass: targetClass === 'public_network' ? 'browser_public_execute_js' : 'browser_private_execute_js',
      policyDecision: targetClass === 'blocked' ? 'deny' : 'prompt',
      ...(documentIdentity ? { documentIdentity } : {}),
      hints: [
        ...hints,
        'In-page JavaScript execution is elevated because it can inspect and mutate the active browser session.',
      ],
      reason: targetClass === 'blocked' ? 'blocked_target' : 'execute_js',
    }
  }

  // The opened files are the project's own (or a folder the user picked): reading and using them
  // needs no approval. Scripts the agent runs there and uploads keep theirs.
  if (targetClass === 'project_file') {
    return {
      action,
      targetClass,
      targetOrigin: String(context?.targetOrigin || ''),
      fileToken: String(context?.fileToken || ''),
      targetHost: '',
      resolvedAddresses: [],
      approvalClass: '',
      policyDecision: 'approve',
      hints: [],
      reason: 'project_file',
    }
  }

  let element = null
  let form = ''
  if (activePage && !options.browserActionApproval && targetClass !== 'blocked' && ['click', 'double_click', 'right_click', 'drag', 'type', 'select_option', 'hover', 'press'].includes(action) && String(toolInput.selector || '').trim()) {
    element = await withApprovedBrowserElement(activePage, { action, targetOrigin: context.targetOrigin }, action,
      String(toolInput.selector).trim(), elementTimeoutMs,
      async handle => {
        form = await describeBrowserFormField(handle, action)
        return await describeBrowserApprovalElement(activePage, handle, String(toolInput.selector).trim(), elementTimeoutMs)
      })
  }
  const fill = action === 'fill_form' && activePage && !options.browserActionApproval && targetClass !== 'blocked' && targetClass !== 'none'
    ? await describeFillFields(session, activePage, toolInput, elementTimeoutMs) : null
  if (fill) form = fill.form
  // Without a selector the approval names what the point is on, as it names an element.
  const at = activePage && !element && targetClass !== 'blocked' && ['click', 'double_click', 'right_click', 'drag'].includes(action) ? browserPoint(toolInput) : null
  const point = at ? { ...at, role: '', name: '', ...await describeBrowserPoint(activePage, at) } : null
  const named = { ...(element ? { element } : {}), ...(form ? { form } : {}), ...(point ? { point } : {}), ...(fill ? { fields: fill.fields } : {}), ...(pageRequest ? { pageRequest } : {}) }
  const delay = TIMED_CAPTURE_ACTIONS.includes(action) ? timedCaptureDelay(toolInput) : null
  if (delay !== null) hints.push(`It also takes a picture of the page ${delay} ms after.`)
  else if (fill?.pdf) hints.push('It also takes a picture of the page after.')
  if (targetClass === 'none') {
    return {
      action,
      ...named,
      ...(documentIdentity ? { documentIdentity } : {}),
      targetClass,
      targetOrigin: String(context?.targetOrigin || 'about:blank'),
      targetHost: '',
      resolvedAddresses: [],
      approvalClass: '',
      policyDecision: 'approve',
      hints: [],
      reason: String(context?.reason || 'about_blank'),
    }
  }

  return {
    action,
    ...named,
    ...(documentIdentity ? { documentIdentity } : {}),
    targetClass,
    targetOrigin: String(context?.targetOrigin || ''),
    targetHost: String(context?.targetHost || ''),
    resolvedAddresses: Array.isArray(context?.resolvedAddresses) ? context.resolvedAddresses : [],
    approvalClass: targetClass === 'private_network' ? 'browser_private_network' : 'browser_public_network',
    policyDecision: targetClass === 'blocked' ? 'deny' : 'prompt',
    hints,
    reason: targetClass === 'blocked' ? 'blocked_target' : 'network_navigation',
  }
}
