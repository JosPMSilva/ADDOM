import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@typescript-eslint/parser'
import { LOCALES_ROOT, REPO_ROOT, isDirectExecution } from './lib/i18n-locale-utils.mjs'

const RENDERER_ROOT = path.join(REPO_ROOT, 'src', 'renderer')
const WRAPPERS = {
  translateExecutionLabel: { prefix: 'core:executionStream.', key: 0, fallback: 1 },
  translateBootstrapFailure: { prefix: 'core:startup.bootstrapFailure.', key: 0, fallback: 1 },
  translateContextMeterText: { key: 0, fallback: 1 },
  translateComposerPlaceholder: { key: 0, fallback: 1 },
  translateOpenAIEventText: { key: 0, fallback: 1 },
  translateExecutionText: { key: 0, fallback: 1 },
  translateRendererText: { key: 1, fallback: 2 },
}

function walk(node, visit, ancestors = [], stopNestedFunctions = false) {
  if (!node || typeof node.type !== 'string') return
  if (stopNestedFunctions && ancestors.length && /Function/.test(node.type)) return
  visit(node, ancestors)
  for (const [key, child] of Object.entries(node)) {
    if (['parent', 'tokens', 'comments', 'loc', 'range'].includes(key)) continue
    if (Array.isArray(child)) child.forEach((entry) => walk(entry, visit, [...ancestors, node], stopNestedFunctions))
    else if (child && typeof child === 'object') walk(child, visit, [...ancestors, node], stopNestedFunctions)
  }
}

function property(node, name) {
  return node?.properties?.find((entry) => (entry.key?.name || entry.key?.value) === name)?.value
}

function strings(node, bindings = new Map(), seen = new Set()) {
  if (!node) return []
  if (node.type === 'Literal' && typeof node.value === 'string') return [node.value]
  if (node.type === 'ConditionalExpression') return [...strings(node.consequent, bindings, seen), ...strings(node.alternate, bindings, seen)]
  if (node.type === 'ArrayExpression') return node.elements.flatMap((entry) => strings(entry, bindings, seen))
  if (node.type === 'Identifier' && bindings.has(node.name) && !seen.has(node.name)) {
    return strings(bindings.get(node.name), bindings, new Set([...seen, node.name]))
  }
  if (node.type === 'TemplateLiteral') {
    let values = [node.quasis[0].value.cooked]
    for (let index = 0; index < node.expressions.length; index += 1) {
      const replacements = strings(node.expressions[index], bindings, seen)
      if (replacements.length === 0) return []
      values = values.flatMap((value) => replacements.map((replacement) => value + replacement + node.quasis[index + 1].value.cooked))
    }
    return values
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    return strings(node.left, bindings, seen).flatMap((left) => strings(node.right, bindings, seen).map((right) => left + right))
  }
  return []
}

function translationNamespaces(scope, bindings) {
  let namespaces = ['core', 'settings']
  walk(scope, (node) => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return
    const name = node.callee.name
    if (name === 'useSettingsTranslator' || name === 'getDefaultSettingsTranslator') namespaces = ['settings', 'core']
    if (['useSettingsTranslator', 'useRendererTranslation', 'useTranslation'].includes(name)) {
      const explicit = strings(node.arguments[0], bindings)
      if (explicit.length) namespaces = explicit
    }
    if (name === 'createRendererTranslator') {
      const explicit = strings(property(node.arguments[0], 'namespaces'), bindings)
      if (explicit.length) namespaces = explicit
    }
  }, [], true)
  return namespaces
}

/** Static literals, finite conditional keys and known wrapper prefixes are checked.
 * Runtime-computed identifiers remain outside this static contract. */
export function collectRendererTranslationReferences(source, { file = '(source)' } = {}) {
  const ast = parse(source, { sourceType: 'module', ecmaVersion: 'latest', ecmaFeatures: { jsx: true }, loc: true })
  const scopeBindings = new Map()
  const isScope = (node) => node.type === 'Program' || node.type === 'BlockStatement' || /Function/.test(node.type)
  walk(ast, (node, ancestors) => {
    const scope = [...ancestors].reverse().find(isScope) || ast
    if (!scopeBindings.has(scope)) scopeBindings.set(scope, new Map())
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') scopeBindings.get(scope).set(node.id.name, node.init)
    if (/Function/.test(node.type)) {
      if (!scopeBindings.has(node)) scopeBindings.set(node, new Map())
      for (const parameter of node.params || []) {
        const id = parameter.type === 'AssignmentPattern' ? parameter.left : parameter
        if (id.type === 'Identifier') scopeBindings.get(node).set(id.name, null)
      }
    }
  })
  const references = []
  const namespaceCache = new Map()
  const namespacesFor = (scope, bindings) => {
    if (!namespaceCache.has(scope)) namespaceCache.set(scope, translationNamespaces(scope, bindings))
    return namespaceCache.get(scope)
  }
  walk(ast, (node, ancestors) => {
    const scope = [...ancestors].reverse().find((entry) => /Function/.test(entry.type)) || ast
    const bindings = new Map([...[ast, ...ancestors.filter(isScope)].flatMap((entry) => [...(scopeBindings.get(entry) || [])])])
    let keys = []
    let defaults = []
    let prefix = ''
    if (node.type === 'CallExpression') {
      const callee = node.callee
      const name = callee.type === 'Identifier' ? callee.name : callee.property?.name
      const localBinding = bindings.get(name)
      if (callee.type === 'Identifier' && name === 't' && ['ArrowFunctionExpression', 'FunctionExpression'].includes(localBinding?.type)) return
      const wrapper = callee.type === 'Identifier' ? WRAPPERS[name] : null
      if (wrapper) {
        keys = strings(node.arguments[wrapper.key], bindings)
        defaults = strings(node.arguments[wrapper.fallback], bindings)
        prefix = wrapper.prefix || ''
      } else if (name === 'translate' && node.arguments[0]?.type === 'Identifier' && node.arguments[0].name === 't') {
        keys = strings(node.arguments[1], bindings)
        defaults = strings(node.arguments[2], bindings)
      } else if (['t', 'translate', 'fallbackTranslator', 'DEFAULT_SETTINGS_TRANSLATOR'].includes(name)) {
        keys = strings(node.arguments[0], bindings)
        defaults = strings(property(node.arguments[1], 'defaultValue'), bindings)
        if (!defaults.length) defaults = strings(node.arguments[1], bindings)
      }
    } else if (node.type === 'Property' && /^(label|title|description|message|tip)Key$/.test(node.key?.name || '')) {
      // These static descriptor keys are passed through t(row.labelKey), etc.
      keys = strings(node.value, bindings)
      const object = ancestors.at(-1)
      defaults = strings(property(object, 'defaultValue') || property(object, 'defaultLabel') || property(object, 'tipDefault'), bindings)
    }
    for (const [index, key] of keys.entries()) {
      const resolved = prefix + key
      if (!resolved || resolved.endsWith('.')) continue
      references.push({ key: resolved, namespaces: namespacesFor(scope, bindings), defaultValue: defaults[index] || defaults[0] || '', file, line: node.loc.start.line })
    }
  })
  return references
}

function sourceFiles(root, result = []) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name)
    if (entry.isDirectory() && !['locales', 'node_modules'].includes(entry.name) && !entry.name.startsWith('.')) sourceFiles(file, result)
    else if (entry.isFile() && /\.(?:jsx?|mjs)$/.test(entry.name)) result.push(file)
  }
  return result.sort()
}

function readKey(catalogs, key) {
  const [namespace, keyPath] = key.split(':')
  return keyPath?.split('.').reduce((value, part) => value?.[part], catalogs[namespace])
}

export function validateRendererTranslationKeys({ rendererRoot = RENDERER_ROOT, localesRoot = LOCALES_ROOT } = {}) {
  const catalogs = Object.fromEntries(fs.readdirSync(path.join(localesRoot, 'en')).filter((file) => file.endsWith('.json'))
    .map((file) => [file.slice(0, -5), JSON.parse(fs.readFileSync(path.join(localesRoot, 'en', file), 'utf8'))]))
  const issues = []
  const references = []
  const files = sourceFiles(rendererRoot)
  for (const file of files) {
    const relative = path.relative(REPO_ROOT, file).split(path.sep).join('/')
    try {
      references.push(...collectRendererTranslationReferences(fs.readFileSync(file, 'utf8'), { file: relative }))
    } catch (error) {
      issues.push({ type: 'parse_error', file: relative, message: error.message })
    }
  }
  const missing = new Map()
  for (const reference of references) {
    const candidates = reference.key.includes(':') ? [reference.key] : reference.namespaces.map((namespace) => `${namespace}:${reference.key}`)
    if (candidates.some((key) => typeof readKey(catalogs, key) === 'string')) continue
    const key = candidates[0]
    if (!missing.has(key) || (!missing.get(key).defaultValue && reference.defaultValue)) missing.set(key, { ...reference, key, type: 'missing_renderer_key' })
  }
  issues.push(...[...missing.values()].sort((left, right) => left.key.localeCompare(right.key)))
  return { checkedFiles: files.length, references, issues }
}

if (isDirectExecution(import.meta.url)) {
  const result = validateRendererTranslationKeys()
  console.log(`Checked renderer files: ${result.checkedFiles}; static translation references: ${result.references.length}`)
  for (const issue of result.issues) console.error(`${issue.file}:${issue.line || 1}: ${issue.key || issue.message}`)
  if (result.issues.length) process.exitCode = 1
  else console.log('Renderer translation key validation passed.')
}
