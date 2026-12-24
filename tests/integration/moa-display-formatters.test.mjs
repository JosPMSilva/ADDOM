import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildMoaAgentReportMarkdown,
  formatMoaRoleLabel,
  parseMoaStructuredOutput,
  summarizeMoaRoleLabels,
} from '../../src/common/moa/moa-display-formatters.mjs'

test('formatMoaRoleLabel prefers role names and compacts generated role ids', () => {
  assert.equal(
    formatMoaRoleLabel({ role: 'API Security Reviewer', roleId: 'role_1773349342119_86b6a51f' }),
    'API Security Reviewer',
  )
  assert.equal(
    formatMoaRoleLabel({ roleId: 'role_1773349342119_86b6a51f' }),
    'Agent 86b6a51f',
  )
  assert.equal(
    formatMoaRoleLabel({ roleId: 'role_ui_reviewer' }),
    'UI Reviewer',
  )
})

test('summarizeMoaRoleLabels deduplicates and truncates long agent lists', () => {
  assert.equal(
    summarizeMoaRoleLabels([
      { role: 'API Security Reviewer' },
      { role: 'Architecture Reviewer' },
      { roleId: 'role_1773349342119_86b6a51f' },
      { role: 'API Security Reviewer' },
    ], { maxVisible: 2 }),
    'API Security Reviewer, Architecture Reviewer +1 more',
  )
})

test('parseMoaStructuredOutput returns object for valid JSON object payloads', () => {
  const parsed = parseMoaStructuredOutput('{"summary":"ok","findings":[]}')
  assert.deepEqual(parsed, {
    summary: 'ok',
    findings: [],
  })
})

test('parseMoaStructuredOutput salvages a complete trailing contract after provider commentary', () => {
  const parsed = parseMoaStructuredOutput(
    'Quick layout check, then the result.{"summary":"Security Reviewer is ALIVE.","findings":[]}',
  )
  assert.deepEqual(parsed, {
    summary: 'Security Reviewer is ALIVE.',
    findings: [],
  })
})

test('buildMoaAgentReportMarkdown converts findings contract JSON into readable markdown', () => {
  const markdown = buildMoaAgentReportMarkdown({
    rawOutput: JSON.stringify({
      summary: 'No critical issues found.',
      findings: [
        {
          severity: 'info',
          file: 'src/app.jsx',
          issue: 'Review scope was limited to a greeting flow.',
          evidence: 'The task only requested a repeated hello message.',
          suggestion: 'Hello\nHello\nHello',
        },
      ],
    }),
    outputContractType: 'findings',
  })

  assert.doesNotMatch(markdown, /## Summary/)
  assert.ok(markdown.startsWith('No critical issues found.'))
  assert.match(markdown, /No critical issues found\./)
  assert.match(markdown, /## Findings/)
  assert.match(markdown, /\*\*Info\*\*: Review scope was limited to a greeting flow\./)
  assert.match(markdown, /File: `src\/app\.jsx`/)
  assert.match(markdown, /```text/)
  assert.match(markdown, /Hello/)
})

test('buildMoaAgentReportMarkdown preserves plain text outputs', () => {
  const markdown = buildMoaAgentReportMarkdown({
    rawOutput: 'Inspected the file and found no issues.',
    outputContractType: 'findings',
  })

  assert.equal(markdown, 'Inspected the file and found no issues.')
})

test('compact findings with unescaped code quotes remain readable without dropping fields', () => {
  const raw = '{"summary":"Boundary review.","findings":[{"severity":"security","file":"src/path.mjs","issue":"Prefix bypass.","evidence":"A Windows example: " + "device path.","suggestion":"Check the separator."},{"severity":"info","file":"src/path.mjs","issue":"Second finding.","evidence":"Independent evidence.","suggestion":"Add a test."}]}'
  assert.equal(parseMoaStructuredOutput(raw), null, 'malformed transport is never reported as valid JSON')
  const markdown = buildMoaAgentReportMarkdown({ rawOutput: raw, outputContractType: 'findings' })
  assert.ok(markdown.startsWith('Boundary review.'))
  for (const text of ['Prefix bypass.', 'A Windows example: " + "device path.', 'Check the separator.', 'Second finding.', 'Independent evidence.', 'Add a test.']) {
    assert.ok(markdown.includes(text), text)
  }
  assert.match(markdown, /## Findings/)
  for (const invalid of [raw.slice(0, -2), raw.replace('"file":', '"unknown":')]) {
    assert.equal(buildMoaAgentReportMarkdown({ rawOutput: invalid }), invalid, 'incomplete or unfamiliar compact contracts stay intact')
  }
})

test('fenced JSON reports use the same display formatter', () => {
  const raw = '```json\n{"summary":"Reviewed.","findings":[]}\n```'
  assert.equal(buildMoaAgentReportMarkdown({ rawOutput: raw }), 'Reviewed.')
})

test('malformed Windows-path evidence preserves literal backslashes and every finding', () => {
  const raw = String.raw`{"summary":"Two conclusions.","findings":[{"severity":"security","file":"C:\Users\test\project\src\file.js","issue":"First finding.","evidence":"Path C:\Users\test\project\src\file.js contains "unescaped quotes".","suggestion":"First conclusion."},{"severity":"info","file":"other.js","issue":"Second finding.","evidence":"Second evidence.","suggestion":"Second conclusion."}]}`
  assert.equal(parseMoaStructuredOutput(raw), null)
  const markdown = buildMoaAgentReportMarkdown({ rawOutput: raw })
  assert.ok(markdown.includes(String.raw`C:\Users\test\project\src\file.js`))
  for (const text of ['First finding.', 'First conclusion.', 'Second finding.', 'Second evidence.', 'Second conclusion.']) {
    assert.ok(markdown.includes(text), text)
  }
  const valid = JSON.stringify({ summary: 'Valid report.', findings: [{ severity: 'info', file: String.raw`C:\Users\test\project\src\file.js`, issue: 'Valid finding.' }] })
  assert.ok(parseMoaStructuredOutput(valid))
  assert.ok(buildMoaAgentReportMarkdown({ rawOutput: valid }).includes(String.raw`C:\Users\test\project\src\file.js`))
  const ambiguous = raw.replaceAll(String.raw`C:\Users\test\project\src\file.js`, String.raw`C:\temp\file.js`)
  const ambiguousDisplay = buildMoaAgentReportMarkdown({ rawOutput: ambiguous })
  assert.ok(ambiguousDisplay.includes(String.raw`C:\temp\file.js`))
  assert.ok(!ambiguousDisplay.includes('\t') && !ambiguousDisplay.includes('\f'))
})

test('buildMoaAgentReportMarkdown normalizes JSON mistakenly stored in reportMarkdown', () => {
  const markdown = buildMoaAgentReportMarkdown({
    reportMarkdown: JSON.stringify({
      summary: 'Consolidated schema.',
      findings: [
        {
          severity: 'info',
          file: 'schema.sql',
          issue: 'DDL was consolidated into one file.',
          suggestion: '```sql\nCREATE TABLE shops (id uuid primary key);\n```',
        },
      ],
    }),
    outputContractType: 'findings',
  })

  assert.doesNotMatch(markdown, /## Summary/)
  assert.ok(markdown.startsWith('Consolidated schema.'))
  assert.match(markdown, /Consolidated schema\./)
  assert.match(markdown, /## Findings/)
  assert.match(markdown, /DDL was consolidated into one file\./)
})

test('buildMoaAgentReportMarkdown salvages pretty-printed findings contracts that are not valid JSON', () => {
  const markdown = buildMoaAgentReportMarkdown({
    rawOutput: `{
  "summary": "Consolidated schema.",
  "findings": [
    {
      "severity": "info",
      "file": "schema.sql",
      "issue": "Unified PostgreSQL schema was proposed.",
      "evidence": "Schema content provided below.",
      "suggestion": "Save the following as schema.sql and run it.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "citext";"
    }
  ]
}`,
    outputContractType: 'findings',
  })

  assert.doesNotMatch(markdown, /## Summary/)
  assert.ok(markdown.startsWith('Consolidated schema.'))
  assert.match(markdown, /Consolidated schema\./)
  assert.match(markdown, /## Findings/)
  assert.match(markdown, /Unified PostgreSQL schema was proposed\./)
  assert.match(markdown, /File: `schema\.sql`/)
  assert.match(markdown, /CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/)
})

test('buildMoaAgentReportMarkdown turns mixed provider prose plus JSON into a clean final message', () => {
  const markdown = buildMoaAgentReportMarkdown({
    rawOutput: 'Quick layout check, then the result.{"summary":"Security Reviewer is ALIVE.","findings":[]}',
    outputContractType: 'findings',
  })

  assert.equal(markdown, 'Security Reviewer is ALIVE.')
})
