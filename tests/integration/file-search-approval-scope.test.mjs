import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-search-approval-'))
const projectFolder = path.join(root, 'project')
const outside = path.join(root, 'dependencies')
const other = path.join(root, 'other')
for (const folder of [projectFolder, outside, other]) fs.mkdirSync(folder)
const link = path.join(projectFolder, 'node_modules')
fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir')
process.env.ADDOM_USER_DATA_PATH = path.join(root, 'profile')
const { buildApprovalPolicyForTool } = await import('../../src/main/chat/run-command-approval-policy.mjs')
const { resolveToolApprovalForStep } = await import('../../src/main/chat/chat-tool-approval.mjs')
const { resolveApprovalGrantOptions } = await import('../../src/main/chat/approval-grants.mjs')
const { closeDb } = await import('../../src/main/memory/db.mjs')
after(() => { closeDb(); fs.rmSync(root, { recursive: true, force: true }) })

async function runSearch({ turn = 'turn', toolName = 'find_files', pattern = '*.js', scope = '', folder = 'node_modules' } = {}) {
  const cards = []
  const result = await resolveToolApprovalForStep({
    wid: 1, tc: { name: toolName }, toolInput: { path: folder, pattern, query: pattern },
    activeThreadId: 'thread', activeTurnId: turn, projectFolder, loop: {},
    settings: { permissionMode: 'ask', commandSafety: {} }, send: () => {}, persistTimelineEvent: () => {},
    requestApprovalFn: async (...args) => {
      cards.push(args.at(-1))
      return { decision: 'approved', approvalMeta: scope ? { grant: { scope } } : null }
    },
  })
  return { result, cards }
}

test('junction search policy records the canonical target and offers a read-only turn scope', async () => {
  const policy = await buildApprovalPolicyForTool({ toolName: 'find_files', toolInput: { path: 'node_modules', pattern: '*.js' }, projectFolder, permissionMode: 'ask' })
  assert.equal(policy.hostAccessRequired, true)
  assert.equal(policy.pathRefs[0].realTargetPath, fs.realpathSync.native(outside))
  assert.deepEqual(resolveApprovalGrantOptions({ toolName: 'find_files', policy, projectFolder }), { restOfTurn: true, alwaysAllowCommand: false })
})

test('Allow once asks on the next search; a turn grant covers both search tools but no mutations or other roots', async () => {
  assert.equal((await runSearch({ turn: 'once' })).cards.length, 1)
  assert.equal((await runSearch({ turn: 'once', pattern: '*.ts' })).cards.length, 1)
  const allowed = await runSearch({ scope: 'rest_of_turn' })
  assert.equal(allowed.cards.length, 1)
  assert.equal(allowed.cards[0].grantOptions.restOfTurn, true)
  const reused = await runSearch({ toolName: 'search_code', pattern: 'export' })
  assert.equal(reused.cards.length, 0)
  assert.equal(reused.result.fileSystemHostFullAccess, true)
  assert.equal((await runSearch({ folder: other })).cards.length, 1)
  assert.equal((await runSearch({ turn: 'fresh' })).cards.length, 1)
  const mutation = await buildApprovalPolicyForTool({ toolName: 'write_file', toolInput: { path: 'node_modules/new.js' }, projectFolder, permissionMode: 'ask' })
  assert.equal(resolveApprovalGrantOptions({ toolName: 'write_file', policy: mutation, projectFolder }).restOfTurn, false)
  assert.equal((await runSearch({ toolName: 'write_file', folder: 'node_modules/new.js' })).cards.length, 1)
})

test('retargeting a junction invalidates its search turn grant', async () => {
  await runSearch({ turn: 'retarget', scope: 'rest_of_turn' })
  fs.rmdirSync(link)
  fs.symlinkSync(other, link, process.platform === 'win32' ? 'junction' : 'dir')
  try { assert.equal((await runSearch({ turn: 'retarget', pattern: '*.ts' })).cards.length, 1) }
  finally { fs.rmdirSync(link); fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir') }
})
