import { interpolateText } from '../i18n/index.mjs'

function normalizePolicyShape(policy = {}) {
  if (!policy || typeof policy !== 'object') return null
  if (String(policy.type || '').trim() !== 'run_command_policy_v1') return null
  const install = policy.install && typeof policy.install === 'object' ? policy.install : {}
  const pathRefs = policy.pathRefs && typeof policy.pathRefs === 'object' ? policy.pathRefs : {}
  const sandbox = policy.sandbox && typeof policy.sandbox === 'object' ? policy.sandbox : {}
  return {
    type: 'run_command_policy_v1',
    profileHint: String(policy.profileHint || 'unknown').trim() || 'unknown',
    commandClass: String(policy.commandClass || 'unknown_or_high_risk').trim() || 'unknown_or_high_risk',
    shellPreference: String(policy.shellPreference || 'auto').trim() || 'auto',
    resolvedCwd: String(policy.resolvedCwd || '').trim(),
    cwdOutsideWorkspace: policy.cwdOutsideWorkspace === true,
    pathScope: String(policy.pathScope || 'unknown').trim() || 'unknown',
    pathRefs: {
      hasAbsolutePathRef: !!pathRefs.hasAbsolutePathRef,
      hasTraversalRef: !!pathRefs.hasTraversalRef,
      externalPathHints: Array.isArray(pathRefs.externalPathHints)
        ? pathRefs.externalPathHints.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
      resolvedRootPaths: Array.isArray(pathRefs.resolvedRootPaths)
        ? pathRefs.resolvedRootPaths.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
      resolvedExternalPaths: Array.isArray(pathRefs.resolvedExternalPaths)
        ? pathRefs.resolvedExternalPaths.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
      unresolvedPathHints: Array.isArray(pathRefs.unresolvedPathHints)
        ? pathRefs.unresolvedPathHints.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
    },
    networkIntent: String(policy.networkIntent || 'unknown').trim() || 'unknown',
    packageRunner: policy.packageRunner && typeof policy.packageRunner === 'object' && String(policy.packageRunner.packageName || '').trim()
      ? { runner: String(policy.packageRunner.runner || '').trim(), packageName: String(policy.packageRunner.packageName || '').trim(), fromCache: policy.packageRunner.fromCache === true }
      : null,
    networkHosts: Array.isArray(policy.networkHosts)
      ? policy.networkHosts.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    install: {
      isInstallLike: !!install.isInstallLike,
      isGlobalOrSystemInstall: !!install.isGlobalOrSystemInstall,
      ecosystem: String(install.ecosystem || '').trim(),
      packagesHint: Array.isArray(install.packagesHint)
        ? install.packagesHint.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
    },
    longRunning: !!policy.longRunning,
    policyDecision: String(policy.policyDecision || '').trim(),
    executionTarget: String(policy.executionTarget || '').trim(),
    elevationRequired: !!policy.elevationRequired,
    sandbox: {
      backend: String(sandbox.backend || '').trim(),
      available: typeof sandbox.available === 'boolean' ? sandbox.available : null,
      reason: String(sandbox.reason || '').trim(),
      fallbackHostAvailable: !!sandbox.fallbackHostAvailable,
      requiresCompatibilityApproval: sandbox.requiresCompatibilityApproval === true,
      securityBoundary: sandbox.securityBoundary === true,
      compatibilityMode: String(sandbox.compatibilityMode || '').trim(),
      networkPolicyMode: String(sandbox.networkPolicyMode || '').trim(),
      networkEnforcementMode: String(sandbox.networkEnforcementMode || '').trim(),
      strictEgressSupported: sandbox.strictEgressSupported === true,
      strictEgressImplementationMode: String(sandbox.strictEgressImplementationMode || '').trim(),
      cacheMountCount: Number.isFinite(Number(sandbox.cacheMountCount)) ? Number(sandbox.cacheMountCount) : 0,
      mountCount: Number.isFinite(Number(sandbox.mountCount)) ? Number(sandbox.mountCount) : 0,
      registryAllowlist: Array.isArray(sandbox.registryAllowlist)
        ? sandbox.registryAllowlist.map((v) => String(v || '').trim()).filter(Boolean)
        : [],
    },
    riskSignals: Array.isArray(policy.riskSignals)
      ? policy.riskSignals.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    policyReasons: Array.isArray(policy.policyReasons)
      ? policy.policyReasons.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    hints: Array.isArray(policy.hints)
      ? policy.hints.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
  }
}

function translateRendererText(t, key, defaultValue, values = {}) {
  if (typeof t === 'function') {
    return t(key, { defaultValue, ...values })
  }
  return interpolateText(defaultValue, values)
}

function getLocalServerTargets(pending, policy) {
  const isLoopback = (host) => host === 'localhost' || host.endsWith('.localhost')
    || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)
  if (policy.executionTarget !== 'host' || !policy.elevationRequired
    || policy.commandClass !== 'network_fetch_non_install' || policy.pathScope !== 'root_only'
    || policy.install.isInstallLike || policy.pathRefs.resolvedExternalPaths.length > 0
    || policy.networkHosts.length === 0 || !policy.networkHosts.every(isLoopback)
    || policy.riskSignals.some((risk) => !['external_network_intent', 'private_network_target'].includes(risk))) return []
  const command = pending?.toolInput?.command || pending?.toolInput?.action?.command || ''
  const targets = []
  for (const token of String(command).match(/https?:\/\/[^\s"'\x60<>(){}|;]+/gi) || []) {
    try {
      const url = new URL(token)
      if (!isLoopback(url.hostname)) return []
      targets.push(url.host)
    } catch { return [] }
  }
  return Array.from(new Set(targets))
}

export function getRunCommandPolicyView(pending, t = null) {
  const toolName = String(pending?.toolName || '').trim().toLowerCase()
  if (toolName !== 'run_command' && toolName !== 'local_shell') return null
  const policy = normalizePolicyShape(pending?.policy)
  if (!policy) return null
  const localServerTargets = getLocalServerTargets(pending, policy)

  const warnings = []
  if (policy.packageRunner?.fromCache) {
    warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.runCommand.warnings.packageCache', 'Runs {{package}} from the package cache; it is not installed in this project.', { package: policy.packageRunner.packageName }))
  } else if (policy.packageRunner) {
    warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.runCommand.warnings.packageDownload', 'May download and run {{package}} from the package registry; it is not installed in this project.', { package: policy.packageRunner.packageName }))
  }
  // The card's yellow line names one specific risk, in the same words as Details. An absolute or
  // `..` path and a command ADDOM has no class for say nothing to check (Details still lists the
  // unknown command); a path that really leaves the project is resolved and warned about below.
  if (Array.isArray(policy.pathRefs.resolvedExternalPaths) && policy.pathRefs.resolvedExternalPaths.length > 0) {
    warnings.push(translateRendererText(t, 'core:toolApprovalOverlay.plainDetails.reason.outsidePath', 'It uses paths outside the project.'))
  }
  if (policy.install.isGlobalOrSystemInstall) warnings.push(translateRendererText(t, 'core:toolApprovalOverlay.plainDetails.reason.systemInstall', 'It installs software for the whole system.'))
  if (policy.networkIntent === 'external' && localServerTargets.length === 0) warnings.push(translateRendererText(t, 'core:toolApprovalOverlay.plainDetails.reason.network', 'It may connect to the internet.'))
  // A host command's scope line already says it needs host access; the line here is for other targets.
  if (policy.elevationRequired && policy.executionTarget !== 'host' && localServerTargets.length === 0) warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.runCommand.warnings.hostFullAccess', 'This command reaches outside the project, so ADDOM asks before it runs.'))
  if (policy.sandbox.available !== false && policy.sandbox.networkEnforcementMode === 'strict' && policy.sandbox.strictEgressSupported !== true) {
    warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.runCommand.warnings.strictEgressUnsupported', "You asked to block network access during installs, but this setup can't enforce it."))
  }


  const actionsVariant = {
    showHostInstallFallback:
      policy.executionTarget === 'install_sandbox'
      && policy.sandbox.available === false
      && policy.sandbox.fallbackHostAvailable
      && policy.install.isInstallLike
      && !policy.install.isGlobalOrSystemInstall,
    showHostFullAccessApproval:
      policy.executionTarget === 'host'
      && policy.elevationRequired === true,
    showHostFullAccessTurnApproval:
      policy.executionTarget === 'host'
      && policy.elevationRequired === true,
    showWslCompatibilityApproval:
      policy.executionTarget === 'install_sandbox'
      && policy.sandbox.available === true
      && policy.sandbox.requiresCompatibilityApproval === true
      && policy.sandbox.compatibilityMode === 'wsl',
    requireExplicitHostFullAccess:
      policy.executionTarget === 'host'
      && policy.elevationRequired === true,
    requireExplicitWslCompatibilityApproval:
      policy.executionTarget === 'install_sandbox'
      && policy.sandbox.available === true
      && policy.sandbox.requiresCompatibilityApproval === true
      && policy.sandbox.compatibilityMode === 'wsl',
    disableDefaultAllow: (
      policy.executionTarget === 'host'
      && policy.elevationRequired === true
    ) || (
      policy.executionTarget === 'install_sandbox'
      && policy.sandbox.available === true
      && policy.sandbox.requiresCompatibilityApproval === true
      && policy.sandbox.compatibilityMode === 'wsl'
    ),
  }

  return {
    policy,
    localServerTargets,
    warnings: Array.from(new Set(warnings)),
    actionsVariant,
  }
}

function normalizeTerminalPolicyShape(policy = {}) {
  if (!policy || typeof policy !== 'object') return null
  if (String(policy.type || '').trim() !== 'terminal_session_policy_v1') return null
  return {
    type: 'terminal_session_policy_v1',
    action: String(policy.action || '').trim().toLowerCase(),
    sessionId: String(policy.sessionId || '').trim(),
    sessionClass: String(policy.sessionClass || '').trim().toLowerCase(),
    sessionScope: String(policy.sessionScope || '').trim().toLowerCase(),
    profileHint: String(policy.profileHint || '').trim().toLowerCase(),
    requestedCwd: String(policy.requestedCwd || '').trim(),
    resolvedCwd: String(policy.resolvedCwd || '').trim(),
    requestedShell: String(policy.requestedShell || '').trim(),
    resolvedShell: String(policy.resolvedShell || '').trim(),
    cols: Number(policy.cols || 0) || 0,
    rows: Number(policy.rows || 0) || 0,
    cwdOutsideWorkspace: policy.cwdOutsideWorkspace === true,
    hostAccessRequired: policy.hostAccessRequired === true,
    envOverridesRequested: policy.envOverridesRequested === true,
    envOverrideKeys: Array.isArray(policy.envOverrideKeys)
      ? policy.envOverrideKeys.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    policyDecision: String(policy.policyDecision || '').trim().toLowerCase(),
    reasons: Array.isArray(policy.reasons)
      ? policy.reasons.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    hints: Array.isArray(policy.hints)
      ? policy.hints.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    riskSignals: Array.isArray(policy.riskSignals)
      ? policy.riskSignals.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
  }
}

export function getTerminalSessionPolicyView(pending) {
  const toolName = String(pending?.toolName || '').trim().toLowerCase()
  if (!toolName.startsWith('terminal_session_')) return null
  const policy = normalizeTerminalPolicyShape(pending?.policy)
  if (!policy) return null

  const warnings = []
  if (policy.cwdOutsideWorkspace || policy.hostAccessRequired) {
    warnings.push('This terminal session targets a path outside the active workspace and needs explicit approval.')
  }
  if (policy.envOverridesRequested) {
    warnings.push('Environment overrides are blocked for terminal sessions.')
  }
  if (policy.policyDecision === 'deny') {
    warnings.push('This terminal session request is blocked by policy.')
  }

  return {
    policy,
    warnings: Array.from(new Set(warnings)),
    actionsVariant: {
      showHostInstallFallback: false,
      showHostFullAccessApproval: false,
      showHostFullAccessTurnApproval: false,
      showWslCompatibilityApproval: false,
      requireExplicitHostFullAccess: false,
      requireExplicitWslCompatibilityApproval: false,
      disableDefaultAllow: false,
    },
  }
}

function normalizeBrowserPolicyShape(policy = {}) {
  if (!policy || typeof policy !== 'object') return null
  if (String(policy.type || '').trim() !== 'browser_action_policy_v1') return null
  return {
    type: 'browser_action_policy_v1',
    action: String(policy.action || '').trim().toLowerCase(),
    targetClass: String(policy.targetClass || 'blocked').trim().toLowerCase(),
    targetOrigin: String(policy.targetOrigin || '').trim(),
    targetHost: String(policy.targetHost || '').trim(),
    resolvedAddresses: Array.isArray(policy.resolvedAddresses)
      ? policy.resolvedAddresses.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    approvalClass: String(policy.approvalClass || '').trim().toLowerCase(),
    policyDecision: String(policy.policyDecision || '').trim().toLowerCase(),
    riskSignals: Array.isArray(policy.riskSignals)
      ? policy.riskSignals.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    hints: Array.isArray(policy.hints)
      ? policy.hints.map((value) => String(value || '').trim()).filter(Boolean)
      : [],
    elevated: policy.elevated === true,
  }
}

export function getBrowserActionPolicyView(pending, t = null) {
  const toolName = String(pending?.toolName || '').trim().toLowerCase()
  if (toolName !== 'browser_action') return null
  const policy = normalizeBrowserPolicyShape(pending?.policy)
  if (!policy) return null

  const warnings = []
  if (policy.targetClass === 'blocked') {
    warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.browser.warnings.blocked', "ADDOM blocks this address: it points somewhere on the network that isn't safe to open."))
  }
  // Uploads and scripts have their own line on the card; a recording says what it captures.
  if (policy.approvalClass === 'browser_recording') {
    warnings.push(translateRendererText(t, 'core:toolApprovalPolicy.browser.warnings.recording', 'Records a video of the browser until the recording stops.'))
  }

  return {
    policy,
    warnings: Array.from(new Set(warnings)),
    actionsVariant: {
      showHostInstallFallback: false,
      showHostFullAccessApproval: false,
      showHostFullAccessTurnApproval: false,
      showWslCompatibilityApproval: false,
      requireExplicitHostFullAccess: false,
      requireExplicitWslCompatibilityApproval: false,
      disableDefaultAllow: false,
    },
  }
}

// Actions approved for this one time only: outside deletes and moves, project wipes, publishing,
// host configuration and data-folder access.
export function isConfirmOnceApproval(pending) {
  const policy = pending?.policy && typeof pending.policy === 'object' ? pending.policy : null
  if (!policy || String(policy.policyDecision || '').trim().toLowerCase() === 'deny') return false
  return policy.confirmEachTime === true || policy.submittedCommand?.confirmEachTime === true
}

const CONFIRM_ONCE_REASONS = Object.freeze([
  ['project_wipe_or_history_rewrite', 'projectWipe'],
  ['outside_workspace_delete', 'outsideDelete'],
  ['unresolved_delete_target', 'unresolvedDelete'],
  ['outward_publish', 'publish'],
  ['host_configuration_mutation', 'hostConfiguration'],
  ['process_termination', 'processStop'],
  ['addom_data_access', 'dataFolder'],
])

// Which warning an ask-every-time card shows, taken from the policy's own decision reasons.
export function confirmOnceWarningKind(pending) {
  const policy = pending?.policy && typeof pending.policy === 'object' ? pending.policy : {}
  if (policy.type === 'delegation_policy_v1') return 'delegation'
  if (policy.type === 'repeated_call_v1') return 'repeatedCall'
  if (policy.type === 'instruction_update_v1') return 'instructionFile'
  const reasons = new Set([policy.policyReasons, policy.reasons, policy.submittedCommand?.policyReasons, policy.submittedCommand?.reasons]
    .flatMap((list) => (Array.isArray(list) ? list : []))
    .map((value) => String(value || '').trim()))
  const match = CONFIRM_ONCE_REASONS.find(([reason]) => reasons.has(reason))
  return match ? match[1] : 'generic'
}

function isPlaywrightConfirmation(pending) {
  return pending?.policy?.playwrightCommandConfirmation === true
    || pending?.policy?.submittedCommand?.playwrightCommandConfirmation === true
}

/**
 * What an ask-every-time card's decision row says: 'warning' when it names why ADDOM asks (yellow),
 * 'note' when it only says the answer covers this one action (a Playwright command with no other
 * reason, or a delegation request), '' when the card is not ask-every-time. A specific reason always
 * wins over the Playwright note, so a destructive step chained before a Playwright run still warns.
 */
export function confirmOnceRowKind(pending) {
  if (!isConfirmOnceApproval(pending)) return ''
  const kind = confirmOnceWarningKind(pending)
  // Routine for these files, not a hazard: the row informs and does not warn.
  if (kind === 'delegation' || kind === 'instructionFile') return 'note'
  if (kind === 'generic' && isPlaywrightConfirmation(pending)) return 'note'
  return 'warning'
}
