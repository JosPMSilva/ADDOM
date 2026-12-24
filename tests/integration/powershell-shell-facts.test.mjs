import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createPowerShellErrorStreamDecoder } from '../../src/main/tools/powershell-shell-facts.mjs'
import { buildShellCandidates } from '../../src/main/tools/command-tools-core.mjs'
import { normalizeAgentToolOutcome } from '../../src/common/agents/agent-tool-outcome.mjs'
import { MAX_COMMAND_LENGTH } from '../../src/main/tools/command-tools-policy.mjs'

const xml = '#< CLIXML\r\n<Objs Version="1.1.0.1"><Obj S="progress"><MS><S>progress</S></MS></Obj><S S="warning">warning_x000A_</S><S S="Error">localized &lt;error&gt; _x005F_x1234__x000A_</S></Objs>'
test('structured host stream tags survive arbitrary chunking and never classify plain stderr', () => {
  for (const width of [1, 2, 7, 50, xml.length]) {
    const decoder = createPowerShellErrorStreamDecoder()
    const source = 'native diagnostic\n' + xml + 'tail'
    let text = ''
    for (let i = 0; i < source.length; i += width) text += decoder.write(source.slice(i, i + width))
    text += decoder.end()
    assert.equal(decoder.hasErrors, true)
    assert.equal(text, 'native diagnostic\nwarning\nlocalized <error> _x1234_\ntail')
  }
  const plain = createPowerShellErrorStreamDecoder()
  assert.equal(plain.write('error failed fatal') + plain.end(), 'error failed fatal')
  assert.equal(plain.hasErrors, false)
  assert.equal(normalizeAgentToolOutcome({ shellErrorStream: true }).shellErrorStream, true)
})

for (const shell of process.platform === 'win32' ? buildShellCandidates('powershell') : []) {
  if (spawnSync(shell.bin, ['-NoProfile', '-Command', 'exit 0']).error) continue
  test(`${shell.label} starts full-length Unicode commands and preserves structured errors and native exits`, () => {
    for (const character of ['é', 'Ж', '漢']) {
      const prefix = "$sample = @'\r\n"
      const suffix = "\r\n'@\r\nWrite-Error 'earlier'; Write-Output ('started:' + $sample.Length); node -e \"process.exit(7)\""
      const payload = character.repeat(MAX_COMMAND_LENGTH - prefix.length - suffix.length)
      const command = prefix + payload + suffix
      assert.equal(command.length, MAX_COMMAND_LENGTH)
      const result = spawnSync(shell.bin, shell.args(command, { structuredErrors: true }), { encoding: 'utf8', timeout: 15000 })
      assert.equal(result.error?.code, undefined, result.error?.message)
      assert.equal(result.status, 7, result.stderr)
      assert.match(result.stdout, new RegExp(`started:${payload.length}\\b`))
      const decoder = createPowerShellErrorStreamDecoder()
      decoder.write(result.stderr); decoder.end()
      assert.equal(decoder.hasErrors, true)
    }
  })
  test(`${shell.label} reports uncaught cmdlet errors structurally, without caught errors or native stderr`, () => {
    for (const [command, errors] of [
      [`'{"":1}' | ConvertFrom-Json; Write-Output ok`, true],
      [`try { '{"":1}' | ConvertFrom-Json -ErrorAction Stop } catch {}; Write-Output ok`, false],
      [`node -e "console.error('native diagnostic')"; Write-Output ok`, false],
    ]) {
      const result = spawnSync(shell.bin, shell.args(command, { structuredErrors: true }), { encoding: 'utf8', timeout: 15000 })
      assert.equal(result.status, 0, result.stderr)
      const decoder = createPowerShellErrorStreamDecoder()
      const text = decoder.write(result.stderr) + decoder.end()
      assert.equal(decoder.hasErrors, errors, command + '\n' + text)
      assert.doesNotMatch(text, /CLIXML|<Objs/)
      assert.match(result.stdout, /ok/)
    }
  })
}


test('an oversized unfinished diagnostic stays bounded and preserves its failure fact and later text', () => {
  const decoder = createPowerShellErrorStreamDecoder()
  const first = decoder.write('#< CLIXML\n<Objs Version="1"><S S="Error">' + 'x'.repeat(1_100_000))
  const rest = decoder.write('</S></Objs>native tail') + decoder.end()
  assert.equal(decoder.hasErrors, true)
  assert.ok(first.length < 10000)
  assert.match(first, /diagnostic truncated/)
  assert.equal(rest, 'native tail')
})
