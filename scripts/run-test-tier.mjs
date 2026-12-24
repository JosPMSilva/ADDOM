import { loadTiers } from './lib/integration-test-tiers.mjs'
import { runSelectedTests } from './lib/run-selected-tests.mjs'

const tier = process.argv[2]
const tiers = loadTiers()
if (tier === 'check') console.log(`Test tiers cover ${tiers.fast.length + tiers.slow.length} files exactly once (${tiers.fast.length} fast, ${tiers.slow.length} slow).`)
else {
  if (!['fast', 'slow'].includes(tier)) throw new Error('Expected fast, slow or check')
  for (const file of tiers[tier]) console.log(`[${tier}] ${file}`)
  process.exitCode = runSelectedTests(tiers[tier], process.argv.slice(3))
}
