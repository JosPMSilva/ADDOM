import test from 'node:test'
import assert from 'node:assert/strict'

import { SYSTEM_PROMPT } from '../../src/main/chat/prompt-constants.mjs'
import { toToolEventInput } from '../../src/main/chat/tool-event-mapper.mjs'
import { DEFAULT_COMMAND_TIMEOUT_MS } from '../../src/main/tools/command-tools-policy.mjs'
import { toAISDKTools } from '../../src/main/tools/tool-definitions.mjs'
import { WEB_AND_COMMAND_TOOLS } from '../../src/main/tools/tool-definitions-web.mjs'
import { WORKSPACE_TOOLS } from '../../src/main/tools/tool-definitions-workspace.mjs'

test('SYSTEM_PROMPT asks for short visible updates before and between tool steps that do not end the turn', () => {
  assert.match(SYSTEM_PROMPT, /Before starting multi-step work, send a 1-2 sentence update/)
  assert.match(SYSTEM_PROMPT, /major transitions/)
  assert.match(SYSTEM_PROMPT, /these updates do not end the turn/i)
})

// An agent must not unload the user's own Ollama model to make room for its test.
test('SYSTEM_PROMPT leaves processes the task did not start to the user', () => {
  assert.match(SYSTEM_PROMPT, /Stop, kill or unload only what this task started\./)
  assert.match(SYSTEM_PROMPT, /\(a server, app or model you did not start\) belongs to the user: leave it, and say what is in your way\./)
})

test('SYSTEM_PROMPT stays compact and action-oriented', () => {
  assert.match(SYSTEM_PROMPT, /\[ADDOM EXECUTION BRIEF\]/)
  assert.match(SYSTEM_PROMPT, /Act directly with enabled tools rather than asking for approval in prose/i)
  assert.match(SYSTEM_PROMPT, /Keep working until the task is complete or policy blocks you/i)
  assert.match(SYSTEM_PROMPT, /background execution/i)
  assert.match(SYSTEM_PROMPT, /runtime policy handles approvals and blocks/i)
  assert.match(SYSTEM_PROMPT, /Refer to this app as ADDOM/i)
  assert.match(SYSTEM_PROMPT, /not "Codex"/i)
  assert.match(SYSTEM_PROMPT, /Embed generated images in chat with Markdown/i)
  assert.match(SYSTEM_PROMPT, /project assets/i)
  assert.doesNotMatch(SYSTEM_PROMPT, /Get-ChildItem -Force/i)
  assert.doesNotMatch(SYSTEM_PROMPT, /dir \/a/i)
  assert.doesNotMatch(SYSTEM_PROMPT, /install-sandbox routing/i)
  assert.doesNotMatch(SYSTEM_PROMPT, /after the tool call/i)
})

test('run_command tool description stays concise and defers policy mechanics to runtime', () => {
  const tools = toAISDKTools(true, false)
  const desc = String(tools?.run_command?.description || '')

  assert.match(desc, /runtime context/i)
  assert.match(desc, /background=true/i)
  assert.match(desc, /active permission mode/i)
  assert.match(desc, /textual approval requests/i)
  assert.match(desc, /project-local installs/i)
  assert.match(desc, /runtime policy blocks or reroutes/i)
  assert.doesNotMatch(desc, /Get-ChildItem -Force/i)
  assert.doesNotMatch(desc, /dir \/a/i)
  assert.doesNotMatch(desc, /install sandbox/i)
  assert.doesNotMatch(desc, /after the tool call/i)
})

test('write and edit tool descriptions no longer teach approval choreography', () => {
  const tools = toAISDKTools(true, false)
  const writeDesc = String(tools?.write_file?.description || '')
  const editDesc = String(tools?.edit_file?.description || '')

  assert.match(writeDesc, /Create a file or replace its complete contents/i)
  assert.match(writeDesc, /full read_file of the current revision/i)
  assert.match(editDesc, /Replace one unique exact old_text match with new_text/i)
  assert.match(editDesc, /current revision with read_file/i)
  assert.doesNotMatch(writeDesc, /after the tool call/i)
  assert.doesNotMatch(editDesc, /after the tool call/i)
  assert.doesNotMatch(writeDesc, /The user will see and approve/i)
  assert.doesNotMatch(editDesc, /The user will see and approve/i)
})

test('command timeouts stay under 5-minute prompt-cache TTL and tool descriptions guide batching and mutually exclusive reads', () => {
  assert.equal(DEFAULT_COMMAND_TIMEOUT_MS, 180_000)
  assert.equal(toToolEventInput('run_command', { command: 'npm test' }).timeout_ms, 180_000)
  const runCmd = WEB_AND_COMMAND_TOOLS.find((tool) => tool.name === 'run_command')
  const listBg = WEB_AND_COMMAND_TOOLS.find((tool) => tool.name === 'list_background_commands')
  assert.equal(runCmd?.parameters?.properties?.timeout_ms?.default, 180_000)
  assert.match(String(runCmd?.parameters?.properties?.timeout_ms?.description || ''), /180000/)
  assert.match(String(listBg?.parameters?.properties?.wait_seconds?.description || ''), /default 180/i)

  const readTool = WORKSPACE_TOOLS.find((tool) => tool.name === 'read_file')
  const patchTool = WORKSPACE_TOOLS.find((tool) => tool.name === 'apply_patch')
  const taskListTool = WORKSPACE_TOOLS.find((tool) => tool.name === 'task_list_write')
  assert.match(String(readTool?.description || ''), /send null for unused fields; if several are set, start_line\/end_line wins, then symbol/i)
  assert.match(String(patchTool?.description || ''), /prefer it to repeated edit_file/i)
  assert.match(String(taskListTool?.parameters?.properties?.add_notes?.description || ''), /survive compaction/i)
  assert.match(SYSTEM_PROMPT, /file_outline, targeted line ranges/i)
  assert.doesNotMatch(SYSTEM_PROMPT, /apply_patch/, 'the brief names the edit tools a model really has')
  assert.match(SYSTEM_PROMPT, /batch independent reads or edits in parallel/i)
})
