import './renderer-locales-fixture.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

import { SYSTEM_UI_LOCALE, SHIPPED_UI_LOCALES, listUiLocaleOptions } from '../../src/common/i18n/locale-config.mjs'
import {
  getLocalizedInstructionsCatalog,
  getLocalizedInstructionsGuideBlock,
} from '../../src/renderer/content/instructions-catalog-i18n.mjs'
import { INSTRUCTIONS_CATALOG } from '../../src/renderer/content/instructions-catalog.mjs'

const EXPOSED_LOCALES = listUiLocaleOptions()
  .map((entry) => entry.code)
  .filter((code) => code !== SYSTEM_UI_LOCALE)

test('instructions catalog stays complete across exposed locales', () => {
  for (const locale of EXPOSED_LOCALES) {
    const catalog = getLocalizedInstructionsCatalog(locale)
    const guideBlock = getLocalizedInstructionsGuideBlock(locale)

    assert.ok(catalog.title, `missing title for ${locale}`)
    assert.ok(catalog.description, `missing description for ${locale}`)
    assert.equal(catalog.sections.length, INSTRUCTIONS_CATALOG.sections.length, `section count mismatch for ${locale}`)

    catalog.sections.forEach((section, index) => {
      const sourceSection = INSTRUCTIONS_CATALOG.sections[index]
      assert.ok(section.title, `missing section title for ${locale}:${section.id}`)
      assert.equal(section.items.length, sourceSection.items.length, `item count mismatch for ${locale}:${section.id}`)
      section.items.forEach((item, itemIndex) => {
        assert.ok(item, `missing section item ${itemIndex} for ${locale}:${section.id}`)
      })
    })

    assert.ok(guideBlock.sectionTitle, `missing guide block title for ${locale}`)
    assert.ok(guideBlock.sectionDescription, `missing guide block description for ${locale}`)
    assert.ok(guideBlock.openGuide, `missing guide block CTA for ${locale}`)
  }
})

test('major non-English locales use localized guide titles', () => {
  for (const locale of ['de', 'es', 'ja', 'zh-CN']) {
    const catalog = getLocalizedInstructionsCatalog(locale)
    const guideBlock = getLocalizedInstructionsGuideBlock(locale)

    assert.notEqual(catalog.title, INSTRUCTIONS_CATALOG.title, `catalog title still English for ${locale}`)
    assert.notEqual(guideBlock.sectionTitle, 'Usage guide', `guide block title still English for ${locale}`)
    assert.notEqual(guideBlock.openGuide, 'Open guide', `guide CTA still English for ${locale}`)
  }
})

test('usage guide reflects the current Settings and Agents surfaces in every locale', () => {
  assert.equal(INSTRUCTIONS_CATALOG.version, '2026.12.15.1')
  assert.equal(INSTRUCTIONS_CATALOG.lastUpdated, '2026-12-15')
  assert.ok(INSTRUCTIONS_CATALOG.sections.some((section) => section.id === 'providers-and-agents'))

  for (const locale of EXPOSED_LOCALES) {
    const serialized = JSON.stringify(getLocalizedInstructionsCatalog(locale))
    assert.doesNotMatch(serialized, /providers-and-moa|Tools & Safety|Data & Privacy|Knowledge Base|\bMoA\b/i, `stale guide copy for ${locale}`)
    assert.doesNotMatch(serialized, /thread drawer|Threads button|turn runbooks|file_search|SCM|tool-free planning|brainstorming only/i)
    assert.doesNotMatch(serialized, /OpenAI account|Cmd\+/, `removed route or macOS keys in the guide for ${locale}`)
  }
})

test('every shipped guide translates each instruction instead of copying English fallback sentences', () => {
  for (const locale of SHIPPED_UI_LOCALES.filter((code) => code !== 'en')) {
    const catalog = getLocalizedInstructionsCatalog(locale)
    catalog.sections.forEach((section, index) => {
      const source = INSTRUCTIONS_CATALOG.sections[index]
      assert.ok(section.items.length <= 3, `${locale}:${section.id}: keep the guide short`)
      section.items.forEach((item, itemIndex) => {
        assert.notEqual(item, source.items[itemIndex], `${locale}:${section.id}:${itemIndex}: English fallback`)
      })
    })
  }
})

test('the guide points to Git where it opens now, not an editor changes pane', () => {
  const en = getLocalizedInstructionsCatalog('en').sections.find((section) => section.id === 'editor-and-reviews')
  assert.match(en.items[1], /^The branch chip in the chat header opens Git/)
  for (const locale of EXPOSED_LOCALES) {
    const section = getLocalizedInstructionsCatalog(locale).sections.find((entry) => entry.id === 'editor-and-reviews')
    assert.match(section.items[1], /Git/, locale)
    assert.doesNotMatch(section.items[1], /In the editor, Changes|No editor, o painel de alterações|Im Editor sehen Sie im Bereich Änderungen/, locale)
  }
})
