// Node's programmatic runner keeps per-file process isolation without putting a
// tier's hundreds of paths on Windows' limited command line.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PassThrough } from 'node:stream'
import { finished } from 'node:stream/promises'
import { run } from 'node:test'
import * as reporters from 'node:test/reporters'
import { selectedIntegrationFiles } from './lib/run-selected-tests.mjs'

const options = { files: selectedIntegrationFiles(), concurrency: true, isolation: 'process' }
const names = [], destinations = []
const keys = { '--test-concurrency': 'concurrency', '--test-timeout': 'timeout', '--test-name-pattern': 'testNamePatterns', '--test-skip-pattern': 'testSkipPatterns' }
const args = process.argv.slice(2)
for (let n = 0; n < args.length; n++) {
  const split = args[n].indexOf('=')
  const key = split < 0 ? args[n] : args[n].slice(0, split)
  const value = split < 0 ? args[++n] : args[n].slice(split + 1)
  if (!value) throw new Error(`Missing value for ${key}`)
  if (key === '--test-reporter') names.push(value)
  else if (key === '--test-reporter-destination') destinations.push(value)
  else if (keys[key]) {
    if (key.endsWith('pattern')) (options[keys[key]] ||= []).push(value)
    else { options[keys[key]] = Number(value); if (!(options[keys[key]] > 0)) throw new Error(`Invalid ${key}`) }
  } else throw new Error(`Unsupported manifest-runner flag: ${key}`)
}
if (!names.length) names.push('spec')
if (!destinations.length && names.length === 1) destinations.push('stdout')
if (names.length !== destinations.length) throw new Error('Each reporter requires one destination')
const sinks = await Promise.all(names.map(async (name, index) => {
  const reporter = reporters[name] || (await import(pathToFileURL(path.resolve(name)).href)).default
  const output = destinations[index] === 'stdout' ? process.stdout : destinations[index] === 'stderr' ? process.stderr : fs.createWriteStream(destinations[index])
  const events = new PassThrough({ objectMode: true })
  const formatted = events.compose(reporter)
  formatted.pipe(output, { end: output !== process.stdout && output !== process.stderr })
  return { events, formatted, output }
}))
const stream = run(options)
stream.on('test:fail', () => { process.exitCode = 1 })
for (const { events } of sinks) stream.pipe(events)
await Promise.all(sinks.map(async ({ formatted, output }) => {
  await finished(formatted, { writable: false })
  if (output !== process.stdout && output !== process.stderr) await finished(output)
}))
