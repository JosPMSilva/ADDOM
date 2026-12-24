import test from 'node:test'
import assert from 'node:assert/strict'
import { ESCAPE_STOP_WINDOW_MS, createEscapeStop } from '../../src/renderer/components/chat/use-escape-stop.mjs'

function setup() {
  const state = { stops: 0, armed: false, timer: null, wait: 0 }
  const controller = createEscapeStop({
    onStop: () => { state.stops += 1 },
    onArmedChange: (armed) => { state.armed = armed },
    setTimer: (run, wait) => { state.timer = run; state.wait = wait; return 1 },
    clearTimer: () => { state.timer = null },
  })
  const press = (key = 'Escape', extra = {}, active = true) => {
    const event = { key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true }, ...extra }
    return { handled: controller.handleKeyDown(event, active), prevented: event.defaultPrevented }
  }
  return { state, press }
}

test('the first Escape only asks, the second stops', () => {
  const { state, press } = setup()
  assert.deepEqual(press(), { handled: true, prevented: true })
  assert.deepEqual([state.stops, state.armed, state.wait], [0, true, ESCAPE_STOP_WINDOW_MS])
  press()
  assert.deepEqual([state.stops, state.armed], [1, false])
})

test('after the wait, Escape asks again', () => {
  const { state, press } = setup()
  press()
  state.timer()
  assert.equal(state.armed, false)
  press()
  assert.deepEqual([state.stops, state.armed], [0, true])
})

test('typing lets the first press go', () => {
  const { state, press } = setup()
  press()
  assert.equal(press('a').handled, false)
  assert.equal(state.armed, false)
  press()
  assert.equal(state.stops, 0)
})

test('a held Escape counts as one press', () => {
  const { state, press } = setup()
  press()
  assert.equal(press('Escape', { repeat: true }).handled, true)
  assert.deepEqual([state.stops, state.armed], [0, true])
})

test('Escape is left alone without a running turn, with a modifier, while composing or once taken', () => {
  const { state, press } = setup()
  assert.equal(press('Escape', {}, false).handled, false)
  for (const extra of [{ shiftKey: true }, { ctrlKey: true }, { isComposing: true }, { defaultPrevented: true }]) assert.equal(press('Escape', extra).handled, false)
  assert.equal(state.armed, false)
})
