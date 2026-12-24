import test from 'node:test'
import { summaryHasSections } from '../../src/main/chat/continuity/summary-call.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { compactHistoryForContextWindow } from '../../src/main/chat/context-compaction.mjs'
import { summaryFixtureOptions, installSummaryFixture, resetSummaryFixture } from './context-summary-fixture.mjs'
test.beforeEach(installSummaryFixture)
test.afterEach(resetSummaryFixture)

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FIXTURE_PATH = path.resolve(__dirname, '../fixtures/continuity/compaction-task-fidelity-evals.json')

function loadFixtures() {
  const raw = fs.readFileSync(FIXTURE_PATH, 'utf8')
  const parsed = JSON.parse(raw)
  return Array.isArray(parsed?.fixtures) ? parsed.fixtures : []
}

for (const fixture of loadFixtures()) {
  const fixtureId = String(fixture?.id || 'unknown_fixture')
  const fixtureDescription = String(fixture?.description || '').trim()
  test(`compaction task-fidelity eval fixture: ${fixtureId}`, async () => {
    const baseMessages = Array.isArray(fixture?.messages) ? fixture.messages : []
    const history = baseMessages.map((message) => ({
      role: String(message?.role || 'assistant'),
      content: String(message?.content || ''),
    }))
    const filler = fixture?.filler && typeof fixture.filler === 'object'
      ? fixture.filler
      : {}
    const fillerCount = Number(filler.count || 0) || 0
    const fillerChars = Number(filler.chars || 0) || 0
    const fillerRole = String(filler.role || 'assistant').trim().toLowerCase() || 'assistant'
    const fillerPrefix = String(filler.prefix || 'filler').trim() || 'filler'
    const fillerText = 'x'.repeat(Math.max(0, fillerChars))
    for (let i = 0; i < fillerCount; i += 1) {
      history.push({
        role: fillerRole,
        content: `${fillerPrefix}_${i}: ${fillerText}`,
      })
    }

    const result = await compactHistoryForContextWindow(history, {
      ...summaryFixtureOptions,
      modelLimit: Number(fixture?.modelLimit || 0) || 0,
      providerId: String(fixture?.providerId || ''),
    })

    assert.equal(result.compacted, true, fixtureDescription || fixtureId)
    assert.ok(summaryHasSections(result.summary))

  })
}
