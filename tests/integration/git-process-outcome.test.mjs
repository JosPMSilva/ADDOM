import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'

test('Git commits allow hooks more time and report timeout and termination facts', async (t) => {
  const calls = []
  let failure = null
  let elapsed = 0
  let advance = 0
  t.mock.method(performance, 'now', () => elapsed)
  const execute = () => {}
  execute[promisify.custom] = async (_file, args, options) => {
    calls.push({ args, options })
    elapsed += advance
    if (failure) throw failure
    return { stdout: 'ok', stderr: '' }
  }
  const original = childProcess.execFile
  childProcess.execFile = execute
  syncBuiltinESMExports()
  try {
    const { runGit } = await import('../../src/main/tools/git-tools-runtime.mjs?process-outcome')
    await runGit('.', ['status'], 'status')
    await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(calls[0].options.timeout, 15_000)
    assert.equal(calls[1].options.timeout, 120_000)
    assert.ok(calls[1].args.includes('commit'))
    assert.ok(!calls[1].args.includes('core.hooksPath=/dev/null'))

    failure = Object.assign(new Error('process stopped'), { code: 'ETIMEDOUT', killed: true, signal: 'SIGTERM', stdout: 'hook started' })
    const timeout = await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(timeout.ok, false)
    assert.equal(timeout.timedOut, true)
    assert.match(timeout.error, /timed out after 120 s/)
    assert.match(timeout.error, /hook started/)
    assert.match(timeout.error, /check.*(?:status|log)/i)
    assert.match(timeout.error, /hook child processes may still be running/i)

    failure = Object.assign(new Error('process stopped'), { code: null, killed: true, signal: 'SIGKILL' })
    const killed = await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(killed.ok, false)
    assert.equal(killed.timedOut, false)
    assert.match(killed.error, /terminated.*SIGKILL/)
    assert.doesNotMatch(killed.error, /timed out/)

    // Node's actual timeout shape has no ETIMEDOUT code.
    failure = Object.assign(new Error('process stopped'), { code: null, killed: true, signal: 'SIGTERM' })
    advance = 120_000
    const nodeTimeout = await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(nodeTimeout.timedOut, true)
    assert.match(nodeTimeout.error, /timed out after 120 s/)

    failure = Object.assign(new Error('output too large'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true, signal: 'SIGTERM' })
    const overflow = await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(overflow.timedOut, false)
    assert.match(overflow.error, /output too large/)
    advance = 0

    failure = Object.assign(new Error('hook failed'), { code: 1, stderr: 'validation rejected' })
    const rejected = await runGit('.', ['commit', '-m', 'change'], 'commit')
    assert.equal(rejected.ok, false)
    assert.match(rejected.error, /validation rejected/)
    assert.doesNotMatch(rejected.error, /timed out|terminated/)
  } finally {
    childProcess.execFile = original
    syncBuiltinESMExports()
  }
})
