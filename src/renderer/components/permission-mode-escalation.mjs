import { normalizePermissionMode } from '../../common/chat/permission-mode.mjs'

const FULL_ACCESS = 'full_access'

function translate(t, key, defaultValue) {
  return typeof t === 'function' ? t(key, { defaultValue }) : defaultValue
}

/** True when a change widens tool execution to host level. */
export function isFullAccessEscalation(nextMode = '', currentMode = 'ask') {
  return normalizePermissionMode(nextMode) === FULL_ACCESS
    && normalizePermissionMode(currentMode) !== FULL_ACCESS
}

/**
 * Asks the user to confirm before switching to Full access. The permission mode is an
 * app-wide setting, so the prompt states that it carries over to every project.
 * Resolves true when the change may proceed.
 */
export async function confirmPermissionModeEscalation({
  nextMode = '',
  currentMode = 'ask',
  confirm = null,
  t = null,
  reason = '',
} = {}) {
  if (!isFullAccessEscalation(nextMode, currentMode)) return true
  if (typeof confirm !== 'function') return false
  const message = translate(
    t,
    'core:chat.permissionMode.confirmFullAccessMessage',
    '[[canon:full_access]] can run destructive commands, perform global installs, and request elevated host access without asking. Deleting or moving outside the project asks every time, in every mode; the system temporary folder is exempt in [[canon:full_access]]. Protected locations and prohibited operations stay blocked.',
  )
  const confirmed = await confirm({
    title: translate(t, 'core:chat.permissionMode.confirmFullAccessTitle', 'Switch to [[canon:full_access]]?'),
    message: reason ? `${reason}\n\n${message}` : message,
    confirmLabel: translate(t, 'core:chat.permissionMode.confirmFullAccessAction', 'Use [[canon:full_access]]'),
    cancelLabel: translate(t, 'core:common.cancel', 'Cancel'),
    tone: 'warning',
  })
  return confirmed === true
}
