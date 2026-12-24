import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let CanonicalExecutionStream = null
let EvidenceDetail = null
let rendererUseAppStore = null

before(async () => {
  const canonicalMod = await ssrLoadRendererModule('/components/chat/CanonicalExecutionStream.jsx')
  CanonicalExecutionStream = canonicalMod?.default || null
  const evidenceMod = await ssrLoadRendererModule('/components/chat/ExecutionEvidenceDisclosure.jsx')
  EvidenceDetail = evidenceMod?.EvidenceDetail || null
  const appStoreMod = await ssrLoadRendererModule('/store/useAppStore.js')
  rendererUseAppStore = appStoreMod?.default || null
})

after(async () => {
  await closeViteSsrLoader()
})

test('canonical stream shades reasoning brighter than tool verb/identity', () => {
  assert.ok(CanonicalExecutionStream)
  const html = renderToStaticMarkup(
    React.createElement(CanonicalExecutionStream, {
      items: [
        {
          id: 'reasoning:1',
          kind: 'reasoning',
          label: 'Planning the PDF/A checker.',
        },
        {
          id: 'tool:1',
          kind: 'tool',
          label: 'Edited pdfa_checker.py',
          verb: 'Edited',
          identity: 'pdfa_checker.py',
          statusMark: '✓',
          accessibleStatus: 'Succeeded',
          expandable: false,
          evidenceSections: [],
        },
        {
          id: 'tool:2',
          kind: 'tool',
          label: 'Read file',
          verb: 'Read file',
          identity: '',
          statusMark: '✓',
          accessibleStatus: 'Succeeded',
          expandable: false,
          evidenceSections: [],
        },
      ],
    }),
  )

  assert.match(html, /data-ui="execution-reasoning"/)
  assert.match(html, /text-text-secondary/)
  assert.match(html, /chat-typo-exec-row-verb[^"]*text-text-tertiary[^"]*">Edited</)
  assert.match(html, /chat-typo-exec-row-identity[^"]*text-text-subtle[^"]*">pdfa_checker\.py</)
  assert.match(html, /chat-typo-exec-row-verb[^"]*text-text-tertiary[^"]*">Read file</)
  assert.doesNotMatch(html, /execution-evidence-row[\s\S]*text-text-primary/)
})

test('settled canonical stream collapses reasoning into Reasoned rows', () => {
  assert.ok(CanonicalExecutionStream)
  const html = renderToStaticMarkup(
    React.createElement(CanonicalExecutionStream, {
      collapseReasoning: true,
      items: [
        {
          id: 'tool:1',
          kind: 'tool',
          label: 'Grepped pattern',
          verb: 'Grepped',
          identity: 'pattern',
          statusMark: '✓',
          accessibleStatus: 'Succeeded',
          expandable: false,
          evidenceSections: [],
        },
        {
          id: 'reasoning:1',
          kind: 'reasoning',
          label: 'All 12 tests pass. Preparing a concise summary of the improvements.',
        },
        {
          id: 'tool:2',
          kind: 'tool',
          label: 'Read file',
          verb: 'Read',
          identity: 'notes.md',
          statusMark: '✓',
          accessibleStatus: 'Succeeded',
          expandable: false,
          evidenceSections: [],
        },
      ],
    }),
  )

  assert.match(html, /data-thought-collapsed="true"/)
  assert.match(html, /chat-typo-exec-row-verb[^"]*">Reasoned</)
  assert.doesNotMatch(html, /briefly/)
  assert.doesNotMatch(html, /Preparing a concise summary/)
  assert.doesNotMatch(html, /data-ui="execution-thought-detail"/)
})

test('live canonical stream keeps commentary expanded', () => {
  assert.ok(CanonicalExecutionStream)
  const html = renderToStaticMarkup(
    React.createElement(CanonicalExecutionStream, {
      collapseReasoning: false,
      items: [
        {
          id: 'reasoning:live',
          kind: 'commentary',
          label: 'Planning the next edit.',
        },
      ],
    }),
  )

  assert.match(html, /Planning the next edit\./)
  assert.doesNotMatch(html, /data-thought-collapsed/)
})

test('evidence duration values use exec output body typography', () => {
  assert.equal(typeof EvidenceDetail, 'function')
  const html = renderToStaticMarkup(
    React.createElement(EvidenceDetail, {
      sections: [
        { key: 'result', label: 'Result', value: '{"ok":true}', mono: true },
        { key: 'duration', label: 'Duration', value: '53ms', mono: false },
      ],
    }),
  )

  assert.match(html, /data-ui="execution-evidence-detail"/)
  assert.match(html, /chat-typo-exec-row-label[^"]*text-text-tertiary[^"]*">Duration</)
  assert.match(html, /chat-typo-exec-output-body[^"]*text-text-secondary[^"]*">53ms</)
  // The output scrolls inside its box and fades at the bottom while more sits below (scroll-driven mask).
  assert.match(html, /<pre data-ui="execution-evidence-output" class="exec-output-scroll chat-typo-exec-output-body[^"]*font-mono[^"]*">/)
})

test('evidence labels follow the interface language', async () => {
  const { buildExecutionEvidenceSections } = await ssrLoadRendererModule('/components/chat/execution-evidence-view-model.mjs')
  const { initializeRendererI18n, syncRendererUiLocale } = await ssrLoadRendererModule('/i18n/init.mjs')
  const sections = buildExecutionEvidenceSections({
    toolKind: 'command',
    evidence: {
      input: 'npm test',
      outputs: [{ eventId: 'o1', stream: 'stdout', detail: 'ok' }, { eventId: 'e1', stream: 'stderr', detail: 'warn' }],
      outputTruncated: true,
      result: 'done',
      exitCode: 1,
      durationMs: 1500,
    },
  })
  try {
    await initializeRendererI18n({ uiLocale: 'pt-BR' })
    await syncRendererUiLocale('pt-BR')
    const html = renderToStaticMarkup(React.createElement(EvidenceDetail, { sections }))
    for (const label of ['Comando', 'Saída', 'Saída de erro', 'Saída retida', 'Resultado', 'Código de saída', 'Duração']) {
      assert.match(html, new RegExp(`>${label}<`))
    }
    assert.match(html, /A saída anterior foi omitida/)
    assert.match(html, />\s*1,5\s?s\s*</)
    assert.doesNotMatch(html, />(Command|Output|Stderr|Result|Exit code|Duration)</)
  } finally {
    await syncRendererUiLocale('en')
  }
})

test('canonical file evidence makes only recognized filenames directly navigable', () => {
  assert.equal(typeof rendererUseAppStore?.getState, 'function')
  const previousProjectFolder = rendererUseAppStore.getState().projectFolder
  const previousProjectId = rendererUseAppStore.getState().activeProjectId

  try {
    rendererUseAppStore.setState({
      projectFolder: 'C:/Users/example/Documents/ADDOM',
      activeProjectId: 'project_addom',
    })
    const html = renderToStaticMarkup(
      React.createElement(CanonicalExecutionStream, {
        items: [
          {
            id: 'tool:markdown',
            kind: 'tool',
            toolKind: 'file_read',
            label: 'Read SKILL.md',
            verb: 'Read',
            identity: 'SKILL.md',
            statusMark: '✓',
            accessibleStatus: 'Succeeded',
            expandable: true,
            expandedEvidence: { input: 'skills/example/SKILL.md' },
            evidenceSections: [{ key: 'path', label: 'Path', value: 'skills/example/SKILL.md' }],
          },
          {
            id: 'tool:json',
            kind: 'tool',
            toolKind: 'file_read',
            label: 'Read package.json',
            verb: 'Read',
            identity: 'package.json',
            statusMark: '✓',
            accessibleStatus: 'Succeeded',
            expandable: false,
            expandedEvidence: { input: 'package.json' },
            evidenceSections: [],
          },
          {
            id: 'tool:external-markdown',
            kind: 'tool',
            toolKind: 'file_read',
            label: 'Read SKILL.md',
            verb: 'Read',
            identity: 'SKILL.md',
            statusMark: '✓',
            accessibleStatus: 'Succeeded',
            expandable: true,
            expandedEvidence: { input: 'C:/Users/example/AppData/Roaming/ADDOM/openai-account/codex-home/skills/example/SKILL.md' },
            evidenceSections: [],
          },
          {
            id: 'tool:external-json',
            kind: 'tool',
            toolKind: 'file_read',
            label: 'Read manifest.json',
            verb: 'Read',
            identity: 'manifest.json',
            statusMark: '✓',
            accessibleStatus: 'Succeeded',
            expandable: false,
            expandedEvidence: { input: 'C:/Users/example/AppData/Roaming/ADDOM/openai-account/codex-home/manifest.json' },
            evidenceSections: [],
          },
          {
            id: 'tool:command',
            kind: 'tool',
            toolKind: 'command',
            label: 'Ran package.json',
            verb: 'Ran',
            identity: 'package.json',
            statusMark: '✓',
            accessibleStatus: 'Succeeded',
            expandable: false,
            expandedEvidence: { input: 'package.json' },
            evidenceSections: [],
          },
        ],
      }),
    )

    assert.equal((html.match(/data-chat-file-reference="true"/g) || []).length, 2)
    assert.equal((html.match(/data-evidence-file-reference="true"/g) || []).length, 2)
    assert.match(html, /data-chat-file-reference="true"[^>]*>SKILL\.md<\/a>/)
    assert.match(html, /data-chat-file-reference="true"[^>]*>package\.json<\/a>/)
    assert.match(html, /data-evidence-file-reference="true"[^>]*>SKILL\.md<\/a>/)
    assert.match(html, /data-evidence-file-reference="true"[^>]*>manifest\.json<\/a>/)
    // Four file links, plus the two rows that name a file: a click on the rest of the row toggles its details.
    assert.equal((html.match(/data-ui="execution-evidence-file-row"[^>]*cursor-pointer|cursor-pointer[^>]*data-ui="execution-evidence-file-row"/g) || []).length, 2)
    assert.equal((html.match(/cursor-pointer/g) || []).length, 6)
    assert.match(html, /data-ui="execution-evidence-toggle"/)
  } finally {
    rendererUseAppStore.setState({
      projectFolder: previousProjectFolder,
      activeProjectId: previousProjectId,
    })
  }
})

test('evidence disclosure uses icons instead of encoded chevron text', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/chat/ExecutionEvidenceDisclosure.jsx'),
    'utf8',
  )

  assert.match(source, /<ExecutionRowCaret open=\{expanded\}/)
  assert.doesNotMatch(source, /â–|Ã¢|Â/)
})

test('reasoning and grouped tool rows use the same caret icon as a single tool row', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/chat/CanonicalExecutionStream.jsx'),
    'utf8',
  )

  // Every row's caret is the shared one, in a box on the status mark's midline.
  assert.equal(source.match(/<ExecutionRowCaret open=\{expanded\}/g)?.length, 2)
  assert.doesNotMatch(source, /caret-down' : 'caret-right'/)
  assert.doesNotMatch(source, /'▸'|'▾'/)
})

test('truncated command rows expose the exact command on hover and keyboard focus', () => {
  const fullCommand = '"C:\\\\Windows\\\\System32\\\\WindowsPowerShell\\\\v1.0\\\\powershell.exe" -Command \'node --test tests/integration/a-very-long-command-name.test.mjs\''
  const html = renderToStaticMarkup(
    React.createElement(CanonicalExecutionStream, {
      items: [{
        id: 'tool:long-command',
        kind: 'tool',
        toolKind: 'command',
        label: 'Ran node --test tests/integration/a-very-long-command…',
        verb: 'Ran',
        identity: 'node --test tests/integration/a-very-long-command…',
        fullIdentity: fullCommand,
        statusMark: '✓',
        accessibleStatus: 'Succeeded',
        expandable: true,
        expandedEvidence: { input: fullCommand },
        evidenceSections: [{ key: 'command', label: 'Command', value: fullCommand }],
      }],
    }),
  )

  // Until the row's first hover or focus the full command is a hidden span the row points to;
  // the popover tooltip mounts then.
  assert.match(html, /<span id="execution-command-tooltip-tool-long-command" hidden="">/)
  assert.match(html, /aria-describedby="execution-command-tooltip-tool-long-command"/)
  const source = fs.readFileSync(path.resolve('src/renderer/components/chat/ExecutionEvidenceDisclosure.jsx'), 'utf8')
  assert.match(source, /setIdentityTooltipMounted\(true\)\s*\n\s*identityTooltipHoverTimerRef/)
  assert.match(source, /setIdentityTooltipMounted\(true\)\s*\n\s*setIdentityTooltipOpen\(true\)/)
  assert.match(html, /a-very-long-command-name\.test\.mjs/)
})

test('command identity tooltips dismiss on expansion and allow contained scrolling', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/chat/ExecutionEvidenceDisclosure.jsx'),
    'utf8',
  )

  assert.match(source, /setIdentityTooltipOpen\(false\)\s*\n\s*setExpanded/)
  assert.match(source, /event\.key !== 'Escape'/)
  assert.match(source, /overflow-y-auto/)
  assert.match(source, /overscroll-contain/)
  assert.match(source, /popover="manual"/)
  assert.match(source, /positionTryFallbacks: 'flip-block'/)
  assert.doesNotMatch(source, /group-focus-within:visible group-focus-within:opacity-100/)
})

test('command identity tooltips wait before opening on pointer hover', () => {
  const source = fs.readFileSync(
    path.resolve('src/renderer/components/chat/ExecutionEvidenceDisclosure.jsx'),
    'utf8',
  )

  assert.match(source, /const IDENTITY_TOOLTIP_HOVER_DELAY_MS = [1-9]\d*/)
  assert.match(source, /setTimeout\([\s\S]*IDENTITY_TOOLTIP_HOVER_DELAY_MS/)
  assert.match(source, /clearIdentityTooltipHoverTimer\(\)/)
  assert.match(source, /matches\(':focus-visible'\)/)
})

test('a refused delegation the agents then corrected is not the group outcome', () => {
  const tool = (id, toolKind, state, label, extra = {}) => ({
    id, kind: 'tool', toolKind, state, label, verb: label, identity: '', expandable: false, evidenceSections: [],
    statusMark: state === 'failed' ? '×' : '✓', accessibleStatus: state === 'failed' ? 'Failed' : 'Succeeded', ...extra,
  })
  const items = [
    tool('tool:list', 'file_list', 'succeeded', 'Listed folder'),
    tool('tool:refused', 'agent', 'failed', 'Agents not started · Incomplete request', { failureReasonCode: 'schema_rejected' }),
    { id: 'agents:tool:ran', kind: 'agents', references: [] },
  ]
  const html = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items }))
  assert.match(html, />Listed a folder<\/span>.*✓/)
  assert.doesNotMatch(html, /1 (step )?failed/)
  // Without the agents that followed, the refusal is still the group's failure.
  const alone = renderToStaticMarkup(React.createElement(CanonicalExecutionStream, { items: items.slice(0, 2) }))
  assert.match(alone, /1 step failed/)
})
