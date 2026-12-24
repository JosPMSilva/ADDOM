import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const read = (relative) => readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8')
const catalog = JSON.parse(read('src/main/moa/skill-catalog.json'))
const skills = Array.isArray(catalog) ? catalog : (catalog.skills || Object.values(catalog))
const localesRoot = new URL('../../src/renderer/i18n/locales/', import.meta.url)
const locales = readdirSync(localesRoot).filter((name) => name !== 'en')

test('every catalog skill has a label and description in every shipped locale', () => {
  const english = JSON.parse(read('src/renderer/i18n/locales/en/settings.json')).blocks.moaAgents.templateGallery.skills
  for (const skill of skills) {
    assert.deepEqual(english[skill.id], { label: skill.label, description: skill.description }, `en ${skill.id} matches the catalog`)
  }
  for (const locale of locales) {
    const table = JSON.parse(read(`src/renderer/i18n/locales/${locale}/settings.json`)).blocks.moaAgents.templateGallery.skills
    for (const skill of skills) {
      const entry = table?.[skill.id]
      assert.ok(entry?.label && entry?.description, `${locale} ${skill.id} is translated`)
      assert.notEqual(entry.description, skill.description, `${locale} ${skill.id} description is not the English text`)
    }
  }
})

test('the skill gallery shows translated text and each template\'s real default access', () => {
  const gallery = read('src/renderer/components/settings/MoaTemplateGallery.jsx')
  assert.match(gallery, /templateGallery\.skills\.\$\{item\.id\}\.\$\{field\}/)
  assert.match(gallery, /getSkillText\(item, 'label', t\)/)
  assert.match(gallery, /getSkillText\(item, 'description', t\)/)
  assert.match(gallery, /item\.suggestedCanWriteFiles === true\s*\?\s*t\('settings:blocks\.moaAgents\.roles\.canWriteFiles'/)
})

test('each skill gallery action is named after its skill for screen readers', () => {
  const gallery = read('src/renderer/components/settings/MoaTemplateGallery.jsx')
  assert.match(gallery, /aria-labelledby=\{`\$\{actionId\} \$\{labelId\}`\}/)
  assert.match(gallery, /<p id=\{labelId\}[^>]*>\{getSkillText\(item, 'label', t\)\}<\/p>/)
  assert.match(gallery, /<span id=\{actionId\}>\{isAdded/)
})
