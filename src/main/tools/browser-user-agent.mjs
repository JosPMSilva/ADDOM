import fs from 'node:fs'

// The browser says what it is: Chrome's user agent for the engine it runs, with ADDOM's product
// token before Chrome's, as other Chromium-based apps do. Two other forms failed: a bare "ADDOM/1.0
// Browser Tool" drew "outdated browser" banners and bot challenges, and posing as Chrome (a
// Chrome-only string while the page's client hints still say plain Chromium) made Google refuse
// sign-in as "not a secure browser". The Electron token is left out.
const PLATFORM_TOKENS = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64',
}

function readAppVersion() {
  try {
    const manifest = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'))
    return String(manifest.version || '').trim()
  } catch {
    return ''
  }
}

const APP_VERSION = readAppVersion()

export function browserUserAgentFor(chromeVersion = '', { platform = process.platform, appVersion = APP_VERSION } = {}) {
  const version = String(chromeVersion || '').match(/\d+(?:\.\d+){0,3}/)?.[0]
  if (!version) return ''
  const platformToken = PLATFORM_TOKENS[platform] || PLATFORM_TOKENS.win32
  const product = appVersion ? `ADDOM/${appVersion}` : 'ADDOM'
  return `Mozilla/5.0 (${platformToken}) AppleWebKit/537.36 (KHTML, like Gecko) ${product} Chrome/${version} Safari/537.36`
}
