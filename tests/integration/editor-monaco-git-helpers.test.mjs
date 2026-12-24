import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildMonacoGitDecorations,
  getGitHunkAnchor,
} from '../../src/renderer/components/editor/editor-monaco-git-helpers.mjs'
import {
  buildMonacoDiffThemeData,
  buildMonacoThemeData,
} from '../../src/renderer/theme/specialized-theme-adapters.mjs'

test('every Git mark color is defined in each editor theme, and differs between dark and light', () => {
  const monaco = { Range: class Range {}, editor: { TrackedRangeStickiness: {} } }
  const hunk = (id, ...types) => ({ id, newStart: 1, newCount: 1, lines: types.map((type) => ({ type, text: '' })) })
  const { decorations } = buildMonacoGitDecorations(monaco, { getLineCount: () => 5 }, {
    status: 'ok',
    hunks: [hunk('a', 'add'), hunk('b', 'delete', 'add'), hunk('c', 'delete')],
  })
  assert.equal(decorations.length, 3)

  for (const { options } of decorations) {
    for (const { color } of [options.minimap, options.overviewRuler]) {
      for (const build of [buildMonacoThemeData, buildMonacoDiffThemeData]) {
        const [dark, light] = ['dark', 'light'].map((appearance) => build(appearance).colors[color.id])
        assert.match(dark, /^#[0-9a-f]{6}$/i, color.id)
        assert.match(light, /^#[0-9a-f]{6}$/i, color.id)
        assert.notEqual(dark, light, color.id)
      }
    }
  }
})

test('getGitHunkAnchor keeps deleted-only hunks anchored to the next surviving line when available', () => {
  const anchor = getGitHunkAnchor({
    newStart: 4,
    newCount: 0,
  }, 10)

  assert.deepEqual(anchor, {
    lineNumber: 4,
    isDeletedAnchor: true,
  })
})

test('getGitHunkAnchor falls back to the end-of-file line for deleted-only EOF hunks', () => {
  const anchor = getGitHunkAnchor({
    newStart: 10,
    newCount: 0,
  }, 9)

  assert.deepEqual(anchor, {
    lineNumber: 9,
    isDeletedAnchor: true,
  })
})

test('buildMonacoGitDecorations maps deleted-only hunks onto deterministic Monaco anchors', () => {
  const monaco = {
    Range: class Range {
      constructor(startLineNumber, startColumn, endLineNumber, endColumn) {
        this.startLineNumber = startLineNumber
        this.startColumn = startColumn
        this.endLineNumber = endLineNumber
        this.endColumn = endColumn
      }
    },
    editor: {
      MinimapPosition: {
        Gutter: 2,
      },
      OverviewRulerLane: {
        Left: 4,
      },
      TrackedRangeStickiness: {
        NeverGrowsWhenTypingAtEdges: 1,
      },
    },
  }
  const model = {
    getLineCount() {
      return 9
    },
  }

  const mapped = buildMonacoGitDecorations(monaco, model, {
    status: 'ok',
    dirtyBufferBlocked: false,
    hunks: [{
      id: 'hunk:1',
      header: '@@ -10,1 +10,0 @@',
      kind: 'deleted',
      newStart: 10,
      newCount: 0,
      lines: [{ type: 'delete', text: 'line 10' }],
    }],
  })

  assert.equal(mapped.decorations.length, 1)
  assert.equal(mapped.decorations[0].range.startLineNumber, 9)
  assert.equal(mapped.decorations[0].range.endLineNumber, 9)
  assert.equal(mapped.decorations[0].options.className, 'addom-git-line-hitbox addom-git-line-deleted')
  assert.equal(mapped.decorations[0].options.glyphMarginClassName, undefined)
  assert.equal(mapped.decorations[0].options.lineNumberClassName, 'addom-git-line-number addom-git-line-number-deleted')
  assert.deepEqual(mapped.decorations[0].options.minimap, {
    color: { id: 'minimapGutter.deletedBackground' },
    position: 2,
  })
  assert.deepEqual(mapped.decorations[0].options.overviewRuler, {
    color: { id: 'editorOverviewRuler.deletedForeground' },
    position: 4,
  })
  assert.equal(mapped.lineToHunkId.get(9), 'hunk:1')
  assert.deepEqual(mapped.anchorsByHunkId.get('hunk:1'), {
    lineNumber: 9,
    isDeletedAnchor: true,
  })
})

test('buildMonacoGitDecorations keeps minimap fallback in the gutter lane', () => {
  const monaco = {
    Range: class Range {
      constructor(startLineNumber, startColumn, endLineNumber, endColumn) {
        this.startLineNumber = startLineNumber
        this.startColumn = startColumn
        this.endLineNumber = endLineNumber
        this.endColumn = endColumn
      }
    },
    editor: {
      OverviewRulerLane: {
        Left: 4,
      },
      TrackedRangeStickiness: {
        NeverGrowsWhenTypingAtEdges: 1,
      },
    },
  }
  const model = {
    getLineCount() {
      return 4
    },
  }

  const mapped = buildMonacoGitDecorations(monaco, model, {
    status: 'ok',
    dirtyBufferBlocked: false,
    hunks: [{
      id: 'hunk:1',
      header: '@@ -1,1 +1,1 @@',
      kind: 'modified',
      newStart: 1,
      newCount: 1,
      lines: [{ type: 'delete', text: 'old 1' }, { type: 'add', text: 'line 1' }],
    }],
  })

  assert.deepEqual(mapped.decorations[0].options.minimap, {
    color: { id: 'minimapGutter.modifiedBackground' },
    position: 2,
  })
})

test('only changed lines are marked, not the unchanged lines Git puts around them', () => {
  const monaco = {
    Range: class Range { constructor(start, _a, end) { this.start = start; this.end = end } },
    editor: { OverviewRulerLane: { Left: 4 }, TrackedRangeStickiness: { NeverGrowsWhenTypingAtEdges: 1 } },
  }
  const line = (type) => ({ type, text: '' })
  const mapped = buildMonacoGitDecorations(monaco, { getLineCount: () => 20 }, {
    status: 'ok',
    hunks: [{
      id: 'h', header: '', kind: 'modified', newStart: 4, newCount: 9,
      lines: ['context', 'context', 'context', 'delete', 'add', 'add', 'context', 'delete', 'context', 'add', 'note', 'context'].map(line),
    }],
  })
  // Lines 4-6 are context, 7-8 replace one line, 9 is context, a line is gone before 10, and 11 is new.
  assert.deepEqual(
    mapped.decorations.map(({ range, options }) => [range.start, range.end, options.linesDecorationsClassName.split('-').at(-1)]),
    [[7, 8, 'modified'], [10, 10, 'deleted'], [11, 11, 'added']],
  )
  assert.deepEqual([...mapped.lineToHunkId.keys()], [7, 8, 10, 11])
  assert.equal(mapped.anchorsByHunkId.get('h').lineNumber, 7)
})

test('a file that is new from end to end is marked in the margin only', () => {
  const monaco = { Range: class Range {}, editor: { TrackedRangeStickiness: {} } }
  const build = (text, added) => {
    const lines = text.split('\n')
    const model = { getLineCount: () => lines.length, getLineContent: (number) => lines[number - 1] }
    const hunk = { id: 'a', newStart: 1, newCount: added, lines: Array.from({ length: added }, () => ({ type: 'add', text: '' })) }
    return buildMonacoGitDecorations(monaco, model, { status: 'ok', hunks: [hunk] }).decorations[0].options
  }
  for (const text of ['one\ntwo', 'one\ntwo\n']) {
    assert.doesNotMatch(build(text, 2).className, /addom-git-line-added/)
    assert.match(build(text, 2).linesDecorationsClassName, /addom-git-lines-added/)
  }
  assert.match(build('one\ntwo\nthree', 2).className, /addom-git-line-added/)
})
