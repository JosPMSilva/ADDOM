import test from 'node:test'
import assert from 'node:assert/strict'
import { syncRendererUiLocale } from '../../src/renderer/i18n/init.mjs'
import { buildContextMeterViewModel, formatTokenCompact } from '../../src/renderer/components/chat/context-meter-view-model.mjs'

test('context meter localizes exact and abbreviated counts in every occupancy state', async () => {
  try {
    for (const [locale, exact, compact, windowTokens] of [
      ['pt-BR', '37.700/169.123', '37,7k / 169,1k', '258.400'],
      ['de', '37.700/169.123', '37,7k / 169,1k', '258.400'],
      ['en', '37,700/169,123', '37.7k / 169.1k', '258,400'],
    ]) {
      await syncRendererUiLocale(locale)
      const usage = { modelLimit: 258400, threadOccupancyTokens: 37700, threadOccupancyAvailable: true }
      const vm = buildContextMeterViewModel({ usage })
      assert.ok(vm.title.includes(exact), `${locale}: ${vm.title}`)
      assert.ok(vm.ringAriaLabel.includes(exact))
      assert.ok(vm.tooltipTokensUsedLabel.includes(compact))
      assert.equal(vm.used, 37700, 'formatting must not change budget arithmetic')
      for (const state of [
        { threadOccupancyAvailable: false },
        { usageRefreshState: 'recalculating', compactionScope: 'thread_reset' },
      ]) {
        const other = buildContextMeterViewModel({ usage: { ...usage, ...state } })
        assert.ok(other.title.includes(windowTokens), other.title)
      }
      assert.equal(formatTokenCompact(2_250_000), locale === 'en' ? '2.3M' : '2,3M')
    }
  } finally { await syncRendererUiLocale('en') }
})
