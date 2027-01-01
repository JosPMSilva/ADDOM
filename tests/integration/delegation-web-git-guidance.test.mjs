import test from 'node:test'
import assert from 'node:assert/strict'
import { BASE_TOOLS } from '../../src/main/tools/tool-definitions-base.mjs'
import { validateToolInput } from '../../src/main/tools/tool-input-validator.mjs'
import { BRIEF_GUIDANCE } from '../../src/main/tools/tool-definitions-moa.mjs'
import { buildBuiltinSkillPages, builtinSkillPath } from '../../src/main/tools/builtin-skills.mjs'

const definition = (name) => BASE_TOOLS.find(tool => tool.name === name)

test('delegate_tasks asks for a full brief, accepts one, and says where root fields go', () => {
  const description = definition('delegate_tasks').description
  assert.ok(description.includes(`Agents see only their brief, not this chat. ${BRIEF_GUIDANCE}`))
  const brief = { tasks: [{ instruction: 'Review the parser', goal: 'Ship the fix', context: 'Numbers already pass.',
    paths: ['src/parser.mjs'], constraints: ['Leave the lexer alone'], expected_output_format: 'Findings with file:line.' }] }
  assert.equal(validateToolInput('delegate_tasks', brief).success, true)
  assert.equal(validateToolInput('delegate_tasks', { tasks: [{ instruction: 'Review the parser' }] }).success, false)
  assert.match(description, /Each task needs instruction and context or paths, or helper_id to continue an earlier agent\. response_language and subagent_step belong at the root\. Load agent_catalog when requested route IDs or readiness are unknown\.$/)
  // The existing contract stays: custom instructions, pins, reasoning, repeated routes and enforced limits.
  assert.match(description, /^Delegate with custom instructions, on your own model unless the user or project names another\. User pins and counts win; repeated routes are allowed\./)
  assert.match(description, /Hard caps: depth \d+, \d+ live, \d+ descendants/)
})

test('agent_catalog says when to call it', () => {
  assert.equal(definition('agent_catalog').description,
    'Find ready model IDs and optional presets before delegation when routes are unknown. Filters precede the display cap; narrow truncated results. The cap never limits routing.')
})

test('the web-research skill allows several pages from one reachable host and keeps the blocked-host rule', () => {
  const body = buildBuiltinSkillPages().get(builtinSkillPath('web-research'))
  assert.doesNotMatch(body, /at most once per host/i)
  assert.match(body, /- Fetch distinct relevant pages from a reachable host as needed\. If the blocked-host rule below applies, do not repeat direct fetches to that host this turn\.\n/)
  assert.match(body, /401, 403, 429 or 503, or a challenge page, mark direct access to that host blocked and do not retry it this turn/)
  assert.match(body, /Do not route requests through third-party reader or mirror services/)
})

test('git_commit leads with staging by paths, and states that the whole staged index is committed', () => {
  const commit = definition('git_commit')
  assert.match(commit.description, /^Stage and commit in one step: pass the files in paths \(or add_all\) and the message\. Commit with this, not git add or git commit via run_command; to only stage, run git add\./)
  assert.match(commit.description, /paths adds to the index; it does not limit which already-staged files enter the commit\./)
  assert.match(commit.description, /Inspect git_status and git_diff with staged=true first\. This changes repository history\.$/)
  assert.equal(commit.parameters.properties.paths.description,
    'Repository-relative paths to stage when add_all is false. Already-staged changes are also committed.')
  assert.equal(Object.hasOwn(definition('git_diff').parameters.properties, 'staged'), true)
})
