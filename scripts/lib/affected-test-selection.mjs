import path from 'node:path'
import ts from 'typescript'

const code = /\.(?:[cm]?js|jsx|tsx?)$/
export const coreSmoke = ['integration-runner-scope', 'file-atomic-save', 'provider-stream-error-replay', 'workspace-thread-activity-persistence']
  .map(name => `tests/integration/${name}.test.mjs`)

export function dependencies(file, source, sources) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.JS)
  if (ast.parseDiagnostics.length) throw new Error(`Cannot parse import graph: ${file}`)
  const found = new Set()
  function add(reference, renderer = false) {
    let target
    if (reference.startsWith('@/')) target = 'src/renderer/' + reference.slice(2)
    else if (renderer && reference.startsWith('/')) target = 'src/renderer' + reference
    else if (reference.startsWith('.')) target = path.posix.normalize(path.posix.join(path.posix.dirname(file), reference))
    else if (/^(src|tests)\//.test(reference)) target = reference
    else return
    target = target.split('?')[0]
    const candidates = [target, ...['.mjs', '.js', '.jsx', '.ts', '.tsx', '.cjs', '/index.mjs', '/index.js'].map(ext => target + ext)]
    found.add(candidates.find(candidate => sources.has(candidate)) || target)
  }
  function visit(node) {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) add(node.moduleSpecifier.text)
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const callee = node.expression.getText(ast)
      const first = node.arguments?.[0]
      if (first && ts.isStringLiteralLike(first)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword || ['require', 'URL', 'ssrLoadRendererModule', 'loadRendererModule'].includes(callee)) add(first.text, callee.includes('RendererModule'))
        // Source-contract fixtures read repository files rather than importing them.
        if (/^(src|tests)\//.test(first.text)) add(first.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return [...found]
}

export function selectAffected({ sources, changed, smoke = coreSmoke }) {
  const tests = [...sources.keys()].filter(file => /^tests\/integration\/[^/]+\.test\.mjs$/.test(file)).sort()
  const fallback = changed.filter(file => /^(package(?:-lock)?\.json|npm-shrinkwrap\.json|scripts\/|tests\/helpers\/|tests\/fixtures\/|\.github\/|vite\.config\.|eslint\.config\.|\.npmrc)/.test(file))
    .map(file => `shared infrastructure changed: ${file}`)
  const reverse = new Map()
  if (!fallback.length) try { for (const [file, source] of sources) {
    if (!code.test(file)) continue
    for (const dependency of dependencies(file, source, sources)) {
      if (!reverse.has(dependency)) reverse.set(dependency, new Set())
      reverse.get(dependency).add(file)
    }
  } } catch (error) { fallback.push(`import graph is incomplete: ${error.message}`) }
  const reasons = new Map()
  const pick = (file, reason) => {
    if (!reasons.has(file)) reasons.set(file, [])
    reasons.get(file).push(reason)
  }
  if (!fallback.length) for (const file of changed) {
    const queue = [[file, [file]]], seen = new Set()
    let reached = false
    while (queue.length) {
      const [current, chain] = queue.shift()
      if (seen.has(current)) continue
      seen.add(current)
      if (tests.includes(current)) { pick(current, `dependency: ${chain.join(' -> ')}`); reached = true }
      for (const importer of reverse.get(current) || []) queue.push([importer, [...chain, importer]])
    }
    if (!reached && (file.startsWith('src/') || file.startsWith('tests/'))) fallback.push(`no proven integration coverage for changed file: ${file}`)
  }
  if (fallback.length) for (const file of tests) pick(file, `full fallback: ${fallback.join('; ')}`)
  else for (const file of smoke) {
    if (!tests.includes(file)) throw new Error(`Core smoke file is missing: ${file}`)
    pick(file, 'core smoke')
  }
  return { full: fallback.length > 0, fallback, reasons: new Map([...reasons].sort(([a], [b]) => a.localeCompare(b))) }
}
