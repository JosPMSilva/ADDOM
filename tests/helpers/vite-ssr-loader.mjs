import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '../..')
const VITE_CONFIG_FILE = path.join(REPO_ROOT, 'vite.config.js')
const VITE_SSR_CACHE_DIR = path.join(REPO_ROOT, '.vite-test-cache', String(process.pid))

let viteServerPromise = null

export async function getViteSsrTestServer() {
  if (!viteServerPromise) {
    viteServerPromise = createServer({
      configFile: VITE_CONFIG_FILE,
      mode: 'development',
      appType: 'custom',
      cacheDir: VITE_SSR_CACHE_DIR,
      plugins: [{
        name: 'ssr-monaco-browser-boundary',
        configResolved(config) {
          // Vite drops null overrides while merging config. Disable watching after that merge,
          // before the watcher is created, so generated-file writes cannot reset fixture locale.
          config.server.watch = null
        },
        transform(_code, id, options) {
          if (options?.ssr && id.replaceAll('\\', '/').endsWith('/src/renderer/monaco-setup.js')) {
            // SSR checks the surrounding shell; mounted browser fixtures verify
            // the real Monaco setup, CSS and workers through the client build.
            return 'export {}'
          }
          if (options?.ssr && id.replaceAll('\\', '/').endsWith('/components/editor/EditorMonacoSurface.jsx')) {
            // Monaco is a browser surface. Keep its surrounding controls real in
            // SSR; mounted fixtures exercise the editor and its observers.
            return 'export default function EditorMonacoSurface() { return null }'
          }
          return null
        },
      }],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        port: 0,
        strictPort: false,
      },
      optimizeDeps: {
        disabled: true,
        noDiscovery: true,
      },
      logLevel: 'error',
    }).then(async (server) => {
      // Renderer fixtures use an explicit language, independent of the host OS.
      const { default: settings } = await server.ssrLoadModule('/store/useSettingsStore.js')
      settings.getInitialState().uiLocale = 'en'
      settings.setState({ uiLocale: 'en' })
      const { syncRendererUiLocale } = await server.ssrLoadModule('/i18n/init.mjs')
      await syncRendererUiLocale('en')
      return server
    })
  }
  return viteServerPromise
}

export async function ssrLoadRendererModule(modulePath) {
  const server = await getViteSsrTestServer()
  const ref = String(modulePath || '').startsWith('/')
    ? String(modulePath)
    : `/${String(modulePath || '').replace(/^\/+/, '')}`
  return server.ssrLoadModule(ref)
}

export async function closeViteSsrLoader() {
  if (!viteServerPromise) return
  try {
    const server = await viteServerPromise
    await server.close()
  } finally {
    viteServerPromise = null
  }
}
