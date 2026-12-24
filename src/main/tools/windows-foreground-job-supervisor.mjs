import crypto from 'node:crypto'
import net from 'node:net'
import path from 'node:path'
import { spawnCommandProcess } from './command-process.mjs'
import { executablePathExists, findExecutableOnPath } from './terminal-session-shell.mjs'
import { createSanitizedChildProcessEnv } from './process-environment-policy.mjs'
import { FOREGROUND_JOB_SUPERVISOR_CS } from './windows-foreground-job-supervisor-source.mjs'

const CONSOLE_HOST_PROGRAMS = new Set(['conhost', 'openconsole'])
const SUPERVISOR_STARTUP_TIMEOUT_MS = 15_000
const RPC_TIMEOUT_MS = 10_000
const LEFTOVER_SETTLE_MS = 300
// A program's output closes just before its exit code can be read.
const PROGRAM_EXIT_SETTLE_MS = 300

function quoteArgument(value) {
  const text = String(value)
  if (text && !/[\s"]/u.test(text)) return text
  return `"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/g, '$&$&')}"`
}

function encodeWindowsEnvBlock(envObj) {
  if (!envObj || typeof envObj !== 'object') return '-'
  const entries = Object.entries(envObj)
    .filter(([key, value]) => key && !key.includes('=') && !key.includes('\0') && value !== undefined && value !== null)
    .map(([key, value]) => [String(key), String(value).replace(/\0/g, '')])
    .sort(([a], [b]) => {
      const au = a.toUpperCase()
      const bu = b.toUpperCase()
      return au < bu ? -1 : au > bu ? 1 : 0
    })
  const block = entries.length > 0 ? `${entries.map(([key, value]) => `${key}=${value}`).join('\0')}\0\0` : '\0\0'
  return Buffer.from(block, 'utf16le').toString('base64')
}

function b64Utf8(value) {
  return Buffer.from(String(value ?? ''), 'utf8').toString('base64')
}

export function filterUserLeftoverMembers(members = []) {
  return (Array.isArray(members) ? members : []).filter((member) => {
    const pid = Number(member?.pid || 0)
    const identity = String(member?.processIdentity || '').trim()
    const program = String(member?.program || '').trim().toLowerCase()
    return Number.isSafeInteger(pid) && pid > 0 && /^[1-9]\d{0,19}$/.test(identity) && !CONSOLE_HOST_PROGRAMS.has(program)
  })
}

function createSingleConnectionPipeServer(pipeName) {
  let socket = null
  let resolveConnected = null
  let rejectConnected = null
  let closed = false
  const connected = new Promise((resolve, reject) => {
    resolveConnected = resolve
    rejectConnected = reject
  })
  connected.catch(() => {})
  const server = net.createServer((incoming) => {
    if (socket || closed) {
      incoming.destroy()
      return
    }
    socket = incoming
    try { server.close() } catch { /* ignore */ }
    resolveConnected(incoming)
  })
  server.once('error', (error) => {
    if (!socket) rejectConnected(error)
  })
  const ready = new Promise((resolve, reject) => {
    const onError = (error) => reject(error)
    server.once('error', onError)
    server.listen(pipeName, () => {
      server.removeListener('error', onError)
      resolve()
    })
  })
  const close = () => {
    closed = true
    try { server.close() } catch { /* ignore */ }
    try { socket?.destroy() } catch { /* ignore */ }
  }
  return { pipeName, ready, connected, close, getSocket: () => socket }
}

let supervisorPromise = null
let activeSupervisor = null
let tokenSeq = 1
let rpcSeq = 1

function startSupervisor() {
  const id = `${process.pid}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`
  const nonce = crypto.randomBytes(16).toString('hex')
  const ctrlInPipe = `\\\\.\\pipe\\addom-fg-in-${id}`
  const ctrlOutPipe = `\\\\.\\pipe\\addom-fg-out-${id}`
  const inServer = createSingleConnectionPipeServer(ctrlInPipe)
  const outServer = createSingleConnectionPipeServer(ctrlOutPipe)
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

  // Pass the C# source through a cleared process env var so the PowerShell
  // command line stays tiny and never hits Windows' 32 KB CreateProcess limit.
  const script = [
    "$ErrorActionPreference='Stop'",
    "$ProgressPreference='SilentlyContinue'",
    "if ($ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') { throw 'Foreground command cannot start: Windows PowerShell is in ConstrainedLanguage or another restricted language mode.' }",
    '$src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ADDOM_FG_SUPERVISOR_SOURCE))',
    "[Environment]::SetEnvironmentVariable('ADDOM_FG_SUPERVISOR_SOURCE', $null, 'Process')",
    '$cfg = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:ADDOM_FG_SUPERVISOR_CONFIG)) | ConvertFrom-Json',
    "[Environment]::SetEnvironmentVariable('ADDOM_FG_SUPERVISOR_CONFIG', $null, 'Process')",
    'Add-Type -TypeDefinition $src',
    '[AddomForegroundJobSupervisor]::RunLoop($cfg.inPipe, $cfg.outPipe, $cfg.nonce)',
  ].join('\n')

  const config = Buffer.from(JSON.stringify({ inPipe: ctrlInPipe, outPipe: ctrlOutPipe, nonce }), 'utf8').toString('base64')
  const encodedSource = Buffer.from(FOREGROUND_JOB_SUPERVISOR_CS, 'utf8').toString('base64')

  return (async () => {
    let child = null
    try {
      await Promise.all([inServer.ready, outServer.ready])
      child = spawnCommandProcess(
        powershell,
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
        {
          cwd: process.env.SystemRoot || 'C:\\Windows',
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...createSanitizedChildProcessEnv(),
            ADDOM_FG_SUPERVISOR_CONFIG: config,
            ADDOM_FG_SUPERVISOR_SOURCE: encodedSource,
          },
        },
      )
    } catch (error) {
      inServer.close()
      outServer.close()
      throw error
    }

    let stderrText = ''
    child.stderr?.on('data', (chunk) => {
      if (stderrText.length < 4000) stderrText += chunk.toString('utf8')
    })
    child.stdout?.resume()

    const state = {
      child,
      ctrlIn: null,
      ctrlOut: null,
      disposed: false,
      activeCommands: new Map(),
      pendingRpcs: new Map(),
      heldJobs: new Set(),
      lineBuffer: '',
      syncRef() {
        // Held leftover jobs behave like detached background jobs and must not
        // keep the host event loop alive once no foreground command or RPC is in flight.
        const busy = this.activeCommands.size > 0 || this.pendingRpcs.size > 0
        const method = busy ? 'ref' : 'unref'
        this.ctrlIn?.[method]?.()
        this.ctrlOut?.[method]?.()
        this.child?.[method]?.()
        this.child?.stdout?.[method]?.()
        this.child?.stderr?.[method]?.()
      },
      sendLine(line) {
        if (this.disposed || !this.ctrlIn || this.ctrlIn.destroyed) {
          throw new Error('Foreground job supervisor is not running.')
        }
        this.ctrlIn.write(`${line}\n`)
      },
      request(op, line) {
        const reqId = `rpc-${rpcSeq++}`
        return new Promise((resolve, reject) => {
          if (this.disposed) {
            reject(new Error('Foreground job supervisor is not running.'))
            return
          }
          const timer = setTimeout(() => {
            this.pendingRpcs.delete(reqId)
            this.syncRef()
            reject(new Error(`Foreground job supervisor timed out waiting for ${op}.`))
          }, RPC_TIMEOUT_MS)
          timer.unref?.()
          this.pendingRpcs.set(reqId, {
            resolve: (payload) => { clearTimeout(timer); this.syncRef(); resolve(payload) },
            reject: (error) => { clearTimeout(timer); this.syncRef(); reject(error) },
          })
          this.syncRef()
          try {
            this.sendLine(line.replace('__REQ_ID__', reqId))
          } catch (error) {
            clearTimeout(timer)
            this.pendingRpcs.delete(reqId)
            this.syncRef()
            reject(error)
          }
        })
      },
      failAll(error) {
        if (this.disposed) return
        this.disposed = true
        if (activeSupervisor === this) activeSupervisor = null
        supervisorPromise = null
        for (const rpc of this.pendingRpcs.values()) rpc.reject(error)
        this.pendingRpcs.clear()
        for (const cmd of this.activeCommands.values()) cmd.onSupervisorLost(error)
        this.activeCommands.clear()
        this.heldJobs.clear()
        inServer.close()
        outServer.close()
      },
    }

    let resolveReady = null
    let rejectReady = null
    const readyPromise = new Promise((resolve, reject) => {
      resolveReady = resolve
      rejectReady = reject
    })
    const startupTimer = setTimeout(() => {
      rejectReady(new Error(`Foreground job supervisor timed out during startup.${stderrText ? ` ${stderrText.trim()}` : ''}`))
    }, SUPERVISOR_STARTUP_TIMEOUT_MS)
    startupTimer.unref?.()

    child.once('error', (error) => {
      clearTimeout(startupTimer)
      rejectReady(error)
      state.failAll(error)
    })
    child.once('close', (code) => {
      clearTimeout(startupTimer)
      const detail = stderrText.trim()
      const error = new Error(detail || `Foreground job supervisor exited unexpectedly (code ${code ?? 'unknown'}).`)
      rejectReady(error)
      state.failAll(error)
    })

    try {
      const [ctrlIn, ctrlOut] = await Promise.race([
        Promise.all([inServer.connected, outServer.connected]),
        readyPromise,
      ])
      state.ctrlIn = ctrlIn
      state.ctrlOut = ctrlOut
      ctrlIn.on('error', () => {})
      ctrlOut.on('error', () => {})
      ctrlOut.on('close', () => state.failAll(new Error('Foreground job supervisor connection closed.')))

      let handshakeDone = false
      ctrlOut.on('data', (chunk) => {
        state.lineBuffer += chunk.toString('utf8')
        let idx = state.lineBuffer.indexOf('\n')
        while (idx >= 0) {
          const raw = state.lineBuffer.slice(0, idx).replace(/\r$/, '')
          state.lineBuffer = state.lineBuffer.slice(idx + 1)
          idx = state.lineBuffer.indexOf('\n')
          if (!raw) continue
          let message = null
          try { message = JSON.parse(raw) } catch { continue }
          if (!handshakeDone) {
            if (message.event === 'ready' && message.nonce === nonce) {
              handshakeDone = true
              clearTimeout(startupTimer)
              resolveReady(state)
            } else {
              clearTimeout(startupTimer)
              rejectReady(new Error('Foreground job supervisor handshake failed.'))
            }
            continue
          }
          if (message.reqId && state.pendingRpcs.has(message.reqId)) {
            const pending = state.pendingRpcs.get(message.reqId)
            state.pendingRpcs.delete(message.reqId)
            pending.resolve(message)
            continue
          }
          if (message.token && state.activeCommands.has(message.token)) {
            state.activeCommands.get(message.token).onEvent(message)
          }
        }
      })

      await readyPromise
      activeSupervisor = state
      state.syncRef()
      return state
    } catch (error) {
      clearTimeout(startupTimer)
      state.failAll(error)
      try { child.kill('SIGKILL') } catch { /* best effort */ }
      throw error
    }
  })()
}

async function ensureSupervisor() {
  if (activeSupervisor && !activeSupervisor.disposed) return activeSupervisor
  if (!supervisorPromise) {
    supervisorPromise = startSupervisor().catch((error) => {
      supervisorPromise = null
      throw error
    })
  }
  return supervisorPromise
}

// A reply the supervisor sent says whether the job exists; no reply (an RPC timeout or a write
// error) is unknown: exists is null, and callers must not read it as a job with no processes.
export function foregroundJobQueryResult(response) {
  if (!response) return { exists: null, activeCount: 0, members: [], userMembers: [] }
  if (!response.exists) return { exists: false, activeCount: 0, members: [], userMembers: [] }
  const members = Array.isArray(response.members) ? response.members : []
  return { exists: true, activeCount: Number(response.activeCount || 0), members, userMembers: filterUserLeftoverMembers(members) }
}

export async function queryForegroundJob(token) {
  // With no supervisor running, its jobs closed with it (KILL_ON_JOB_CLOSE), so the job is gone.
  if (!activeSupervisor || activeSupervisor.disposed || !token) return foregroundJobQueryResult({ exists: false })
  const supervisor = activeSupervisor
  const result = foregroundJobQueryResult(await supervisor.request('QUERY', `QUERY __REQ_ID__ ${token}`).catch(() => null))
  if (result.exists === false) {
    supervisor.heldJobs.delete(token)
    supervisor.syncRef()
  }
  return result
}

export async function terminateForegroundJob(token) {
  if (!activeSupervisor || activeSupervisor.disposed || !token) return { ok: true, activeAfter: 0 }
  const supervisor = activeSupervisor
  const result = foregroundJobTerminateResult(await supervisor.request('TERMINATE', `TERMINATE __REQ_ID__ ${token}`).catch(() => null))
  if (result.released) {
    supervisor.heldJobs.delete(token)
    supervisor.syncRef()
  }
  return { ok: result.ok, activeAfter: result.activeAfter }
}

// A stop that failed or got no answer leaves the job held: Leave running at quit must still find it
// to release it with keep-alive, or closing the supervisor would kill its processes.
export function foregroundJobTerminateResult(response) {
  if (!response) return { ok: false, activeAfter: 1, released: false }
  const ok = response.ok === true
  const activeAfter = Number(response.activeAfter || 0)
  return { ok, activeAfter, released: ok || activeAfter === 0 }
}

export async function releaseForegroundJob(token, { keepAlive = false } = {}) {
  if (!activeSupervisor || activeSupervisor.disposed || !token) return { ok: true }
  try {
    const response = await activeSupervisor.request('RELEASE', `RELEASE __REQ_ID__ ${token} ${keepAlive ? '1' : '0'}`)
    return { ok: response?.ok === true }
  } finally {
    activeSupervisor?.heldJobs.delete(token)
    activeSupervisor?.syncRef()
  }
}

export async function releaseAllHeldForegroundJobs({ keepAlive = false } = {}) {
  if (!activeSupervisor || activeSupervisor.disposed) return
  const tokens = [...activeSupervisor.heldJobs]
  await Promise.allSettled(tokens.map((token) => releaseForegroundJob(token, { keepAlive })))
}

export async function disposeForegroundJobSupervisor({ keepRunningLeftovers = false } = {}) {
  const supervisor = activeSupervisor
  if (!supervisor || supervisor.disposed) return
  if (keepRunningLeftovers && supervisor.heldJobs.size > 0) {
    await releaseAllHeldForegroundJobs({ keepAlive: true }).catch(() => {})
  }
  try {
    supervisor.sendLine('QUIT 0')
  } catch {
    // Supervisor may already be closing.
  }
  supervisor.failAll(new Error('Foreground job supervisor disposed.'))
}

export async function runForegroundCommandInJob({
  bin,
  args = [],
  cwd,
  env = null,
  windowsVerbatimArguments = false,
  timeoutMs = 120_000,
  signal = null,
  drainGraceMs = 2_000,
  keepLeftoverJob = false,
  // For a shell that does not wait for windowed programs (PowerShell): wait for the ones it started
  // while they still hold the output, and report their exit codes.
  waitForWindowedPrograms = false,
  onStdout = null,
  onStderr = null,
}) {
  const executable = path.isAbsolute(bin) ? bin : findExecutableOnPath(bin)
  if (!executable || !executablePathExists(executable)) {
    const error = new Error(`spawn ${bin} ENOENT`)
    error.code = 'ENOENT'
    error.syscall = `spawn ${bin}`
    throw error
  }
  if (signal?.aborted) {
    return { aborted: true, timedOut: false, exitCode: null, outputStillOpen: false, jobToken: '', leftoverMembers: [] }
  }

  const supervisor = await ensureSupervisor()
  const token = `fg-${tokenSeq++}-${crypto.randomBytes(6).toString('hex')}`
  const outPipeName = `\\\\.\\pipe\\addom-fg-${process.pid}-${token}-out`
  const errPipeName = `\\\\.\\pipe\\addom-fg-${process.pid}-${token}-err`
  const outServer = createSingleConnectionPipeServer(outPipeName)
  const errServer = createSingleConnectionPipeServer(errPipeName)
  try {
    await Promise.all([outServer.ready, errServer.ready])
  } catch (error) {
    outServer.close()
    errServer.close()
    throw error
  }

  const commandLine = [quoteArgument(executable), ...(windowsVerbatimArguments ? args : args.map(quoteArgument))].join(' ')
  const encodedEnv = encodeWindowsEnvBlock(env)

  return await new Promise((resolve, reject) => {
    let settled = false
    let exited = false
    let exitCode = null
    let exitMembers = []
    let outEnded = false
    let errEnded = false
    let timedOut = false
    let aborted = false
    let cancelling = false
    let awaitingPrograms = false
    let unreportedExits = []
    let timeoutHandle = null
    let drainHandle = null

    const cleanupPipes = () => {
      outServer.close()
      errServer.close()
    }

    const finalize = async ({ outputStillOpen = false, error = null } = {}) => {
      if (settled) return
      settled = true
      if (timeoutHandle) clearTimeout(timeoutHandle)
      if (drainHandle) clearTimeout(drainHandle)
      if (signal) signal.removeEventListener('abort', onAbort)
      supervisor.activeCommands.delete(token)
      if (awaitingPrograms) {
        try { supervisor.sendLine(`UNWATCH ${token}`) } catch { /* the supervisor is gone, and its watch with it */ }
      }

      if (error) {
        cleanupPipes()
        await terminateForegroundJob(token).catch(() => {})
        supervisor.syncRef()
        reject(error)
        return
      }
      if (aborted || timedOut) {
        cleanupPipes()
        await terminateForegroundJob(token).catch(() => {})
        supervisor.syncRef()
        resolve({ aborted, timedOut, exitCode, outputStillOpen, jobToken: '', leftoverMembers: [] })
        return
      }

      // Inspect remaining active processes after the primary shell exited and
      // output either drained or the drain grace window closed.
      const inspected = await queryForegroundJob(token).catch(() => null)
      let userMembers = inspected?.exists ? inspected.userMembers : filterUserLeftoverMembers(exitMembers)
      // A process caught while it is still shutting down (often the console host, whose name
      // cannot be read by then) is not a leftover: only members alive after a short pause count.
      if (userMembers.length > 0) {
        await new Promise((resolveSettle) => setTimeout(resolveSettle, LEFTOVER_SETTLE_MS))
        const settledQuery = await queryForegroundJob(token).catch(() => null)
        if (settledQuery?.exists) {
          userMembers = userMembers.filter((member) => settledQuery.userMembers.some((row) =>
            row.pid === member.pid && String(row.processIdentity) === String(member.processIdentity)))
        }
      }
      cleanupPipes()
      if (userMembers.length === 0) {
        await releaseForegroundJob(token, { keepAlive: false }).catch(() => {})
        supervisor.syncRef()
        resolve({ aborted: false, timedOut: false, exitCode, outputStillOpen, unreportedExits, jobToken: '', leftoverMembers: [] })
        return
      }
      if (keepLeftoverJob) {
        supervisor.heldJobs.add(token)
        supervisor.syncRef()
        resolve({ aborted: false, timedOut: false, exitCode, outputStillOpen, unreportedExits, jobToken: token, leftoverMembers: userMembers })
        return
      }
      await releaseForegroundJob(token, { keepAlive: true }).catch(() => {})
      supervisor.syncRef()
      resolve({ aborted: false, timedOut: false, exitCode, outputStillOpen, unreportedExits, jobToken: '', leftoverMembers: userMembers })
    }

    const finalizeAfter = (delayMs, outputStillOpen) => {
      if (drainHandle) clearTimeout(drainHandle)
      drainHandle = setTimeout(() => {
        if (settled || cancelling) return
        void finalize({ outputStillOpen })
      }, delayMs)
      drainHandle.unref?.()
    }

    const maybeFinishAfterDrain = () => {
      if (!settled && exited && outEnded && errEnded && !cancelling) {
        if (awaitingPrograms) finalizeAfter(PROGRAM_EXIT_SETTLE_MS, false)
        else void finalize({ outputStillOpen: false })
      }
    }

    const triggerTermination = (kind) => {
      if (settled || cancelling) return
      cancelling = true
      if (kind === 'abort') aborted = true
      else timedOut = true
      void finalize({ outputStillOpen: false })
    }

    const onAbort = () => triggerTermination('abort')

    outServer.connected.then((socket) => {
      socket.on('data', (chunk) => { if (!settled && typeof onStdout === 'function') onStdout(chunk) })
      socket.on('error', () => {})
      socket.once('close', () => { outEnded = true; maybeFinishAfterDrain() })
    }).catch(() => { outEnded = true; maybeFinishAfterDrain() })

    errServer.connected.then((socket) => {
      socket.on('data', (chunk) => { if (!settled && typeof onStderr === 'function') onStderr(chunk) })
      socket.on('error', () => {})
      socket.once('close', () => { errEnded = true; maybeFinishAfterDrain() })
    }).catch(() => { errEnded = true; maybeFinishAfterDrain() })

    supervisor.activeCommands.set(token, {
      onEvent(message) {
        if (settled) return
        if (message.event === 'error') {
          const error = new Error(message.message || 'Windows foreground command failed to start.')
          if (Number(message.win32Error) === 2 || Number(message.win32Error) === 3) error.code = 'ENOENT'
          void finalize({ error })
          return
        }
        if (message.event === 'cancelled_before_start') {
          void finalize({ outputStillOpen: false })
          return
        }
        if (message.event === 'exit') {
          exited = true
          exitCode = Number.isFinite(Number(message.exitCode)) ? Number(message.exitCode) : null
          exitMembers = Array.isArray(message.members) ? message.members : []
          const programs = Array.isArray(message.windowed) ? message.windowed : []
          awaitingPrograms = programs.some((program) => program.exitCode === null)
          // The shell may have read these itself (a piped call does), so its own code stands.
          if (exitCode === 0) unreportedExits = programs.filter((program) => program.exitCode)
          if (outEnded && errEnded) maybeFinishAfterDrain()
          else if (!awaitingPrograms) finalizeAfter(drainGraceMs, true)
          return
        }
        if (message.event === 'windowed' && awaitingPrograms) {
          awaitingPrograms = false
          if (message.showsWindow === true) {
            void finalize({ outputStillOpen: !(outEnded && errEnded) })
            return
          }
          const waitedFor = (message.programs || []).filter((program) => !unreportedExits.some((row) => row.pid === program.pid))
          const failed = waitedFor.find((program) => program.exitCode)
          if (exitCode === 0 && failed) exitCode = Number(failed.exitCode)
          if (outEnded && errEnded) maybeFinishAfterDrain()
          else finalizeAfter(drainGraceMs, true)
        }
      },
      onSupervisorLost(error) {
        void finalize({ error })
      },
    })
    supervisor.syncRef()

    if (signal?.aborted) {
      triggerTermination('abort')
      return
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    timeoutHandle = setTimeout(() => triggerTermination('timeout'), timeoutMs)

    try {
      supervisor.sendLine(
        `START ${token} ${b64Utf8(commandLine)} ${b64Utf8(cwd)} ${encodedEnv} ${b64Utf8(outPipeName)} ${b64Utf8(errPipeName)} ${waitForWindowedPrograms ? 1 : 0}`,
      )
    } catch (error) {
      void finalize({ error })
    }
  })
}
