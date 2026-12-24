#!/usr/bin/env node
// Fails on high or critical advisories in anything the app ships. Renderer packages and Electron are
// dev dependencies (Vite bundles them, electron-builder supplies the runtime), so `npm audit --omit=dev`
// would skip them; this reads the whole audit and keeps the packages in the shipped inventory instead.
// Packaging tools that never reach users (electron-builder and its tar) are left out the same way.
import { execSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { buildComplianceArtifacts } from './lib/third-party-compliance.mjs'

const BLOCKING = new Set(['high', 'critical'])

export function shippedAdvisories(audit, shippedNames) {
  return Object.entries(audit?.vulnerabilities || {})
    .filter(([name, entry]) => shippedNames.has(name) && BLOCKING.has(entry?.severity))
    .map(([name, entry]) => ({
      name,
      severity: entry.severity,
      titles: (entry.via || []).filter((via) => typeof via === 'object').map((via) => `${via.title} (${via.url})`),
    }))
}

export function shippedPackageNames(root = process.cwd()) {
  const names = new Set(['electron'])
  for (const row of buildComplianceArtifacts(root).shippedInventory) {
    if (row.sourceType === 'npm' && row.name) names.add(row.name)
  }
  return names
}

function readAudit() {
  try {
    return JSON.parse(execSync('npm audit --json', { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
  } catch (error) {
    // npm audit exits 1 when it finds anything; its report is still on stdout.
    if (error?.stdout) return JSON.parse(error.stdout)
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const audit = readAudit()
  // When npm audit itself fails (offline, registry or lockfile errors) its report holds an error and
  // no advisories: that is no clean result.
  if (audit?.error || !audit?.vulnerabilities || typeof audit.vulnerabilities !== 'object') {
    console.error('npm audit did not run:', audit?.error?.summary || audit?.error?.code || 'no advisory report')
    process.exit(1)
  }
  const found = shippedAdvisories(audit, shippedPackageNames())
  if (found.length === 0) {
    console.log('No high or critical advisories in shipped packages.')
  } else {
    console.error('High or critical advisories in shipped packages:')
    for (const item of found) {
      console.error(`- ${item.name} (${item.severity})`)
      for (const title of item.titles) console.error(`    ${title}`)
    }
    process.exit(1)
  }
}
