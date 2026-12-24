// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva

// Native code (.node, .dll, .exe, .wasm, .so, .dylib) in the packaged app must belong to a
// package the shipped third-party inventory lists, so its licence reaches the notices.
export const NATIVE_FILE = /\.(?:node|dll|exe|wasm|so(?:\.\d+)*|dylib)$/i

// Renderer output copied from a package keeps that package as its owner.
const DIST_OWNERS = Object.freeze([
  [/^\/?dist\/pdfjs\//, 'pdfjs-dist'],
])

/** The package a packaged path came from, or '' when it cannot be told. */
export function packagedFileOwner(file) {
  const entry = String(file).replace(/\\/g, '/')
  const matches = [...entry.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)/g)]
  if (matches.length) return matches.at(-1)[1]
  const relative = entry.replace(/^\/+/, '')
  for (const [pattern, owner] of DIST_OWNERS) if (pattern.test(relative)) return owner
  return ''
}

/** Native files whose owner is not a shipped inventory item, as { file, owner }. */
export function findUninventoriedNatives(files, shippedItems = []) {
  const shipped = new Set(shippedItems.filter((item) => item?.shipped !== false).map((item) => item?.name).filter(Boolean))
  const found = []
  for (const file of files) {
    const entry = String(file).replace(/\\/g, '/')
    if (!NATIVE_FILE.test(entry)) continue
    const owner = packagedFileOwner(entry)
    if (!owner || !shipped.has(owner)) found.push({ file: entry, owner })
  }
  return found
}

/** Packaged paths that sit inside a package the inventory says is kept out of the app. */
export function findKeptOutPackageFiles(files, keptOutNames = []) {
  const names = new Set(keptOutNames)
  return files.map((file) => String(file).replace(/\\/g, '/')).filter((file) => {
    const owner = packagedFileOwner(file)
    return owner && names.has(owner) && /node_modules\//.test(file)
  })
}

/** Reviewed not-shipped packages whose signature text appears in a bundled file, as { name, file }. */
export function findSignaturesInBundle(bundleFiles, notShippedPackages = {}) {
  const found = []
  for (const [name, entry] of Object.entries(notShippedPackages)) {
    const signature = String(entry?.absentSignature || '')
    if (!signature) continue
    for (const { file, text } of bundleFiles) if (text.includes(signature)) found.push({ name, file })
  }
  return found
}
