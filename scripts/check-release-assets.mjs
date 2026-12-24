import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export function assertWindowsReleaseAssetNames(names, version) {
  if (!version || !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[\w.-]+)?$/.test(version)) {
    throw new Error('A valid release version is required.')
  }
  const installer = `ADDOM-Setup-${version}.exe`
  const allowed = new Set([installer, `${installer}.blockmap`, 'latest.yml'])
  const unexpected = names.filter((name) => !allowed.has(name))
  if (unexpected.length) throw new Error(`Unexpected release assets: ${unexpected.join(', ')}`)
  if (!names.includes(installer)) throw new Error(`Missing Windows installer: ${installer}`)
  if (!names.includes('latest.yml')) throw new Error('Missing Windows update metadata: latest.yml')
}

export function checkWindowsReleaseAssetDirectory(directory, version) {
  const entries = fs.readdirSync(directory, { withFileTypes: true })
  // These are builder work products, never release uploads.
  const names = entries.filter((entry) => !(
    (entry.isDirectory() && entry.name === 'win-unpacked')
    || (entry.isFile() && ['builder-debug.yml', 'builder-effective-config.yaml'].includes(entry.name))
  )).map((entry) => {
    if (!entry.isFile()) throw new Error(`Unexpected non-file release asset: ${entry.name}`)
    return entry.name
  })
  assertWindowsReleaseAssetNames(names, version)
  return names
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const names = checkWindowsReleaseAssetDirectory(path.resolve(process.argv[2] || 'dist-electron'), version)
  console.log(`Verified Windows-only release assets: ${names.join(', ')}`)
}
