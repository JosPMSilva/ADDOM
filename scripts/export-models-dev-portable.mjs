// Writes a Windows-portable copy of a models.dev bare mirror's HEAD tree.
//
// One `git ls-tree -r -z` lists the tree and one `git cat-file --batch` reads
// every blob, so file bytes (line breaks included) are written unchanged.
// Formats per https://git-scm.com/docs/git-ls-tree and
// https://git-scm.com/docs/git-cat-file (read 2026-12-12):
//   ls-tree -z:      "<mode> SP <type> SP <oid> TAB <path> NUL", path verbatim
//   cat-file --batch: "<oid> SP <type> SP <size> LF <contents> LF",
//                     or "<object> SP missing LF"
// Path segments with characters Windows forbids are written as `__<code>__`
// (see toPortablePathSegment); `.path-map.json` lists every renamed path.
// Symlinks inside the tree are written as a copy of the file they point to.

import { spawn, execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { toPortablePathSegment } from './lib/models-dev-portable.mjs'

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_MIRROR = path.join(REPOSITORY_ROOT, '.cache', 'models.dev.git')
const DEFAULT_OUTPUT = path.join(REPOSITORY_ROOT, '.cache', 'models.dev-portable')
const SYMLINK_MODE = '120000'
const MAX_SYMLINK_HOPS = 8

export function listTreeBlobs(mirror, revision = 'HEAD') {
  const output = execFileSync('git', [`--git-dir=${mirror}`, 'ls-tree', '-r', '-z', revision], {
    maxBuffer: 256 * 1024 * 1024,
  }).toString('utf8')
  return output.split('\0').filter(Boolean).map((record) => {
    const tab = record.indexOf('\t')
    const [mode, type, oid] = record.slice(0, tab).split(' ')
    return { mode, type, oid, path: record.slice(tab + 1) }
  }).filter((entry) => entry.type === 'blob')
}

// Reads the given blob ids through one `git cat-file --batch` process.
export function readBlobs(mirror, oids = []) {
  const unique = [...new Set(oids)]
  return new Promise((resolve, reject) => {
    const child = spawn('git', [`--git-dir=${mirror}`, 'cat-file', '--batch'], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    const blobs = new Map()
    let buffer = Buffer.alloc(0)
    let stderr = ''
    let failed = false
    const fail = (error) => {
      if (failed) return
      failed = true
      child.kill()
      reject(error)
    }

    child.stdout.on('data', (chunk) => {
      buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk])
      while (!failed) {
        const lineEnd = buffer.indexOf(0x0a)
        if (lineEnd < 0) return
        const header = buffer.subarray(0, lineEnd).toString('utf8')
        const [oid, type, sizeText] = header.split(' ')
        if (type === 'missing' || sizeText === undefined) {
          fail(new Error(`git cat-file could not read ${oid}: ${header}`))
          return
        }
        const size = Number(sizeText)
        const contentEnd = lineEnd + 1 + size
        if (buffer.length < contentEnd + 1) return
        blobs.set(oid, Buffer.from(buffer.subarray(lineEnd + 1, contentEnd)))
        buffer = buffer.subarray(contentEnd + 1)
      }
    })
    child.stderr.on('data', (chunk) => { stderr += chunk })
    child.on('error', fail)
    child.on('close', (code) => {
      if (failed) return
      if (code !== 0) return fail(new Error(`git cat-file exited ${code}: ${stderr.trim()}`))
      if (blobs.size !== unique.length) {
        return fail(new Error(`git cat-file returned ${blobs.size} of ${unique.length} blobs`))
      }
      resolve(blobs)
    })
    child.stdin.end(unique.map((oid) => `${oid}\n`).join(''))
  })
}

function resolveSymlink(entry, entriesByPath, blobs) {
  let current = entry
  for (let hop = 0; hop < MAX_SYMLINK_HOPS; hop += 1) {
    if (current.mode !== SYMLINK_MODE) return current
    const target = blobs.get(current.oid).toString('utf8')
    const targetPath = path.posix.normalize(path.posix.join(path.posix.dirname(current.path), target))
    const next = entriesByPath.get(targetPath)
    if (!next) throw new Error(`Symlink ${entry.path} points outside the tree: ${target}`)
    current = next
  }
  throw new Error(`Symlink chain too long at ${entry.path}`)
}

export function toPortablePath(treePath = '') {
  return treePath.split('/').map(toPortablePathSegment).join('/')
}

export async function exportPortableTree({ mirror = DEFAULT_MIRROR, output = DEFAULT_OUTPUT, revision = 'HEAD' } = {}) {
  const repo = path.resolve(mirror)
  const out = path.resolve(output)
  const entries = listTreeBlobs(repo, revision)
  const blobs = await readBlobs(repo, entries.map((entry) => entry.oid))
  const entriesByPath = new Map(entries.map((entry) => [entry.path, entry]))

  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })

  const pathMap = []
  const createdDirs = new Set()
  for (const entry of entries) {
    const portable = toPortablePath(entry.path)
    const target = path.join(out, ...portable.split('/'))
    const targetDir = path.dirname(target)
    if (!createdDirs.has(targetDir)) {
      await mkdir(targetDir, { recursive: true })
      createdDirs.add(targetDir)
    }
    await writeFile(target, blobs.get(resolveSymlink(entry, entriesByPath, blobs).oid))
    if (portable !== entry.path) pathMap.push({ original: entry.path, portable })
  }
  await writeFile(path.join(out, '.path-map.json'), `${JSON.stringify(pathMap, null, 2)}\n`, 'utf8')

  const count = (extension) => entries.filter((entry) => entry.path.endsWith(extension)).length
  return { files: entries.length, toml: count('.toml'), svg: count('.svg'), remapped: pathMap.length }
}

function parseArgs(argv) {
  const parsed = { mirror: DEFAULT_MIRROR, output: DEFAULT_OUTPUT }
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    const value = String(argv[index + 1] || '').trim()
    if (!value) throw new TypeError(`Missing value for ${flag}`)
    if (flag === '--mirror') parsed.mirror = value
    else if (flag === '--output') parsed.output = value
    else throw new TypeError(`Unknown flag: ${flag}`)
  }
  return parsed
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const summary = await exportPortableTree(parseArgs(process.argv.slice(2)))
  console.log(`files=${summary.files}; toml=${summary.toml}; svg=${summary.svg}; remapped=${summary.remapped}`)
}
