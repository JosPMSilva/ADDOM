#!/usr/bin/env node
// Runs the integration suite with its own temporary folder and removes it afterwards.
// Tests create profiles and workspaces with mkdtemp; without this every run left them behind.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { acquireFullRunLock } from './lib/integration-run-lock.mjs'
import { fullRunRequested, selectedIntegrationFiles } from './lib/run-selected-tests.mjs'

export function resolveIntegrationTestArgs(args = []) {
  if (!args.length) return ['tests/integration/*.test.mjs']
  const valueFlags = new Set(['--test-name-pattern', '--test-skip-pattern', '--test-concurrency', '--test-timeout', '--test-reporter', '--test-reporter-destination'])
  const root = path.resolve('tests/integration') + path.sep
  let patterns = 0
  for (let n = 0; n < args.length; n++) {
    const arg = args[n]
    if (valueFlags.has(arg) && !patterns) { if (++n >= args.length) throw new Error(`Missing value for ${arg}`); continue }
    if (arg.startsWith('-')) {
      // Node reads anything after the first file as an argument for the tests, so the option would do nothing.
      if (patterns) throw new Error(`Put ${arg} before the test files; Node ignores options after them`)
      continue
    }
    if (!path.resolve(arg).startsWith(root)) throw new Error('Test paths outside tests/integration are not allowed by this runner')
    patterns++
  }
  if (!patterns) throw new Error('An explicit integration test file or pattern is required when passing flags')
  return args
}

export function buildIntegrationTestEnvironment(tempRoot, inherited = process.env) {
  const options = inherited.NODE_OPTIONS || ''
  // File workers already use the available cores; extra V8 pools contend with them.
  const nodeOptions = /(?:^|\s|")--v8-pool-size(?:=|\s|")/.test(options)
    ? options : `${options} --v8-pool-size=1`.trim()
  return { ...inherited, TEMP: tempRoot, TMP: tempRoot, TMPDIR: tempRoot,
    ADDOM_EMBEDDING_MODEL_DOWNLOAD: '0', NODE_OPTIONS: nodeOptions }
}

async function main() {
  const requested = process.argv.slice(2)
  const selected = selectedIntegrationFiles()
  const args = selected ? requested : resolveIntegrationTestArgs(requested)
  const lease = fullRunRequested(requested) ? await acquireFullRunLock({ inherited: true }) : null
  try {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-integration-run-'))
  const env = buildIntegrationTestEnvironment(tempRoot)
  if (selected && !lease) delete env.NODE_TEST_CONTEXT
  // Every test process loads the network guard: no test may reach a real provider.
  const guard = ['--import', pathToFileURL(path.resolve('tests/helpers/network-guard.mjs')).href]
  const result = spawnSync(process.execPath, [...guard, ...(selected && !lease ? ['scripts/run-integration-test-manifest.mjs', ...args] : ['--test', ...args, ...(selected ? ['tests/integration/*.test.mjs'] : [])])], {
    env,
    stdio: 'inherit',
  })

  if (process.env.ADDOM_KEEP_TEST_TEMP === '1') {
    console.log(`Kept test temp folder: ${tempRoot}`)
  } else {
    // A process a test left running can still hold a file; a later run's cleanup never depends on it.
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch (error) {
      console.warn(`Could not remove test temp folder ${tempRoot}: ${error?.code || error?.message || error}`)
    }
  }

  process.exitCode = result.status ?? 1
  } finally { lease?.release() }

}
if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  main().catch(error => { console.error(error.message); process.exitCode = 2 })
}
