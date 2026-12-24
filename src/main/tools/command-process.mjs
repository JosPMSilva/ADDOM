import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const workerPath = fileURLToPath(new URL('./command-process-worker.mjs', import.meta.url))

// Windows libuv may pass inheritable Chromium sockets to spawned commands.
// Utility processes start outside the browser's handle set.
export function spawnCommandProcess(bin, args, options) {
  if (process.platform === 'win32' && process.versions.electron) {
    return createUtilityCommandProcess(require('electron').utilityProcess, bin, args, options)
  }
  return spawn(bin, args, options)
}

export function createUtilityCommandProcess(utilityProcess, bin, args, options) {
  const child = new EventEmitter()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.pid = null
  child.exitCode = null
  child.killed = false
  const workerEnv = { ...options.env }
  // This flag belongs to an Electron executable used as the target Node host,
  // not to Electron's message-port utility worker itself.
  delete workerEnv.ELECTRON_RUN_AS_NODE
  const worker = utilityProcess.fork(workerPath, [], {
    env: workerEnv, stdio: 'ignore', serviceName: 'ADDOM Command Runner',
  })
  let closed = false
  const post = (payload) => { if (!closed) worker.postMessage(payload) }
  child.kill = (signal = 'SIGTERM') => {
    if (closed || child.exitCode !== null) return false
    child.killed = true
    post({ type: 'kill', signal })
    return true
  }
  child.unref = () => { worker.unref?.(); return child }
  for (const stream of ['stdout', 'stderr']) {
    child[stream].on('close', () => post({ type: 'release_output', stream }))
  }
  worker.on('message', (message) => {
    if (closed) return
    switch (message?.type) {
      case 'spawn':
        child.pid = message.pid
        child.emit('spawn')
        break
      case 'output':
        if (!child[message.stream]?.destroyed) child[message.stream]?.write(Buffer.from(message.data))
        break
      case 'error': {
        const error = new Error(message.message)
        error.code = message.code
        error.syscall = message.syscall
        child.emit('error', error)
        break
      }
      case 'exit':
        child.exitCode = message.code
        child.emit('exit', message.code, message.signal)
        break
      case 'close':
        closed = true
        worker.postMessage({ type: 'close_ack' })
        child.stdout.end()
        child.stderr.end()
        child.emit('close', message.code, message.signal)
        break
    }
  })
  worker.once('exit', () => {
    if (closed) return
    closed = true
    child.stdout.end()
    child.stderr.end()
    child.emit('error', new Error('Command runner exited before the command completed.'))
    child.emit('close', null, null)
  })
  worker.once('spawn', () => post({ type: 'start', bin, args, options }))
  return child
}
