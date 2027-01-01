// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
// The key store unlock at startup. The window opens meanwhile; the IPC calls that read keys wait
// for it. A slow OS key prompt must not hold them forever: after the wait they run, and key reads
// still find the keys once the unlock ends.
import { unlockVault } from './vault.mjs'
import { gateVersionedChannelsUntil } from './ipc/ipc-versioning.mjs'
import { VAULT_READING_CHANNELS } from './ipc/vault-reading-channels.mjs'

let reading = Promise.resolve()
/** Settles once the key store has really been read, however long that takes. */
export const keyStoreRead = () => reading

export function unlockVaultForStartup({ timeoutMs = 5000, unlock = unlockVault } = {}) {
  const unlocking = Promise.resolve().then(() => unlock()).catch((error) => {
    console.warn('[vault] Could not unlock the key store:', String(error?.message || error))
  })
  reading = unlocking
  const ready = Promise.race([unlocking, new Promise((resolve) => setTimeout(resolve, timeoutMs))])
  gateVersionedChannelsUntil(ready, VAULT_READING_CHANNELS)
  return ready
}
