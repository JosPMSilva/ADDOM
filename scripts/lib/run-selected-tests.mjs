import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

export function runSelectedTests(files, args = []) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-test-selection-'))
  const manifest = path.join(directory, 'files.json')
  fs.writeFileSync(manifest, JSON.stringify(files))
  try {
    const result = spawnSync(process.execPath, ['scripts/with-native-runtime.mjs', 'node', '--restore', 'electron', '--', process.execPath, 'scripts/run-integration-tests.mjs', ...args], {
      stdio: 'inherit', env: { ...process.env, ADDOM_INTEGRATION_FILE_LIST: manifest },
    })
    return result.status ?? 1
  } finally { fs.rmSync(directory, { recursive: true, force: true }) }
}

export function selectedIntegrationFiles() {
  if (!process.env.ADDOM_INTEGRATION_FILE_LIST) return null
  const files = JSON.parse(fs.readFileSync(process.env.ADDOM_INTEGRATION_FILE_LIST, 'utf8'))
  if (!Array.isArray(files) || !files.length || new Set(files).size !== files.length || files.some(file => typeof file !== 'string' || !/^tests\/integration\/[^/]+\.test\.mjs$/.test(file) || !fs.existsSync(file))) throw new Error('Invalid integration selection manifest')
  return files
}

export function fullRunRequested(args = []) {
  const selected = selectedIntegrationFiles()
  const all = fs.readdirSync('tests/integration').filter(name => name.endsWith('.test.mjs')).map(name => `tests/integration/${name}`)
  if (selected) return all.every(file => selected.includes(file))
  if (!args.length) return true
  const paths = args.filter(arg => !arg.startsWith('-')).flatMap(pattern => fs.globSync(pattern)
    .map(file => path.relative(process.cwd(), path.resolve(file)).replaceAll('\\', '/')))
  return all.every(file => paths.includes(file))
}
