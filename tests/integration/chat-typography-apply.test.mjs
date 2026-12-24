import test from 'node:test'
import assert from 'node:assert/strict'
import { applyChatTypographySettings } from '../../src/renderer/components/chat/chat-typography-settings.mjs'
import { CHAT_TYPOGRAPHY_TOKEN_KEYS, chatTypographyKeyToCssVar } from '../../src/common/chat/chat-typography-settings.mjs'

test('scaled typography reads every base value before writing any root variable', (t) => {
  const inline = new Map()
  const log = []
  const style = {
    setProperty: (name, value) => { log.push('write'); inline.set(name, value) },
    removeProperty: (name) => { inline.delete(name) },
  }
  const previous = { document: globalThis.document, window: globalThis.window }
  t.after(() => { globalThis.document = previous.document; globalThis.window = previous.window })
  globalThis.document = { documentElement: { style } }
  globalThis.window = { getComputedStyle: () => ({ getPropertyValue: (name) => { log.push('read'); return inline.get(name) || ' 16px' } }) }

  applyChatTypographySettings({ scale: 1.25 })

  // A read after a write forces a full style recalculation in the browser.
  assert.equal(log.indexOf('write') > -1 && log.lastIndexOf('read') > log.indexOf('write'), false)
  assert.equal(log.filter((entry) => entry === 'read').length, CHAT_TYPOGRAPHY_TOKEN_KEYS.length)
  assert.equal(inline.get(chatTypographyKeyToCssVar(CHAT_TYPOGRAPHY_TOKEN_KEYS[0])), '20px')
})
