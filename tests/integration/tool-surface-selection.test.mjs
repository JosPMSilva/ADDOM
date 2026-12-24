import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveProviderModelAdapter } from '../../src/common/api-clients/provider-model-adapters.mjs'
import {
  applyConservativeIntentNarrowing,
  applyDelegationEntryPointCollapse,
  applyProviderPromptBudgetToolSurface,
  applyReliabilityWeightedWriteGating,
  resolveProviderToolSurface,
} from '../../src/main/chat/tool-surface-selection.mjs'

function buildTools(names = []) {
  return Object.fromEntries(
    names.map((name) => [name, { description: name + ' tool', inputSchema: {} }]),
  )
}

test('delegation entry-point collapse hides raw delegate_to_agents by default and preserves backend routing', () => {
  const addomTools = buildTools([
    'read_file',
    'delegate_tasks',
    'delegate_to_agents',
  ])
  const base = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools,
    providerTools: {},
  })

  const collapsed = applyDelegationEntryPointCollapse(base, {
    addomTools,
    shadowIntent: { intent: 'mixed' },
    userMessage: 'review the auth flow',
  })

  assert.deepEqual(Object.keys(collapsed.tools).sort(), [
    'delegate_tasks',
    'read_file',
  ])
  assert.deepEqual(collapsed.removedAddomToolNames, ['delegate_to_agents'])
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
  assert.equal(
    collapsed.excludedToolsWithReasons.some((row) => row.toolName === 'delegate_to_agents' && row.reason === 'excluded_due_to_compact_delegation_entry_point'),
    true,
  )
})

test('openai hosted tool surface preserves ADDOM workspace tools when no local runtime tool is active', () => {
  const resolved = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools: buildTools([
      'fetch_page',
      'read_file',
      'write_file',
      'run_command',
    ]),
    providerTools: buildTools([
      'web_search',
      'shell',
    ]),
  })

  assert.deepEqual(Object.keys(resolved.tools).sort(), [
    'fetch_page',
    'read_file',
    'run_command',
    'web_search',
    'write_file',
  ])
  assert.equal(resolved.toolSurfaceKind, 'openai_hosted')
  assert.equal(resolved.mixedToolSurfaceDetected, false)
  assert.deepEqual(resolved.removedAddomToolNames, ['run_command'])
  assert.deepEqual(resolved.toolExecutionMap, { run_command: 'shell' })
  assert.equal(
    resolved.excludedToolsWithReasons.some((row) => row.toolName === 'run_command' && row.reason === 'excluded_due_to_provider_hosted_shell_alias'),
    true,
  )
})

test('Perplexity provider-owned runtime keeps ADDOM tools while exposing explicit surface kind', () => {
  const resolved = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('perplexity', 'sonar-pro'),
    addomTools: buildTools([
      'read_file',
      'run_command',
    ]),
    providerTools: {},
  })

  assert.deepEqual(Object.keys(resolved.tools).sort(), [
    'read_file',
    'run_command',
  ])
  assert.equal(resolved.toolSurfaceKind, 'perplexity_search')
  assert.deepEqual(resolved.toolSurfaceComponents, ['perplexity_search'])
  assert.equal(resolved.mixedToolSurfaceDetected, false)
})

test('generic adapters ignore provider-native tools and stay on ADDOM-native surface', () => {
  const resolved = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'custom-openai-model'),
    addomTools: buildTools([
      'read_file',
      'run_command',
    ]),
    providerTools: buildTools([
      'web_search',
      'apply_patch',
    ]),
  })

  assert.deepEqual(Object.keys(resolved.tools).sort(), [
    'read_file',
    'run_command',
  ])
  assert.equal(resolved.toolSurfaceKind, 'addom_native')
  assert.deepEqual(resolved.removedAddomToolNames, [])
})

test('reliability-weighted write gating hides apply_patch for restricted targeted-edit turns when safer write tools exist', () => {
  const base = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools: buildTools([
      'read_file',
      'apply_patch',
      'edit_file',
      'write_file',
      'rename_file', 'delete_file',
    ]),
    providerTools: {},
  })

  const gated = applyReliabilityWeightedWriteGating(base, {
    reliabilityProfile: {
      patchExposure: 'restricted',
    },
    shadowIntent: {
      intent: 'targeted_edit',
    },
    addomTools: buildTools([
      'read_file',
      'apply_patch',
      'edit_file',
      'write_file',
      'rename_file', 'delete_file',
    ]),
  })

  assert.equal(Boolean(gated.tools.apply_patch), false)
  assert.equal(Boolean(gated.tools.edit_file), true)
  assert.equal(Boolean(gated.tools.write_file), true)
  assert.equal(
    gated.excludedToolsWithReasons.some((row) => row.toolName === 'apply_patch' && row.reason === 'excluded_due_to_reliability_weighted_patch_gating'),
    true,
  )
})

test('reliability-weighted write gating keeps apply_patch when it is the only way to move or delete', () => {
  const agentTools = buildTools(['read_file', 'apply_patch', 'write_file'])
  const base = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools: agentTools,
    providerTools: {},
  })
  const gate = (userMessage, addomTools = agentTools, selection = base) => applyReliabilityWeightedWriteGating(selection, {
    reliabilityProfile: { patchExposure: 'restricted' },
    shadowIntent: { intent: 'full_rewrite' },
    addomTools,
    userMessage,
  })

  assert.equal(Boolean(gate('Move notes/a.md to notes/b.md so notes/a.md no longer exists.').tools.apply_patch), true)
  assert.equal(Boolean(gate('Delete notes/old.md').tools.apply_patch), true)
  assert.equal(Boolean(gate('Rewrite notes/a.md with the new outline.').tools.apply_patch), true)

  // With dedicated rename and delete tools, the safer surface still applies.
  const rootTools = buildTools(['read_file', 'apply_patch', 'write_file', 'rename_file', 'delete_file'])
  const rootBase = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools: rootTools,
    providerTools: {},
  })
  assert.equal(Boolean(gate('Move notes/a.md to notes/b.md', rootTools, rootBase).tools.apply_patch), false)
})

test('reliability-weighted write gating keeps apply_patch for mixed turns', () => {
  const base = resolveProviderToolSurface({
    adapterProfile: resolveProviderModelAdapter('openai', 'gpt-5.4'),
    addomTools: buildTools([
      'read_file',
      'apply_patch',
      'edit_file',
      'write_file',
    ]),
    providerTools: {},
  })

  const gated = applyReliabilityWeightedWriteGating(base, {
    reliabilityProfile: {
      patchExposure: 'restricted',
    },
    shadowIntent: {
      intent: 'mixed',
    },
    addomTools: buildTools([
      'read_file',
      'apply_patch',
      'edit_file',
      'write_file',
    ]),
  })

  assert.equal(Boolean(gated.tools.apply_patch), true)
})

test('delegation entry point collapse keeps the compact semantic dispatcher for ordinary turns', () => {
  const collapsed = applyDelegationEntryPointCollapse(buildBaseSelectionForDelegation(), {
    addomTools: buildTools([
      'read_file',
      'delegate_to_agents',
      'delegate_tasks',
    ]),
    shadowIntent: {
      intent: 'mixed',
    },
    userMessage: 'Review the touched auth files and report issues.',
    history: [],
  })

  assert.equal(Boolean(collapsed.tools.delegate_to_agents), false)
  assert.equal(Boolean(collapsed.tools.delegate_tasks), true)
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
  assert.equal(
    collapsed.excludedToolsWithReasons.some((row) => row.toolName === 'delegate_to_agents' && row.reason === 'excluded_due_to_compact_delegation_entry_point'),
    true,
  )
})

test('delegation entry point collapse keeps canonical delegation visibility separate from backend metadata', () => {
  const collapsed = applyDelegationEntryPointCollapse({
    ...buildBaseSelectionForDelegation(),
    delegationBackend: 'addom_moa',
  }, {
    addomTools: buildTools([
      'read_file',
      'delegate_to_agents',
      'delegate_tasks',
    ]),
    shadowIntent: {
      intent: 'mixed',
    },
    userMessage: 'Review the touched auth files and report issues.',
    history: [],
  })

  assert.equal(Boolean(collapsed.tools.delegate_to_agents), false)
  assert.equal(Boolean(collapsed.tools.delegate_tasks), true)
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
})

test('delegation entry point collapse keeps parallel semantic work on the compact dispatcher', () => {
  const collapsed = applyDelegationEntryPointCollapse(buildBaseSelectionForDelegation(), {
    addomTools: buildTools([
      'read_file',
      'delegate_to_agents',
      'delegate_tasks',
    ]),
    shadowIntent: {
      intent: 'delegation',
    },
    userMessage: 'Split this into parallel subagents and fan out the work.',
    history: [],
  })

  assert.equal(Boolean(collapsed.tools.delegate_to_agents), false)
  assert.equal(Boolean(collapsed.tools.delegate_tasks), true)
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
})

test('delegation entry point collapse keeps broad continuation on the compact dispatcher', () => {
  const collapsed = applyDelegationEntryPointCollapse(buildBaseSelectionForDelegation(), {
    addomTools: buildTools([
      'read_file',
      'delegate_to_agents',
      'delegate_tasks',
    ]),
    shadowIntent: {
      intent: 'targeted_edit',
    },
    userMessage: 'Continue with the remaining implementation tasks.',
    history: [],
  })

  assert.equal(Boolean(collapsed.tools.delegate_to_agents), false)
  assert.equal(Boolean(collapsed.tools.delegate_tasks), true)
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
})

test('delegation entry point collapse keeps raw execution internal for explicit configured-role requests', () => {
  const collapsed = applyDelegationEntryPointCollapse(buildBaseSelectionForDelegation(), {
    addomTools: buildTools(['read_file', 'delegate_to_agents', 'delegate_tasks']),
    shadowIntent: { intent: 'delegation' },
    userMessage: 'Use every configured agent role and pin each task to its role key.',
    history: [],
  })

  assert.equal(Boolean(collapsed.tools.delegate_to_agents), false)
  assert.equal(Boolean(collapsed.tools.delegate_tasks), true)
  assert.deepEqual(collapsed.toolExecutionMap, {
    delegate_tasks: 'delegate_to_agents',
  })
})

test('conservative intent narrowing keeps core write and shell tools visible for exploration-only turns', () => {
  const narrowed = applyConservativeIntentNarrowing({
    tools: buildTools([
      'read_file',
      'search_code',
      'write_file',
      'edit_file',
      'run_command',
      'delegate_tasks',
    ]),
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {
      delegate_tasks: 'delegate_to_agents',
    },
  }, {
    addomTools: buildTools([
      'read_file',
      'search_code',
      'write_file',
      'edit_file',
      'run_command',
      'delegate_tasks',
    ]),
    shadowIntent: {
      intent: 'exploration_only',
      confidence: 'medium',
    },
  })

  assert.equal(Boolean(narrowed.tools.read_file), true)
  assert.equal(Boolean(narrowed.tools.search_code), true)
  assert.equal(Boolean(narrowed.tools.write_file), true)
  assert.equal(Boolean(narrowed.tools.edit_file), true)
  assert.equal(Boolean(narrowed.tools.run_command), true)
  assert.equal(Boolean(narrowed.tools.delegate_tasks), true)
})

test('Execute budget policy preserves available capabilities independently of wording', () => {
  const addomTools = buildTools([
    'read_file',
    'search_code',
    'write_file',
    'edit_file',
    'run_command',
    'fetch_page',
    'git_status',
    'git_diff',
    'browser_action',
    'delegate_to_agents',
    'delegate_tasks',
    'apply_patch',
  ])
  const narrowed = applyProviderPromptBudgetToolSurface({
    tools: addomTools,
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }, {
    providerId: 'openrouter',
    promptBudgetProfile: {
      id: 'generic_remote',
      family: 'remote',
      mode: 'execute',
    },
    addomTools,
    shadowIntent: {
      intent: 'exploration_only',
      confidence: 'medium',
    },
    userMessage: 'Inspect this codebase.',
  })

  assert.deepEqual(Object.keys(narrowed.tools).sort(), Object.keys(addomTools).filter(name => name !== 'delegate_to_agents').sort())
  assert.deepEqual(narrowed.toolSurfaceHiddenFamilies, ['delegation'])
})

function buildBaseSelectionForDelegation() {
  return {
    tools: buildTools([
      'read_file',
      'delegate_to_agents',
      'delegate_tasks',
    ]),
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }
}

test('a short reply keeps the tools the earlier request needed', () => {
  const addomTools = buildTools([
    'read_file',
    'run_command',
    'terminal_session_open',
    'terminal_session_write',
    'browser_action',
  ])
  const select = (userMessage, history) => Object.keys(applyProviderPromptBudgetToolSurface({
    tools: addomTools,
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }, {
    providerId: 'anthropic',
    promptBudgetProfile: { id: 'anthropic_strict', family: 'anthropic', mode: 'execute' },
    addomTools,
    shadowIntent: null,
    userMessage,
    history,
  }).tools)

  const history = [
    { role: 'user', content: 'Open an interactive terminal session and start a Node REPL in it.' },
    { role: 'assistant', content: 'Which shell should I use: cmd, powershell or pwsh?' },
  ]
  assert.ok(select('powershell', history).includes('terminal_session_open'))
  assert.ok(select('Carry on from there.', history).includes('terminal_session_open'))

  const unrelated = select('Now write a detailed summary of the import module for the project README file please.', history)
  assert.equal(unrelated.includes('terminal_session_open'), true)
})

test('a terminal open in the thread keeps its controls when the reply does not name it', () => {
  const addomTools = buildTools(['read_file', 'run_command', 'terminal_session_open', 'terminal_session_write'])
  const select = (terminalSessionsOpen) => Object.keys(applyProviderPromptBudgetToolSurface({
    tools: addomTools,
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }, {
    providerId: 'openai',
    promptBudgetProfile: { id: 'openai_default', family: 'openai', mode: 'execute' },
    addomTools,
    shadowIntent: null,
    userMessage: 'send it',
    history: [{ role: 'user', content: 'failed' }, { role: 'assistant', content: 'Use echo instead.' }],
    terminalSessionsOpen,
  }).tools)

  assert.equal(select(false).includes('terminal_session_write'), true)
  assert.ok(select(true).includes('terminal_session_write'))
  assert.ok(select(true).includes('terminal_session_open'))
})

test('a delegation turn can apply the staged agent changes it receives', () => {
  const addomTools = buildTools(['read_file', 'write_file', 'delegate_tasks', 'agent_catalog', 'apply_artifact_revision'])
  const select = (userMessage, history = []) => Object.keys(applyProviderPromptBudgetToolSurface({
    tools: addomTools,
    toolSurfaceKind: 'addom_native',
    toolSurfaceComponents: ['addom_native'],
    mixedToolSurfaceDetected: false,
    removedAddomToolNames: [],
    excludedToolsWithReasons: [],
    toolExecutionMap: {},
  }, {
    providerId: 'anthropic',
    promptBudgetProfile: { id: 'anthropic_strict', family: 'anthropic', mode: 'execute' },
    addomTools,
    shadowIntent: null,
    userMessage,
    history,
  }).tools)

  assert.ok(select('Delegate these two tasks to agents and apply what is correct.').includes('apply_artifact_revision'))
  const stagedHistory = [{
    role: 'tool',
    content: [{ type: 'tool-result', toolName: 'delegate_tasks', output: '<delegation state="completed">\n<staged_changes>\n- a.js by Test Author: revision a_1\n</staged_changes>\n</delegation>' }],
  }]
  assert.ok(select('Go ahead.', stagedHistory).includes('apply_artifact_revision'))
  assert.ok(select('Explain this function.').includes('apply_artifact_revision'))
})
