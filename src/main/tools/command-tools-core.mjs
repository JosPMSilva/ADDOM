export { buildShellCandidates } from './command-shell-candidates.mjs'
import fs from 'fs'
import path from 'path'
import { classifyPathAccess, safePath } from './path-guards.mjs'
import { detectPackageRunnerDownload } from './command-tools-package-runner.mjs'
import { isLikelyLongRunningCommand, resolveAutoCommandShell } from './command-tools-command-classifier.mjs'
import {
  detectPackageManager,
  extractCommandInstallIntent,
  extractCommandNetworkIntent,
  isPrivateNetworkHost,
  isLoopbackNetworkHost,
} from './command-tools-intent-analysis.mjs'
import { extractCommandPathRefs, isPathWithinRootPath, resolvePathRefForPolicy } from './command-tools-path-refs.mjs'
import { PRINTED_VARIABLE } from './command-tools-path-variables.mjs'
import { hasDeleteInvocation, hasInWordCode, hasUnquotedGroup, shellGrammar, splitOutsideQuotes } from './command-tools-statements.mjs'
import { PIPE_FILTER_PATTERN, SORT_OUTPUT_FILE, onlyPredicateBlocks } from './command-tools-pipe-filters.mjs'
import { classifyAdditionalReadonlyCheck } from './command-tools-readonly-checks.mjs'
import { detectPrivilegedHostOperation } from './command-tools-privileged-operations.mjs'
import { changesGitConfiguration } from './command-tools-git-config.mjs'
import { classifyGitSafeCommand } from './command-tools-git-safety.mjs'
import { detectCommandConsentClasses, commandConsentDecision } from './command-tools-consent-classes.mjs'
import { localModelCommandFacts, LOCAL_MODEL_COMMAND_REFUSAL } from './local-model-command-policy.mjs'
import { analyzeCommandDataAccess, VAULT_SHELL_REFUSAL_HINT } from './command-tools-data-access.mjs'
import { resolveShellMutationTrackingPaths } from './shell-mutation-tracking-paths.mjs'
import { analyzeShellWrites } from './command-tools-shell-writes.mjs'
import { detectRefusedHostOperation, REFUSED_OPERATION_MESSAGES } from './command-tools-refused-operations.mjs'
import { analyzeDeleteTargets, detectUnreadableCode } from './command-tools-delete-targets.mjs'
import { appendOutput, formatSuccessOutput, formatFailureOutput, buildBackgroundFailureHints } from './command-tools-output.mjs'
import {
  BACKGROUND_STARTUP_GRACE_MS,
  buildPermissionFailureHints,
  buildShellDialectHints,
  classifyShellDialectMistake,
  createCommandEnv,
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_BACKGROUND_STARTUP_OUTPUT_CHARS,
  MAX_COMMAND_CHAIN_OPERATORS,
  normalizeTimeoutMs,
  normalizeCommandPolicyText,
  normalizeShellPreference,
  shouldTryNextShellCandidate,
  validateCommandPolicy,
  appendBrowserLaunchAdvisory,
  isWindowsRelativeBrowserLaunchCommand,
} from './command-tools-policy.mjs'
import { createAbortError } from '../utils/abort-error.mjs'

export { isLikelyLongRunningCommand, appendOutput, formatSuccessOutput, formatFailureOutput, buildBackgroundFailureHints }
export { createAbortError }
export { createCommandOutputDecoders } from './command-output-decoder.mjs'
export {
  BACKGROUND_STARTUP_GRACE_MS,
  buildPermissionFailureHints,
  buildShellDialectHints,
  classifyShellDialectMistake,
  createCommandEnv,
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_BACKGROUND_STARTUP_OUTPUT_CHARS,
  MAX_COMMAND_CHAIN_OPERATORS,
  normalizeTimeoutMs,
  normalizeShellPreference,
  shouldTryNextShellCandidate,
  validateCommandPolicy,
  appendBrowserLaunchAdvisory,
  isWindowsRelativeBrowserLaunchCommand,
}
export {
  extractCommandPathRefs,
  detectPackageManager,
  extractCommandInstallIntent,
  extractCommandNetworkIntent,
  isPrivateNetworkHost,
}

export function truncateInline(value, max = 300) {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length > max ? `${s.slice(0, max)}...` : s
}

export function normalizeCommandCwd(projectRoot, cwd, options = {}) {
  const rel = String(cwd ?? '.').trim()
  if (rel.includes('\0')) throw new Error('Working directory contains unsupported null bytes.')
  if (!rel || rel === '.') return projectRoot
  const abs = safePath(projectRoot, rel, {
    allowOutsideProjectRoot: options?.allowOutsideProjectRoot === true,
  })
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error(`Working directory not found: ${rel}`)
  return abs
}

const SAFE_COMMAND_PATTERNS = Object.freeze({
  project_build_test: [
    /^(npm|pnpm|yarn|bun)\s+(run\s+)?(test|build|lint|typecheck)\b/,
    /^(pytest|python\s+-m\s+pytest|py\s+-m\s+pytest)\b/,
    /^cargo\s+(test|check|build|clippy)\b/,
    /^go\s+test\b/,
    /^node\s+--test\b(?![^\n\r]*\s--watch\b)/,
    /^(dotnet|msbuild)\s+(test|build)\b/,
  ],
  project_readonly_shell: [
    /^(node|npm|pnpm|yarn|bun|python|python3|py|pip|pip3|git)\s+(-v|--version)\s*$/,
    /^(dir|ls|pwd|get-location|gci|get-childitem|get-content|gc|cat|type|more|select-string|sls|findstr|where|which)\b/,
  ],
  project_mutation: [
    /^(mkdir|md|new-item|copy|cp|move|mv|rename|ren|touch)\b/,
    /\b(prettier|eslint)\b[^\n\r]*\s(--write|--fix)\b/,
  ],
})
const SAFE_COMMAND_CLASS_REASONS = Object.freeze({
  project_build_test: 'build_test_lint_pattern', project_readonly_shell: 'read_only_shell_pattern', project_mutation: 'project_mutation_pattern',
})

// An output redirection to a file (> out.txt, 2>> err.log); >&2, > $null, > nul and > /dev/null write no file.
const FILE_OUTPUT_REDIRECT = /(?:^|[^<>&])\d?>>?(?!&)\s*(?!(?:\$null|nul|\/dev\/null)(?:\s|$))[^\s&|;]/i

// The one gate every command in a pipeline passes, the first and each filter after it. Code in a word ($( ),
// `...`, a PowerShell group) or a script block that does more than compare runs anything: not a known command.
// A read-only segment whose output goes to a file writes that file, whichever rule found it read-only.
function safeCommandClass(segment = '', options = {}, { filter = false } = {}) {
  if (!filter && shellGrammar(options.shell) === 'powershell') {
    if (PRINTED_VARIABLE.test(segment)) return 'project_readonly_shell'
    // Reading into a variable, or taking some lines of what was read, is as safe as the reading itself.
    const read = segment.match(/^\$[A-Za-z_]\w*\s*=\s*([a-z][^=].*)$/is)?.[1] || segment.match(/^\(([^()]+)\)\[[\d,.-]+\]$/)?.[1]
    if (read) return safeCommandClass(read.trim(), options) === 'project_readonly_shell' ? 'project_readonly_shell' : ''
  }
  if (segment.includes('$(')) return ''
  if (hasInWordCode(segment, shellGrammar(options.shell)) || hasUnquotedGroup(segment, shellGrammar(options.shell))) return ''
  // After a pipe, where is Where-Object rather than where.exe, and a filter's script block runs code.
  if (filter && !onlyPredicateBlocks(segment)) return ''
  const lower = segment.toLowerCase()
  let commandClass
  if (filter && PIPE_FILTER_PATTERN.test(lower)) {
    commandClass = SORT_OUTPUT_FILE.test(segment) ? 'project_mutation' : 'project_readonly_shell'
  } else {
    commandClass = classifyAdditionalReadonlyCheck(segment, options)
      ?? classifyGitSafeCommand(segment, options)
      ?? (Object.keys(SAFE_COMMAND_PATTERNS).find((name) => SAFE_COMMAND_PATTERNS[name].some((pattern) => pattern.test(lower))) || '')
  }
  return commandClass === 'project_readonly_shell' && FILE_OUTPUT_REDIRECT.test(segment) ? 'project_mutation' : commandClass
}

// A chain is only as safe as each command in it: one command outside the known classes makes the whole chain
// unknown, so a safe first command never carries an unknown one past review.
function classifyCommandChain(raw = '', options = {}) {
  const found = new Set()
  const grammar = shellGrammar(options.shell)
  for (const command of splitOutsideQuotes(raw, grammar, ['&&', '||', ';', '&', '\r\n', '\n']).map((part) => part.trim()).filter(Boolean)) {
    const [head, ...filters] = splitOutsideQuotes(command, grammar, ['|']).map((part) => part.trim())
    const classes = [safeCommandClass(head, options), ...filters.map((filter) => safeCommandClass(filter, options, { filter: true }))]
    if (classes.some((commandClass) => !commandClass)) return ''
    for (const commandClass of classes) found.add(commandClass)
  }
  return ['project_build_test', 'project_mutation', 'project_readonly_shell'].find((commandClass) => found.has(commandClass)) || ''
}

export function classifyCommandIntent(commandText, { shell = 'auto', background = false, resolvedCwd = '' } = {}) {
  const raw = String(commandText ?? '').trim()
  const lower = raw.toLowerCase()
  const reasons = []
  const longRunning = !!background || isLikelyLongRunningCommand(raw)
  const packageManager = detectPackageManager(lower)

  if (!raw) {
    return {
      commandClass: 'unknown_or_high_risk',
      packageManager,
      longRunning: false,
      confidence: 'low',
      reasons: ['empty_command'],
    }
  }

  const install = extractCommandInstallIntent(raw)
  if (install.isInstallLike) {
    reasons.push('install_command_detected')
    return {
      commandClass: install.isGlobalOrSystemInstall
        ? 'dependency_install_global_or_system'
        : 'dependency_install_project',
      packageManager,
      longRunning,
      confidence: 'high',
      reasons,
    }
  }

  if (extractCommandNetworkIntent(raw, { shell }).networkIntent !== 'none') {
    reasons.push('network_fetch_detected')
    return {
      commandClass: 'network_fetch_non_install',
      packageManager,
      longRunning,
      confidence: 'high',
      reasons,
    }
  }

  if (longRunning) {
    reasons.push('long_running_command')
    return {
      commandClass: 'process_control',
      packageManager,
      longRunning: true,
      confidence: 'medium',
      reasons,
    }
  }

  const chainClass = classifyCommandChain(raw, { shell, resolvedCwd })
  if (chainClass) {
    reasons.push(SAFE_COMMAND_CLASS_REASONS[chainClass])
    return {
      commandClass: chainClass,
      packageManager,
      longRunning,
      confidence: chainClass === 'project_build_test' ? 'high' : 'medium',
      reasons,
    }
  }

  return {
    commandClass: 'unknown_or_high_risk',
    packageManager,
    longRunning,
    confidence: 'low',
    reasons: reasons.length > 0 ? reasons : ['no_classifier_match'],
  }
}

export function buildRunCommandPolicySummary(projectRoot, {
  command,
  cwd = '.',
  shell = 'auto',
  background = false,
  env = null,
} = {}) {
  const commandText = String(command || '').trim()
  const requestedCwd = String(cwd ?? '.').trim() || '.'
  const shellPreference = normalizeShellPreference(shell)
  // Read the command as the interpreter that will run it (auto sends cmd-only built-ins to cmd).
  const commandShell = shellPreference === 'auto' && resolveAutoCommandShell(commandText, { background }) === 'cmd' ? 'cmd' : shellPreference
  const deleteIntent = hasDeleteInvocation(commandText, { shell: commandShell })
  const pathRefs = extractCommandPathRefs(commandText, { shell: commandShell, skipComparedText: true })
  let network = extractCommandNetworkIntent(commandText, { shell: shellPreference })
  const install = extractCommandInstallIntent(commandText, { shell: shellPreference })
  const envOverrideKeys = env && typeof env === 'object' && !Array.isArray(env)
    ? Object.keys(env).map((key) => String(key || '').trim()).filter(Boolean)
    : []
  const privilegedHostOperation = detectPrivilegedHostOperation(commandText, { shell: commandShell })
  const gitConfigurationChange = changesGitConfiguration(commandText, { shell: commandShell })
  const privateNetworkHosts = Array.isArray(network.hostHints)
    ? network.hostHints.filter((host) => isPrivateNetworkHost(host))
    : []
  const riskSignals = []
  const hints = []
  let resolvedCwd = ''
  let requestedCwdAbsolute = ''
  let cwdOutsideWorkspace = false
  const resolvedRootPathRefs = []
  const resolvedExternalPathRefs = []
  const unresolvedPathRefHints = []

  try {
    if (projectRoot) {
      const cwdAccess = classifyPathAccess(projectRoot, requestedCwd)
      requestedCwdAbsolute = String(cwdAccess?.absolutePath || '').trim()
      cwdOutsideWorkspace = !!(
        cwdAccess?.escapesProjectRoot
        || cwdAccess?.escapesProjectRootViaSymlink
      )
      resolvedCwd = normalizeCommandCwd(projectRoot, requestedCwd, {
        allowOutsideProjectRoot: cwdOutsideWorkspace,
      })
    }
  } catch (error) {
    hints.push(String(error?.message || 'Unable to resolve working directory.'))
    riskSignals.push('cwd_resolution_failed')
  }

  const commandClass = classifyCommandIntent(commandText, { shell: commandShell, background, resolvedCwd })
  const consentClasses = detectCommandConsentClasses(commandText, { shell: commandShell, projectRoot, resolvedCwd })
  const dataFolderAccess = analyzeCommandDataAccess(commandText, { shell: commandShell, projectRoot, resolvedCwd })
  const shellTracking = resolveShellMutationTrackingPaths(commandText, { shell: commandShell, projectRoot, resolvedCwd })
  if (shellTracking.untrackable && !shellTracking.externalTarget && ['project_mutation', 'project_readonly_shell'].includes(commandClass.commandClass)) {
    commandClass.commandClass = 'unknown_or_high_risk'
    commandClass.reasons.push('shell_preimage_unavailable')
  }

  const deleteScope = analyzeDeleteTargets(commandText, {
    shell: commandShell,
    projectRoot: String(projectRoot || ''),
    cwd: resolvedCwd || requestedCwdAbsolute,
  })
  const unclearCode = detectUnreadableCode(commandText, { shell: commandShell })
  const shellWrites = analyzeShellWrites(commandText, { shell: commandShell, projectRoot, resolvedCwd })
  const refusedHostOperation = detectRefusedHostOperation(normalizeCommandPolicyText(commandText), { shell: commandShell, cwd: resolvedCwd })
  if (shellWrites.unresolved) unclearCode.push('shell_write_target_uncertain')
  if (deleteScope.unparsed && !unclearCode.includes('shell_parse_uncertain')) unclearCode.push('shell_parse_uncertain')

  const packageRunner = network.networkIntent === 'none'
    ? detectPackageRunnerDownload(commandText, { projectRoot, resolvedCwd, shell: commandShell })
    : null
  if (packageRunner?.fromCache) {
    // No registry access, but still code from outside the project: never a remembered grant.
    riskSignals.push('package_runner_cached')
    hints.push(`${packageRunner.runner} runs ${packageRunner.packageName} from the package cache; it is not installed in this project.`)
  } else if (packageRunner) {
    commandClass.commandClass = 'network_fetch_non_install'
    commandClass.reasons.push('package_runner_download')
    network = { ...network, networkIntent: 'registry_only', reasons: [...network.reasons, 'package_runner_download'] }
    riskSignals.push('package_runner_download')
    hints.push(`${packageRunner.runner} may download and run ${packageRunner.packageName} from the package registry; it is not installed in this project.`)
  }

  if (projectRoot && Array.isArray(pathRefs.rawRefs) && pathRefs.rawRefs.length > 0) {
    for (const ref of pathRefs.rawRefs) {
      const token = String(ref || '').trim()
      if (!token) continue
      const resolved = pathRefs.unresolvedRefs?.includes(token) ? '' : resolvePathRefForPolicy(token, {
        projectRoot: String(projectRoot || ''),
        resolvedCwd,
      })
      if (!resolved) {
        unresolvedPathRefHints.push(token)
        continue
      }
      if (isPathWithinRootPath(resolved, projectRoot)) {
        resolvedRootPathRefs.push(resolved)
      } else {
        resolvedExternalPathRefs.push(resolved)
      }
    }
  }

  // A bare name says nothing about where it leads, so a link in the project is followed.
  if (projectRoot && !cwdOutsideWorkspace) {
    for (const name of pathRefs.bareNames || []) {
      if (!isLink(path.resolve(String(resolvedCwd || projectRoot), name))) continue
      const resolved = resolvePathRefForPolicy(name, { projectRoot: String(projectRoot), resolvedCwd })
      if (resolved && !isPathWithinRootPath(resolved, projectRoot)) resolvedExternalPathRefs.push(resolved)
    }
  }

  if (pathRefs.hasAbsolutePathRef) riskSignals.push('absolute_path_ref')
  if (pathRefs.hasTraversalRef) riskSignals.push('path_traversal_ref')
  if (Array.isArray(pathRefs.externalPathHints) && pathRefs.externalPathHints.length > 0) riskSignals.push('external_path_hint')
  if (envOverrideKeys.length > 0) riskSignals.push('env_override_requested')
  if (cwdOutsideWorkspace) riskSignals.push('cwd_outside_workspace')
  if (network.networkIntent === 'external') riskSignals.push('external_network_intent')
  if (network.networkIntent === 'unknown') riskSignals.push('unknown_network_intent')
  if (privateNetworkHosts.length > 0) riskSignals.push('private_network_target')
  if (install.isGlobalOrSystemInstall) riskSignals.push('global_or_system_install')
  if (privilegedHostOperation.detected) riskSignals.push('privileged_host_operation')
  if (refusedHostOperation.detected) riskSignals.push('prohibited_host_operation')
  if (gitConfigurationChange || shellWrites.gitMetadataWrite) riskSignals.push('git_metadata_mutation')
  if (commandClass.commandClass === 'unknown_or_high_risk') riskSignals.push('unknown_command_class')

  if (envOverrideKeys.length > 0) {
    hints.push('Environment overrides are blocked by shared shell policy.')
  }
  if (cwdOutsideWorkspace) {
    hints.push('Working directory is outside the project root; explicit host_full_access approval is required.')
  }
  if (install.isInstallLike && !install.isGlobalOrSystemInstall) {
    hints.push('Dependency install detected; preferred execution target is an install sandbox (Phase 2) rather than host shell.')
  }
  if (install.isGlobalOrSystemInstall) {
    hints.push('Global/system install detected; require explicit elevated host approval.')
  }
  if (privateNetworkHosts.length > 0) {
    hints.push(`Private/loopback network target detected: ${privateNetworkHosts.join(', ')}.`)
  }
  if (privilegedHostOperation.detected) {
    hints.push(`Privileged host operation pattern detected: ${privilegedHostOperation.reasons.join(', ')}.`)
  }

  let profileHint = 'workspace_safe'
  if (install.isInstallLike && !install.isGlobalOrSystemInstall) profileHint = 'install_sandbox'
  if (
    install.isGlobalOrSystemInstall
    || cwdOutsideWorkspace
    || resolvedExternalPathRefs.length > 0
    || unresolvedPathRefHints.length > 0
    || (pathRefs.hasTraversalRef && !resolvedCwd)
    || network.networkIntent === 'external'
  ) {
    profileHint = 'host_full_access'
  }
  if (commandClass.commandClass === 'unknown_or_high_risk' && profileHint === 'workspace_safe') {
    profileHint = 'unknown'
  }

  const pathScope = (
    cwdOutsideWorkspace
    ||
    resolvedExternalPathRefs.length > 0
    || unresolvedPathRefHints.length > 0
    || (pathRefs.hasTraversalRef && resolvedRootPathRefs.length === 0)
    || (Array.isArray(pathRefs.externalPathHints) && pathRefs.externalPathHints.length > 0)
  ) ? 'external_requested' : (resolvedCwd ? 'root_only' : 'unknown')

  return {
    type: 'run_command_policy_v1',
    ...localModelCommandFacts(commandText, { shell: commandShell }),
    profileHint,
    commandClass: commandClass.commandClass,
    shellOverwriteDetected: shellTracking.overwrites,
    shellPreference,
    requestedCwd,
    requestedCwdAbsolute,
    cwdOutsideWorkspace,
    resolvedCwd,
    pathScope,
    envOverridesRequested: envOverrideKeys.length > 0,
    envOverrideKeys,
    pathRefs: {
      hasAbsolutePathRef: !!pathRefs.hasAbsolutePathRef,
      hasTraversalRef: !!pathRefs.hasTraversalRef,
      externalPathHints: Array.isArray(pathRefs.externalPathHints) ? pathRefs.externalPathHints : [],
      resolvedRootPaths: Array.from(new Set(resolvedRootPathRefs)).slice(0, 10),
      resolvedExternalPaths: Array.from(new Set(resolvedExternalPathRefs)).slice(0, 10),
      unresolvedPathHints: Array.from(new Set(unresolvedPathRefHints)).slice(0, 10),
    },
    networkIntent: network.networkIntent,
    networkHosts: Array.isArray(network.hostHints) ? network.hostHints : [],
    packageRunner,
    privateNetworkHosts,
    privilegedHostOperation,
    consentClasses,
    dataFolderAccess,
    refusedHostOperation,
    gitConfigurationChange,
    gitMetadataWrite: shellWrites.gitMetadataWrite,
    deleteIntent,
    deleteScope: {
      protectedTargets: deleteScope.protectedTargets,
      outsideTargets: deleteScope.outsideTargets,
      tempTargets: deleteScope.tempTargets,
      unresolvedTargets: deleteScope.unresolvedTargets,
      namedProtected: deleteScope.namedProtected,
    },
    unclearCode,
    install: {
      isInstallLike: !!install.isInstallLike,
      isGlobalOrSystemInstall: !!install.isGlobalOrSystemInstall,
      ecosystem: String(install.ecosystem || ''),
      packagesHint: Array.isArray(install.packagesHint) ? install.packagesHint : [],
    },
    longRunning: !!commandClass.longRunning,
    riskSignals: Array.from(new Set(riskSignals)),
    hints: Array.from(new Set(hints)),
  }
}

export function evaluateRunCommandPolicyDecision(policySummary, settings = {}) {
  const policy = policySummary && typeof policySummary === 'object' ? policySummary : {}
  if (settings?.agentDelegationEnabled === false && policy.localModelExecution === true) {
    return { decision: 'deny', reasons: ['agent_delegation_disabled'], hints: [LOCAL_MODEL_COMMAND_REFUSAL],
      executionTarget: 'host', elevationRequired: false, denied: true, hardRefusal: true }
  }
  const commandClass = String(policy.commandClass || 'unknown_or_high_risk').trim() || 'unknown_or_high_risk'
  const normalizedSettings = settings && typeof settings === 'object' ? settings : {}
  const installSandboxEnabled = normalizedSettings.installSandboxEnabled === true
  const allowGlobalSystemInstalls = normalizedSettings.allowGlobalSystemInstalls === true
  const allowPrivilegedHostOps = normalizedSettings.allowPrivilegedHostOps === true
  const allowPrivateNetworkTargets = normalizedSettings.allowPrivateNetworkTargets === true
  const hostFullAccessApproved = normalizedSettings.allowHostFullAccessForThisCommand === true
    || normalizedSettings.hostFullAccessApproved === true
  const pathRefs = policy.pathRefs && typeof policy.pathRefs === 'object' ? policy.pathRefs : {}
  const resolvedExternalPaths = Array.isArray(pathRefs.resolvedExternalPaths)
    ? pathRefs.resolvedExternalPaths.map((v) => String(v || '').trim()).filter(Boolean)
    : []
  const unresolvedPathHints = Array.isArray(pathRefs.unresolvedPathHints)
    ? pathRefs.unresolvedPathHints.map((v) => String(v || '').trim()).filter(Boolean)
    : []
  const externalPathHints = Array.isArray(pathRefs.externalPathHints)
    ? pathRefs.externalPathHints.map((v) => String(v || '').trim()).filter(Boolean)
    : []
  const hasTraversalRef = pathRefs.hasTraversalRef === true
  const hasExternalPathRisk = (
    resolvedExternalPaths.length > 0
    || unresolvedPathHints.length > 0
    || externalPathHints.length > 0
    || (hasTraversalRef && String(policy.pathScope || '') === 'external_requested')
  )
  const privateNetworkHosts = Array.isArray(policy.privateNetworkHosts)
    ? policy.privateNetworkHosts.map((v) => String(v || '').trim()).filter(Boolean)
    : []
  const hasPrivateNetworkTargets = privateNetworkHosts.length > 0
  const privilegedHostOperation = policy.privilegedHostOperation && typeof policy.privilegedHostOperation === 'object'
    ? policy.privilegedHostOperation
    : { detected: false, reasons: [] }
  const privilegedReasons = Array.isArray(privilegedHostOperation.reasons)
    ? privilegedHostOperation.reasons.map((v) => String(v || '').trim()).filter(Boolean)
    : []
  const privilegedHostOpDetected = privilegedHostOperation.detected === true || privilegedReasons.length > 0
  const consentClasses = toStringList(policy.consentClasses)
  const privilegedHardRefusal = privilegedHostOpDetected && (privilegedReasons.length === 0
    || privilegedReasons.some(reason => !['service_control', 'registry_mutation'].includes(reason)))
  const envOverridesRequested = policy.envOverridesRequested === true
    || (Array.isArray(policy.envOverrideKeys) && policy.envOverrideKeys.length > 0)
  const cwdOutsideWorkspace = policy.cwdOutsideWorkspace === true
  const outsideWorkspaceMutationAttempt = hasExternalPathRisk && (
    commandClass === 'project_mutation'
    || commandClass === 'dependency_install_global_or_system'
  )

  const reasons = []
  const hints = []
  let decision = 'allow'

  if (policy.dataFolderAccess?.vaultAccess === true) {
    return { decision: 'deny', reasons: ['saved_keys_vault_protected'], hints: [VAULT_SHELL_REFUSAL_HINT],
      executionTarget: 'host', elevationRequired: false, denied: true, hardRefusal: true }
  }

  const refusedReasons = toStringList(policy.refusedHostOperation?.reasons)
  if (refusedReasons.length > 0) {
    return {
      decision: 'deny', reasons: ['prohibited_host_operation', ...refusedReasons],
      hints: [...refusedReasons.map(reason => REFUSED_OPERATION_MESSAGES[reason]).filter(Boolean),
        'This operation is refused in every permission mode, including Full access.'],
      executionTarget: 'host', elevationRequired: false, denied: true, hardRefusal: true,
    }
  }

  // Drives, profiles, system folders and ADDOM's data are refused in every mode; Full access does not lift it.
  const protectedTargets = Array.isArray(policy.deleteScope?.protectedTargets) ? policy.deleteScope.protectedTargets : []
  if (protectedTargets.length > 0) {
    return {
      decision: 'deny',
      reasons: ['protected_place_delete'],
      hints: [
        ...protectedTargets.map((target) => `Deleting or moving ${target.path} is refused in every permission mode: it is or holds a protected place (${target.label}).`),
        'If this is really needed, do it yourself outside ADDOM.',
      ],
      executionTarget: 'host',
      elevationRequired: false,
      denied: true,
      hardRefusal: true,
    }
  }

  if (envOverridesRequested) {
    return {
      decision: 'deny',
      reasons: ['env_override_not_allowed'],
      hints: ['Environment overrides are blocked by shared shell policy.'],
      executionTarget: 'host',
      elevationRequired: true,
      denied: true,
    }
  }
  if (commandClass === 'dependency_install_global_or_system' && !allowGlobalSystemInstalls) {
    return {
      decision: 'deny',
      reasons: ['global_or_system_install_hard_denied'],
      hints: ['Global/system installs are blocked by policy unless explicitly allowed in advanced command-safety settings.'],
      executionTarget: 'host',
      elevationRequired: false,
      denied: true,
    }
  }
  if (privilegedHardRefusal && !allowPrivilegedHostOps) {
    return {
      decision: 'deny',
      reasons: ['privileged_host_operation_hard_denied', ...privilegedReasons],
      hints: ['Privileged host operations are blocked by policy unless explicitly allowed in advanced command-safety settings.'],
      executionTarget: 'host',
      elevationRequired: false,
      denied: true,
    }
  }
  if (privateNetworkHosts.some((host) => !isLoopbackNetworkHost(host)) && !allowPrivateNetworkTargets) {
    return {
      decision: 'deny',
      reasons: ['private_network_target_hard_denied'],
      hints: [`Private/loopback network targets are blocked by policy unless explicitly allowed in advanced command-safety settings: ${privateNetworkHosts.join(', ')}.`],
      executionTarget: 'host',
      elevationRequired: false,
      denied: true,
    }
  }

  // Deleting or moving away an outside place asks each time, Full access included, and is never remembered.
  // Full access goes by the resolved targets, so the system temp folder runs without asking there.
  const deleteScope = policy.deleteScope && typeof policy.deleteScope === 'object' ? policy.deleteScope : {}
  const outsideDeleteTargets = toStringList(deleteScope.outsideTargets)
  const unresolvedDeleteTargets = toStringList(deleteScope.unresolvedTargets)
  const namedProtected = toStringList(deleteScope.namedProtected)
  const tempDeleteTargets = hostFullAccessApproved ? [] : toStringList(deleteScope.tempTargets)
  const confirmEachTime = outsideDeleteTargets.length > 0 || unresolvedDeleteTargets.length > 0 || tempDeleteTargets.length > 0
    || namedProtected.length > 0 || (
    policy.deleteIntent === true && (hasExternalPathRisk || cwdOutsideWorkspace) && !hostFullAccessApproved
  )

  if (hostFullAccessApproved) {
    reasons.push('host_full_access_override')
    hints.push('One-shot host_full_access approval override applied for this command.')
  }

  if (commandClass === 'dependency_install_project') {
    if (hostFullAccessApproved) {
      decision = 'allow'
      reasons.push('project_dependency_install_host_full_access')
      hints.push('Project dependency install will run on the host shell because one-shot host_full_access approval bypasses install sandbox routing.')
    } else if (installSandboxEnabled) {
      decision = 'route_to_sandbox'
      reasons.push('project_dependency_install')
      hints.push('Project dependency install should run in install sandbox when enabled.')
    } else {
      decision = 'allow_with_warning'
      reasons.push('install_sandbox_disabled')
      hints.push('Install sandbox is disabled; project dependency install will run on the host shell only after explicit approval.')
    }
  } else if (commandClass === 'dependency_install_global_or_system') {
    if (hostFullAccessApproved) {
      decision = 'allow'
      reasons.push('global_or_system_install_host_full_access')
      hints.push('Global/system install allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('global_or_system_install_elevation_required')
      hints.push('Global/system installs require explicit host_full_access approval.')
    }
  } else if (commandClass === 'network_fetch_non_install') {
    if (hostFullAccessApproved) {
      decision = 'allow'
      reasons.push('external_network_fetch_host_full_access')
      hints.push('External network access allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('external_network_fetch')
      hints.push('External network fetch detected. Explicit host_full_access approval is required.')
    }
  } else if (commandClass === 'unknown_or_high_risk') {
    const otherwiseConfined = String(policy.networkIntent || '') !== 'external'
      && !hasPrivateNetworkTargets
      && (!privilegedHostOpDetected || consentClasses.includes('host_configuration_mutation'))
    // Outside paths alone ask: the external-path and outside-delete checks below raise the prompt.
    if (otherwiseConfined) {
      decision = 'allow_with_warning'
      reasons.push('unknown_command_class')
      hints.push('Classifier confidence is low. Review command intent before allowing.')
    } else if (hostFullAccessApproved) {
      decision = 'allow_with_warning'
      reasons.push('unknown_command_class_host_full_access')
      hints.push('Unknown/high-risk command allowed because host_full_access approval was granted.')
    } else {
      decision = 'deny'
      reasons.push('unknown_command_class_unconfined')
      hints.push('Unknown/high-risk command is not confined to workspace-safe scope and is blocked by policy.')
    }
  }

  if (decision !== 'deny' && cwdOutsideWorkspace) {
    if (hostFullAccessApproved) {
      reasons.push('outside_workspace_cwd_host_full_access')
      hints.push('Outside-workspace working directory allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('outside_workspace_cwd')
      hints.push('Working directory is outside the project root. Explicit host_full_access approval is required.')
    }
  }
  if (decision !== 'route_to_sandbox' && decision !== 'deny' && hasExternalPathRisk) {
    if (outsideWorkspaceMutationAttempt) {
      if (hostFullAccessApproved) {
        reasons.push('outside_workspace_mutation_host_full_access')
        hints.push('Outside-workspace mutation allowed because one-shot host_full_access approval was granted.')
      } else {
        decision = 'require_elevation'
        reasons.push('outside_workspace_mutation')
        hints.push('Outside-workspace mutation detected. Explicit host_full_access approval is required.')
      }
    } else if (hostFullAccessApproved) {
      reasons.push('external_path_host_full_access')
      hints.push('External path access allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('external_path_access')
      const named = [...new Set([...resolvedExternalPaths, ...unresolvedPathHints, ...externalPathHints])].slice(0, 3)
      hints.push(`Command references path(s) outside the project root${named.length ? `: ${named.join(', ')}` : ''}; explicit host_full_access approval is required.`)
    }
  }
  if (decision !== 'deny' && hasPrivateNetworkTargets) {
    if (hostFullAccessApproved) {
      reasons.push('private_network_target_host_full_access')
      hints.push('Private/loopback network target allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('private_network_target')
      hints.push(`Private/loopback network target detected. Explicit host_full_access approval is required: ${privateNetworkHosts.join(', ')}.`)
    }
  }
  if (decision !== 'deny' && privilegedHostOpDetected) {
    if (hostFullAccessApproved) {
      reasons.push('privileged_host_operation_host_full_access')
      hints.push('Privileged host operation allowed because one-shot host_full_access approval was granted.')
    } else {
      decision = 'require_elevation'
      reasons.push('privileged_host_operation')
      hints.push('Privileged host operation detected. Explicit host_full_access approval is required.')
    }
  }
  if (decision !== 'deny' && (policy.gitConfigurationChange === true || policy.gitMetadataWrite === true) && !hostFullAccessApproved) {
    decision = 'require_elevation'
    reasons.push('git_metadata_mutation')
    hints.push('Git metadata changes can install executable helpers and hooks. Review this change before approval.')
  }
  if (decision !== 'deny' && policy.packageRunner?.fromCache && !hostFullAccessApproved) {
    decision = 'require_elevation'
    reasons.push('package_runner_cached')
    hints.push('A package cached outside this project still requires approval before running.')
  }
  if (decision !== 'deny' && confirmEachTime) {
    if (!hostFullAccessApproved) decision = 'require_elevation'
    // Only a target known to be outside (or in the temp folder) is called outside; one ADDOM can
    // only locate when the command runs, or a protected name, gets its own reason. A delete beside an
    // outside path or folder has neither: its outside-path reason and the hint below say why it asks.
    if (outsideDeleteTargets.length > 0 || tempDeleteTargets.length > 0) reasons.push('outside_workspace_delete')
    else if (unresolvedDeleteTargets.length > 0 || namedProtected.length > 0) reasons.push('unresolved_delete_target')
    else hints.push('Deletes or moves files in a command that also uses a path or folder outside the project.')
    if (outsideDeleteTargets.length > 0) hints.push(`Deletes or moves outside the project: ${outsideDeleteTargets.join(', ')}.`)
    if (unresolvedDeleteTargets.length > 0) {
      hints.push(`Deletes or moves a target known only when the command runs: ${unresolvedDeleteTargets.join(', ')}.`)
    }
    if (tempDeleteTargets.length > 0) {
      hints.push(`Deletes or moves in the system temp folder: ${tempDeleteTargets.join(', ')}. Full access runs this without asking.`)
    }
    if (namedProtected.length > 0) {
      hints.push(`This command may delete or move files and names a protected place: ${namedProtected.join(', ')}. ADDOM cannot tell what it removes.`)
    }
    if (outsideDeleteTargets.length > 0 || unresolvedDeleteTargets.length > 0 || namedProtected.length > 0) {
      hints.push('This asks every time, in every permission mode.')
    }
  }
  // Fail closed: code that cannot be read before it runs asks instead of running on its own.
  const unclearCode = toStringList(policy.unclearCode)
  if (decision !== 'deny' && unclearCode.length > 0 && !hostFullAccessApproved) {
    decision = 'require_elevation'
    reasons.push('command_not_understood', ...unclearCode)
    hints.push('ADDOM cannot read what this command does before it runs (encoded, generated or deeply nested code).')
  }

  const consent = commandConsentDecision(policy, hostFullAccessApproved)
  const classConfirmation = consent.reasons.length > 0
  if (decision !== 'deny' && classConfirmation) {
    decision = 'require_elevation'
    reasons.push(...consent.reasons)
    hints.push(...consent.hints)
  }

  return {
    decision,
    reasons: Array.from(new Set(reasons)),
    hints: Array.from(new Set(hints)),
    executionTarget: decision === 'route_to_sandbox' ? 'install_sandbox' : 'host',
    elevationRequired: decision === 'require_elevation',
    denied: decision === 'deny',
    ...((confirmEachTime || classConfirmation) && decision !== 'deny' ? { confirmEachTime: true } : {}),
  }
}

function isLink(target) {
  try { return fs.lstatSync(target).isSymbolicLink() } catch { return false }
}

function toStringList(value) {
  return Array.isArray(value) ? value.map((item) => String(item || '').trim()).filter(Boolean) : []
}
