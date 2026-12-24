import test from 'node:test'
import assert from 'node:assert/strict'

import {
  appendOutput,
  formatFailureOutput,
  formatSuccessOutput,
} from '../../src/main/tools/command-tools-core.mjs'

test('appendOutput tracks truncation stats and tail preview metadata', () => {
  const state = { text: '', truncated: false }
  appendOutput(state, 'line-1\nline-2\n', 10)
  appendOutput(state, 'line-3\nline-4\n', 10)

  assert.equal(state.truncated, true)
  assert.equal(state.text.length, 10)
  assert.equal(state.maxChars, 10)
  assert.ok(Number(state.totalChars) > state.text.length)
  assert.ok(Number(state.newlineCount) >= 2)
  assert.match(String(state.tailPreview || ''), /line-4/)
})

test('formatSuccessOutput includes truncation summary with tail preview and custom max label', () => {
  const stdoutState = { text: '', truncated: false }
  const stderrState = { text: '', truncated: false }
  appendOutput(stdoutState, 'alpha\nbeta\ngamma\ndelta\n', 8)
  appendOutput(stdoutState, 'tail-a\ntail-b\n', 8)
  appendOutput(stderrState, '', 8)

  const output = formatSuccessOutput(stdoutState, stderrState)
  assert.match(output, /stdout:\n/)
  assert.match(output, /\[stdout truncated at 8 chars\]/)
  assert.match(output, /Hint: Command output was truncated to protect context usage\./)
  assert.match(output, /Truncation summary:/)
  assert.match(output, /stdout: captured 8 \/ \d+ chars/)
  assert.match(output, /tail preview/)
  assert.match(output, /tail-b/)
})

test('formatFailureOutput summarizes truncated stderr independently', () => {
  const stdoutState = { text: '', truncated: false }
  const stderrState = { text: '', truncated: false }
  appendOutput(stdoutState, 'ok\n', 100)
  appendOutput(stderrState, 'err-1\nerr-2\nerr-3\n', 6)
  appendOutput(stderrState, 'final-error-line\n', 6)

  const output = formatFailureOutput(stdoutState, stderrState)
  assert.match(output, /stdout:\nok/)
  assert.match(output, /stderr:\n/)
  assert.match(output, /\[stderr truncated at 6 chars\]/)
  assert.match(output, /Truncation summary:/)
  assert.match(output, /stderr: captured 6 \/ \d+ chars/)
  assert.match(output, /final-error-line/)
})

test('final command output strips split colour and hyperlink controls without changing captured diagnostics', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  const esc = String.fromCharCode(27), csi = String.fromCharCode(155)
  const raw = esc + '[31merror: café' + esc + '[0m\n' + csi + '32m測試' + csi + '0m'
  appendOutput(stdout, esc + ']8;;https://example.com' + esc + '\\link' + esc + ']8;;' + esc + '\\')
  appendOutput(stderr, raw.slice(0, 2)); appendOutput(stderr, raw.slice(2))
  for (const format of [formatSuccessOutput, formatFailureOutput]) {
    const result = format(stdout, stderr)
    assert.match(result, /stdout:\nlink/)
    assert.match(result, /stderr:\nerror: café\n測試/)
    assert.equal(result.includes(esc), false)
    assert.equal(result.includes(csi), false)
  }
  assert.equal(stderr.text, raw)
})

test('truncation previews and cut control sequences stay plain text', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  const esc = String.fromCharCode(27)
  appendOutput(stderr, 'abc' + esc + '[31mfirst\n' + esc + '[32mfinal error' + esc + '[0m', 6)
  for (const format of [formatSuccessOutput, formatFailureOutput]) {
    const result = format(stdout, stderr)
    assert.match(result, /final error/)
    assert.equal(result.includes(esc), false)
    assert.match(result, /truncated at 6 chars/)
  }
})

test('the result keeps the last frame of a progress line and text after a cursor save', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  const esc = String.fromCharCode(27)
  appendOutput(stdout, 'starting\n\r' + esc + '[Kbuild 10%\r' + esc + '[Kbuild 100%\n')
  appendOutput(stdout, esc + '[1G' + esc + '[2K| checking' + esc + '[1G' + esc + '[2K' + esc + '7checked' + esc + '8\n')
  for (const format of [formatSuccessOutput, formatFailureOutput]) {
    assert.equal(format(stdout, stderr), 'stdout:\nstarting\nbuild 100%\nchecked')
  }
})

test('one very long output line is cleaned in linear time', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  appendOutput(stdout, '{"items":[' + '1,'.repeat(100_000) + '0]}\r\n')
  const started = performance.now()
  const result = formatSuccessOutput(stdout, stderr)
  assert.ok(performance.now() - started < 500, 'formatting a 200K-character line must not take seconds')
  assert.match(result, /^stdout:\n\{"items":\[1,1,/)
})

test('a cut tail preview starts at its first full line, without escape leftovers', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  const esc = String.fromCharCode(27)
  const filler = ('x'.repeat(30) + '\n').repeat(80)
  appendOutput(stderr, filler + esc + '[31mlong red line that the preview cuts' + esc + '[0m\nfinal error\n', 100)
  const result = formatFailureOutput(stdout, stderr)
  assert.match(result, /final error/)
  assert.doesNotMatch(result, /\d+m|\[0m/)
})

test('a truncated output that is one long line keeps its tail preview', () => {
  const stdout = { text: '', truncated: false }, stderr = { text: '', truncated: false }
  appendOutput(stdout, '{"data":"' + 'z'.repeat(5_000) + '"}\n', 100)
  const result = formatSuccessOutput(stdout, stderr)
  assert.match(result, /tail preview \(1 line\):\n {4}z+"\}/)
})
