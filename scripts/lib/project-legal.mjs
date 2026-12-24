// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

export const PROJECT_LEGAL_FILES = {
  LICENSE: 'ADDOM-LICENSE.txt',
  NOTICE: 'ADDOM-NOTICE.txt',
}
const GENERATED_LEGAL = new Set([
  'build/legal/full-dependency-inventory.json',
  'build/legal/shipped-third-party-inventory.json',
  'build/legal/THIRD_PARTY_NOTICES.txt',
  'build/legal/OSS_CREDITS.json',
])
export const SOURCE_REPOSITORY = 'https://github.com/JosPMSilva/ADDOM'

export function readSourceState(root) {
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  try {
    if (git(['rev-parse', '--show-prefix']).trim()) {
      return { revision: '', dirty: true }
    }
    const revision = git(['rev-parse', 'HEAD']).trim()
    if (!/^[a-f0-9]{40}$/.test(revision)) return { revision: '', dirty: true }
    const changed = git(['diff', '--name-only', '-z', 'HEAD', '--']).split('\0')
    const untracked = git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0')
    return { revision, dirty: [...changed, ...untracked].some((file) => file && !GENERATED_LEGAL.has(file)) }
  } catch {
    return { revision: '', dirty: true }
  }
}

export function buildSourceNotice({ version, revision = '', dirty = true }) {
  const lines = [
    `ADDOM ${version} — corresponding source`,
    'Copyright (c) 2026 JosPMSilva',
    'Project license: MPL-2.0 (ADDOM-LICENSE.txt); scope: ADDOM-NOTICE.txt.',
    '',
  ]
  if (/^[a-f0-9]{40}$/.test(revision) && !dirty) {
    lines.push(
      `Source revision: ${revision}`,
      `Source: ${SOURCE_REPOSITORY}/tree/${revision}`,
      `Source archive: ${SOURCE_REPOSITORY}/archive/${revision}.zip`,
      '',
      'Distributors must make this exact source revision available when distributing',
      'this executable. The source includes the project license and build instructions.',
    )
  } else {
    lines.push(
      'Development build: the corresponding source revision could not be verified.',
      'This binary must not be distributed as a release without making its matching',
      'source available and updating this notice to identify that source.',
    )
    if (/^[a-f0-9]{40}$/.test(revision)) lines.push(`Reference commit only (modified checkout): ${revision}`)
  }
  return `${lines.join('\n')}\n`
}

export function buildProjectLegalArtifacts(root = process.cwd()) {
  const outputs = {}
  for (const [source, destination] of Object.entries(PROJECT_LEGAL_FILES)) {
    outputs[destination] = fs.readFileSync(path.join(root, source), 'utf8')
  }
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
  outputs['ADDOM-SOURCE.txt'] = buildSourceNotice({ version, ...readSourceState(root) })
  return outputs
}

export function writeProjectLegalArtifacts(root = process.cwd()) {
  const legalDir = path.join(root, 'build', 'legal')
  fs.mkdirSync(legalDir, { recursive: true })
  for (const [fileName, text] of Object.entries(buildProjectLegalArtifacts(root))) {
    fs.writeFileSync(path.join(legalDir, fileName), text, 'utf8')
  }
}

export function validateProjectLegalArtifacts(root = process.cwd()) {
  const failures = []
  for (const [fileName, expected] of Object.entries(buildProjectLegalArtifacts(root))) {
    const filePath = path.join(root, 'build', 'legal', fileName)
    if (!fs.existsSync(filePath) || fs.readFileSync(filePath, 'utf8') !== expected) {
      failures.push(`Project legal document missing or stale: ${fileName}. Run npm run build:legal.`)
    }
  }
  return failures
}
