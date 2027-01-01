import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { buildMoaDelegationPreflightRepairPrompt } from '../../src/main/chat/moa-preflight-repair-prompt.mjs'

test('MoA prompts expose optional presets and orchestrator-defined helpers', () => {
  const toolDefinitionsSource = fs.readFileSync(path.resolve('src/main/tools/tool-definitions-moa.mjs'), 'utf8')
  const repairPrompt = buildMoaDelegationPreflightRepairPrompt({
    preflight: {
      errors: [{ code: 'role_not_found', message: 'Role missing.', taskId: 'task_1' }],
      tasks: [{ task_id: 'task_1', instruction: 'Review auth.', injected_context: 'src/auth.ts', expected_output_format: 'JSON findings' }],
    },
  })

  assert.match(repairPrompt, /Repair toward semantic routing hints/i)
  assert.match(repairPrompt, /Do not retry with empty strings, placeholder text, guessed role keys\/IDs, or missing semantic hints/i)
  assert.match(toolDefinitionsSource, /name: 'delegate_tasks'/i)
  assert.match(toolDefinitionsSource, /name: 'wait_agents'/i)
  assert.match(toolDefinitionsSource, /name: 'send_message'/i)
  assert.match(toolDefinitionsSource, /name: 'interrupt_agent'/i)
  assert.match(toolDefinitionsSource, /ready model IDs/i)
  assert.match(toolDefinitionsSource, /on your own model unless the user or project names another/)
  assert.doesNotMatch(toolDefinitionsSource, /selection_mode/i)
  assert.doesNotMatch(toolDefinitionsSource, /role_keys/i)
  assert.match(toolDefinitionsSource, /name: 'agent_catalog'/i)
  assert.match(toolDefinitionsSource, /stage file edits/i)
})
