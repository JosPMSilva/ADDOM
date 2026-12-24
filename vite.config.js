import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { createRequire } from 'module'
import { pdfjsAssetsPlugin } from './scripts/lib/vite-pdfjs-assets.mjs'
import { dynamicJsonImportsPlugin } from './scripts/lib/vite-dynamic-json-imports.mjs'
import { stripMonacoHasCssPlugin } from './scripts/lib/vite-strip-monaco-has-css.mjs'

const require = createRequire(import.meta.url)
const tailwindcss = require('@tailwindcss/postcss')
const autoprefixer = require('autoprefixer')

function buildRendererCsp({ isProd }) {
  return [
    "default-src 'self'",
    isProd ? "script-src 'self'" : "script-src 'self' 'unsafe-inline'",
    isProd ? "worker-src 'self' blob:" : "worker-src 'self' blob: http://localhost:5173",
    isProd
      ? "style-src 'self' 'unsafe-inline'"
      : "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    isProd
      ? "font-src 'self' data:"
      : "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: addom-attachment:",
    "media-src 'self' addom-attachment:",
    isProd ? "connect-src 'self'" : "connect-src 'self' http://localhost:5173 ws://localhost:5173 http://localhost:4723",
    "object-src 'none'",
    'frame-src addom-mockup:',
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}

// Vite config for the renderer process only.
// Electron main process is plain Node.js — not bundled by Vite.
//
// Monaco workers are configured via src/renderer/monaco-setup.js using
// Vite's native ?worker import syntax — no plugin needed.
export default defineConfig(({ mode }) => {
  const isProd = mode === 'production'

  const plugins = [react()]
  const rendererCsp = buildRendererCsp({ isProd })

  plugins.push(pdfjsAssetsPlugin({ packageRoot: path.resolve(__dirname, 'node_modules/pdfjs-dist') }))
  plugins.push(dynamicJsonImportsPlugin())
  plugins.push(stripMonacoHasCssPlugin())
  plugins.push({
    name: 'addom-renderer-csp',
    transformIndexHtml(html) {
      return html.replace(/%ADDOM_RENDERER_CSP%/g, rendererCsp)
    },
  })

  return {
    plugins,
    root: 'src/renderer',
    base: './',
    css: {
      postcss: {
        plugins: [
          tailwindcss(),
          autoprefixer(),
        ],
      },
    },
    // Large packages reached only from lazily loaded views are bundled at start, so opening one in dev
    // does not re-bundle and reload the page (vite.dev/guide/dep-pre-bundling, read 2026-11-21).
    optimizeDeps: {
      include: [
        '@monaco-editor/react',
        'monaco-editor',
        'react-markdown',
        'mermaid',
        'pdfjs-dist',
      ],
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src/renderer'),
        'elkjs/lib/elk.bundled.js': path.resolve(__dirname, 'src/renderer/components/markdown/mermaid-elk-unavailable.mjs'),
      },
    },
    build: {
      outDir: '../../dist',
      emptyOutDir: true,
      chunkSizeWarningLimit: 5000,  // Monaco core is ~4 MB — expected for a desktop app
      rollupOptions: {
        output: {
          // Shared runtime modules get chunks of their own. Left unassigned, Rollup put React in
          // monaco-react and Vite's preload helper in monaco-editor-common, so the entry imported
          // both chunks statically and index.html preloaded four Monaco chunks (2 MB) on every boot,
          // though the editor is lazy. (vite.dev/config/build-options and
          // rollupjs.org/configuration-options/#output-manualchunks, read 2026-12-02.)
          manualChunks(id) {
            const normalizedId = id.replace(/\\/g, '/')
            if (normalizedId.startsWith('\0vite/') || normalizedId.startsWith('\0commonjsHelpers')) return 'vite-runtime'
            if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalizedId)) return 'react-vendor'
            if (normalizedId.includes('/node_modules/@xterm/')) {
              return 'terminal-xterm'
            }
            if (normalizedId.includes('/node_modules/@monaco-editor/')) return 'monaco-react'
            if (normalizedId.includes('/node_modules/monaco-editor/esm/vs/editor/contrib/')) return 'monaco-editor-contrib'
            if (normalizedId.includes('/node_modules/monaco-editor/esm/vs/editor/common/')) return 'monaco-editor-common'
            if (normalizedId.includes('/node_modules/monaco-editor/esm/vs/editor/browser/')) return 'monaco-editor-browser'
            if (normalizedId.includes('/node_modules/monaco-editor/esm/vs/platform/')) return 'monaco-platform'
            if (normalizedId.includes('/node_modules/monaco-editor/esm/vs/base/')) return 'monaco-base'
            if (
              normalizedId.includes('/src/common/api-clients/generated/')
              || normalizedId.includes('/src/common/api-clients/model-catalog')
              || normalizedId.includes('/src/common/api-clients/model-registry')
              || normalizedId.includes('/src/common/api-clients/openrouter-compatibility-data.mjs')
              || normalizedId.includes('/src/common/api-clients/provider-model-adapters.mjs')
              || normalizedId.includes('/src/common/api-clients/openai-model-runtime-support.mjs')
              || normalizedId.includes('/src/main/api-clients/openai-account-capability-contract.mjs')
            ) {
              return 'model-catalog'
            }
            return undefined
          },
        },
      },
    },
    server: {
      port: 5173,
      strictPort: true,
      fs: {
        allow: [
          path.resolve(__dirname),
          path.resolve(__dirname, 'node_modules'),
        ],
      },
    },
  }
})
