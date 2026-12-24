// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
// Holds watcher events for a short window and sends each changed path once, with its latest
// event, so a burst (a checkout, a build, a formatter run) does not flood every window.
export const WATCHER_BROADCAST_DELAY_MS = 200

export function createChangeBroadcastCoalescer({
  send = () => {},
  delayMs = WATCHER_BROADCAST_DELAY_MS,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
} = {}) {
  const pending = new Map()
  let timer = null
  const flush = () => {
    timer = null
    const payloads = [...pending.values()]
    pending.clear()
    for (const payload of payloads) send(payload)
  }
  return {
    push(payload = {}) {
      const key = `${payload.projectPath || ''}\n${String(payload.filePath || '').toLowerCase()}`
      pending.delete(key)
      pending.set(key, payload)
      if (!timer) {
        timer = setTimer(flush, delayMs)
        timer?.unref?.()
      }
    },
    flush() {
      if (timer) clearTimer(timer)
      flush()
    },
    dispose() {
      if (timer) clearTimer(timer)
      timer = null
      pending.clear()
    },
  }
}
