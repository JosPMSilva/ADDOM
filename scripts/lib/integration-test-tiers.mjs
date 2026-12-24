import fs from 'node:fs'

export const integrationFiles = () => fs.readdirSync('tests/integration').filter(name => name.endsWith('.test.mjs')).map(name => `tests/integration/${name}`).sort()
export function checkTiers(tiers, files = integrationFiles()) {
  const errors = [], seen = new Set(), actual = new Set(files)
  for (const tier of ['fast', 'slow']) {
    if (!Array.isArray(tiers[tier])) { errors.push(`Missing ${tier} list`); continue }
    for (const file of tiers[tier]) {
      if (seen.has(file)) errors.push(`Duplicate or overlapping tier entry: ${file}`)
      if (!actual.has(file)) errors.push(`Unknown integration test: ${file}`)
      seen.add(file)
    }
  }
  for (const file of actual) if (!seen.has(file)) errors.push(`Unclassified integration test: ${file}`)
  return errors
}
export function loadTiers() {
  const tiers = JSON.parse(fs.readFileSync(new URL('../integration-test-tiers.json', import.meta.url), 'utf8'))
  const errors = checkTiers(tiers)
  if (errors.length) throw new Error(errors.join('\n'))
  return tiers
}
