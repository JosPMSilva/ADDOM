import fs from 'node:fs'
import { applyOwnerOnlyFilePermissions } from '../utils/private-file-permissions.mjs'

// Called once per open, after the WAL switch and migrations, when the database and its -wal and -shm
// files exist. A missing file has nothing to restrict (and would cost a failed icacls spawn on Windows).
// The permission changes run in the background; the returned promise settles when all are done.
export function hardenDatabaseFiles(dbPath) {
  return Promise.all([dbPath, `${dbPath}-wal`, `${dbPath}-shm`]
    .filter((candidatePath) => fs.existsSync(candidatePath))
    .map((candidatePath) => applyOwnerOnlyFilePermissions(candidatePath)))
}
