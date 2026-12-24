import assert from 'node:assert/strict'
import { test } from 'node:test'
import hljs from 'highlight.js/lib/core'
import { detectEditorLanguage, detectHighlightLanguage } from '../../src/common/editor/file-languages.mjs'
import { extractFileOutline } from '../../src/main/tools/file-outline.mjs'
import { readMonacoDocumentOutline } from '../../src/renderer/components/editor/editor-monaco-document-outline.mjs'
import { EXTRA_HIGHLIGHT_LANGUAGES } from '../../src/renderer/syntax/highlight-extra-languages.mjs'

const SCRIPT = `class_name Pump
extends Node2D

signal drained(level: float)
enum State { IDLE, DRAINING }
const TEXT := """
func not_a_function():
"""
@export_range(0, 10) var speed: float = 2.0
@onready var gauge := $Room/Gauge

# Opens the valve.
func open(
	turns: int,
	force := 1.0,
) -> void:
	var local := turns
	var each := func(x): return x

	if local > 1:
		drained.emit(0.5)

class Needle:
	var angle := 0.0
	static func at(value: float) -> Needle:
		return null

func _ready() -> void: pass`

const summary = (symbols) => symbols.map((symbol) => `${symbol.kind} ${symbol.qualifiedName} ${symbol.startLine}-${symbol.endLine}`)

test('Godot scripts are their own language in the editor and in chat', () => {
  assert.equal(detectEditorLanguage('scripts/pump.gd'), 'gdscript')
  assert.equal(detectHighlightLanguage('scripts/pump.gd'), 'gdscript')
})

test('the outline lists members, skips locals and text, and follows indentation', () => {
  const outline = extractFileOutline(SCRIPT, 'pump.gd')
  assert.equal(outline.language, 'gdscript')
  assert.deepEqual(summary(outline.symbols), [
    'signal drained 4-4', 'enum State 5-5', 'const TEXT 6-8', 'var speed 9-9', 'var gauge 10-10',
    'function open 13-21', 'class Needle 23-26', 'var Needle.angle 24-24', 'method Needle.at 25-26', 'function _ready 28-28',
  ])
  assert.equal(outline.symbols.find((symbol) => symbol.name === 'open').docStartLine, 12)
})

test('the editor outline nests class members and points at the name', async () => {
  const lines = SCRIPT.split('\n')
  const model = {
    getLanguageId: () => 'gdscript',
    getLinesContent: () => lines,
    getLineMaxColumn: (line) => lines[line - 1].length + 1,
    getOffsetAt: ({ lineNumber, column }) => lines.slice(0, lineNumber - 1).join('\n').length + (lineNumber > 1 ? 1 : 0) + column - 1,
  }
  const outline = await readMonacoDocumentOutline({}, model, null)
  const needle = outline.items.find((item) => item.name === 'Needle')
  assert.deepEqual(needle.children.map((item) => item.name), ['angle', 'at'])
  const speed = outline.items.find((item) => item.name === 'speed')
  assert.equal(SCRIPT.slice(speed.rangeStartOffset, speed.rangeEndOffset), lines[8])
  assert.equal(lines[8].slice(speed.selectionColumn - 1, speed.selectionColumn + 4), 'speed')
})

test('chat and diffs colour GDScript words, node paths and annotations', () => {
  const instance = hljs.newInstance()
  instance.registerLanguage('gdscript', EXTRA_HIGHLIGHT_LANGUAGES.gdscript)
  const html = instance.highlight('@onready var gauge := $Room/Gauge\nfunc open(n: int) -> void: self.signal = null # done', { language: 'gdscript' }).value
  for (const part of [
    '<span class="hljs-meta">@onready</span>', '<span class="hljs-keyword">var</span>', '<span class="hljs-string">$Room/Gauge</span>',
    '<span class="hljs-title function_">open</span>', '<span class="hljs-type">int</span>', '<span class="hljs-literal">null</span>',
    '<span class="hljs-comment"># done</span>', 'self</span>.signal',
  ]) assert.ok(html.includes(part), `${part}\n${html}`)
})
