import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBundledChromiumExecutablePath } from '../../src/main/tools/browser-runtime-paths.mjs'

// Real-browser tests launch the Chromium ADDOM itself uses: the repo's .playwright-browsers,
// installed by npm run browser:prepare-runtime. Playwright's default user cache is not consulted.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export const testChromiumPath = await resolveBundledChromiumExecutablePath({ resourcesPath: '', projectRoot: repoRoot })
export const testChromiumSkip = testChromiumPath ? false : 'Chromium is not installed; run npm run browser:prepare-runtime'
