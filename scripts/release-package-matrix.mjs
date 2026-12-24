import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

export function resolveReleasePackageMatrix(developmentPlatforms = false) {
  if (![true, false, '', 'true', 'false'].includes(developmentPlatforms)) {
    throw new Error('Invalid development-platforms choice; expected true or false.')
  }
  const include = [{
    name: 'Windows x64', os: 'windows-latest', target: '--win', arch: '--x64',
    update_provider: 'github', artifact_name: 'ADDOM-Windows-x64',
    artifact_path: 'dist-electron/*.exe\ndist-electron/*.blockmap\ndist-electron/latest.yml',
  }]
  if (developmentPlatforms === true || developmentPlatforms === 'true') {
    include.push(
      {
        name: 'Development Linux x64', os: 'ubuntu-latest', target: '--linux', arch: '--x64',
        artifact_name: 'ADDOM-Development-Linux-x64',
        artifact_path: 'dist-electron/*.AppImage\ndist-electron/*.deb',
      },
      {
        name: 'Development macOS x64', os: 'macos-15-intel', target: '--mac', arch: '--x64',
        package_arch: 'x64', artifact_name: 'ADDOM-Development-macOS-x64',
        artifact_path: 'dist-electron/*.dmg\ndist-electron/*.zip',
      },
      {
        name: 'Development macOS arm64', os: 'macos-15', target: '--mac', arch: '--arm64',
        package_arch: 'arm64', artifact_name: 'ADDOM-Development-macOS-arm64',
        artifact_path: 'dist-electron/*.dmg\ndist-electron/*.zip',
      },
    )
  }
  return { include }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const matrix = JSON.stringify(resolveReleasePackageMatrix(process.env.DEVELOPMENT_PLATFORMS || false))
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${matrix}\n`)
  else console.log(matrix)
}
