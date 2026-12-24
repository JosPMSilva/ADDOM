import { spawn } from 'node:child_process'
import { killProcessTreeByPid } from './command-tools-background.mjs'

let child = null
let started = false
let pendingKill = ''
const send = (payload) => process.parentPort.postMessage(payload)
const kill = () => { if (child?.pid) void killProcessTreeByPid(child.pid, pendingKill === 'SIGKILL') }
process.parentPort.on('message', ({ data: message }) => {
  if (message?.type === 'close_ack') {
    process.exit(0)
  } else if (message?.type === 'kill') {
    pendingKill = message.signal
    kill()
  } else if (message?.type === 'release_output') {
    child?.[message.stream]?.destroy()
  } else if (message?.type === 'start' && !started) {
    started = true
    if (pendingKill) {
      send({ type: 'exit', code: null, signal: pendingKill })
      send({ type: 'close', code: null, signal: pendingKill })
      return
    }
    try {
      child = spawn(message.bin, message.args, message.options)
      child.once('spawn', () => {
        send({ type: 'spawn', pid: child.pid })
        if (pendingKill) kill()
      })
      for (const stream of ['stdout', 'stderr']) {
        child[stream].on('data', (data) => send({ type: 'output', stream, data }))
      }
      child.on('error', (error) => send({ type: 'error', message: error.message, code: error.code, syscall: error.syscall }))
      child.once('exit', (code, signal) => send({ type: 'exit', code, signal }))
      child.once('close', (code, signal) => {
        send({ type: 'close', code, signal })
      })
    } catch (error) {
      send({ type: 'error', message: error.message, code: error.code, syscall: error.syscall })
      send({ type: 'close', code: null, signal: null })
    }
  }
})
