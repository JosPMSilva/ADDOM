import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import { executeProviderModelStream, finalizeProviderModelRound } from '../../src/main/chat/chat-stream-model-step.mjs'
import { isApplicationNoticeMessage } from '../../src/common/chat/turn-user-message.mjs'

const screenshotPath = path.join(os.tmpdir(), 'addom-browser-screenshots', 'private-screenshot-fixture.jpg')
const tools = { show_file: {}, read_file: {} }
const callText = `show_file{path: ${JSON.stringify(screenshotPath)}, caption: "Price"}`

async function stream(text, { providerId = 'ollama', toolCalls = [], fail = false } = {}) {
  const sent = [], saved = []
  const run = executeProviderModelStream({ providerId, model: 'fixture', tools,
    history: [{ role: 'user', content: 'Show the screenshot.' }], options: {},
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: (kind, payload) => saved.push({ kind, payload }),
    createStreamWithTools: async (_provider, _key, _history, _options, onText) => {
      for (let index = 0; index < text.length; index += 7) onText(text.slice(index, index + 7))
      if (providerId === 'ollama' && text.includes('private-screenshot-fixture')) {
        assert.doesNotMatch(JSON.stringify(sent), /private-screenshot-fixture/,
          'possible call arguments must be checked before they reach the viewport')
      }
      if (fail) throw Object.assign(new Error('fixture disconnected'), { partialAssistantText: text })
      return { text, toolCalls, reasoning: '', usage: null, stopReason: 'stop' }
    },
  })
  return { run, sent, saved }
}

test('a textual Ollama tool call never reaches live or saved output, including chunk boundaries', async () => {
  const jsonCall = JSON.stringify({ name: 'show_file', arguments: { path: screenshotPath } })
  for (const text of [callText, callText.slice(0, -1), `Here is the screenshot.\n${callText}`, jsonCall, jsonCall.slice(0, -1)]) {
    const { run, sent, saved } = await stream(text)
    const result = await run
    assert.equal(result.text, '')
    assert.equal(result.textualToolCallName, 'show_file')
    assert.deepEqual(result.toolCalls, [], 'text never becomes executable authority')
    assert.doesNotMatch(JSON.stringify({ sent, saved, result }), /private-screenshot-fixture/)
  }
})

test('ordinary prose and code examples survive; cloud text is unchanged', async () => {
  for (const [text, providerId] of [['The price is €79.98.', 'ollama'],
    ['Example: `show_file{path: "example.png"}`', 'ollama'],
    ['```js\nshow_file{path: "example.png"}\n```', 'ollama'],
    ['custom_tool{key: "value"}', 'ollama'], [callText, 'openai']]) {
    const { run, sent } = await stream(text, { providerId })
    const result = await run
    assert.equal(result.text, text)
    assert.equal(result.textualToolCallName, undefined)
    assert.equal(sent.filter(row => row.channel === 'chat:chunk').map(row => row.payload.chunk || '').join(''), text)
  }
})

test('interruptions cannot persist unchecked textual calls as partial answers', async () => {
  const { run, sent, saved } = await stream(callText, { fail: true })
  let failure
  try { await run } catch (error) { failure = error }
  assert.ok(failure)
  assert.doesNotMatch(JSON.stringify({ sent, saved, partial: failure.partialAssistantText }), /private-screenshot-fixture/)
})

test('a genuine structured tool call remains executable while its duplicate textual form is withheld', async () => {
  const toolCalls = [{ id: 'show-fixture', name: 'show_file', input: { path: screenshotPath } }]
  const { run, sent, saved } = await stream(callText, { toolCalls })
  const result = await run
  assert.deepEqual(result.toolCalls, toolCalls)
  assert.equal(result.text, '')
  assert.equal(result.textualToolCallName, undefined)
  assert.doesNotMatch(JSON.stringify({ sent, saved }), /private-screenshot-fixture/)
})

test('safe partial Ollama answers survive interruption', async () => {
  const { run, sent } = await stream('The verified price is €79.98.', { fail: true })
  await assert.rejects(run, error => error.partialAssistantText === 'The verified price is €79.98.')
  assert.equal(sent.filter(row => row.channel === 'chat:chunk').map(row => row.payload.chunk).join(''), 'The verified price is €79.98.')
})

test('one corrective round is requested without replaying private text, then a repeated mistake fails plainly', () => {
  const history = [], loop = {}, failures = []
  const options = {
    providerId: 'ollama', loop, history, errorDiagnostics: {},
    streamResult: { text: '', textualToolCallName: 'show_file', toolCalls: [], usage: null },
    finalizeRoundWithoutTools: () => assert.fail('Malformed text is not an answer'),
    commitFailureTurn: failure => failures.push(failure),
  }
  const first = finalizeProviderModelRound(options)
  assert.equal(first.shouldBreakRoundLoop, false)
  assert.match(JSON.stringify(history), /show_file.*structured tool/i)
  assert.equal(isApplicationNoticeMessage(history[0]), true, 'a protocol correction is not a new user request')
  assert.doesNotMatch(JSON.stringify(history), /private-screenshot-fixture/)
  const second = finalizeProviderModelRound(options)
  assert.equal(second.shouldBreakRoundLoop, true)
  assert.equal(failures.length, 1)
  assert.equal(failures[0].reason, 'textual_tool_call')
})

test('braces that cannot become a call stream while the reply is still streaming', async () => {
  const text = 'Inline $e^{i\\pi} + 1 = 0$ and a block:\n\n$$\n\\text{score}(d) = \\frac{1}{n}\n$$\n\nThe set {1, 2} and `{"a": 1}`, then:\n\n```js\nconst config = { name: "x" }\n```\n'
  let streamedBeforeSettle = ''
  const sent = []
  const run = executeProviderModelStream({ providerId: 'ollama', model: 'fixture', tools,
    history: [{ role: 'user', content: 'Show math.' }], options: {},
    send: (channel, payload) => sent.push({ channel, payload }),
    persistTimelineEvent: () => {},
    createStreamWithTools: async (_provider, _key, _history, _options, onText) => {
      for (let index = 0; index < text.length; index += 7) onText(text.slice(index, index + 7))
      streamedBeforeSettle = sent.filter(row => row.channel === 'chat:chunk').map(row => row.payload.chunk || '').join('')
      return { text, toolCalls: [], reasoning: '', usage: null, stopReason: 'stop' }
    },
  })
  const result = await run
  assert.equal(streamedBeforeSettle, text)
  assert.equal(result.text, text)
})
