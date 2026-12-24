import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-delegation-off-'))
const previousProfile = process.env.ADDOM_USER_DATA_PATH
process.env.ADDOM_USER_DATA_PATH = profile
const { closeDb } = await import('../../src/main/memory/db.mjs')
const { registerProject } = await import('../../src/main/workspace/workspace-store.mjs')
const { buildChatStreamRoundContext } = await import('../../src/main/ipc-handlers/chat-stream-handler-round-context.mjs')

test.after(() => {
  closeDb()
  if (previousProfile === undefined) delete process.env.ADDOM_USER_DATA_PATH
  else process.env.ADDOM_USER_DATA_PATH = previousProfile
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 })
})

function assertDisabledSetting(prompt) {
  assert.match(prompt, /Delegation state: disabled_by_setting/)
  assert.match(prompt, /Agent delegation is off in Settings > Agents/)
  assert.match(prompt, /Do not start agents through shell commands, terminal sessions, provider APIs or any other route/)
  assert.match(prompt, /briefly explain.*setting.*did the work yourself/)
  assert.match(prompt, /Attribute your own reads and findings to yourself, never to agents that did not run/)
  assert.doesNotMatch(prompt, /Treat an explicit user request to use agents as authoritative/)
}

test('the disabled setting survives real turn bootstrap with shell tools and with no tools', async () => {
  const projectFolder = path.join(profile, 'project')
  fs.mkdirSync(projectFolder)
  const opened = registerProject(projectFolder)
  for (const tools of [{ read_file: {}, run_command: {}, terminal_session_open: {} }, {}]) {
    const round = await buildChatStreamRoundContext({
      providerId: 'openai', model: 'gpt-6-luna', activeTurnId: 'delegation-off-fixture',
      settings: { agentSettings: { enabled: false } }, tools,
      activeProjectId: opened.project.id, activeThreadId: opened.activeThread.id,
      effectiveProjectFolder: projectFolder,
      sourceHistoryMessages: [{ role: 'user', content: 'Read the two project files.' }],
    })
    assert.equal(round.ok, true)
    assertDisabledSetting(round.history.find(message => message.role === 'system').content)
  }
})

test('a disabled setting wins over a stale exposed tool; ordinary unavailability is not blamed on Settings', () => {
  assertDisabledSetting(buildExecutionBriefPrompt({ agentsEnabled: false, delegationAvailable: true,
    activeTools: { delegate_tasks: {}, run_command: {} } }))
  for (const agentsEnabled of [true, undefined]) {
    const prompt = buildExecutionBriefPrompt({ agentsEnabled, delegationAvailable: false, activeTools: { read_file: {} } })
    assert.match(prompt, /delegation is unavailable this turn/)
    assert.doesNotMatch(prompt, /disabled_by_setting|Agent delegation is off in Settings/)
  }
})
