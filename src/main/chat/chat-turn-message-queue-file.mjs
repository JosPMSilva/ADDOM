import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { getUserDataPath } from '../platform/electron-app.mjs'
import {
  TURN_MESSAGE_QUEUE_SNAPSHOT_VERSION,
  toTurnMessageQueueSnapshot,
} from '../../common/chat/turn-message-queue-snapshot.mjs'
import { renameWithRetry } from '../tools/rename-with-retry.mjs'

// The queue of messages waiting for a turn, saved in the profile. Each change is written
// at once and replaced atomically, so a crash keeps the last saved queue.
export const TURN_MESSAGE_QUEUE_FILE_NAME = 'turn-message-queue.json'

export function createTurnMessageQueueFile({ userDataPath = '' } = {}) {
  const filePath = () => path.join(path.resolve(String(userDataPath || getUserDataPath())), TURN_MESSAGE_QUEUE_FILE_NAME)

  return {
    read() {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath(), 'utf8'))
        if (parsed?.version !== TURN_MESSAGE_QUEUE_SNAPSHOT_VERSION) return {}
        return toTurnMessageQueueSnapshot(parsed.threads)
      } catch {
        return {}
      }
    },
    write(threads = {}) {
      const target = filePath()
      const snapshot = toTurnMessageQueueSnapshot(threads)
      if (Object.keys(snapshot).length === 0) {
        fs.rmSync(target, { force: true })
        return { saved: true }
      }
      fs.mkdirSync(path.dirname(target), { recursive: true })
      const temporary = `${target}.${process.pid}.${crypto.randomUUID()}.tmp`
      try {
        fs.writeFileSync(temporary, `${JSON.stringify({ version: TURN_MESSAGE_QUEUE_SNAPSHOT_VERSION, threads: snapshot })}\n`, { encoding: 'utf8', mode: 0o600 })
        renameWithRetry(temporary, target)
      } finally {
        try { fs.rmSync(temporary, { force: true }) } catch { /* best effort */ }
      }
      return { saved: true }
    },
  }
}
