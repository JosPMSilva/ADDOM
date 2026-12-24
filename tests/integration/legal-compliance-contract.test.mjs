// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

function readText(relPath) {
  return fs.readFileSync(path.resolve(relPath), 'utf8')
}

function readJson(relPath) {
  return JSON.parse(readText(relPath))
}

test('local provider logos ship with upstream rights and unchanged LM Studio colours', () => {
  const manual = readJson('build/legal/manual-attributions.json')
  const ollama = manual.items.find((entry) => entry.id === 'vendored:ollama-provider-logo')
  const lmstudio = manual.items.find((entry) => entry.id === 'vendored:lmstudio-provider-logo')
  assert.equal(ollama?.license, 'MIT')
  assert.match(readText(ollama.licenseFile), /Copyright \(c\) Ollama/)
  assert.match(ollama.inlineNoticeText || '', /grants no trademark rights/)
  assert.match(lmstudio?.inlineNoticeText || '', /Element Labs/)
  assert.doesNotMatch(readText('src/renderer/assets/provider-logos/lmstudio.svg'), /currentColor|<script|<foreignObject|href=/i)
  for (const [name, hash] of [
    ['lmstudio.svg', 'f2368e10041bf3ed745bada9d0d017992cd26dc67c5ae7887bf14795924637f0'],
    ['lmstudio-dark.svg', '9295968b4e15e70cc2a44d64e34c3d3ac300a3b2482189d11ed61e66eb5e0dca'],
  ]) {
    assert.equal(createHash('sha256').update(fs.readFileSync(`src/renderer/assets/provider-logos/${name}`)).digest('hex'), hash)
  }
  assert.match(readText('build/legal/THIRD_PARTY_NOTICES.txt'), /vendored:ollama-provider-logo/)
  assert.match(readText('build/legal/THIRD_PARTY_NOTICES.txt'), /vendored:lmstudio-provider-logo/)
})

test('manual attributions include required vendored and bundled runtime entries, and keep Playwright runtime optional', () => {
  const manual = readJson('build/legal/manual-attributions.json')
  const ids = new Set((manual.items || []).map((entry) => String(entry?.id || '').trim()).filter(Boolean))
  const playwrightRuntime = (manual.items || []).find((entry) => entry?.id === 'bundled:playwright-browser-runtime')

  assert.equal(ids.has('vendored:lucide'), true)
  assert.equal(ids.has('bundled:electron-runtime'), true)
  assert.equal(ids.has('bundled:chromium-notice-bundle'), true)
  assert.equal(ids.has('bundled:playwright-browser-runtime'), true)
  assert.equal(Boolean(playwrightRuntime?.shipped), false)
})

test('generated legal outputs list runtime downloads apart from shipped credits', () => {
  const shipped = readJson('build/legal/shipped-third-party-inventory.json')
  const credits = readJson('build/legal/OSS_CREDITS.json')
  const notices = readText('build/legal/THIRD_PARTY_NOTICES.txt')

  assert.match(JSON.stringify(shipped), /vendored:lucide/)
  assert.match(JSON.stringify(shipped), /bundled:electron-runtime/)
  assert.match(JSON.stringify(shipped), /bundled:chromium-notice-bundle/)
  assert.doesNotMatch(JSON.stringify(shipped), /bundled:playwright-browser-runtime/)
  assert.doesNotMatch(JSON.stringify(credits), /bundled:playwright-browser-runtime/)
  assert.match(JSON.stringify(credits), /legal\/THIRD_PARTY_NOTICES\.txt/)
  assert.match(notices, /=== vendored:lucide ===/)
  assert.match(notices, /=== bundled:electron-runtime ===/)
  assert.match(notices, /=== bundled:chromium-notice-bundle ===/)
  const [shippedNotices, downloadedNotices = ''] = notices.split('Downloaded on first use (not shipped with ADDOM)')
  assert.doesNotMatch(shippedNotices, /=== bundled:playwright-browser-runtime ===/)
  assert.match(downloadedNotices, /=== bundled:playwright-browser-runtime ===/)
})

test('generated legal outputs only depend on installed metadata for shipped packages', () => {
  const full = readJson('build/legal/full-dependency-inventory.json')
  const shipped = readJson('build/legal/shipped-third-party-inventory.json')
  const lockfile = readJson('package-lock.json')
  const betterSqliteVersion = lockfile.packages?.['node_modules/better-sqlite3']?.version

  const optionalPlatformPackage = (full.items || []).find(
    (entry) => entry?.id === 'npm:@tailwindcss/oxide-win32-x64-msvc@4.2.0',
  )
  const shippedRuntimePackage = (shipped.items || []).find(
    (entry) => entry?.id === `npm:better-sqlite3@${betterSqliteVersion}`,
  )

  assert.ok(betterSqliteVersion)
  assert.equal(optionalPlatformPackage?.classification, 'inventory_only')
  assert.deepEqual(optionalPlatformPackage?.licenseFiles, [])
  assert.equal(shippedRuntimePackage?.classification, 'shipped_runtime')
  assert.match(JSON.stringify(shippedRuntimePackage?.licenseFiles || []), /better-sqlite3\/LICENSE/)
})

test('preload and main expose the legal document API', () => {
  const preloadSource = readText('src/preload/index.mjs')
  const mainSource = readText('src/main/index.mjs')
  const ipcRegistrationSource = readText('src/main/main-ipc-registration.mjs')

  assert.match(preloadSource, /openLegalDocument:\s*\(documentId\)\s*=>\s*invokeVersioned\('app:openLegalDocument'/)
  assert.match(mainSource, /resolveLegalDocumentPath/)
  assert.match(ipcRegistrationSource, /handleVersioned\(ipcMain,\s*'app:openLegalDocument'/)
  assert.match(mainSource, /third-party-notices/)
  assert.match(mainSource, /oss-inventory/)
  assert.match(mainSource, /\['project-license', 'ADDOM-LICENSE\.txt'\]/)
  assert.match(mainSource, /\['project-source', 'ADDOM-SOURCE\.txt'\]/)
})

test('about block exposes legal document actions', () => {
  const source = readText('src/renderer/components/settings/SettingsBlocksGovernance.jsx')

  assert.match(source, /Open source notices/)
  assert.match(source, /Third-party inventory/)
  // Each About row button opens its document through handleOpenLegalDocument.
  assert.match(source, /onClick=\{\(\) => \{ handleOpenLegalDocument\(documentId\) \}\}/)
  assert.match(source, /legalButton\('third-party-notices'/)
  assert.match(source, /legalButton\('oss-inventory'/)
  assert.match(source, /legalButton\('project-license'/)
  assert.match(source, /legalButton\('project-source'/)
})

test('every packaging channel includes project and third-party legal resources', () => {
  const config = readJson('package.json').build
  const legalResource = config.extraResources.find((entry) => entry.from === 'build/legal')
  assert.equal(legalResource.to, 'legal')
  assert.deepEqual(legalResource.filter, ['**/*'])
  const generator = readText('scripts/generate-third-party-compliance.mjs')
  assert.match(generator, /writeComplianceArtifacts\(process.cwd\(\)\)/)
  assert.match(generator, /writeProjectLegalArtifacts\(process.cwd\(\)\)/)
  const locales = fs.readdirSync('src/renderer/i18n/locales')
  for (const locale of locales.filter((code) => code !== 'en-XA')) {
    const about = readJson(`src/renderer/i18n/locales/${locale}/settings.json`).blocks.about
    assert.match(about.licenseLineOne, /MPL-2\.0/)
    assert.match(about.copyright, /JosPMSilva/)
    assert.ok(about.projectLicense)
    assert.ok(about.correspondingSource)
  }
})

test('every file and folder NOTICE names still exists, and the icon registry is credited', () => {
  const notice = fs.readFileSync(path.join(process.cwd(), 'NOTICE'), 'utf8')
  const named = notice.match(/(?:src|third_party|tests|build|scripts)\/[\w./-]*[\w/]/g) || []
  assert.ok(named.length > 5)
  for (const entry of named) assert.equal(fs.existsSync(path.join(process.cwd(), entry)), true, entry)
  assert.match(notice, /icon-registry\.mjs: Lucide icons/)
  assert.match(notice, /Tabler Icons \(MIT\)/)
})

test('optional runtime native dependencies (@napi-rs/canvas and sharp/libvips) are inventoried, unpacked, and deterministic across OSes', () => {
  const pkg = readJson('package.json')
  const shipped = readJson('build/legal/shipped-third-party-inventory.json')
  const notices = readText('build/legal/THIRD_PARTY_NOTICES.txt')
  const unpack = new Set(pkg.build?.asarUnpack || [])

  assert.equal(unpack.has('node_modules/@img/**/*'), true)
  assert.equal(unpack.has('node_modules/@napi-rs/**/*'), true)

  const canvas = (shipped.items || []).find((entry) => entry?.name === '@napi-rs/canvas')
  const canvasWin = (shipped.items || []).find((entry) => entry?.name === '@napi-rs/canvas-win32-x64-msvc')
  const sharpWin = (shipped.items || []).find((entry) => entry?.name === '@img/sharp-win32-x64')
  const sharpLibvips = (shipped.items || []).find((entry) => entry?.id === 'bundled:sharp-libvips')

  assert.equal(canvas?.classification, 'shipped_runtime')
  assert.match(JSON.stringify(canvas?.licenseFiles || []), /@napi-rs\/canvas\/LICENSE/)
  assert.equal(canvasWin?.classification, 'shipped_runtime')
  assert.deepEqual(canvasWin?.licenseFiles, [], 'platform-specific optional binaries stay lockfile-driven across OSes')
  assert.equal(sharpWin?.classification, 'shipped_runtime')
  assert.equal(sharpWin?.manualOverride, true)
  assert.deepEqual(sharpWin?.licenseFiles, [], 'platform-specific sharp binary stays lockfile-driven across OSes')
  assert.equal(sharpLibvips?.license, 'LGPL-3.0-or-later')
  assert.match(notices, /=== bundled:sharp-libvips ===/)
  assert.match(notices, /GNU LESSER GENERAL PUBLIC LICENSE/)
  assert.match(notices, /GNU GENERAL PUBLIC LICENSE/)
  // Every library bundled into the shipped libvips binary has a row in the component notice.
  const componentNotice = fs.readFileSync(path.resolve('third_party/licenses/libvips/THIRD-PARTY-NOTICES.txt'), 'utf8')
  assert.match(notices, /lovell\/sharp-libvips\/tree\/v1\.3\.4/)
  const rowNames = { archive: 'libarchive', exif: 'libexif', ffi: 'libffi', heif: 'libheif', imagequant: 'libimagequant',
    png: 'libpng', rsvg: 'librsvg', tiff: 'libtiff', uhdr: 'libultrahdr', vips: 'libvips', webp: 'libwebp', xml2: 'libxml2' }
  const versions = JSON.parse(fs.readFileSync(path.resolve('node_modules/@img/sharp-win32-x64/versions.json'), 'utf8'))
  for (const [key, version] of Object.entries(versions)) {
    const name = rowNames[key] || key
    assert.match(componentNotice, new RegExp(`^${name.replace(/[-.]/g, '\\$&')}\\s+${version.replace(/\./g, '\\.')}\\s`, 'm'), `${name} ${version} has a notice row`)
  }
})

test('the canvas notice lists Skia and every component of the shipped canvas SBOM with a licence', () => {
  const notices = readText('build/legal/THIRD_PARTY_NOTICES.txt')
  assert.match(notices, /=== bundled:skia ===/)
  assert.match(notices, /Copyright \(c\) 2011 Google Inc\./)
  const canvasNotice = readText('third_party/licenses/napi-rs-canvas/THIRD-PARTY-NOTICES.txt')
  const sbom = JSON.parse(readText('node_modules/@napi-rs/canvas-win32-x64-msvc/sbom.cdx.json'))
  for (const component of sbom.components.filter((entry) => entry.type !== 'file')) {
    const pattern = new RegExp(`^${component.name.replace(/[-.@/]/g, '\\$&')}\\s+${String(component.version || '').slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+\\S`, 'm')
    assert.match(canvasNotice, pattern, `${component.name} ${component.version} has a notice row with a licence`)
  }
  assert.doesNotMatch(canvasNotice, /UNRESOLVED/)
})
