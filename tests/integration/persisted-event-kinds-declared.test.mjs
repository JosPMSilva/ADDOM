// Every timeline event kind ADDOM persists is declared with a replay class. An undeclared kind
// would replay as an invented assistant row, which Anthropic refuses with a 400 after a checkpoint.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { contextSourceKind } from '../../src/main/chat/continuity/context-source-kinds.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/main')
const KIND = "'([a-z]+(?:_[a-z]+)+)'"
// The forms that hand a literal kind to the event writer.
const FORMS = [
  new RegExp(`\\b(?:persistTimelineEvent|commitAndProject|commitProjection)\\(\\s*${KIND}`, 'g'),
  // commitProjectedTimelineEvent({ …, kind: 'x' }) and plan tool events ({ event: { kind: 'x' } }), ternaries included.
  new RegExp(`\\b(?:send|event: \\{),?\\s*kind:\\s*(?:[^,\\n]*\\?\\s*)?${KIND}(?:\\s*:\\s*${KIND})?`, 'g'),
  // Kind tables: the helper delegation specs and the named kind constants.
  new RegExp(`\\breturn \\[${KIND},`, 'g'),
  new RegExp(`_KIND = ${KIND}`, 'g'),
  new RegExp(`^\\s+[a-z]+: ${KIND},?$`, 'gm'),
]
// The table forms (the spec returns and object values) are read only in the files holding a kind table.
const TABLE_FORMS = new Set([2, 4])
const TABLE_FILES = new Set(['chat/moa-event-persistence.mjs', 'ipc-handlers/chat.mjs'])

function persistedKinds() {
  const found = new Map()
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) { walk(file); continue }
      if (!file.endsWith('.mjs')) continue
      const relative = path.relative(root, file).split(path.sep).join('/')
      const text = fs.readFileSync(file, 'utf8')
      const table = TABLE_FILES.has(relative)
      FORMS.forEach((form, index) => {
        if (TABLE_FORMS.has(index) && !table) return
        for (const match of text.matchAll(form)) for (const kind of match.slice(1).filter(Boolean)) {
          if (!found.has(kind)) found.set(kind, new Set())
          found.get(kind).add(relative)
        }
      })
    }
  }
  walk(root)
  return found
}

// Literals the scan reads in a kind position that never name a timeline event.
const NOT_EVENT_KINDS = new Set([
  'delegation_directive', // a history row tag (delegation-finalizer)
])
const declared = kind => { try { return NOT_EVENT_KINDS.has(kind) || !!contextSourceKind(kind) } catch { return false } }

test('every timeline event kind persisted in src/main has a declared replay class', () => {
  const found = persistedKinds()
  // The scan must see the kinds that once went undeclared, so a broken pattern cannot pass empty.
  for (const kind of ['moa_delegation_preflight_telemetry', 'moa_delegation_planned', 'moa_delegation_start', 'moa_delegation_done',
    'moa_agent_start', 'moa_agent_file_staged', 'moa_agent_done', 'openai_websocket_reconnect', 'provider_tool_output',
    'compliance_notice_shown', 'compliance_notice_acknowledged', 'compliance_notice_skipped',
    'prompt_composition', 'plan_direction_ready', 'plan_direction_review_ready', 'plan_document_ready', 'plan_dropped',
    'tool_result', 'chat_error', 'background_job_ended']) assert.ok(found.has(kind), `the scan finds ${kind}`)
  const undeclared = [...found].filter(([kind]) => !declared(kind)).map(([kind, files]) => `${kind} (${[...files].join(', ')})`)
  assert.deepEqual(undeclared, [])
})

test('the writer\'s own lifecycle kinds are declared', () => {
  for (const kind of ['turn_state', 'turn_failure']) assert.ok(declared(kind), kind)
})
