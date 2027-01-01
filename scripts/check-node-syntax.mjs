import fs from 'node:fs/promises'
import path from 'node:path'
import vm from 'node:vm'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const repoRoot = process.cwd()
const scanRoots = [
  path.join(repoRoot, 'src', 'main'),
  path.join(repoRoot, 'src', 'common'),
  path.join(repoRoot, 'src', 'preload'),
  path.join(repoRoot, 'scripts'),
  path.join(repoRoot, 'tests'),
]
const scanExtensions = new Set(['.js', '.mjs', '.cjs'])
const cliTargets = process.argv.slice(2)
const ignoreDirs = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-electron',
  '.vite',
  '.vite-test-cache',
  '.vite-check-renderer-jsx-syntax',
  '.vite-check-renderer-syntax',
  'coverage',
])

async function collectFiles(dirPath, out = []) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue
        await collectFiles(path.join(dirPath, entry.name), out)
        continue
      }
      if (!entry.isFile()) continue
      const ext = path.extname(entry.name).toLowerCase()
      if (!scanExtensions.has(ext)) continue
      out.push(path.join(dirPath, entry.name))
    }
  } catch {
    return out
  }
  return out
}

function resolveModes(filePath = '') {
  const normalized = String(filePath || '').replace(/\\/g, '/')
  if (normalized.endsWith('.mjs')) return ['module']
  if (normalized.endsWith('.cjs')) return ['commonjs']
  if (normalized.includes('/src/renderer/')) return ['module', 'commonjs']
  return ['commonjs', 'module']
}

// Compiles without running, in this process: the same parser as `node --check`, without starting Node once per file.
function compiles(sourceText, mode) {
  try {
    if (mode === 'module') new vm.SourceTextModule(sourceText)
    else vm.compileFunction(sourceText, ['exports', 'require', 'module', '__filename', '__dirname'])
    return true
  } catch {
    return false
  }
}

// Only a file that failed is worth a Node process: its report names the line and the token.
function failureReport(sourceText, mode) {
  const result = spawnSync(process.execPath, ['--check', `--input-type=${mode}`], { input: sourceText, encoding: 'utf8' })
  return String(result.stderr || result.stdout || '').trim() || 'Syntax check failed.'
}

function normalizeCliFilePath(inputPath = '') {
  const resolved = path.resolve(repoRoot, String(inputPath || ''))
  const ext = path.extname(resolved).toLowerCase()
  if (!scanExtensions.has(ext)) return ''
  if (resolved.includes(`${path.sep}src${path.sep}renderer${path.sep}`)) return ''
  return resolved
}

async function main() {
  const files = cliTargets.length > 0
    ? cliTargets
      .map(normalizeCliFilePath)
      .filter(Boolean)
    : []
  if (cliTargets.length === 0) {
    for (const root of scanRoots) {
      await collectFiles(root, files)
    }
  }
  files.sort((left, right) => left.localeCompare(right))

  const failures = []
  for (const filePath of files) {
    const sourceText = await fs.readFile(filePath, 'utf8')
    const modes = resolveModes(filePath)
    if (modes.some((mode) => compiles(sourceText, mode))) continue
    failures.push({
      filePath: path.relative(repoRoot, filePath),
      mode: modes[0],
      message: failureReport(sourceText, modes[0]),
    })
  }

  if (failures.length > 0) {
    process.stderr.write(`Node-side syntax check failed for ${failures.length} file(s).\n`)
    for (const failure of failures) {
      process.stderr.write(`\n[${failure.mode}] ${failure.filePath}\n${failure.message}\n`)
    }
    process.exit(1)
  }

  process.stdout.write(`Node-side syntax OK (${files.length} files)\n`)
}

// Node only offers module compilation behind a flag, so the script starts itself once with it.
if (typeof vm.SourceTextModule !== 'function') {
  const result = spawnSync(process.execPath, ['--experimental-vm-modules', '--disable-warning=ExperimentalWarning', fileURLToPath(import.meta.url), ...cliTargets], { stdio: 'inherit' })
  process.exit(result.status ?? 1)
}
main().catch((error) => {
  process.stderr.write(`${error?.stack || error?.message || String(error)}\n`)
  process.exit(1)
})
