import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createCommandOutputDecoder, readWindowsOemEncoding } from '../../src/main/tools/command-output-decoder.mjs'
import { readBackgroundCommandOutput } from '../../src/main/tools/command-tools-background.mjs'
import { runCommand } from '../../src/main/tools/command-tools-runner.mjs'
import { buildShellCandidates, createCommandEnv } from '../../src/main/tools/command-tools-core.mjs'

function singleByteEncoding(changes = {}) {
  return { codePage: 850, singleByteChars: Array.from({ length: 256 }, (_, byte) => changes[byte] || String.fromCharCode(byte)).join('') }
}
const oem850 = singleByteEncoding({ 0x82: 'é', 0xa0: 'á', 0xa1: 'í', 0xc6: 'ã', 0xe4: 'õ' })

async function readJobOutputWhenClosed(jobId) {
  const deadline = Date.now() + 15_000
  for (;;) {
    const read = readBackgroundCommandOutput(jobId)
    assert.ok(read, `no background job ${jobId}`)
    if (read.closed) return read.output
    assert.ok(Date.now() < deadline, `background job ${jobId} did not end: ${read.output}`)
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
}

test('invalid UTF8 CMD bytes use the configured OEM mapping', () => {
  const decoder = createCommandOutputDecoder(oem850)
  assert.equal(decoder.write(Buffer.from([0x4e, 0xc6, 0x6f, 0x20, 0x66, 0x6f, 0x69, 0x20, 0x70, 0x6f, 0x73, 0x73, 0xa1, 0x76, 0x65, 0x6c])), 'Não foi possível')
  assert.equal(decoder.end(), '')
  const otherCodePage = createCommandOutputDecoder(singleByteEncoding({ 0x82: 'Ж' }))
  assert.equal(otherCodePage.end(Buffer.from([0x82])), 'Ж')
})

test('valid UTF8 subprocess output survives every multibyte chunk boundary', () => {
  const text = 'café, ação, 😀, 中, €\n'
  const bytes = Buffer.from(text)
  for (let split = 0; split <= bytes.length; split += 1) {
    const decoder = createCommandOutputDecoder(oem850)
    assert.equal(decoder.write(bytes.subarray(0, split)) + decoder.write(bytes.subarray(split)) + decoder.end(), text, `split ${split}`)
  }
  const decoder = createCommandOutputDecoder(oem850)
  assert.equal([...bytes].map((byte) => decoder.write(Buffer.from([byte]))).join('') + decoder.end(), text)
})

test('OEM errors and UTF8 output can coexist in one stream without a global encoding switch', () => {
  const bytes = Buffer.concat([Buffer.from('UTF8: café 😀\n'), Buffer.from([0x4e, 0xc6, 0x6f, 0x20, 0x82, 0x0a]), Buffer.from('UTF8: ação\n')])
  for (let split = 0; split <= bytes.length; split += 1) {
    const decoder = createCommandOutputDecoder(oem850)
    assert.equal(decoder.write(bytes.subarray(0, split)) + decoder.write(bytes.subarray(split)) + decoder.end(), 'UTF8: café 😀\nNão é\nUTF8: ação\n')
  }
  assert.equal(createCommandOutputDecoder(oem850).end(Buffer.from([0xc6])), 'ã')
})

test('double-byte OEM fallback and ordinary UTF8 decoding retain split sequences', () => {
  const dbcs = createCommandOutputDecoder({ codePage: 932, webName: 'shift_jis' })
  assert.equal(dbcs.write(Buffer.from([0x82])), '')
  assert.equal(dbcs.write(Buffer.from([0xa0])), 'あ')
  assert.equal(dbcs.end(), '')
  const utf8 = createCommandOutputDecoder()
  assert.equal(utf8.write(Buffer.from([0xf0, 0x9f])), '')
  assert.equal(utf8.end(Buffer.from([0x98, 0x80])), '😀')
})

test('real CMD invalid-path output is decoded identically in live and final results', { skip: process.platform !== 'win32', timeout: 30_000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-cmd-encoding-'))
  t.after(() => {
    const resolved = path.resolve(root)
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()))
    assert.match(path.basename(resolved), /^addom-cmd-encoding-/)
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
  })
  const command = 'dir .\\missing-directory'
  const candidate = buildShellCandidates('cmd')[0]
  const child = spawn(candidate.bin, candidate.args(command), { cwd: root, windowsHide: true, windowsVerbatimArguments: true, env: createCommandEnv() })
  const stderr = []
  child.stderr.on('data', (data) => stderr.push(data))
  const [code] = await once(child, 'close')
  assert.notEqual(code, 0)
  const encoding = await readWindowsOemEncoding()
  assert.ok(Number.isInteger(encoding?.codePage))
  const expectedDecoder = createCommandOutputDecoder(encoding)
  const expected = expectedDecoder.end(Buffer.concat(stderr)).trim()
  assert.ok(expected)
  assert.doesNotMatch(expected, /\uFFFD/)
  const live = []
  const completed = await runCommand(root, { command, shell: 'cmd' }, { onOutputChunk: event => live.push(event) })
  assert.ok(completed.includes(expected), completed)
  assert.doesNotMatch(completed, /\uFFFD/)
  assert.match(completed, /Command exited with code/)
  assert.equal(live.filter((event) => event.stream === 'stderr').map((event) => event.chunk).join('').trim(), expected)
  const backgroundLive = []
  const backgroundCompleted = await runCommand(root, { command, shell: 'cmd', background: true }, { onOutputChunk: event => backgroundLive.push(event) })
  const backgroundLiveError = backgroundLive.filter((event) => event.stream === 'stderr').map((event) => event.chunk).join('').trim()
  // A command that outlives the startup wait (a busy machine) is reported as started, and the rest of
  // its output goes to the job instead of the live events.
  const startedJobId = /^Background command started \[job ([^\]]+)\]/.exec(backgroundCompleted)?.[1]
  const backgroundOutput = startedJobId ? await readJobOutputWhenClosed(startedJobId) : backgroundCompleted
  assert.ok(backgroundOutput.includes(expected), backgroundOutput)
  assert.doesNotMatch(backgroundOutput, /\uFFFD/)
  if (startedJobId) {
    assert.ok(expected.startsWith(backgroundLiveError), backgroundLiveError)
  } else {
    assert.match(backgroundCompleted, /Background command exited with code/)
    assert.equal(backgroundLiveError, expected)
  }

  const unicode = 'café, ação, 😀, 中, €\n'
  fs.writeFileSync(path.join(root, 'unicode.cjs'), `const bytes = Buffer.from(${JSON.stringify(unicode)}); let index = 0; const timer = setInterval(() => { process.stdout.write(bytes.subarray(index, ++index)); if (index === bytes.length) clearInterval(timer) }, 5)`)
  const unicodeLive = []
  const result = await runCommand(root, { command: 'node unicode.cjs', shell: 'cmd' }, { onOutputChunk: (event) => unicodeLive.push(event) })
  assert.ok(result.includes(unicode.trim()), result)
  assert.equal(unicodeLive.filter((event) => event.stream === 'stdout').map((event) => event.chunk).join(''), unicode)
})
