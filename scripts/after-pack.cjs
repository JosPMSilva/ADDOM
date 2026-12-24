// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
const fs = require('fs/promises')
const path = require('path')

function updatesEnabled() {
  return String(process.env.ADDOM_UPDATE_PROVIDER || '').trim().toLowerCase() === 'github'
}

async function removeIfPresent(targetPath) {
  try {
    await fs.rm(targetPath, { force: true })
  } catch {
    // Best-effort cleanup only.
  }
}

async function listFiles(dir, prefix = '') {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files = []
  for (const entry of entries) {
    const relative = `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...await listFiles(path.join(dir, entry.name), relative))
    else files.push(relative)
  }
  return files
}

// Checks the packaged app (app.asar and its unpacked folder) against the notices:
// - none of the PDF.js files the notices call not shipped (Liberation fonts, QuickJS sandbox);
// - every native file (.node, .dll, .exe, .wasm, ...) belongs to a shipped inventory item.
async function assertPackagedContentMatchesNotices(resourcesDir, projectDir) {
  const { findPdfjsNotShipped } = await import('./lib/vite-pdfjs-assets.mjs')
  const { findUninventoriedNatives } = await import('./lib/packaged-native-check.mjs')
  const asar = require('@electron/asar')
  const archive = path.join(resourcesDir, 'app.asar')
  const packed = await fs.access(archive).then(() => asar.listPackage(archive, { isPack: false }), () => [])
  const unpacked = (await listFiles(path.join(resourcesDir, 'app.asar.unpacked'))).map((file) => `/app.asar.unpacked${file}`)
  const files = [...packed, ...unpacked]
  const notShipped = findPdfjsNotShipped(files)
  if (notShipped.length) {
    throw new Error(`Packaged app contains files its notices say are not shipped:\n${notShipped.slice(0, 20).join('\n')}`)
  }
  const { packagesKeptOutOfPackage } = await import('./lib/third-party-compliance.mjs')
  const { findKeptOutPackageFiles, findSignaturesInBundle } = await import('./lib/packaged-native-check.mjs')
  const pkg = JSON.parse(await fs.readFile(path.join(projectDir, 'package.json'), 'utf8'))
  const manual = JSON.parse(await fs.readFile(path.join(projectDir, 'build/legal/manual-attributions.json'), 'utf8'))
  const keptOut = findKeptOutPackageFiles(files, [...packagesKeptOutOfPackage(pkg, manual)])
  const bundle = packed
    .map((file) => String(file).replace(/\\/g, '/'))
    .filter((file) => /^\/dist\/.+\.(?:m?js|css|html)$/.test(file))
    .map((file) => ({ file, text: asar.extractFile(archive, file.slice(1).split('/').join(path.sep)).toString('utf8') }))
  const signatures = findSignaturesInBundle(bundle, manual.notShippedPackages)
  if (keptOut.length || signatures.length) {
    const list = [...keptOut, ...signatures.map(({ name, file }) => `${file} (contains ${name})`)].slice(0, 20).join('\n')
    throw new Error(`Packaged app contains packages the inventory lists as not shipped:\n${list}`)
  }
  const inventory = JSON.parse(await fs.readFile(path.join(projectDir, 'build/legal/shipped-third-party-inventory.json'), 'utf8'))
  const unknown = findUninventoriedNatives(files, inventory.items)
  if (unknown.length) {
    const list = unknown.slice(0, 20).map(({ file, owner }) => `${file} (${owner || 'unknown owner'})`).join('\n')
    throw new Error('Packaged app contains native files from packages the shipped inventory does not list '
      + `(run npm run legal:generate, or exclude them):\n${list}`)
  }
}

module.exports = async function afterPack(context) {
  const { buildProjectLegalArtifacts } = await import('./lib/project-legal.mjs')
  const resourcesDir = context.packager.getResourcesDir(context.appOutDir)
  const legalDir = path.join(resourcesDir, 'legal')
  await fs.mkdir(legalDir, { recursive: true })
  // Refresh after all source-generating build steps, including icon generation.
  for (const [fileName, content] of Object.entries(buildProjectLegalArtifacts(context.packager.projectDir))) {
    await fs.writeFile(path.join(legalDir, fileName), content, 'utf8')
  }
  await assertPackagedContentMatchesNotices(resourcesDir, context.packager.projectDir)
  if (updatesEnabled()) return

  const appOutDir = String(context?.appOutDir || '').trim()
  if (!appOutDir) return

  const candidatePaths = [
    path.join(appOutDir, 'resources', 'app-update.yml'),
    path.join(appOutDir, 'Contents', 'Resources', 'app-update.yml'),
  ]

  await Promise.all(candidatePaths.map((targetPath) => removeIfPresent(targetPath)))
}
