import { ensureCoreTables } from './db-schema-core.mjs'
import { ensureAgentRunTables } from './db-schema-agent-runs.mjs'
import { ensureAgentConversationTables, ensureAgentPromotionRetentionTables } from './db-schema-agent-conversations.mjs'
import { ensureIndexes } from './db-indexes.mjs'
import { ensureContinuitySourceTables } from './db-schema-continuity-source.mjs'
import { ensureContextCheckpointTables } from './db-schema-context-checkpoints.mjs'
import { ensureContextOwners } from './db-schema-context-owners.mjs'
import { CONTINUITY_EPOCH, ensureSchemaMeta, readSchemaMeta, writeSchemaMeta } from './db-schema-meta.mjs'
import { profileNewerError, profileNewerThanApp, readProfileVersionState } from './db-profile-guard.mjs'
import { ensureContextReadRevisions } from './db-schema-context-revisions.mjs'
import { getAddomBuildIdentity } from '../runtime/addom-build-identity.mjs'
import { ensureAutomationTables } from './db-schema-automations.mjs'
import { ensureWorkspaceTables } from './db-schema-workspace.mjs'
import { ensureOpenAIProviderTables, ensureProviderBudgetTables } from './db-schema-provider.mjs'
import { ensureTerminalSessionArchiveTable } from './db-schema-terminal.mjs'

export const SCHEMA_VERSION = 40

// Creates the current schema. Every step is CREATE ... IF NOT EXISTS, so a current profile opens without
// changes. A profile from an older schema is not upgraded: it keeps its user_version and its tables.
export function runMigrations(db) {
  // A newer build's profile is refused before anything is written.
  const newer = profileNewerThanApp(readProfileVersionState(db), SCHEMA_VERSION)
  if (newer) throw profileNewerError(newer)
  const isNew = Number(db.pragma('user_version', { simple: true }) || 0) === 0

  ensureCoreTables(db)
  ensureWorkspaceTables(db)
  ensureAutomationTables(db)
  ensureContinuitySourceTables(db)
  ensureContextCheckpointTables(db)
  ensureOpenAIProviderTables(db)
  ensureProviderBudgetTables(db)
  ensureTerminalSessionArchiveTable(db)
  ensureAgentRunTables(db)
  ensureAgentConversationTables(db)
  ensureAgentPromotionRetentionTables(db)
  ensureIndexes(db)
  ensureContextOwners(db)
  ensureContextReadRevisions(db)

  if (isNew) db.pragma(`user_version = ${SCHEMA_VERSION}`)
  ensureSchemaMeta(db)
  if (readSchemaMeta(db, 'epoch') == null) writeSchemaMeta(db, 'epoch', CONTINUITY_EPOCH)
  const appVersion = getAddomBuildIdentity().version
  if (appVersion && readSchemaMeta(db, 'written_by_version') !== appVersion) writeSchemaMeta(db, 'written_by_version', appVersion)
}
