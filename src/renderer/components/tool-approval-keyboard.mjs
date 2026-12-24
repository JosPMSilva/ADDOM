export function isTextFieldTarget(target) {
  const tag = target?.tagName?.toLowerCase?.()
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable
}

function isInteractiveTarget(target) {
  const tag = target?.tagName?.toLowerCase?.()
  if (['button', 'a', 'summary', 'input', 'textarea', 'select'].includes(tag)) return true
  if (target?.isContentEditable) return true
  if (typeof target?.closest !== 'function') return false
  return Boolean(target.closest('button, a[href], summary, input, textarea, select, [contenteditable="true"], [role="button"]'))
}

// Every card answers Enter with its one-time proceed button and Escape with Deny. A host or
// WSL card has no plain Allow, so Enter runs its one-shot action ("Host once", "WSL once"); a
// local-server card shows only its host actions. An install whose isolated environment is
// missing can only run on the host, so that is its proceed button. 'none' when the card has none.
export function approvalEnterAction({ confirmOnce = false, actionsVariant = null, localServerCall = false } = {}) {
  if (actionsVariant?.showHostInstallFallback) return 'hostInstall'
  if (confirmOnce) return 'approve'
  if (actionsVariant?.requireExplicitWslCompatibilityApproval) return 'wsl'
  if (actionsVariant?.requireExplicitHostFullAccess || localServerCall) return actionsVariant?.showHostFullAccessApproval ? 'host' : 'none'
  return 'approve'
}

export function resolveApprovalKeyboardAction({
  event = null,
  expired = false,
  keyboardLocked = false,
} = {}) {
  if (!event || keyboardLocked) return 'none'
  const key = String(event.key || '')
  if (key !== 'Enter' && key !== 'Escape') return 'none'
  if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return 'none'
  if (isTextFieldTarget(event.target)) return 'none'
  if (expired) return 'none'
  if (key === 'Escape') return 'deny'
  if (isInteractiveTarget(event.target)) return 'none'
  return 'approve'
}
