// The deny policies an approval falls back to when a tool step cannot be analyzed.
import { stripVTControlCharacters } from 'node:util'

export function buildPolicyFailure(toolName, toolInput, error) {
  const normalizedToolName = String(toolName || '').trim().toLowerCase()
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  return {
    type: 'run_command_policy_v1',
    profileHint: 'unknown',
    commandClass: 'unknown_or_high_risk',
    shellPreference: String(input?.shell || 'auto'),
    resolvedCwd: '',
    pathScope: 'unknown',
    pathRefs: {
      hasAbsolutePathRef: false,
      hasTraversalRef: false,
      externalPathHints: [],
    },
    networkIntent: 'unknown',
    networkHosts: [],
    install: {
      isInstallLike: false,
      isGlobalOrSystemInstall: false,
      ecosystem: '',
      packagesHint: [],
    },
    longRunning: false,
    riskSignals: ['policy_summary_failed'],
    hints: [
      `Failed to analyze ${normalizedToolName || 'command'} policy. ADDOM blocked this step instead of falling back to a weaker path.`,
      String(error?.message || 'Failed to build run_command approval policy.'),
    ],
    policyReasons: ['policy_summary_failed'],
    policyDecision: 'deny',
    executionTarget: 'host',
    elevationRequired: true,
  }
}

// Library errors can carry terminal colour codes and a multi-line call log; the model gets the first line.
function plainErrorLine(error, fallback) {
  const text = stripVTControlCharacters(String(error?.message || '')).split(/\r?\n|\s+Call log:/)[0].trim()
  return text || fallback
}

// A wrong or missing argument found while preparing the action is the model's to fix, not a
// safety decision: it keeps its own reason and the message comes first. Any other failure to
// analyze the action still blocks it.
export function buildBrowserPolicyFailure(toolInput, error) {
  const input = toolInput && typeof toolInput === 'object' ? toolInput : {}
  if (error?.code === 'browser_invalid_input' || error?.code === 'invalid_tool_input') {
    return {
      type: 'browser_action_policy_v1',
      action: String(input.action || '').trim().toLowerCase(),
      targetClass: 'none',
      targetOrigin: '',
      targetHost: '',
      resolvedAddresses: [],
      approvalClass: '',
      policyDecision: 'deny',
      riskSignals: ['browser_invalid_input'],
      hints: [plainErrorLine(error, 'The browser action input is invalid.')],
      reason: 'browser_invalid_input',
      elevated: false,
    }
  }
  const notFound = error?.code === 'browser_element_not_found'
  return {
    type: 'browser_action_policy_v1',
    action: String(input.action || '').trim().toLowerCase(),
    targetClass: 'blocked',
    targetOrigin: '',
    targetHost: '',
    resolvedAddresses: [],
    approvalClass: '',
    policyDecision: 'deny',
    riskSignals: [notFound ? 'browser_element_not_found' : 'browser_policy_summary_failed'],
    hints: notFound ? [plainErrorLine(error, 'No visible element matched the selector; nothing was done.')] : [
      'Failed to analyze browser_action policy. ADDOM blocked this step instead of falling back to a weaker path.',
      plainErrorLine(error, 'Failed to build browser_action approval policy.'),
    ],
    reason: notFound ? 'browser_element_not_found' : 'browser_policy_summary_failed',
    ...(notFound && error.elementHidden === true ? { elementHidden: true } : {}),
    elevated: false,
  }
}
