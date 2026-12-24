import fs from 'node:fs'
import path from 'node:path'

// PDF.js data files the editor's PDF viewer loads at run time, served under `pdfjs/`.
// Left out on purpose: the QuickJS scripting engine (PDFs never run scripts here) and the
// Liberation fonts (GPL-2.0; system fonts stand in for them).
export const PDFJS_ASSET_DIRS = Object.freeze({
  cmaps: /^(?:.+\.bcmap|LICENSE)$/,
  iccs: /^(?:.+\.icc|LICENSE)$/,
  standard_fonts: /^(?:Foxit.+\.pfb|LICENSE_FOXIT)$/,
  wasm: /^(?:(?:jbig2|openjpeg)(?:\.wasm|_nowasm_fallback\.js)|qcms_bg\.wasm|LICENSE_(?:PDFJS_)?(?:JBIG2|OPENJPEG|QCMS))$/,
})

export const PDFJS_ASSET_PREFIX = 'pdfjs'

// The same files must stay out of the packaged app, where the main process reads pdfjs-dist
// from node_modules (package.json build.files excludes them; after-pack checks the result).
export const PDFJS_NOT_SHIPPED = /(?:^|\/)(?:node_modules\/pdfjs-dist|pdfjs)\/(?:.+\/)?(?:Liberation[^/]*|LICENSE_LIBERATION|quickjs[^/]*|LICENSE_(?:PDFJS_)?QUICKJS|pdf\.sandbox[^/]*)$/i

/** Packaged paths (any slash style) that the notices say are not shipped. */
export function findPdfjsNotShipped(paths) {
  return paths.map((entry) => String(entry).replace(/\\/g, '/')).filter((entry) => PDFJS_NOT_SHIPPED.test(entry))
}

const CONTENT_TYPES = Object.freeze({
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
})

/** Every shipped file as { dir, name, absolutePath }, read from the installed pdfjs-dist package. */
export function listPdfjsAssets(packageRoot) {
  const files = []
  for (const [dir, pattern] of Object.entries(PDFJS_ASSET_DIRS)) {
    const absoluteDir = path.join(packageRoot, dir)
    if (!fs.existsSync(absoluteDir)) continue
    for (const name of fs.readdirSync(absoluteDir).sort()) {
      if (pattern.test(name)) files.push({ dir, name, absolutePath: path.join(absoluteDir, name) })
    }
  }
  return files
}

/** Vite plugin: emits the PDF.js data files into the build and serves them in dev. */
export function pdfjsAssetsPlugin({ packageRoot }) {
  return {
    name: 'addom-pdfjs-assets',
    configureServer(server) {
      const byUrl = new Map(listPdfjsAssets(packageRoot).map((file) => [`/${PDFJS_ASSET_PREFIX}/${file.dir}/${file.name}`, file]))
      server.middlewares.use((req, res, next) => {
        const file = byUrl.get(String(req.url || '').split('?')[0])
        if (!file) { next(); return }
        res.setHeader('Content-Type', CONTENT_TYPES[path.extname(file.name)] || 'application/octet-stream')
        fs.createReadStream(file.absolutePath).pipe(res)
      })
    },
    generateBundle() {
      for (const file of listPdfjsAssets(packageRoot)) {
        this.emitFile({
          type: 'asset',
          fileName: `${PDFJS_ASSET_PREFIX}/${file.dir}/${file.name}`,
          source: fs.readFileSync(file.absolutePath),
        })
      }
    },
  }
}
