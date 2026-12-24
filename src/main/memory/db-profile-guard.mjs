import fs from 'node:fs'
import Database from 'better-sqlite3'
import { CONTINUITY_EPOCH, readSchemaMeta } from './db-schema-meta.mjs'

export const PROFILE_NEWER_THAN_APP = 'profile_newer_than_app'

// Read-only: user_version and the meta rows. Nothing here writes.
export function readProfileVersionState(db) {
  return {
    userVersion: Number(db.pragma('user_version', { simple: true }) || 0),
    epoch: Number(readSchemaMeta(db, 'epoch') || 0),
    writtenByVersion: readSchemaMeta(db, 'written_by_version'),
  }
}

// A profile written by a newer build: a higher schema or continuity epoch than this build knows.
export function profileNewerThanApp(state, schemaVersion) {
  if (!state) return null
  if (state.userVersion <= schemaVersion && state.epoch <= CONTINUITY_EPOCH) return null
  return { code: PROFILE_NEWER_THAN_APP, userVersion: state.userVersion, epoch: state.epoch,
    writtenByVersion: state.writtenByVersion || null, supportedSchemaVersion: schemaVersion, supportedEpoch: CONTINUITY_EPOCH }
}

export function profileNewerError(details) {
  const error = new Error(`This profile was written by a newer ADDOM${details.writtenByVersion ? ` (${details.writtenByVersion})` : ''}.`)
  error.code = PROFILE_NEWER_THAN_APP
  error.profile = details
  return error
}

// Checks the profile file before any read-write connection opens it. A missing
// file is a new profile. The read-only connection leaves the file bytes as they are.
export function inspectProfileFile(dbPath, schemaVersion) {
  if (!fs.existsSync(dbPath)) return null
  const db = new Database(dbPath, { readonly: true, fileMustExist: true })
  try { return profileNewerThanApp(readProfileVersionState(db), schemaVersion) } finally { db.close() }
}
