import test from 'node:test'
import assert from 'node:assert/strict'

import {
  msUntilNextScheduledSwitch,
  normalizeAppearanceSchedule,
  resolveScheduledAppearance,
} from '../../src/common/ui/appearance-schedule.mjs'
import { resolveAppearanceMode, sanitizeAppearancePatch } from '../../src/common/ui/appearance-settings.mjs'
import { applyNativeAppearanceSettings } from '../../src/main/native-appearance.mjs'

const at = (hours, minutes) => new Date(2026, 9, 5, hours, minutes)

test('schedule times normalize and fall back to 07:00 / 19:00', () => {
  assert.deepEqual(normalizeAppearanceSchedule(null), { lightAt: '07:00', darkAt: '19:00' })
  assert.deepEqual(normalizeAppearanceSchedule({ lightAt: '6:30', darkAt: '25:00' }), { lightAt: '06:30', darkAt: '19:00' })
  assert.deepEqual(sanitizeAppearancePatch({ schedule: { lightAt: '08:15' } }), { schedule: { lightAt: '08:15', darkAt: '19:00' } })
})

test('light runs from lightAt until darkAt, including windows past midnight', () => {
  assert.equal(resolveScheduledAppearance({}, at(6, 59)), 'dark')
  assert.equal(resolveScheduledAppearance({}, at(7, 0)), 'light')
  assert.equal(resolveScheduledAppearance({}, at(18, 59)), 'light')
  assert.equal(resolveScheduledAppearance({}, at(19, 0)), 'dark')
  const nightShift = { lightAt: '20:00', darkAt: '08:00' }
  assert.equal(resolveScheduledAppearance(nightShift, at(23, 30)), 'light')
  assert.equal(resolveScheduledAppearance(nightShift, at(7, 59)), 'light')
  assert.equal(resolveScheduledAppearance(nightShift, at(12, 0)), 'dark')
  assert.equal(resolveScheduledAppearance({ lightAt: '09:00', darkAt: '09:00' }, at(3, 0)), 'light')
})

test('the next switch is the nearer of the two times, wrapping to tomorrow', () => {
  assert.equal(msUntilNextScheduledSwitch({}, at(18, 30)), 30 * 60 * 1000)
  assert.equal(msUntilNextScheduledSwitch({}, at(19, 0)), 12 * 60 * 60 * 1000)
  assert.equal(msUntilNextScheduledSwitch({}, at(23, 0)), 8 * 60 * 60 * 1000)
})

test('scheduled mode resolves by time and hands Electron a concrete theme', () => {
  assert.equal(resolveAppearanceMode({ mode: 'scheduled' }, { now: at(12, 0) }), 'light')
  assert.equal(resolveAppearanceMode({ mode: 'scheduled' }, { now: at(22, 0), systemPrefersDark: false }), 'dark')
  const nativeThemeApi = { themeSource: 'system', shouldUseDarkColors: false }
  const result = applyNativeAppearanceSettings({ mode: 'scheduled', schedule: { lightAt: '00:00', darkAt: '00:00' } }, {
    nativeThemeApi,
    windows: [],
    scheduleTimers: false,
  })
  assert.equal(result.resolvedMode, 'light')
  assert.equal(nativeThemeApi.themeSource, 'light')
  applyNativeAppearanceSettings({ mode: 'dark' }, { nativeThemeApi, windows: [], backgroundTone: { tone: 'graphite', lightTone: 'paper' } })
})
