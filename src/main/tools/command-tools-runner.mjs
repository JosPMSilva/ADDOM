import { createPowerShellErrorStreamDecoder, powerShellFailure } from './powershell-shell-facts.mjs'
import { spawnCommandProcess as spawn } from './command-process.mjs'
import { createEscapeState, fromFirstFullLine, stripEscapes } from '../../common/terminal/terminal-escape-text.mjs'
import { windowsBackgroundJobLaunch } from './windows-background-job.mjs'
import { runForegroundCommandInJob } from './windows-foreground-job-supervisor.mjs'
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_BACKGROUND_STARTUP_OUTPUT_CHARS,
  BACKGROUND_STARTUP_GRACE_MS,
  normalizeTimeoutMs,
  createAbortError,
  createCommandEnv,
  createCommandOutputDecoders,
  validateCommandPolicy,
  isLikelyLongRunningCommand,
  buildPermissionFailureHints,
  isWindowsRelativeBrowserLaunchCommand,
  appendBrowserLaunchAdvisory,
  shouldTryNextShellCandidate,
  normalizeShellPreference,
  normalizeCommandCwd,
  buildShellCandidates,
  appendOutput,
  formatSuccessOutput,
  formatFailureOutput,
  buildBackgroundFailureHints,
  buildRunCommandPolicySummary,
  buildShellDialectHints,
  evaluateRunCommandPolicyDecision,
} from './command-tools-core.mjs'
import {
  killProcessTreeByPid,
  registerBackgroundJob,
  registerForegroundLeftoverJob,
  appendBackgroundJobOutput,
  markBackgroundJobStarted,
  stopBackgroundCommand,
} from './command-tools-background.mjs'
import { formatForegroundLeftoverNote } from './foreground-leftover-job.mjs'
import { startForegroundCommand } from './foreground-command-registry.mjs'
import { COMMAND_EXIT_OUTPUT_DRAIN_GRACE_MS } from './command-tools-policy.mjs'
import { formatBackgroundQuickExitReport } from './background-command-quick-exit.mjs'
import { runCommandInInstallSandbox } from './command-tools-sandbox.mjs'
import {
  recordGlobalRunCommandPolicyTelemetryEvent,
  recordGlobalRunCommandShellDialectHints,
} from '../chat/run-command-policy-telemetry.mjs'
import { normalizeRunCommandPolicyDecisionResult } from '../chat/run-command-policy-contract.mjs'

const TRUSTED_COMMAND_SAFETY_OVERRIDE = Symbol('trustedCommandSafetyOverride')
const OUTPUT_STILL_OPEN_NOTE = 'Note: the command finished, but a process it started is still running and kept its output open. '
  + 'Output written after this point is not captured.'
const MAX_LIVE_OUTPUT_CHUNK_CHARS = 2000

function hasPrivilegedCommandSafetyOverride(input = null) {
  if (!input || typeof input !== 'object') return false
  return input.disableInstallSandboxForThisCommand === true
    || input.hostInstallFallbackApproved === true
    || input.hostFullAccessApproved === true
    || input.allowHostFullAccessForThisCommand === true
    || input.wslCompatibilityApproved === true
}

function isTrustedCommandSafetyOverride(input = null) {
  return !!(input && typeof input === 'object' && input[TRUSTED_COMMAND_SAFETY_OVERRIDE] === true)
}

export function createTrustedCommandSafetyOverride(input = {}) {
  const normalized = input && typeof input === 'object' ? { ...input } : {}
  Object.defineProperty(normalized, TRUSTED_COMMAND_SAFETY_OVERRIDE, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false,
  })
  return normalized
}

function appendHintsToError(err, hints = []) {
  const list = Array.isArray(hints) ? hints.map((h) => String(h || '').trim()).filter(Boolean) : []
  if (list.length === 0) return err
  const baseMessage = String(err?.message || err || '')
  const normalized = list.filter((hint) => !baseMessage.includes(hint))
  if (normalized.length === 0) return err
  const hintBlock = `\n\nShell hints:\n- ${normalized.join('\n- ')}`
  if (err instanceof Error) {
    err.message = `${baseMessage}${hintBlock}`
    return err
  }
  return new Error(`${baseMessage}${hintBlock}`)
}

function normalizeLiveOutputChunk(chunk, escapeState) {
  const decoded = Buffer.isBuffer(chunk)
    ? chunk.toString('utf8')
    : String(chunk ?? '')
  // Consume escapes before cutting: dropping an OSC terminator can make the
  // renderer hide even the retained failure line. Each stream keeps its own state.
  const text = stripEscapes(escapeState, decoded)
  if (!text) return { text: '', truncated: false }
  if (text.length <= MAX_LIVE_OUTPUT_CHUNK_CHARS) {
    return { text, truncated: false }
  }
  // Keep both ends: the end of a chunk is often what matters (a failure after a long line).
  const half = MAX_LIVE_OUTPUT_CHUNK_CHARS / 2
  const tail = fromFirstFullLine(text.slice(-half))
  return {
    text: `${text.slice(0, half)}...[chunk truncated]\n${tail}`,
    truncated: true,
  }
}

function emitLiveOutputChunk(onOutputChunk, stream, chunk, escapeStates) {
  if (typeof onOutputChunk !== 'function') return
  const normalizedStream = String(stream || '').trim().toLowerCase() === 'stderr' ? 'stderr' : 'stdout'
  const payload = normalizeLiveOutputChunk(chunk, escapeStates[normalizedStream])
  if (!payload.text) return
  try {
    onOutputChunk({
      stream: normalizedStream,
      chunk: payload.text,
      truncated: payload.truncated,
      emittedAt: Date.now(),
    })
  } catch {
    // Live output streaming must not break command execution.
  }
}

function shouldLogRunCommandPolicyTelemetry() {
  return process.env.ADDOM_DEBUG_RUN_COMMAND_POLICY === '1'
}

function logRunCommandPolicyTelemetry(eventName, payload = {}) {
  recordGlobalRunCommandPolicyTelemetryEvent(eventName, payload)
  if (!shouldLogRunCommandPolicyTelemetry()) return
  try {
    console.info(`[run_command policy] ${String(eventName || 'event')}`, payload)
  } catch {
    // Non-fatal diagnostics only.
  }
}

function normalizeCommandSafetyOptions(input = {}) {
  const src = input && typeof input === 'object' ? input : {}
  const normalizeNetworkEnforcementMode = (value) => {
    const v = String(value || '').trim().toLowerCase()
    return v === 'strict' ? 'strict' : 'best_effort'
  }
  return {
    agentDelegationEnabled: src.agentDelegationEnabled !== false,
    installSandboxEnabled: src.installSandboxEnabled === true,
    preferredBackend: String(src.preferredBackend || 'auto').trim() || 'auto',
    sandboxNetworkEnforcementMode: normalizeNetworkEnforcementMode(
      src.sandboxNetworkEnforcementMode ?? src.networkEnforcementMode ?? src.installSandboxNetworkEnforcement ?? 'strict',
    ),
    registryAllowlist: Array.isArray(src.registryAllowlist)
      ? src.registryAllowlist.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    cacheDirs: Array.isArray(src.cacheDirs)
      ? src.cacheDirs.map((v) => String(v || '').trim()).filter(Boolean)
      : [],
    installSandboxIgnoreScriptsFirstPass:
      src.installSandboxIgnoreScriptsFirstPass === true || src.ignoreScriptsFirstPass === true,
    allowHostFullAccessForThisCommand:
      src.allowHostFullAccessForThisCommand === true || src.hostFullAccessApproved === true,
    hostFullAccessApproved: src.hostFullAccessApproved === true,
    allowGlobalSystemInstalls: src.allowGlobalSystemInstalls === true,
    allowOutsideWorkspaceMutation: src.allowOutsideWorkspaceMutation === true,
    allowPrivilegedHostOps: src.allowPrivilegedHostOps === true,
    allowPrivateNetworkTargets: src.allowPrivateNetworkTargets === true,
  }
}

function mergeCommandSafetyOptions(base, override = null) {
  const normalizedBase = normalizeCommandSafetyOptions(base)
  const ov = override && typeof override === 'object' ? override : null
  if (!ov) return normalizedBase
  if (hasPrivilegedCommandSafetyOverride(ov) && !isTrustedCommandSafetyOverride(ov)) {
    throw new Error('Privileged command safety overrides can only be set by the approval flow.')
  }
  return {
    ...normalizedBase,
    ...(ov.disableInstallSandboxForThisCommand ? { installSandboxEnabled: false } : {}),
    ...(ov.allowHostFullAccessForThisCommand || ov.hostFullAccessApproved
      ? {
          allowHostFullAccessForThisCommand: true,
          hostFullAccessApproved: true,
        }
      : {}),
  }
}

async function runWithCandidate(candidate, {
  command,
  cwd,
  timeoutMs,
  signal,
  projectRoot,
  shellPreference,
  background = false,
  wakeOnExit = false,
  expectedPersistent = false,
  onOutputChunk = null,
  threadId = '',
  foregroundCall = null,
  call = null,
}) {
  const outputDecoders = await createCommandOutputDecoders(candidate.label)
  const shellErrors = !background && ['pwsh', 'powershell'].includes(candidate.label) ? createPowerShellErrorStreamDecoder() : null
  const stderrDecoder = outputDecoders.stderr
  if (shellErrors) outputDecoders.stderr = {
    write: bytes => shellErrors.write(stderrDecoder.write(bytes)),
    end: () => shellErrors.write(stderrDecoder.end()) + shellErrors.end(),
  }
  const liveEscapeStates = { stdout: createEscapeState(), stderr: createEscapeState() }
  if (signal?.aborted) throw createAbortError(`Command cancelled (${candidate.label}).`)
  const killChild = (child, force = false) => {
    if (!child || child.exitCode !== null || child.killed) return
    const pid = Number(child.pid || 0)
    if (pid > 0) {
      killProcessTreeByPid(pid, force).catch(() => {})
    } else {
      try { child.kill(force ? 'SIGKILL' : 'SIGTERM') } catch { /* best-effort child termination */ }
    }
  }

  if (background) {
    return await new Promise((resolve, reject) => {
      let settled = false
      let startupHandle = null
      const startupStdout = { text: '', truncated: false }
      const startupStderr = { text: '', truncated: false }
      const windowsVerbatimArguments = process.platform === 'win32' && candidate.label === 'cmd'
      const launch = process.platform === 'win32'
        ? windowsBackgroundJobLaunch(candidate.bin, candidate.args(command), { cwd, windowsVerbatimArguments, waitForWindowedPrograms: ['pwsh', 'powershell'].includes(candidate.label) })
        : { bin: candidate.bin, args: candidate.args(command) }
      const child = spawn(launch.bin, launch.args, {
        cwd,
        // The independent holder must survive Leave running. It creates a hidden
        // console for the actual shell, including Windows PowerShell.
        detached: true,
        windowsHide: true,
        windowsVerbatimArguments: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...createCommandEnv(), ...launch.env },
      })
      const job = registerBackgroundJob({ child, projectRoot, command, cwd, shell: shellPreference, threadId, wakeOnExit, ...(call || {}) })
      const finish = (handler) => {
        if (settled) return
        settled = true
        if (startupHandle) clearTimeout(startupHandle)
        if (signal) signal.removeEventListener('abort', onAbort)
        handler()
      }
      const onAbort = () => {
        if (child.pid) stopBackgroundCommand(job.id, { reason: 'Cancelled before background startup completed.', force: true }).catch(() => {})
        else child.kill('SIGKILL')
        finish(() => reject(createAbortError(`Background command cancelled (${candidate.label}).`)))
      }
      if (signal?.aborted) return onAbort()
      if (signal) signal.addEventListener('abort', onAbort, { once: true })
      const onStartupStdout = (chunk) => {
        const text = outputDecoders.stdout.write(chunk)
        appendOutput(startupStdout, text, MAX_BACKGROUND_STARTUP_OUTPUT_CHARS)
        appendBackgroundJobOutput(job.id, 'stdout', text)
        emitLiveOutputChunk(onOutputChunk, 'stdout', text, liveEscapeStates)
      }
      const onStartupStderr = (chunk) => {
        const text = outputDecoders.stderr.write(chunk)
        appendOutput(startupStderr, text, MAX_BACKGROUND_STARTUP_OUTPUT_CHARS)
        appendBackgroundJobOutput(job.id, 'stderr', text)
        emitLiveOutputChunk(onOutputChunk, 'stderr', text, liveEscapeStates)
      }
      child.stdout?.on('data', onStartupStdout)
      child.stderr?.on('data', onStartupStderr)
      child.on('error', (err) => finish(() => reject(err)))
      child.on('close', (code, closeSignal) => {
        if (settled) return
        for (const [stream, state] of [['stdout', startupStdout], ['stderr', startupStderr]]) {
          const tail = outputDecoders[stream].end()
          appendOutput(state, tail, MAX_BACKGROUND_STARTUP_OUTPUT_CHARS)
          appendBackgroundJobOutput(job.id, stream, tail, { flush: true })
          emitLiveOutputChunk(onOutputChunk, stream, tail, liveEscapeStates)
        }
        const output = formatFailureOutput(startupStdout, startupStderr)
        const outputBlock = output && output !== 'No output captured.' ? `\n\n${output}` : ''
        const permissionHints = buildPermissionFailureHints({ command, output })
        const hints = buildBackgroundFailureHints({ command, candidateLabel: candidate.label })
        const mergedHints = [...hints, ...permissionHints]
        const hintBlock = mergedHints.length > 0 ? `\n\nHints:\n- ${mergedHints.join('\n- ')}` : ''
        if (code === 0) {
          if (expectedPersistent) {
            return finish(() => reject(new Error(
              `Background command exited before startup completed (${candidate.label}). It did not stay running.${outputBlock}${hintBlock}`,
            )))
          }
          return finish(() => resolve(formatBackgroundQuickExitReport({
            label: candidate.label, code, stdout: startupStdout, stderr: startupStderr,
          })))
        }
        const sig = closeSignal ? `, signal ${closeSignal}` : ''
        finish(() => resolve(`Background command exited with code ${code}${sig} (${candidate.label}).${outputBlock}${hintBlock}`))
      })
      const scheduleStartup = () => {
        if (settled) return
        startupHandle = setTimeout(async () => {
          // Capture durable ownership before reporting that a background job is ready; its
          // program name and ports are filled in afterwards.
          await (job.ownershipReady ?? job.identityPromise)
          if (settled) return
          if (job.stopRequested || job.status !== 'running') {
            return finish(() => resolve(`Background command stopped before startup completed [job ${job.id}] (${candidate.label}).`))
          }
          try {
            child.stdout?.removeListener('data', onStartupStdout)
            child.stderr?.removeListener('data', onStartupStderr)
            // After startup the output goes only to the job's tail for the background jobs panel.
            for (const stream of ['stdout', 'stderr']) {
              const pipe = child[stream]
              if (!pipe) continue
              const flush = () => appendBackgroundJobOutput(job.id, stream, outputDecoders[stream].end(), { flush: true })
              // A pipe error with no listener would throw in the main process.
              pipe.on('error', () => {})
              if (pipe.readableEnded) {
                flush()
                continue
              }
              pipe.on('data', (chunk) => appendBackgroundJobOutput(job.id, stream, outputDecoders[stream].write(chunk)))
              pipe.once('end', flush)
            }
          } catch {
            /* best-effort transition to detached background streaming */
          }
          try { child.unref() } catch { /* best-effort detach from parent event loop */ }
          if (!markBackgroundJobStarted(job.id)) {
            return finish(() => resolve(`Background command stopped before startup completed [job ${job.id}] (${candidate.label}).`))
          }
          const startedLine = `Background command started [job ${job.id}] (${candidate.label}, pid ${child.pid ?? 'unknown'}).`
          finish(() => resolve(wakeOnExit
            ? `${startedLine} ADDOM will notify you when it finishes (and wake your next turn if you pause now). Do not poll or sleep in a loop; continue independent work, call list_background_commands with wait true if this turn needs the result, or end your turn to wait.`
            : `${startedLine} Its end will not wake you: if you must act on or report the end, stop it and start it again with wake_on_exit true.`))
        }, BACKGROUND_STARTUP_GRACE_MS)
      }
      if (child.pid) scheduleStartup()
      else child.once('spawn', scheduleStartup)
    })
  }

  const settleForegroundOutcome = ({ code, signalName = null, aborted = false, timedOut = false, outputStillOpen = false, leftoverNote = '', stdoutState, stderrState }) => {
    for (const [stream, state] of [['stdout', stdoutState], ['stderr', stderrState]]) {
      const tail = outputDecoders[stream].end()
      appendOutput(state, tail)
      emitLiveOutputChunk(onOutputChunk, stream, tail, liveEscapeStates)
    }
    if (aborted) throw createAbortError(`Command cancelled (${candidate.label}).`)
    if (timedOut) {
      const output = formatFailureOutput(stdoutState, stderrState)
      throw new Error(`Command timed out after ${timeoutMs} ms (${candidate.label}).\n\n${output}`)
    }
    const shellFailure = powerShellFailure(code, shellErrors?.hasErrors, formatFailureOutput(stdoutState, stderrState), candidate.label)
    if (shellFailure && code === 0) {
      if (leftoverNote) shellFailure.message = `${shellFailure.message}\n\n${leftoverNote}`
      throw shellFailure
    }
    if (code === 0) {
      const output = formatSuccessOutput(stdoutState, stderrState)
      const note = leftoverNote || (outputStillOpen ? OUTPUT_STILL_OPEN_NOTE : '')
      return note ? `${output}\n\n${note}` : output
    }
    const output = formatFailureOutput(stdoutState, stderrState)
    const permissionHints = buildPermissionFailureHints({ command, output })
    const shellHints = buildShellDialectHints(command, { shell: candidate.label, stderr: output })
    const hints = [...permissionHints, ...shellHints]
    const hintBlock = hints.length > 0 ? `\n\nHints:\n- ${hints.join('\n- ')}` : ''
    const signalInfo = signalName ? `, signal ${signalName}` : ''
    const noteBlock = leftoverNote ? `\n\n${leftoverNote}` : ''
    return `Command exited with code ${code}${signalInfo} (${candidate.label}).\n\n${output}${hintBlock}${noteBlock}`
  }

  if (process.platform === 'win32') {
    const stdoutState = { text: '', truncated: false }
    const stderrState = { text: '', truncated: false }
    const outcome = await runForegroundCommandInJob({
      bin: candidate.bin,
      args: candidate.args(command, { structuredErrors: Boolean(shellErrors) }),
      cwd,
      env: createCommandEnv(),
      windowsVerbatimArguments: candidate.label === 'cmd',
      timeoutMs,
      signal,
      drainGraceMs: COMMAND_EXIT_OUTPUT_DRAIN_GRACE_MS,
      keepLeftoverJob: true,
      waitForWindowedPrograms: ['pwsh', 'powershell'].includes(candidate.label),
      onStdout: (chunk) => {
        const text = outputDecoders.stdout.write(chunk)
        appendOutput(stdoutState, text)
        emitLiveOutputChunk(onOutputChunk, 'stdout', text, liveEscapeStates)
      },
      onStderr: (chunk) => {
        const text = outputDecoders.stderr.write(chunk)
        appendOutput(stderrState, text)
        emitLiveOutputChunk(onOutputChunk, 'stderr', text, liveEscapeStates)
      },
    })
    let leftoverNote = ''
    if (!outcome.aborted && !outcome.timedOut && outcome.jobToken && outcome.leftoverMembers?.length > 0) {
      // The command's output is in its tool result; the job row points there instead of copying it.
      const leftoverJob = await registerForegroundLeftoverJob({
        jobToken: outcome.jobToken,
        members: outcome.leftoverMembers,
        projectRoot,
        command,
        cwd,
        shell: shellPreference,
        threadId,
        toolCallId: foregroundCall?.toolCallId || '',
        turnId: foregroundCall?.turnId || '',
        reason: foregroundCall?.reason || '',
      })
      if (leftoverJob) {
        leftoverNote = formatForegroundLeftoverNote({
          jobId: leftoverJob.id,
          members: outcome.leftoverMembers,
          outputStillOpen: outcome.outputStillOpen,
        })
      }
    }
    const exitNote = (outcome.unreportedExits || []).map((row) => `Note: ${row.program} exited with code ${row.exitCode}.`).join('\n')
    if (exitNote) leftoverNote = leftoverNote ? `${exitNote}\n${leftoverNote}` : exitNote
    return settleForegroundOutcome({
      code: outcome.exitCode,
      aborted: outcome.aborted,
      timedOut: outcome.timedOut,
      outputStillOpen: outcome.outputStillOpen,
      leftoverNote,
      stdoutState,
      stderrState,
    })
  }

  return await new Promise((resolve, reject) => {
    const stdoutState = { text: '', truncated: false }
    const stderrState = { text: '', truncated: false }
    let timedOut = false
    let aborted = false
    let settled = false
    let timeoutHandle = null
    const child = spawn(candidate.bin, candidate.args(command, { structuredErrors: Boolean(shellErrors) }), {
      cwd,
      windowsHide: true,
      windowsVerbatimArguments: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: createCommandEnv(),
    })
    const finish = (handler) => {
      if (settled) return
      settled = true
      if (timeoutHandle) clearTimeout(timeoutHandle)
      if (signal) signal.removeEventListener('abort', onAbort)
      handler()
    }
    const onAbort = () => {
      aborted = true
      killChild(child, true)
    }
    if (signal?.aborted) {
      onAbort()
      return finish(() => reject(createAbortError(`Command cancelled (${candidate.label}).`)))
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timeoutHandle = setTimeout(() => {
      timedOut = true
      killChild(child, false)
      setTimeout(() => killChild(child, true), 1500)
    }, timeoutMs)
    child.stdout.on('data', (chunk) => {
      const text = outputDecoders.stdout.write(chunk)
      appendOutput(stdoutState, text)
      emitLiveOutputChunk(onOutputChunk, 'stdout', text, liveEscapeStates)
    })
    child.stderr.on('data', (chunk) => {
      const text = outputDecoders.stderr.write(chunk)
      appendOutput(stderrState, text)
      emitLiveOutputChunk(onOutputChunk, 'stderr', text, liveEscapeStates)
    })
    child.on('error', (err) => finish(() => reject(err)))
    const settle = (code, signalName, { outputStillOpen = false } = {}) => {
      finish(() => {
        try {
          resolve(settleForegroundOutcome({ code, signalName, aborted, timedOut, outputStillOpen, stdoutState, stderrState }))
        } catch (err) {
          reject(err)
        }
      })
    }
    child.on('close', (code, signalName) => settle(code, signalName))
    // A process the command leaves running inherits the output pipes and keeps them open, so
    // 'close' never arrives. Once the shell itself has exited, wait briefly for remaining output
    // and then finish; otherwise the command, its timeout and its cancellation would all hang.
    child.on('exit', (code, signalName) => {
      const drainHandle = setTimeout(() => {
        if (settled) return
        try { child.stdout?.destroy() } catch { /* best-effort release of an inherited pipe */ }
        try { child.stderr?.destroy() } catch { /* best-effort release of an inherited pipe */ }
        settle(code, signalName, { outputStillOpen: true })
      }, COMMAND_EXIT_OUTPUT_DRAIN_GRACE_MS)
      drainHandle.unref?.()
    })
  })
}

export async function runCommand(projectRoot, {
  command,
  timeout_ms = DEFAULT_COMMAND_TIMEOUT_MS,
  shell = 'auto',
  cwd,
  workdir,
  env,
  background = false,
  wake_on_exit = false,
  reason = '',
} = {}, { signal, commandSafety, commandSafetyOverride, installSandboxAdapter, runWithCandidateImpl, onOutputChunk = null, threadId = '', turnId = '', toolCallId = '' } = {}) {
  const commandText = String(command || '').trim()
  const requestedCwd = String(cwd || workdir || '.')
  const commandSafetyOptions = mergeCommandSafetyOptions(commandSafety, commandSafetyOverride)
  const hostInstallFallbackApproved = !!commandSafetyOverride?.hostInstallFallbackApproved
  const hostFullAccessApproved = !!commandSafetyOverride?.hostFullAccessApproved
    || !!commandSafetyOverride?.allowHostFullAccessForThisCommand
  const wslCompatibilityApproved = !!commandSafetyOverride?.wslCompatibilityApproved
  validateCommandPolicy(commandText, { ...commandSafetyOptions, shell })
  if (isWindowsRelativeBrowserLaunchCommand(commandText)) {
    throw new Error(
      'Relative browser file launch is blocked on Windows to avoid false-success opens. ' +
      'Resolve to an absolute path first, e.g. ' +
      '`$file = (Resolve-Path .\\index.html).Path; Start-Process chrome -ArgumentList $file` ' +
      'or `Start-Process -FilePath (Resolve-Path .\\index.html).Path`.',
    )
  }
  const timeoutMs = normalizeTimeoutMs(timeout_ms)
  const shellPreference = normalizeShellPreference(shell)
  const wakeOnExit = wake_on_exit === true
  const runInBackground = !!background || wakeOnExit
  const expectedPersistent = runInBackground && !wakeOnExit && isLikelyLongRunningCommand(commandText)
  const policySummary = buildRunCommandPolicySummary(projectRoot, {
    command: commandText,
    cwd: requestedCwd,
    shell: shellPreference,
    env,
    background: runInBackground,
  })
  const policyDecision = normalizeRunCommandPolicyDecisionResult(
    evaluateRunCommandPolicyDecision(policySummary, commandSafetyOptions),
  )
  const phase2InstallRoutingActive = commandSafetyOptions.installSandboxEnabled === true
  const runWithCandidateFn = typeof runWithCandidateImpl === 'function' ? runWithCandidateImpl : runWithCandidate
  let commandCwd = ''
  const resolveCommandCwd = () => {
    if (commandCwd) return commandCwd
    commandCwd = normalizeCommandCwd(projectRoot, requestedCwd, {
      allowOutsideProjectRoot: hostInstallFallbackApproved || hostFullAccessApproved,
    })
    return commandCwd
  }
  // A foreground command from a chat tool call shows in the Commands panel while it runs.
  // The call that ran the command: a foreground run lists it live, a background job keeps it for its title.
  const call = { toolCallId: String(toolCallId || '').trim(), turnId: String(turnId || '').trim(), reason: String(reason || '').trim() }
  const foregroundCall = runInBackground ? null : call
  // A running foreground command is listed in the Commands panel, on the host or in the install sandbox.
  const startLiveCommand = () => (foregroundCall ? startForegroundCommand({ threadId, turnId, toolCallId, projectRoot, command: commandText, reason, cwd: requestedCwd, shell: shellPreference }) : null)
  const runHostCommand = async (options = {}) => {
    const liveEntry = startLiveCommand()
    const forwardOutputChunk = liveEntry
      ? (payload) => { liveEntry.append(payload?.stream, payload?.chunk); if (typeof onOutputChunk === 'function') onOutputChunk(payload) }
      : onOutputChunk
    try {
      return await runHostCandidates({ ...options, forwardOutputChunk })
    } finally {
      liveEntry?.finish()
    }
  }
  const runHostCandidates = async ({
    fallbackReason = '',
    fallbackBackend = '',
    fallbackBackendReason = '',
    forwardOutputChunk = onOutputChunk,
  } = {}) => {
    const candidates = buildShellCandidates(shellPreference, { commandText, background: runInBackground })
    if (!runInBackground && isLikelyLongRunningCommand(commandText)) {
      throw new Error('Command appears to be long-running (server/watch). Re-run with background=true so ADDOM can continue to the next step.')
    }
    let missingShellCount = 0
    let lastError = null
    for (const candidate of candidates) {
      try {
        const output = await runWithCandidateFn(candidate, {
          command: commandText,
          cwd: resolveCommandCwd(),
          timeoutMs,
          signal,
          projectRoot,
          shellPreference,
          background: runInBackground,
          wakeOnExit,
          expectedPersistent,
          onOutputChunk: forwardOutputChunk,
          threadId,
          foregroundCall,
          call,
        })
        const normalizedOutput = appendBrowserLaunchAdvisory(commandText, output)
        if (!fallbackReason) return normalizedOutput
        const fallbackHeader = [
          'Execution target: host (sandbox fallback)',
          `sandbox_fallback_reason: ${fallbackReason}`,
          fallbackBackend ? `sandbox_backend: ${fallbackBackend}` : '',
          fallbackBackendReason ? `sandbox_backend_reason: ${fallbackBackendReason}` : '',
          '',
        ].filter(Boolean).join('\n')
        return `${fallbackHeader}${normalizedOutput ? `\n${normalizedOutput}` : ''}`.trim()
      } catch (err) {
        lastError = err
        const shellHints = buildShellDialectHints(commandText, {
          shell: candidate.label || shellPreference || policySummary?.shellPreference || 'auto',
          stderr: String(err?.message || ''),
        })
        let resolvedError = lastError
        if (shellHints.length > 0) {
          recordGlobalRunCommandShellDialectHints({
            command: commandText,
            shell: candidate.label || shellPreference || policySummary?.shellPreference || 'auto',
            stderr: String(err?.message || ''),
            hints: shellHints,
          })
          resolvedError = appendHintsToError(lastError, shellHints)
          lastError = resolvedError
        }
        if (shouldTryNextShellCandidate({ err })) {
          missingShellCount += 1
          continue
        }
        throw resolvedError
      }
    }
    if (missingShellCount === candidates.length && candidates.length > 0) {
      const tried = candidates.map((candidate) => candidate.label).join(', ')
      throw new Error(`No usable shell found for "${shellPreference}". Tried: ${tried}`)
    }
    if (lastError) throw lastError
    throw new Error(`Unable to execute command with shell preference "${shellPreference}".`)
  }

  if (hostInstallFallbackApproved && policySummary?.install?.isInstallLike) {
    logRunCommandPolicyTelemetry('user_escalated_to_host', {
      commandClass: policySummary.commandClass,
      installEcosystem: policySummary?.install?.ecosystem || '',
      executionTarget: 'host',
      reason: 'approval_host_install_fallback',
    })
  }
  if (hostFullAccessApproved && !hostInstallFallbackApproved) {
    logRunCommandPolicyTelemetry('user_elevated_to_host_full_access', {
      commandClass: policySummary.commandClass,
      executionTarget: 'host',
      reason: 'approval_host_full_access',
      networkIntent: String(policySummary?.networkIntent || ''),
      pathScope: String(policySummary?.pathScope || ''),
    })
  }
  if (policyDecision.decision === 'deny') {
    logRunCommandPolicyTelemetry('host_policy_blocked', {
      commandClass: policySummary.commandClass,
      decision: policyDecision.decision,
      reasons: Array.isArray(policyDecision.reasons) ? policyDecision.reasons : [],
    })
    const hints = Array.isArray(policyDecision.hints) ? policyDecision.hints : []
    throw appendHintsToError(new Error('Command blocked by command safety policy.'), hints)
  }
  if (policyDecision.decision === 'require_elevation' && !hostFullAccessApproved) {
    logRunCommandPolicyTelemetry('host_policy_elevation_required', {
      commandClass: policySummary.commandClass,
      decision: policyDecision.decision,
      reasons: Array.isArray(policyDecision.reasons) ? policyDecision.reasons : [],
      networkIntent: String(policySummary?.networkIntent || ''),
      pathScope: String(policySummary?.pathScope || ''),
    })
    const hints = [
      'This command exceeds workspace_safe policy and requires an explicit one-shot host_full_access approval.',
      ...(Array.isArray(policyDecision.hints) ? policyDecision.hints : []),
    ]
    throw appendHintsToError(new Error('Command requires explicit host_full_access approval before execution.'), hints)
  }
  if (phase2InstallRoutingActive && policyDecision.decision === 'route_to_sandbox') {
    logRunCommandPolicyTelemetry('routed_to_sandbox', {
      commandClass: policySummary.commandClass,
      installEcosystem: policySummary?.install?.ecosystem || '',
      executionTarget: policyDecision.executionTarget,
      preferredBackend: commandSafetyOptions.preferredBackend,
    })
    // A fallback to the host lists the command again under the same id, which replaces this entry.
    const sandboxEntry = startLiveCommand()
    try {
      return await runCommandInInstallSandbox(projectRoot, {
        command,
        timeout_ms,
        shell,
        cwd,
        background: runInBackground,
      }, {
        signal,
        commandSafety: commandSafetyOptions,
        policySummary,
        policyDecision,
        installSandboxAdapter,
        wslCompatibilityApproved,
      })
    } catch (err) {
      if (err?.code === 'INSTALL_SANDBOX_UNAVAILABLE') {
        logRunCommandPolicyTelemetry('sandbox_backend_unavailable', {
          commandClass: policySummary.commandClass,
          installEcosystem: policySummary?.install?.ecosystem || '',
          backend: String(err?.backend || err?.sandboxDiagnostics?.backendStatus?.backend || 'none'),
          reason: String(err?.backendReason || err?.sandboxDiagnostics?.backendStatus?.reason || ''),
        })
        if (hostFullAccessApproved) {
          const fallbackBackend = String(err?.backend || err?.sandboxDiagnostics?.backendStatus?.backend || 'none')
          const fallbackBackendReason = String(err?.backendReason || err?.sandboxDiagnostics?.backendStatus?.reason || '')
          logRunCommandPolicyTelemetry('sandbox_auto_fallback_to_host', {
            commandClass: policySummary.commandClass,
            installEcosystem: policySummary?.install?.ecosystem || '',
            executionTarget: 'host',
            reason: hostInstallFallbackApproved ? 'approval_host_install_fallback' : 'host_full_access_auto',
            backend: fallbackBackend,
            backendReason: fallbackBackendReason,
          })
          return await runHostCommand({
            fallbackReason: 'sandbox_backend_unavailable',
            fallbackBackend,
            fallbackBackendReason,
          })
        }
      } else if (
        err?.code === 'INSTALL_SANDBOX_NETWORK_BLOCKED'
        || err?.code === 'INSTALL_SANDBOX_PATH_BLOCKED'
        || err?.code === 'INSTALL_SANDBOX_STRICT_EGRESS_UNAVAILABLE'
        || err?.code === 'INSTALL_SANDBOX_WSL_APPROVAL_REQUIRED'
      ) {
        logRunCommandPolicyTelemetry('sandbox_policy_blocked_host', {
          commandClass: policySummary.commandClass,
          installEcosystem: policySummary?.install?.ecosystem || '',
          blockedHosts: Array.isArray(err?.sandboxDiagnostics?.blockedHosts) ? err.sandboxDiagnostics.blockedHosts : [],
          blockedPathRefs: Array.isArray(err?.sandboxDiagnostics?.blockedPathRefs)
            ? err.sandboxDiagnostics.blockedPathRefs
            : [],
          code: String(err?.code || ''),
          strictEgressRequested: err?.sandboxDiagnostics?.strictEgressRequested === true,
          wslCompatibilityApproved,
        })
      }
      const hints = [
        ...(Array.isArray(policyDecision.hints) ? policyDecision.hints : []),
        ...(Array.isArray(policySummary?.hints) ? policySummary.hints : []),
      ]
      throw appendHintsToError(err, hints)
    } finally {
      sandboxEntry?.finish()
    }
  }
  return await runHostCommand()
}
