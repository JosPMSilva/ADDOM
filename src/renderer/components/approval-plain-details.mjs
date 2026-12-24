// The plain part of an approval card's Details: what the action touches and why ADDOM asks,
// both read from the policy ADDOM already computed. The card shows them in one list under Details.

function asText(value) {
  return String(value ?? '').trim()
}

function asList(value) {
  return Array.isArray(value) ? value.map(asText).filter(Boolean) : []
}

// Policy reason codes, without their route suffixes, grouped into what the user reads.
const REASON_KINDS = Object.freeze({
  outside_workspace_delete: 'outsideDelete',
  unresolved_delete_target: 'unresolvedDelete',
  outside_workspace_mutation: 'outsideChange',
  external_path_access: 'outsidePath',
  external_path: 'outsidePath',
  outside_workspace_cwd: 'outsideFolder',
  session_outside_workspace: 'outsideFolder',
  existing_host_scoped_session: 'outsideFolder',
  addom_data_access: 'dataFolder',
  unknown_command_class: 'unknownCommand',
  command_not_understood: 'unknownCommand',
  external_network_fetch: 'network',
  network_fetch_detected: 'network',
  explicit_network_fetch: 'network',
  url_literal_detected: 'network',
  private_network_target: 'privateNetwork',
  global_or_system_install: 'systemInstall',
  project_dependency_install: 'projectInstall',
  dependency_install: 'projectInstall',
  install_command_detected: 'projectInstall',
  package_runner_download: 'packageDownload',
  privileged_host_operation: 'privileged',
  git_metadata_mutation: 'gitMetadata',
  project_wipe_or_history_rewrite: 'projectWipe',
  outward_publish: 'publish',
  host_configuration_mutation: 'hostConfiguration',
  process_termination: 'processStop',
  long_running_command: 'longRunning',
})

// Most serious first, so the first line says what matters most.
const REASON_ORDER = Object.freeze(['projectWipe', 'outsideDelete', 'unresolvedDelete', 'dataFolder', 'publish', 'hostConfiguration', 'processStop', 'privileged',
  'systemInstall', 'outsideChange', 'outsideFolder', 'outsidePath', 'gitMetadata', 'packageDownload', 'projectInstall',
  'privateNetwork', 'network', 'longRunning', 'unknownCommand'])

function reasonKind(code) {
  const base = asText(code).toLowerCase().replace(/_(host_full_access|unconfined|elevation_required)$/, '')
  return REASON_KINDS[base] || ''
}

export function getApprovalReasonKinds(pending = null) {
  const policy = pending?.policy && typeof pending.policy === 'object' ? pending.policy : {}
  const codes = [policy.policyReasons, policy.reasons, policy.submittedCommand?.policyReasons, policy.submittedCommand?.reasons]
    .flatMap(asList)
  return Array.from(new Set(codes.map(reasonKind).filter(Boolean)))
    .sort((a, b) => REASON_ORDER.indexOf(a) - REASON_ORDER.indexOf(b))
}

export function getApprovalTouches({ pending = null, toolInput = {}, runCommandPolicyView = null, browserActionPolicyView = null, terminalSessionPolicyView = null } = {}) {
  const touches = []
  const add = (kind, values) => {
    const list = Array.from(new Set(asList(values)))
    if (list.length > 0) touches.push({ kind, value: list.join(', ') })
  }
  const run = runCommandPolicyView?.policy || pending?.policy?.submittedCommand
  const terminal = terminalSessionPolicyView?.policy
  const browser = browserActionPolicyView?.policy
  if (terminal?.cwdOutsideWorkspace || terminal?.hostAccessRequired) {
    add('outside', [terminal.resolvedCwd || terminal.requestedCwd])
  } else {
    add('folder', [run?.resolvedCwd || terminal?.resolvedCwd || asText(toolInput?.cwd || toolInput?.workingDirectory)])
  }
  add('outside', run?.pathRefs?.resolvedExternalPaths)
  add('network', [...asList(run?.networkHosts), browser?.targetOrigin || browser?.targetHost])
  if (run?.install?.isInstallLike) add('packages', run.install.packagesHint)
  return touches
}
