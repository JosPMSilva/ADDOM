import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { buildExecutionEvidenceSections } from '../../src/renderer/components/chat/execution-evidence-view-model.mjs'
import { extractRunCommandMeta } from '../../src/main/chat/tool-event-mapper.mjs'
import { keepOutputEnds } from '../../src/common/terminal/command-output-preview.mjs'

import {
  createTrustedCommandSafetyOverride,
  runCommand,
} from '../../src/main/tools/command-tools-runner.mjs'

test('runCommand forwards live stdout chunks through the host runner callback', async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-live-output-'))
  const seen = []

  try {
    const result = await runCommand(projectRoot, {
      command: 'echo hello',
      cwd: '.',
      shell: 'auto',
      timeout_ms: 5000,
      background: false,
    }, {
      runWithCandidateImpl: async (_candidate, options = {}) => {
        options.onOutputChunk?.({
          stream: 'stdout',
          chunk: 'partial output',
          emittedAt: 123,
        })
        return 'stdout:\nhello'
      },
      onOutputChunk: (payload) => seen.push(payload),
    })

    assert.equal(result, 'stdout:\nhello')
    assert.deepEqual(seen, [{
      stream: 'stdout',
      chunk: 'partial output',
      emittedAt: 123,
    }])
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('runCommand accepts workdir as a compatibility alias for cwd', async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-workdir-alias-'))
  const nestedPath = path.join(projectRoot, 'nested')
  fs.mkdirSync(nestedPath, { recursive: true })

  try {
    const result = await runCommand(projectRoot, {
      command: 'echo alias',
      workdir: 'nested',
      shell: 'auto',
      timeout_ms: 5000,
      background: false,
    }, {
      runWithCandidateImpl: async (_candidate, options = {}) => {
        assert.equal(options.cwd, nestedPath)
        return 'stdout:\nalias'
      },
    })

    assert.equal(result, 'stdout:\nalias')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

test('runCommand accepts an absolute cwd outside the workspace when host full access is already approved', async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-host-cwd-root-'))
  const externalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-host-cwd-external-'))

  try {
    const result = await runCommand(projectRoot, {
      command: 'echo host-cwd',
      cwd: externalRoot,
      shell: 'auto',
      timeout_ms: 5000,
      background: false,
    }, {
      commandSafetyOverride: createTrustedCommandSafetyOverride({
        hostFullAccessApproved: true,
        allowHostFullAccessForThisCommand: true,
      }),
      runWithCandidateImpl: async (_candidate, options = {}) => {
        assert.equal(options.cwd, externalRoot)
        return 'stdout:\nhost-cwd'
      },
    })

    assert.equal(result, 'stdout:\nhost-cwd')
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
    fs.rmSync(externalRoot, { recursive: true, force: true })
  }
})

test('an oversized live chunk keeps its end, where a failure line shows', async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-live-output-'))
  fs.writeFileSync(path.join(projectRoot, 'long.mjs'), "process.stdout.write('x'.repeat(5000) + String.fromCharCode(10) + 'FAIL: 1 test failed' + String.fromCharCode(10))\n")
  const seen = []
  try {
    await runCommand(projectRoot, { command: 'node long.mjs', cwd: '.', shell: 'auto', timeout_ms: 20_000, background: false }, {
      onOutputChunk: (payload) => seen.push(payload),
    })
    const text = seen.map((payload) => payload.chunk).join('')
    assert.match(text, /\.\.\.\[chunk truncated\]/)
    assert.match(text, /FAIL: 1 test failed/)
    assert.ok(seen.every((payload) => payload.chunk.length < 2_100))
  } finally {
    fs.rmSync(projectRoot, { recursive: true, force: true })
  }
})

for (const escape of ['osc', 'csi', 'split-osc']) test(`oversized live ${escape} output retains the failure in the actual step view`, async () => {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-live-escape-'))
  const seen = []
  const prefix = escape === 'csi' ? '\u001b[' + '1;'.repeat(750) + 'm' : '\u001b]title;' + 'z'.repeat(1500) + '\u0007'
  const rest = 'x'.repeat(15000) + '\nFAIL: escaped output\n'
  const script = escape === 'split-osc'
    ? `process.stdout.write(${JSON.stringify(prefix.slice(0, 50))}); setTimeout(() => process.stdout.write(${JSON.stringify(prefix.slice(50) + rest)}), 100)`
    : `process.stdout.write(${JSON.stringify(prefix + rest)})`
  fs.writeFileSync(path.join(projectRoot, 'escape.mjs'), script)
  try {
    await runCommand(projectRoot, { command: 'node escape.mjs', shell: 'auto', timeout_ms: 20000 }, {
      onOutputChunk: payload => seen.push(payload),
    })
    const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
      outputs: seen.map((payload, index) => ({ eventId: String(index), stream: payload.stream, detail: payload.chunk })),
    } })
    const output = sections.filter(section => section.key.startsWith('output:')).map(section => section.value).join('\n')
    assert.match(output, /FAIL: escaped output/)
    assert.equal(output.includes('\u001b'), false)
    assert.doesNotMatch(output, /title;|zzzz/)
  } finally { fs.rmSync(projectRoot, { recursive: true, force: true }) }
})

test('the saved output preview keeps the failure line that a reload rebuilds the step from', () => {
  const lines = Array.from({ length: 120 }, (_, index) => `line ${index}`).join('\n')
  const stdout = `${lines}\n${JSON.stringify({ data: 'z'.repeat(15000) })}\nFAIL: 1 test failed`
  const result = `Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\n${stdout}\n\nShell hints:\n- model-facing hint`
  const meta = extractRunCommandMeta(result, { command: 'node many-lines.mjs' }, true)
  assert.ok(meta.stdoutPreview.length <= 8_000)
  assert.match(meta.stdoutPreview, /^line 0\n/)
  assert.match(meta.stdoutPreview, /\.\.\.\[output truncated\]/)
  assert.match(meta.stdoutPreview, /FAIL: 1 test failed$/)
  assert.doesNotMatch(meta.stdoutPreview, /Shell hints|model-facing/)
  const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
    outputs: [{ eventId: 'saved', stream: 'stdout', detail: meta.stdoutPreview }], result, exitCode: 1,
  } })
  const output = sections.find(section => section.key.startsWith('output:'))?.value || ''
  assert.match(output, /FAIL: 1 test failed/)
  assert.equal(sections.some(section => section.key === 'result'), true, 'unmatched runner hints remain available')
  const repeatedOnly = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
    outputs: [{ stream: 'stdout', detail: meta.stdoutPreview }], exitCode: 1,
    result: `Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\n${stdout}`,
  } })
  assert.equal(repeatedOnly.some(section => section.key === 'result'), false)
  assert.equal(extractRunCommandMeta('stdout:\nok', {}).stdoutPreview, 'ok')
})

test('output previews stay bounded for short budgets and retain single-line tails', () => {
  const text = `${'x'.repeat(12_000)}FAIL\n`
  for (const max of [0, 8, 32, 1_500, 8_000]) {
    const preview = keepOutputEnds(text, max)
    assert.ok(preview.length <= max)
    if (max >= 8) assert.match(preview, /FAIL\n$/)
  }
  assert.equal(keepOutputEnds('short'), 'short')
})

test('a program printing hint headings cannot hide its later diagnostic after reload', () => {
  for (const heading of ['Hints', 'Shell hints']) {
    const result = `Tool error: Command failed with exit code 1 (pwsh).\n\nstdout:\nok\n\n${heading}:\n- program diagnostic\nFAIL: diagnostic must survive`
    const meta = extractRunCommandMeta(result, {}, true)
    const sections = buildExecutionEvidenceSections({ toolKind: 'command', evidence: {
      result, exitCode: 1, outputs: [{ stream: 'stdout', detail: meta.stdoutPreview }],
    } })
    assert.ok(sections.some(({ value }) => value.includes('FAIL: diagnostic must survive')))
  }
})
