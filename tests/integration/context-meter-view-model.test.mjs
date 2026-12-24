import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildContextBreakdownRows,
  buildContextMeterViewModel,
  formatTokenCompact,
} from '../../src/renderer/components/chat/context-meter-view-model.mjs'

test('formatTokenCompact formats token counts consistently', () => {
  assert.equal(formatTokenCompact(0), '0')
  assert.equal(formatTokenCompact(999), '999')
  assert.equal(formatTokenCompact(2500), '2.5k')
  assert.equal(formatTokenCompact(2_250_000), '2.3M')
})

test('buildContextMeterViewModel exposes concise used-context labels', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 258400,
      threadOccupancyTokens: 75292,
      threadOccupancyAvailable: true,
      contextRemainingTokens: 183108,
    },
  })

  assert.equal(vm.used, 75292)
  assert.equal(vm.remaining, 93831)
  assert.equal(vm.usedPercent, 45)
  assert.equal(vm.remainingPercent, 55)
  assert.equal(vm.ringPercent, 45)
  assert.equal(vm.tooltipPercentLabel, '45% used (55% left)')
  assert.equal(vm.tooltipTokensUsedLabel, '75.3k / 169.1k tokens used')
  // Without a value set, the point is the full window less the output reserve, in round thousands.
  assert.equal(vm.compactionHelpText, 'At this size, older messages are summarized.')
  assert.equal(vm.defaultPointTokens, 169_000)
  assert.match(vm.title, /Until compaction: 45% used \(55% left\)/)
})

test('account configured compaction thresholds still set the limit of the meter', () => {
  const vm = buildContextMeterViewModel({
    usage: { providerId: 'openai', authMethod: 'account', modelLimit: 258_400,
      threadOccupancyTokens: 20_000, threadOccupancyAvailable: true },
    providerRuntimeSettings: { openai: { autoCompactTokenLimit: 4096 } },
  })
  assert.equal(vm.limitTokens, 4096)
})

test('account native defaults still warn when history exceeds the model window', () => {
  const vm = buildContextMeterViewModel({
    usage: { providerId: 'openai', authMethod: 'account', modelLimit: 258_400,
      threadOccupancyTokens: 300_000, threadOccupancyAvailable: true },
    providerRuntimeSettings: { openai: { autoCompactTokenLimit: 0 } },
  })
  assert.match(vm.tooltipCompactionLabel, /exceeds.*window/i)
  assert.match(vm.ringAriaLabel, /exceeds.*window/i)
})

test('buildContextMeterViewModel keeps the ring unavailable for non-empty threads with missing occupancy telemetry', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 10000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      occupancySource: 'unavailable',
      occupancyConfidence: 'unavailable',
    },
  })

  assert.equal(vm.used, 0)
  assert.equal(vm.remaining, 0)
  assert.equal(vm.ringPercent, 0)
  assert.equal(vm.ringStyle, 'unavailable')
  assert.equal(vm.tooltipPercentLabel, 'Unavailable')
  assert.match(vm.title, /Context window unavailable/)
})

test('buildContextMeterViewModel shows zero used for empty threads with a known limit and no occupancy telemetry', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 10000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      contextRemainingTokens: 10000,
      emptyThreadContextLeftFallback: true,
    },
  })

  assert.equal(vm.emptyThreadFallbackActive, true)
  assert.equal(vm.used, 0)
  assert.equal(vm.remaining, 10000)
  assert.equal(vm.usedPercent, 0)
  assert.equal(vm.remainingPercent, 100)
  assert.equal(vm.ringPercent, 0)
  assert.equal(vm.ringStyle, 'empty_thread_fallback')
  assert.match(vm.title, /0% used \(100% left\), empty thread/)
})

test('buildContextMeterViewModel shows zero used for the first turn before occupancy telemetry arrives', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 10000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      contextRemainingTokens: 10000,
    },
    contextLeftFallbackMode: 'initial_turn',
  })

  assert.equal(vm.emptyThreadFallbackActive, false)
  assert.equal(vm.initialTurnFallbackActive, true)
  assert.equal(vm.used, 0)
  assert.equal(vm.remaining, 10000)
  assert.equal(vm.ringPercent, 0)
  assert.equal(vm.ringStyle, 'initial_turn_fallback')
  assert.match(vm.title, /0% used \(100% left\), first turn/)
})

test('buildContextMeterViewModel preserves overflowing counts while clamping the ring', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 8192,
      threadOccupancyTokens: 9000,
      threadOccupancyAvailable: true,
    },
  })

  assert.equal(vm.used, 9000)
  assert.equal(vm.remaining, 0)
  assert.equal(vm.usedPercent, 100)
  assert.equal(vm.remainingPercent, 0)
  assert.equal(vm.ringPercent, 100)
})

test('buildContextMeterViewModel shows a recalculating state after thread-reset compaction without fresh occupancy telemetry', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 400000,
      threadOccupancyAvailable: false,
      occupancyAvailable: false,
      compactionStrategy: 'codex_thread_compaction',
      compactionScope: 'thread_reset',
      compactionSource: 'provider',
      usageRefreshState: 'recalculating',
    },
  })

  assert.equal(vm.recalculatingCompactionActive, true)
  assert.equal(vm.ringStyle, 'unavailable')
  assert.match(vm.title, /Context window recalculating after compaction/)
})

test('buildContextMeterViewModel supports compact meter sizing', () => {
  const vm = buildContextMeterViewModel({
    usage: {
      modelLimit: 128000,
      contextOccupancyTokens: 1000,
      threadOccupancyAvailable: true,
    },
    compact: true,
  })

  assert.equal(vm.diameter, 16)
  assert.equal(vm.radius, 6.75)
})

test('buildContextMeterViewModel lowers the ring after compaction lowers thread occupancy', () => {
  const before = buildContextMeterViewModel({
    usage: {
      modelLimit: 200000,
      threadOccupancyTokens: 180000,
      threadOccupancyAvailable: true,
    },
  })
  const after = buildContextMeterViewModel({
    usage: {
      modelLimit: 200000,
      threadOccupancyTokens: 40000,
      threadOccupancyAvailable: true,
    },
  })

  assert.equal(before.ringPercent, 100)
  assert.equal(after.ringPercent, 31)
  assert.equal(after.ringPercent < before.ringPercent, true)
})

test('the breakdown splits the ring count by the last request and adds up to it', () => {
  const rows = buildContextBreakdownRows({ fixedTokens: 14786, summaryTokens: 3662, historyTokens: 0 }, 18448)
  assert.deepEqual(rows.map((row) => [row.key, row.tokens]), [['fixed', 14786], ['summary', 3662], ['conversation', 0]])
  // Scaled to a different ring count, the parts still sum to it exactly.
  const scaled = buildContextBreakdownRows({ fixedTokens: 1, summaryTokens: 1, historyTokens: 1 }, 1000)
  assert.equal(scaled.reduce((sum, row) => sum + row.tokens, 0), 1000)
  // No summary in the request: no summary row.
  assert.deepEqual(buildContextBreakdownRows({ fixedTokens: 100, summaryTokens: 0, historyTokens: 300 }, 400)
    .map((row) => [row.key, row.tokens, row.percent]), [['fixed', 100, 25], ['conversation', 300, 75]])
  assert.deepEqual(buildContextBreakdownRows(null, 400), [])
  assert.deepEqual(buildContextBreakdownRows({ fixedTokens: 1, summaryTokens: 0, historyTokens: 1 }, 0), [])
})

test('the view model shows the breakdown only on a measured ring', () => {
  const contextBreakdown = { fixedTokens: 100, summaryTokens: 0, historyTokens: 300 }
  const base = { modelLimit: 10_000, threadOccupancyTokens: 400, threadOccupancyAvailable: true, contextBreakdown }
  assert.deepEqual(buildContextMeterViewModel({ usage: base }).breakdownRows.map((row) => row.label), ['System and tools', 'Conversation'])
  assert.deepEqual(buildContextMeterViewModel({ usage: { ...base, threadOccupancyAvailable: false } }).breakdownRows, [])
  assert.deepEqual(buildContextMeterViewModel({ usage: { ...base, usageRefreshState: 'recalculating', compactionScope: 'thread_reset' } }).breakdownRows, [])
})

test('the meter marks an estimated count and leaves a provider count plain', () => {
  const base = { modelLimit: 1_000_000, threadOccupancyTokens: 32_643, threadOccupancyAvailable: true }
  const estimated = buildContextMeterViewModel({ usage: { ...base, threadOccupancyProvenance: 'calibrated_estimate' } })
  assert.equal(estimated.tooltipTokensUsedLabel, '≈32.6k / 654.5k tokens used')
  assert.equal(estimated.usedEstimated, true)
  const measured = buildContextMeterViewModel({ usage: { ...base, threadOccupancyProvenance: 'provider_mapped' } })
  assert.equal(measured.tooltipTokensUsedLabel, '32.6k / 654.5k tokens used')
  assert.equal(measured.usedEstimated, false)
})

// A saved value above the route's point does not move it: the meter names the point the chat uses.
// A saved value at or above the route's point changes nothing, so the meter reads as if none were set.
test('a saved point above the route point is not shown as the point you set', () => {
  const vm = buildContextMeterViewModel({
    usage: { providerId: 'openai', modelId: 'gpt-6-luna', authMethod: 'chatgpt_plan', modelLimit: 400_000, maxOutputTokens: 128_000,
      threadOccupancyTokens: 20_000, threadOccupancyAvailable: true },
    providerRuntimeSettings: { openai: { autoCompactTokenLimit: 300_000 } },
  })
  assert.equal(vm.userLimitActive, false)
  assert.equal(vm.limitTokens, 244_800)
  assert.match(vm.title, /^Until compaction: 8% used/)
  const kept = buildContextMeterViewModel({
    usage: { providerId: 'openai', modelId: 'gpt-6-luna', authMethod: 'chatgpt_plan', modelLimit: 400_000, maxOutputTokens: 128_000,
      threadOccupancyTokens: 20_000, threadOccupancyAvailable: true },
    providerRuntimeSettings: { openai: { autoCompactTokenLimit: 200_000 } },
  })
  assert.equal(kept.userLimitActive, true)
  assert.equal(kept.limitTokens, 200_000)
})
