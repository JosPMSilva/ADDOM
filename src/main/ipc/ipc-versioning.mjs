const IPC_VERSION = 'v1'

function hasVersionPrefix(channel = '') {
  return String(channel || '').startsWith(`${IPC_VERSION}:`)
}

export function toVersionedChannel(channel = '') {
  const normalized = String(channel || '').trim()
  if (!normalized) return ''
  if (hasVersionPrefix(normalized)) return normalized
  return `${IPC_VERSION}:${normalized}`
}

// Channels that must wait for a startup step (the key store unlock) the window no longer waits for.
// Calls on other channels, or after the step settles, run at once.
let readinessGate = null

export function gateVersionedChannelsUntil(ready, channelPrefixes = []) {
  const prefixes = channelPrefixes.map((prefix) => String(prefix || '').trim()).filter(Boolean)
  const gate = { covers: (channel) => prefixes.some((prefix) => channel.startsWith(prefix)) }
  gate.ready = Promise.resolve(ready).catch(() => {}).finally(() => {
    if (readinessGate === gate) readinessGate = null
  })
  readinessGate = gate
  return gate.ready
}

function gated(base, listener) {
  return (...args) => {
    const gate = readinessGate
    if (!gate?.covers(base)) return listener(...args)
    return gate.ready.then(() => listener(...args))
  }
}

export function onVersioned(ipcMain, channel, listener) {
  const base = String(channel || '').trim()
  if (!base || typeof listener !== 'function') return
  listener = gated(base, listener)
  ipcMain.on(toVersionedChannel(base), listener)
}

export function handleVersioned(ipcMain, channel, listener) {
  const base = String(channel || '').trim()
  if (!base || typeof listener !== 'function') return
  listener = gated(base, listener)
  ipcMain.handle(toVersionedChannel(base), listener)
}

export function sendVersioned(sender, channel, payload) {
  if (!sender || typeof sender.send !== 'function') return
  const base = String(channel || '').trim()
  if (!base) return
  const versioned = toVersionedChannel(base)
  if (!versioned) return
  sender.send(versioned, payload)
}

export { IPC_VERSION }
