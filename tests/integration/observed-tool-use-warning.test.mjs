import test from 'node:test'
import assert from 'node:assert/strict'

import { resolveModelToolWarning } from '../../src/renderer/components/chat/provider-model-selector-view-model.mjs'
import { observedToolModelKey, useObservedToolModels } from '../../src/renderer/store/chat/observed-tool-models.mjs'

const ollama = { id: 'ollama', authMethod: 'none', models: [{ id: 'gemma4:26b' }] }

test('an unverified model stops warning once it has completed a tool call', () => {
  assert.equal(resolveModelToolWarning(ollama, 'gemma4:26b', 'execute'), 'toolsUnverified')
  assert.equal(resolveModelToolWarning(ollama, 'gemma4:26b', 'execute', { toolUseObserved: true }), '')
})

test('observed use never hides a model known to lack tools', () => {
  const noTools = { id: 'ollama', authMethod: 'none', models: [{ id: 'tiny', supportsTools: false }] }
  assert.equal(resolveModelToolWarning(noTools, 'tiny', 'execute', { toolUseObserved: true }), 'toolsUnavailable')
})

test('tool use is remembered per provider and model', () => {
  const { markToolUse } = useObservedToolModels.getState()
  markToolUse('Ollama', 'gemma4:26b')
  markToolUse('', 'gemma4:26b')
  const { keys } = useObservedToolModels.getState()
  assert.equal(keys[observedToolModelKey('ollama', 'gemma4:26b')], true)
  assert.equal(keys[observedToolModelKey('lmstudio', 'gemma4:26b')], undefined)
  assert.equal(Object.keys(keys).length, 1)
})

test('a model seen using tools stays verified after the window reloads', async () => {
  const stored = new Map()
  const previousWindow = globalThis.window
  globalThis.window = { localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)) } }
  try {
    const first = await import('../../src/renderer/store/chat/observed-tool-models.mjs?session=first')
    assert.deepEqual(first.useObservedToolModels.getState().keys, {})
    first.useObservedToolModels.getState().markToolUse('ollama', 'gemma4:26b')
    const reloaded = await import('../../src/renderer/store/chat/observed-tool-models.mjs?session=reloaded')
    assert.equal(reloaded.useObservedToolModels.getState().keys[observedToolModelKey('ollama', 'gemma4:26b')], true)
    stored.set([...stored.keys()][0], 'not json')
    const damaged = await import('../../src/renderer/store/chat/observed-tool-models.mjs?session=damaged')
    assert.deepEqual(damaged.useObservedToolModels.getState().keys, {}, 'unreadable storage starts empty')
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
  }
})
