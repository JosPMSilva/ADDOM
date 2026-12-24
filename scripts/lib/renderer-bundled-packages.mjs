// The npm packages the renderer bundles into dist/: every package src/renderer imports by name.
// Vite copies their code (and their dependencies' code) into the renderer chunks, so they ship
// with ADDOM and need their notices, whichever package.json list declares them. Being bundled, they
// are kept out of dependencies and so out of app.asar's node_modules.
import fs from 'node:fs'
import path from 'node:path'

// Development tools the renderer loads only under the dev server; production builds leave them out.
const DEV_SERVER_ONLY = new Set(['react-grab', '@react-grab/mcp'])
const SOURCE_EXTENSIONS = /\.(mjs|js|jsx|cjs)$/
const SPECIFIER = /(?:import|export)\s+(?:[^'"`]*?from\s*)?['"]([^'"\n]+)['"]|import\(\s*['"]([^'"\n]+)['"]\s*\)/g

function sourceFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) sourceFiles(full, out)
    else if (SOURCE_EXTENSIONS.test(entry.name)) out.push(full)
  }
  return out
}

const packageRoot = (specifier) => specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]

export function rendererBundledPackages(root = process.cwd()) {
  const names = new Set()
  for (const file of sourceFiles(path.join(root, 'src', 'renderer'))) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(SPECIFIER)) {
      const specifier = match[1] || match[2]
      if (!specifier || /^[./]/.test(specifier) || specifier.startsWith('node:')) continue
      const name = packageRoot(specifier)
      if (!DEV_SERVER_ONLY.has(name)) names.add(name)
    }
  }
  return [...names].sort()
}
