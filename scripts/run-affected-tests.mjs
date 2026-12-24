import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { coreSmoke, selectAffected } from './lib/affected-test-selection.mjs'
import { runSelectedTests } from './lib/run-selected-tests.mjs'

const args = process.argv.slice(2)
const baseIndex = args.indexOf('--base')
const base = baseIndex >= 0 ? args[baseIndex + 1] : 'HEAD'
if (!base || base.startsWith('-')) throw new Error('Expected --base <git-ref>')
const dryRun = args.includes('--dry-run')
const supported = new Set(['--base', '--dry-run'])
for (let n = 0; n < args.length; n++) {
  if (!supported.has(args[n])) throw new Error(`Unknown argument: ${args[n]}`)
  if (args[n] === '--base') n++
}
const git = (...parameters) => execFileSync('git', parameters, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 })
// Validate the ref as a commit; never let an option-shaped ref reach diff/show.
const commit = git('rev-parse', '--verify', `${base}^{commit}`).trim()
const tracked = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean)
const changed = [...new Set([
  ...git('diff', '--name-only', '-z', '--no-renames', commit, '--').split('\0'),
  ...git('diff', '--cached', '--name-only', '-z', '--no-renames', '--').split('\0'),
  ...git('diff', '--name-only', '-z', '--no-renames', '--').split('\0'),
  ...git('ls-files', '-z', '--others', '--exclude-standard').split('\0'),
].filter(Boolean))]
const sources = new Map()
for (const file of tracked) if (/\.(?:[cm]?js|jsx|tsx?)$/.test(file) && fs.existsSync(file)) sources.set(file, fs.readFileSync(file, 'utf8'))
// Retain old dependency edges when an import is removed or its target is deleted.
const historical = new Map(sources)
for (const file of changed) if (/\.(?:[cm]?js|jsx|tsx?)$/.test(file)) {
  try { historical.set(file, git('show', `${commit}:${file}`)) } catch { /* Newly added file has no previous edges. */ }
}
const current = selectAffected({ sources, changed, smoke: coreSmoke })
const old = selectAffected({ sources: historical, changed, smoke: coreSmoke })
const selected = new Map(current.reasons)
for (const [file, reasons] of old.reasons) if (sources.has(file)) selected.set(file, [...new Set([...(selected.get(file) || []), ...reasons])])
const full = current.full || old.full
console.log(`Affected tests against ${commit}; includes staged, unstaged and untracked files.`)
for (const reason of new Set([...current.fallback, ...old.fallback])) console.log(`FULL SUITE: ${reason}`)
for (const [file, reasons] of [...selected].sort(([a], [b]) => a.localeCompare(b))) console.log(`${file}\n  ${reasons.join('\n  ')}`)
if (!dryRun) {
  console.log(full ? 'Running the full suite under the machine lock.' : 'Running affected files with at most 8 workers.')
  process.exitCode = runSelectedTests([...selected.keys()], full ? [] : ['--test-concurrency=8'])
}
