import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { nextOccurrence, normalizeSchedule, occurrencesDue, resolveDue } from '../../src/common/automations/automation-schedule.mjs'
import { normalizeAutomationInput } from '../../src/common/automations/automation-record.mjs'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const at = (text) => new Date(text).getTime()
const local = (ms) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }

function next(automation, after, count) {
  const times = []
  for (let from = after; times.length < count;) {
    const found = nextOccurrence(automation, from)
    if (!found) break
    times.push(found.dueAt)
    from = found.dueAt
  }
  return times
}

test('days run at their local time on the chosen days only', () => {
  const automation = { schedule: { kind: 'days', days: [1, 4], time: '09:00' } }
  // 27 December 2026 is a Sunday.
  assert.deepEqual(next(automation, at('2026-12-27T12:00'), 4).map(local), ['12/28 9:00', '12/31 9:00', '1/4 9:00', '1/7 9:00'])
  assert.equal(local(nextOccurrence(automation, at('2026-12-28T09:00')).dueAt), '12/31 9:00', 'the time itself is not repeated')
})

test('intervals count from their start and keep their length', () => {
  for (const everyMinutes of [5, 45, 120, 300]) {
    const from = at('2026-12-27T10:07')
    const times = next({ schedule: { kind: 'interval', everyMinutes, from } }, from, 10)
    assert.deepEqual(times, Array.from({ length: 10 }, (_, index) => from + (index + 1) * everyMinutes * MINUTE))
  }
})

test('once runs once, and an end date includes its own day', () => {
  const once = { schedule: { kind: 'once', date: '2027-01-12', time: '10:00' } }
  assert.deepEqual(next(once, at('2026-12-27T12:00'), 3).map(local), ['1/12 10:00'])
  const daily = { schedule: { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], time: '00:10' }, endsOn: '2027-01-03' }
  assert.equal(next(daily, at('2026-12-27T12:00'), 20).length, 7)
})

test('short intervals, unknown days and impossible dates are refused with their reason', () => {
  const code = (schedule) => normalizeSchedule(schedule).error
  assert.equal(code({ kind: 'interval', everyMinutes: 4 }), 'interval_too_short')
  assert.equal(code({ kind: 'interval', everyMinutes: 5 }), undefined)
  assert.equal(code({ kind: 'days', days: [], time: '09:00' }), 'days_invalid')
  assert.equal(code({ kind: 'days', days: [8], time: '09:00' }), 'days_invalid')
  assert.equal(code({ kind: 'days', days: [1], time: '25:00' }), 'time_invalid')
  assert.equal(code({ kind: 'once', date: '2027-02-30', time: '09:00' }), 'date_invalid')
  assert.equal(code({ kind: 'yearly' }), 'schedule_invalid')
})

test('after a closed app only the latest time runs, the others are counted, and nothing older than a week runs', () => {
  const schedule = { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], time: '09:00' }
  const checkedUntil = at('2026-12-20T12:00')
  const threeDays = resolveDue({ schedule, checkedUntil }, at('2026-12-23T11:00'))
  assert.deepEqual([local(threeDays.run.dueAt), threeDays.missed], ['12/23 9:00', 2])
  const onTime = resolveDue({ schedule, checkedUntil }, at('2026-12-21T09:00:20'))
  assert.deepEqual([local(onTime.run.dueAt), onTime.missed], ['12/21 9:00', 0])
  const once = resolveDue({ schedule: { kind: 'once', date: '2026-12-21', time: '09:00' }, checkedUntil }, at('2026-12-29T10:00'))
  assert.deepEqual([once.run, once.missed], [null, 1])
  const every5 = { kind: 'interval', everyMinutes: 5, from: checkedUntil }
  assert.equal(resolveDue({ schedule: every5, checkedUntil }, checkedUntil + DAY).missed, 287)
})

test('a clock that was ahead does not hold an automation back once it is corrected', () => {
  const schedule = { kind: 'interval', everyMinutes: 60, from: at('2026-12-27T08:00') }
  const now = at('2026-12-27T10:00')
  assert.equal(resolveDue({ schedule, checkedUntil: now + 300 * DAY }, now).run, null)
  assert.equal(resolveDue({ schedule, checkedUntil: now }, now + HOUR).run.dueAt, now + HOUR)
})

test('counting many intervals takes no longer than counting one', () => {
  const schedule = { kind: 'interval', everyMinutes: 5, from: at('2016-01-01T00:00') }
  const { count } = occurrencesDue({ schedule }, schedule.from, schedule.from + 3650 * DAY)
  assert.equal(count, 3650 * 288)
})

test('what is saved names each problem beside its field', () => {
  const now = at('2026-12-27T12:00')
  const base = { prompt: 'Run the tests.', projectId: 'p', providerId: 'openai', model: 'm', schedule: { kind: 'days', days: [1], time: '09:00' } }
  const { value } = normalizeAutomationInput(base, { now })
  assert.deepEqual([value.name, value.permissionMode, value.stopAfterMinutes, value.endsOn], ['Run the tests.', 'ask', 30, ''])
  const codes = (patch) => normalizeAutomationInput({ ...base, ...patch }, { now }).errors.map(({ field, code }) => `${field}:${code}`)
  assert.deepEqual(codes({ prompt: ' ' }), ['prompt:prompt_empty'])
  assert.deepEqual(codes({ prompt: 'x'.repeat(4001) }), ['prompt:prompt_too_long'])
  assert.deepEqual(codes({ schedule: { kind: 'once', date: '2026-12-26', time: '09:00' } }), ['schedule:time_passed'])
  assert.deepEqual(codes({ endsOn: '2026-12-27' }), ['endsOn:ends_before_first_run'])
  assert.deepEqual(codes({ model: '', stopAfterMinutes: 5 }), ['model:model_missing', 'stopAfterMinutes:stop_after_invalid'])
})

// The clock changes need their own process: a time zone is fixed when Node starts reading dates.
for (const [zone, spring, autumn] of [['Europe/Lisbon', '2027-03-28', '2027-10-31'], ['America/New_York', '2027-03-14', '2027-11-07']]) {
  test(`clock changes in ${zone} neither repeat nor lose a time`, () => {
    const script = `
      import { nextOccurrence, resolveDue } from ${JSON.stringify(new URL('../../src/common/automations/automation-schedule.mjs', import.meta.url).href)}
      const out = {}
      for (const [name, date] of [['spring', '${spring}'], ['autumn', '${autumn}']]) for (const time of ['01:30', '02:30']) {
        const middle = new Date(date + 'T12:00').getTime(), found = []
        let cursor = middle - 3 * 86400000
        const schedule = { kind: 'days', days: [1, 2, 3, 4, 5, 6, 7], time }
        for (let now = cursor; now < middle + 2 * 86400000; now += 30000) {
          const due = resolveDue({ schedule, checkedUntil: cursor }, now); cursor = now
          if (due.run) found.push(due.run.key)
        }
        const every = { kind: 'interval', everyMinutes: 120, from: middle - 86400000 }
        const gaps = new Set(); let last = every.from
        for (let i = 0; i < 24; i += 1) { const n = nextOccurrence({ schedule: every }, last).dueAt; gaps.add(n - last); last = n }
        out[name + time] = [found.length, new Set(found).size, gaps.size]
      }
      console.log(JSON.stringify(out))`
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: zone }, encoding: 'utf8' }))
    for (const [name, result] of Object.entries(out)) assert.deepEqual(result, [5, 5, 1], `${zone} ${name}`)
  })
}
