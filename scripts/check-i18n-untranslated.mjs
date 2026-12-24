import fs from 'node:fs'
import path from 'node:path'

import {
  BASELINE_UI_LOCALE,
  LOCALES_ROOT,
  REPO_ROOT,
  collectLocaleCodes,
  collectLocaleFiles,
  isDirectExecution,
  isPlainObject,
  readJsonFile,
} from './lib/i18n-locale-utils.mjs'

// Completed locales use exact, reviewed key and value exceptions rather than a count. The baseline
// file lists the untranslated strings of locales not yet checked this way.
export const UNTRANSLATED_BASELINE_PATH = path.join(REPO_ROOT, 'config', 'i18n-untranslated-baseline.json')
export const UNTRANSLATED_ALLOWLIST_PATH = path.join(REPO_ROOT, 'config', 'i18n-identical-allowlist.json')
const EXCLUDED_LOCALES = new Set([BASELINE_UI_LOCALE, 'en-XA'])

function stripNonProse(value = '') {
  return String(value)
    .replace(/\[\[canon:[a-z0-9_]+\]\]/gi, ' ')
    .replace(/\{\{[^}]*\}\}/g, ' ')
    .replace(/\{[^{}]*\}/g, ' ')
    .replace(/`[^`]*`/g, ' ')
}

/** Single-word UI labels count too; markers, interpolation and quoted code do not. */
export function isTranslatableProse(value, { includeSingleWord = true } = {}) {
  if (typeof value !== 'string') return false
  const words = stripNonProse(value).match(/[A-Za-z]{2,}/g) || []
  return words.length >= (includeSingleWord ? 1 : 2)
}

function flatten(tree, prefix = '', out = new Map()) {
  if (!isPlainObject(tree)) return out
  for (const [key, value] of Object.entries(tree)) {
    const keyPath = prefix ? `${prefix}.${key}` : key
    if (isPlainObject(value)) flatten(value, keyPath, out)
    else out.set(keyPath, value)
  }
  return out
}

export function collectUntranslatedEntries({ localesRoot = LOCALES_ROOT, includeSingleWord = true } = {}) {
  const sourceFiles = collectLocaleFiles(path.join(localesRoot, BASELINE_UI_LOCALE))
  const report = {}
  for (const locale of collectLocaleCodes(localesRoot)) {
    if (EXCLUDED_LOCALES.has(locale)) continue
    const localeFiles = collectLocaleFiles(path.join(localesRoot, locale))
    const entries = []
    const values = {}
    let prose = 0
    for (const [relativePath, sourcePath] of sourceFiles) {
      const targetPath = localeFiles.get(relativePath)
      if (!targetPath) continue
      const namespace = relativePath.replace(/\.json$/i, '')
      const source = flatten(readJsonFile(sourcePath))
      const target = flatten(readJsonFile(targetPath))
      for (const [keyPath, sourceValue] of source) {
        if (!isTranslatableProse(sourceValue, { includeSingleWord })) continue
        prose += 1
        if (target.get(keyPath) === sourceValue) {
          const entry = `${namespace}:${keyPath}`
          entries.push(entry)
          values[entry] = sourceValue
        }
      }
    }
    report[locale] = { prose, untranslated: entries.length, entries, values }
  }
  return report
}

export function compareWithAllowlist(report = {}, allowlist = {}) {
  const issues = []
  for (const [locale, reviewedEntries] of Object.entries(allowlist)) {
    const result = report[locale]
    if (!result || !isPlainObject(reviewedEntries)) {
      issues.push({ locale, entry: '', type: 'invalid_locale' })
      continue
    }
    for (const entry of result.entries) {
      const exception = reviewedEntries[entry]
      if (!isPlainObject(exception) || exception.value !== result.values[entry] || !String(exception.reason || '').trim()) {
        issues.push({ locale, entry, type: 'untranslated' })
      }
    }
    for (const entry of Object.keys(reviewedEntries)) {
      if (!result.entries.includes(entry)) issues.push({ locale, entry, type: 'stale_exception' })
    }
  }
  return issues
}

export function compareWithBaseline(report = {}, baseline = {}) {
  const regressions = []
  for (const [locale, { untranslated }] of Object.entries(report)) {
    const allowed = Number(baseline?.[locale])
    if (!Number.isFinite(allowed)) {
      regressions.push({ locale, untranslated, allowed: null })
      continue
    }
    if (untranslated > allowed) regressions.push({ locale, untranslated, allowed })
  }
  return regressions
}

function readBaseline() {
  if (!fs.existsSync(UNTRANSLATED_BASELINE_PATH)) return {}
  return readJsonFile(UNTRANSLATED_BASELINE_PATH)
}

function runCli(argv = process.argv.slice(2)) {
  const report = collectUntranslatedEntries()
  const baseline = readBaseline()
  const allowlist = readJsonFile(UNTRANSLATED_ALLOWLIST_PATH)
  const debt = Object.fromEntries(Object.entries(collectUntranslatedEntries({ includeSingleWord: false }))
    .filter(([locale]) => !Object.hasOwn(allowlist, locale)))

  for (const [locale, { prose, untranslated }] of Object.entries(report)) {
    const percent = prose > 0 ? ((untranslated / prose) * 100).toFixed(1) : '0.0'
    const status = Object.hasOwn(allowlist, locale)
      ? `reviewed exact exceptions: ${Object.keys(allowlist[locale]).length}`
      : `translation debt: ${debt[locale].untranslated} phrases (temporary baseline ${baseline[locale]})`
    console.log(`${locale}: ${untranslated}/${prose} strings identical to English, ${percent}% (${status})`)
  }

  const listLocale = argv.find((arg) => arg.startsWith('--list='))?.slice('--list='.length)
  if (listLocale && report[listLocale]) {
    console.log(`\nUntranslated entries for ${listLocale}:`)
    for (const entry of report[listLocale].entries) console.log(`- ${entry}`)
  }

  if (argv.includes('--update-baseline')) {
    throw new Error('Automatic count allowances are disabled. Translate strings or review exact key/value exceptions.')
  }

  const regressions = compareWithBaseline(debt, baseline)
  const issues = compareWithAllowlist(report, allowlist)
  if (regressions.length > 0 || issues.length > 0) {
    console.error('i18n untranslated-string check failed:')
    for (const { locale, entry, type } of issues) console.error(`- ${locale}:${entry}: ${type}`)
    for (const { locale, untranslated, allowed } of regressions) {
      console.error(allowed === null
        ? `- ${locale}: no reviewed locale entry; translate strings and review exact exceptions`
        : `- ${locale}: ${untranslated} untranslated strings, baseline allows ${allowed}`)
    }
    console.error('Translate copied strings; only legitimate identical terms may receive reviewed exact exceptions.')
    process.exit(1)
  }
  console.log(Object.keys(debt).length > 0
    ? 'i18n untranslated-string validation passed; listed translation debt remains open.'
    : 'i18n untranslated-string validation passed; all shipped locales use reviewed exact exceptions.')
}

if (isDirectExecution(import.meta.url)) {
  runCli()
}
