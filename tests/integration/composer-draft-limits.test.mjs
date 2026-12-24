import test from 'node:test'
import assert from 'node:assert/strict'
import { assessComposerDraft, MAX_COMPOSER_DRAFT_JSON_CHARS } from '../../src/common/chat/composer-draft-limits.mjs'

test('oversized drafts stop before dispatch using escaped storage size', () => {
  assert.equal(assessComposerDraft('x'.repeat(4_600_000), 1_000_000).reason, 'storage_limit')
  assert.equal(assessComposerDraft('x'.repeat(MAX_COMPOSER_DRAFT_JSON_CHARS - 2), 1_000_000).blocked, false)
  assert.equal(assessComposerDraft('x'.repeat(MAX_COMPOSER_DRAFT_JSON_CHARS - 1), 1_000_000).reason, 'storage_limit')
  assert.equal(assessComposerDraft('"'.repeat(1_000_000), 1_000_000).reason, 'storage_limit')
  assert.equal(assessComposerDraft('\n'.repeat(1_000_000), 1_000_000).reason, 'storage_limit')
})

test('window overflow is explicit and inline text attachment offers obey byte limits', () => {
  const overflow = assessComposerDraft('x'.repeat(400_004), 100_000)
  assert.equal(overflow.reason, 'context_limit')
  assert.equal(overflow.estimatedTokens, 100_001)
  assert.equal(overflow.canAttachText, false)
  assert.equal(assessComposerDraft('x'.repeat(65_536), 0).canAttachText, true)
  assert.equal(assessComposerDraft('x'.repeat(65_537), 0).canAttachText, false)
  assert.equal(assessComposerDraft('é'.repeat(32_769), 0).canAttachText, false)
  assert.equal(assessComposerDraft('a\0b', 0).canAttachText, false)
  assert.equal(assessComposerDraft('small', 0).blocked, false)
})
