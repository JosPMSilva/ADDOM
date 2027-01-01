import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ssrLoadRendererModule, closeViteSsrLoader } from '../helpers/vite-ssr-loader.mjs'
after(closeViteSsrLoader)

test('live commentary stays ordered, an earlier thought is folded, and finished tools fold into one row', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const html = renderToStaticMarkup(React.createElement(Stream, { live: true, collapseReasoning: true, items: [
    { id: 'a', kind: 'commentary', label: 'Read the file first.' },
    { id: 'thought', kind: 'reasoning', label: 'Earlier private reasoning\nLatest reasoning line' },
    { id: 'b', kind: 'commentary', label: 'Run tests next.' },
    { id: 'group', kind: 'cluster', items: [
      { id: 't1', kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: 'one.txt', state: 'succeeded' },
      { id: 't2', kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: 'two.txt', state: 'succeeded' },
    ] },
  ] }))
  assert.ok(html.indexOf('Read the file first') < html.indexOf('Run tests next'))
  // The thought is no longer the newest entry, so it has finished and folds.
  assert.match(html, /Reasoned/)
  assert.doesNotMatch(html, /Latest reasoning line/)
  assert.match(html, /data-thought-collapsed="true"/)
  // Live: a run of two reads keeps both rows; a group of one would only repeat the second read.
  assert.match(html, /one\.txt/)
  assert.match(html, /two\.txt/)
  assert.doesNotMatch(html, /data-ui="execution-group"|data-ui="execution-cluster"/)
  // Settled: both reads read as one row; their files show when it is opened.
  const settled = renderToStaticMarkup(React.createElement(Stream, { collapseReasoning: true, items: [
    { id: 't1', kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: 'one.txt', state: 'succeeded' },
    { id: 't2', kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: 'two.txt', state: 'succeeded' },
  ] }))
  assert.match(settled, /Read 2 files/)
  assert.doesNotMatch(settled, /one\.txt/)
})

test('only additional files after a matching successful live row say more', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const file = (id, toolKind = 'file_read', identity = id) => ({ id, kind: 'tool', toolKind, identity, state: 'succeeded' })
  const render = (items, live = true) => renderToStaticMarkup(React.createElement(Stream, { items, live }))
  for (const [kind, verb] of [['file_read', 'Read'], ['file_edit', 'Edited'], ['file_write', 'Wrote']]) {
    const items = ['a', 'b', 'c'].map(id => file(id, kind))
    assert.ok(render(items).includes(`${verb} 2 more files`))
    assert.ok(render(items, false).includes(`${verb} 3 files`))
    assert.doesNotMatch(render([{ ...items[0], state: 'failed' }, ...items.slice(1)]), /more files/)
    assert.ok(render([...items, file('again', kind, 'a')]).includes(`${verb} 2 more files`))
    assert.ok(render([items[0], items[1], file('again', kind, 'a')]).includes(`${verb} 1 more file`))
  }
  const mixed = [file('a', 'file_edit'), file('b'), file('c')]
  assert.match(render(mixed), /Read 2 files/)
  const running = { id: 'test', kind: 'tool', toolKind: 'command', state: 'running', statusMark: '…', inputDetail: 'npm test' }
  const html = render([file('a'), file('b'), file('c'), running])
  assert.match(html, /Read 2 more files/)
  assert.match(html, /addom-shimmer-text-quiet[^>]*>[^<]*running npm test/i)
})

test('a live burst of tools keeps the first tool and one group that counts up from the third', async () => {
  const { groupExecutionStreamItems } = await ssrLoadRendererModule('/components/chat/execution-stream-grouping.mjs')
  const read = (id, state = 'succeeded') => ({ id, kind: 'tool', toolKind: 'file_read', verb: 'Read', identity: `${id}.mjs`, state })
  const shape = (items) => groupExecutionStreamItems(items, { collapseReasoning: true, live: true })
    .map((entry) => entry.kind === 'group' ? `group(${entry.items.map((i) => i.id).join(',')})` : entry.id)
  const thought = { id: 'r1', kind: 'reasoning', label: 'Look at the readers' }
  // A single later read stays a row (a group of one only repeats it); from the third read on each new
  // one, running or settled, lands in the same group and the visible row count never drops back.
  assert.deepEqual(shape([thought, read('a', 'running')]), ['r1', 'a'])
  assert.deepEqual(shape([thought, read('a'), read('b', 'running')]), ['r1', 'a', 'b'])
  assert.deepEqual(shape([thought, read('a'), read('b'), read('c', 'running')]), ['r1', 'a', 'group(b,c)'])
  assert.deepEqual(shape([thought, read('a'), read('b'), read('c'), read('d')]), ['r1', 'a', 'group(b,c,d)'])
  // The group keeps its id as it grows, so an opened group stays open.
  const ids = [4, 5, 6].map((n) => groupExecutionStreamItems([read('a'), ...['b', 'c', 'd', 'e'].slice(0, n - 2).map((id) => read(id))], { live: true })[1].id)
  assert.deepEqual(new Set(ids).size, 1)
  // A finished thought between tools folds into the run in its place, titled or not, so a model that
  // thinks between every call still reads as one group; a tool waiting on the user keeps its row.
  const second = { id: 'r2', kind: 'reasoning', label: 'Now search' }
  const waiting = { ...read('w', 'running'), toolKind: 'command', awaitingApproval: true }
  assert.deepEqual(shape([thought, read('a'), read('b'), second, read('c'), read('d'), waiting, read('e')]),
    ['r1', 'a', 'group(b,r2,c,d)', 'w', 'e'])
  // The newest thought keeps the last line, finished or not, until the next one takes it: no step ever
  // takes a line away.
  const heading = (id) => ({ id, kind: 'reasoning', label: `**Reading ${id}**` })
  assert.deepEqual(shape([heading('h1'), read('a'), heading('h2'), read('b'), heading('h3'), read('c')]),
    ['h1', 'a', 'group(h2,b,c)', 'h3'])
  assert.deepEqual(shape([heading('h1'), read('a'), heading('h2'), read('b')]), ['h1', 'a', 'b', 'h2'])
  const steps = [heading('h1'), read('a'), heading('h2'), read('b'), heading('h3'), read('c'), read('d'), heading('h4'), read('e')]
  const rows = steps.map((_, index) => {
    const items = steps.slice(0, index + 1)
    const last = items.at(-1)
    return groupExecutionStreamItems(items, { collapseReasoning: true, live: true, streamingItem: last.kind === 'reasoning' ? last : null }).length
  })
  assert.deepEqual(rows, rows.toSorted((a, b) => a - b))
  // The heading still being written stays visible below the group.
  const writing = heading('h4')
  assert.deepEqual(groupExecutionStreamItems([read('a'), heading('h2'), read('b'), read('c'), writing],
    { collapseReasoning: true, live: true, streamingItem: writing }).map((entry) => entry.kind === 'group' ? 'group' : entry.id),
  ['a', 'group', 'h4'])
  // Once the turn's words are being written, no thought is the newest step: it folds with the others.
  assert.deepEqual(groupExecutionStreamItems([read('a'), heading('h2'), read('b'), read('c'), writing],
    { collapseReasoning: true, live: true, answerFollows: true }).map((entry) => entry.kind === 'group' ? 'group' : entry.id),
  ['a', 'group'])
  // A failure inside the group is counted in its label.
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const html = renderToStaticMarkup(React.createElement(Stream, { live: true, collapseReasoning: true,
    items: [read('a'), read('b'), read('c', 'failed'), read('d', 'running')] }))
  assert.match(html, /1 failed/)
})

test('groups break at model messages, keep failures counted and leave active work visible', async () => {
  const { groupExecutionStreamItems } = await ssrLoadRendererModule('/components/chat/execution-stream-grouping.mjs')
  const tool = (id, toolKind, state = 'succeeded') => ({ id, kind: 'tool', toolKind, verb: 'Ran', identity: id, state })
  const items = [
    { id: 'r1', kind: 'reasoning', label: 'Look first' },
    tool('a', 'file_read'), { id: 'r2', kind: 'reasoning', label: 'Then search' }, tool('b', 'search'), tool('c', 'command', 'failed'),
    { id: 'm', kind: 'commentary', label: 'Now editing.' },
    tool('d', 'file_edit'),
    { id: 'r3', kind: 'reasoning', label: 'Next' },
    tool('e', 'file_edit'), tool('f', 'command', 'running'),
  ]
  const grouped = groupExecutionStreamItems(items, { collapseReasoning: true })
  assert.deepEqual(grouped.map((entry) => entry.kind === 'group' ? `group(${entry.items.map((i) => i.id).join(',')})` : entry.id), [
    'group(r1,a,r2,b,c)', 'm', 'group(d,r3,e)', 'f',
  ])
  // A single tool between messages keeps its own row.
  assert.deepEqual(groupExecutionStreamItems([tool('x', 'file_read'), { id: 'r', kind: 'reasoning', label: 'x' }], { collapseReasoning: true }).map((e) => e.id), ['x', 'r'])
  // The thought being written is never folded into a group.
  const streamingItem = { id: 's', kind: 'reasoning', label: 'live' }
  const live = groupExecutionStreamItems([tool('a', 'file_read'), tool('b', 'file_read'), streamingItem], { collapseReasoning: true, streamingItem })
  assert.equal(live[live.length - 1], streamingItem)

  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const html = renderToStaticMarkup(React.createElement(Stream, { collapseReasoning: true, items }))
  assert.match(html, /1 step failed/)
})

test('the newest live thought is one Thinking… row with its text behind it', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const html = renderToStaticMarkup(React.createElement(Stream, { live: true, collapseReasoning: true, items: [
    { id: 'a', kind: 'commentary', label: 'Read the file first.' },
    { id: 'thought', kind: 'reasoning', label: 'Earlier private reasoning\n\nLatest reasoning line' },
  ] }))
  assert.match(html, /Thinking…/)
  assert.match(html, /aria-label="Show reasoning"/)
  assert.doesNotMatch(html, /Earlier private reasoning|Latest reasoning line/)
})

test('a thought being written moves; a finished one reads Reasoned', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const render = (items) => renderToStaticMarkup(React.createElement(Stream, { live: true, collapseReasoning: true, items }))
  const live = render([{ id: 'r1', kind: 'reasoning', label: 'Weighing the options', startedAt: Date.now() - 14_000 }])
  assert.match(live, /addom-shimmer-text-quiet[^>]*>Thinking…</)
  const done = render([{ id: 'r1', kind: 'reasoning', label: 'Weighing the options', startedAt: 1 },
    { id: 'c', kind: 'commentary', label: 'Next.' }])
  assert.match(done, />Reasoned</)
  assert.doesNotMatch(done, /shimmer|elapsed/)
})

test('a thought that is one title is a plain row; several titles or text still open', async () => {
  const { default: Stream } = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  const render = (label) => renderToStaticMarkup(React.createElement(Stream, { live: false, collapseReasoning: true,
    items: [{ id: 'r1', kind: 'reasoning', label }, { id: 'c', kind: 'commentary', label: 'Next.' }] }))
  // A heading-only summary opened on its own title.
  const single = render('**Reading API route tests**')
  assert.match(single, /data-ui="execution-thought-row"/)
  assert.match(single, />Reading API route tests</)
  assert.doesNotMatch(single, /aria-expanded|Show reasoning/)
  assert.doesNotMatch(render('**Reading API route tests**\n\n**Reading API route tests**'), /aria-expanded/)
  assert.match(render('**Reading the store**\n\n**Checking the routes**'), /aria-expanded="false"/)
  assert.match(render('**Reading the store**\n\nThe store appends events in order.'), /aria-expanded="false"/)
})
