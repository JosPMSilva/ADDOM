import { extractCommandNetworkIntent } from '../tools/command-tools-intent-analysis.mjs'

export function isNetworkApprovalAction({ toolName = '', toolInput = {}, approvalPolicy = null } = {}) {
  const name = String(toolName || '').trim().toLowerCase()
  if (name === 'fetch_page' || name === 'web_search') return true
  if (name === 'permission_request') return toolInput?.permissions?.network?.enabled === true
  if (name === 'browser_action') return ['public_network', 'private_network'].includes(approvalPolicy?.targetClass)
  if (name === 'run_command' || name === 'local_shell' || ['terminal_session_send_input', 'terminal_session_write'].includes(name)) {
    return Boolean(toolInput?.networkApprovalContext)
      || Boolean(approvalPolicy?.networkIntent && approvalPolicy.networkIntent !== 'none')
      || Boolean(approvalPolicy?.submittedCommand?.networkIntent && approvalPolicy.submittedCommand.networkIntent !== 'none')
      || extractCommandNetworkIntent(approvalPolicy?.submittedCommand?.command || toolInput?.command || toolInput?.input || toolInput?.data || '',
        { shell: approvalPolicy?.shell || toolInput?.shell || 'auto' }).networkIntent !== 'none'
  }
  return false
}

export function recordNetworkApprovalDenial(state, action, approval) {
  if (state && approval?.decision === 'denied' && (!approval?.denyReason || approval.denyReason === 'user_denied') && isNetworkApprovalAction(action)) {
    state.networkDeniedForTurn = true
  }
}
