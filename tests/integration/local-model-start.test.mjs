import '../helpers/network-guard.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

import { executeProviderModelStream } from '../../src/main/chat/chat-stream-model-step.mjs'
import useLocalModelStartStore from '../../src/renderer/store/useLocalModelStartStore.js'
import { watchLocalModelStart } from '../../src/main/chat/local-model-start.mjs'

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (ready) => { for (let i = 0; i < 200 && !ready(); i += 1) await pause(5) }
const listed = { models: [{ name: 'qwen:4b', context_length: 4096 }] }

function watch(options = {}) {
  const phases = []
  const stop = watchLocalModelStart({ providerId: 'ollama', model: 'qwen:4b', quietMs: 5, pollMs: 5,
    onPhase: (phase) => phases.push(phase), fetchJson: async () => listed, ...options })
  return { phases, stop }
}

test('a local model is shown loading, then reading, until its first output', async () => {
  // The server does not answer while the model loads, then lists other models, then this one.
  const answers = [new Error('timed out'), { models: [] }, listed]
  const { phases, stop } = watch({ fetchJson: async () => {
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (answer instanceof Error) throw answer
    return answer
  } })
  await until(() => phases.length === 2)
  assert.deepEqual(phases, ['loading', 'reading'])
  stop()
  stop()
  assert.deepEqual(phases, ['loading', 'reading', ''])
})

test('a quick answer, a cloud model and a cloud provider show nothing', async () => {
  let asked = 0
  const fetchJson = async () => { asked += 1; return listed }
  const quick = watch({ quietMs: 1000, fetchJson })
  quick.stop()
  const cloudModel = watch({ model: 'qwen:480b-cloud', fetchJson })
  const cloudProvider = watch({ providerId: 'openai', fetchJson })
  await pause(30)
  cloudModel.stop()
  cloudProvider.stop()
  assert.equal(asked, 0)
  assert.deepEqual([...quick.phases, ...cloudModel.phases, ...cloudProvider.phases], [])
})

test('an answer that arrives after the request ended changes nothing', async () => {
  let answer
  const { phases, stop } = watch({ fetchJson: () => new Promise((resolve) => { answer = resolve }) })
  await until(() => answer)
  stop()
  answer(listed)
  await pause(10)
  assert.deepEqual(phases, [])
})

test('a thread shows its own phase, and output or the end of the request clears it', () => {
  const { setPhase } = useLocalModelStartStore.getState()
  setPhase('one', 'loading')
  setPhase('two', 'reading')
  setPhase('one', '')
  assert.deepEqual(useLocalModelStartStore.getState().phases, { one: '', two: 'reading' })
})

test('a model request that answers at once sends no start phase', async () => {
  const sent = []
  await executeProviderModelStream({
    providerId: 'ollama', apiKey: '', history: [{ role: 'user', content: 'hello' }], options: { model: 'qwen:4b', tools: {} },
    activeThreadId: 'thread', activeTurnId: 'turn', tools: {}, round: 1, model: 'qwen:4b',
    send: (channel) => sent.push(channel), persistTimelineEvent: () => {}, sendNotice: () => {},
    createStreamWithTools: async (_provider, _key, _history, _options, onText) => {
      onText('Hi')
      return { stopReason: 'stop', text: 'Hi', toolCalls: [], usage: null }
    },
  })
  assert.equal(sent.includes('chat:local-model-start'), false)
})
