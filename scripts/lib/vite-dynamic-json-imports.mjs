// The dev server serves an imported JSON file as a JavaScript module and drops the
// `with { type: 'json' }` attribute from static imports, but it leaves the attribute on a dynamic
// `import()`. The browser then expects a JSON module, gets JavaScript and refuses it on its strict
// MIME check, so every locale loaded on demand failed to start the dev app (vitejs/vite#19095,
// open; read 2026-12-03). The source keeps the attribute, which Node needs to import the same
// files. The build bundles the JSON itself, so only the dev server is involved.
const DYNAMIC_JSON_IMPORT = /(import\(\s*(['"])[^'"\n]+\.json\2)(\s*,\s*\{\s*with\s*:\s*\{\s*type\s*:\s*(['"])json\4\s*\}\s*\}\s*)(?=\))/g

// The attribute is blanked out with spaces, so no code moves and the module's source map stays
// exact (rollupjs.org/plugin-development, transform hook: "If the transformation does not move
// code, you can preserve existing sourcemaps by setting map to null", read 2026-12-03).
export function stripDynamicJsonImportAttributes(code) {
  let changed = false
  const next = String(code).replace(DYNAMIC_JSON_IMPORT, (_match, call, _quote, attribute) => {
    changed = true
    return `${call}${attribute.replace(/[^\n]/g, ' ')}`
  })
  return changed ? next : null
}

export function dynamicJsonImportsPlugin() {
  return {
    name: 'addom-dynamic-json-imports',
    apply: 'serve',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('/node_modules/') || !/\.(?:mjs|js|jsx)(?:\?|$)/.test(id)) return null
      if (!code.includes('import(') || !code.includes('json')) return null
      const next = stripDynamicJsonImportAttributes(code)
      return next === null ? null : { code: next, map: null }
    },
  }
}
