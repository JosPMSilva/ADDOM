import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { parse } from '@babel/parser'

const files = ['chat/ChatPanelComposerArea.jsx', 'chat/ChatHeaderControls.jsx', 'chat/ChatPanelView.jsx',
  'chat/ToolActivityLine.jsx', 'chat/AttachedImagePreview.jsx', 'chat/ComposerCodeBlockAdvancedEditorModal.jsx',
  'editor/EditorMarkdownPreviewPane.jsx']
const brands = new Set(['ADDOM', 'PDF'])
function walk(node, visit, parent = null) {
  if (!node || typeof node !== 'object') return
  visit(node, parent)
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(child => walk(child, visit, node))
    else if (value && typeof value === 'object') walk(value, visit, node)
  }
}
function visibleLiterals(expression) {
  if (expression?.type === 'StringLiteral') return [expression.value]
  if (expression?.type === 'ConditionalExpression') return [...visibleLiterals(expression.consequent), ...visibleLiterals(expression.alternate)]
  return []
}
test('reviewed live UI surfaces translate visible text and user-facing attributes', () => {
  const violations = []
  for (const file of files) {
    const ast = parse(fs.readFileSync(`src/renderer/components/${file}`, 'utf8'), { sourceType: 'module', plugins: ['jsx'] })
    walk(ast, (node, parent) => {
      const values = node.type === 'JSXText' ? [node.value]
        : node.type === 'JSXAttribute' && ['title', 'aria-label', 'placeholder'].includes(node.name?.name)
          ? visibleLiterals(node.value?.type === 'JSXExpressionContainer' ? node.value.expression : node.value)
          : node.type === 'JSXExpressionContainer' && parent?.type !== 'JSXAttribute' ? visibleLiterals(node.expression) : []
      for (const value of values) {
        const text = value.replace(/\s+/g, ' ').trim()
        if (/[A-Za-z]{2,}/.test(text) && !brands.has(text)) violations.push(`${file}:${node.loc.start.line}: ${text}`)
      }
    })
  }
  assert.deepEqual(violations, [], violations.join('\n'))
})
