import test from 'node:test'
import assert from 'node:assert/strict'
import * as runner from '../../scripts/run-integration-tests.mjs'

const { resolveIntegrationTestArgs } = runner

test('the runner supplies an explicit integration pattern by default, never Node discovery', () => {
  assert.deepEqual(resolveIntegrationTestArgs([]), ['tests/integration/*.test.mjs'])
  assert.throws(() => resolveIntegrationTestArgs(['--test-concurrency=4']), /explicit integration test/i)
  assert.throws(() => resolveIntegrationTestArgs(['dev-docs/audits/l60-background-test.mjs']), /outside.*integration/i)
})
test('focused patterns and flag values cannot open archived probe discovery', () => {
  const args = ['--test-concurrency=4', '--test-name-pattern', 'context', 'tests/integration/context-*.test.mjs']
  assert.deepEqual(resolveIntegrationTestArgs(args), args)
  assert.throws(() => resolveIntegrationTestArgs([...args, 'dev-docs']), /outside.*integration/i)
})

test('an option after the test files is refused, since Node would ignore it', () => {
  for (const option of ['--test-shard=1/4', '--test-concurrency=2']) {
    assert.throws(() => resolveIntegrationTestArgs(['tests/integration/*.test.mjs', option]), /before the test files/)
    assert.deepEqual(resolveIntegrationTestArgs([option, 'tests/integration/*.test.mjs']), [option, 'tests/integration/*.test.mjs'])
  }
})

test('worker environments bound auxiliary V8 threads and preserve explicit caller options', () => {
  assert.equal(typeof runner.buildIntegrationTestEnvironment, 'function')
  const inherited = { NODE_OPTIONS: '--stack-trace-limit=50', CUSTOM_SETTING: 'kept' }
  const env = runner.buildIntegrationTestEnvironment('run-temp', inherited)
  assert.equal(env.NODE_OPTIONS, '--stack-trace-limit=50 --v8-pool-size=1')
  assert.equal(inherited.NODE_OPTIONS, '--stack-trace-limit=50')
  assert.equal(env.CUSTOM_SETTING, 'kept')
  assert.equal(env.TEMP, 'run-temp')
  assert.equal(env.TMP, 'run-temp')
  assert.equal(env.ADDOM_EMBEDDING_MODEL_DOWNLOAD, '0')
  for (const option of ['--v8-pool-size=4', '--v8-pool-size 4', '"--v8-pool-size=4"']) {
    assert.equal(runner.buildIntegrationTestEnvironment('run-temp', { NODE_OPTIONS: option }).NODE_OPTIONS, option)
  }
})
