import test from 'node:test'
import assert from 'node:assert/strict'
import { buildLinkContextMenuItems } from '../../src/main/editing-context-menu.mjs'

const recorder = () => {
  const calls = []
  return {
    calls,
    link: {
      strings: () => ({ openLinkExternal: 'Open outside', copyLinkAddress: 'Copy address' }),
      openExternal: (url) => calls.push(['open', url]),
      copy: (url) => calls.push(['copy', url]),
    },
  }
}

test('a web link offers to open in the user browser and to copy its address', () => {
  const { calls, link } = recorder()
  const items = buildLinkContextMenuItems('https://addom.app/docs', link)
  assert.deepEqual(items.map((item) => item.label || item.type), ['Open outside', 'Copy address', 'separator'])
  assert.equal(items[0].enabled, true)
  items[0].click()
  items[1].click()
  assert.deepEqual(calls, [['open', 'https://addom.app/docs'], ['copy', 'https://addom.app/docs']])
})

test('only web addresses open outside; other links can still be copied', () => {
  const { calls, link } = recorder()
  const items = buildLinkContextMenuItems('file:///C:/secret.txt', link)
  assert.equal(items[0].enabled, false)
  items[0].click()
  items[1].click()
  assert.deepEqual(calls, [['copy', 'file:///C:/secret.txt']])
})

test('no link, or no link actions, adds nothing to the menu', () => {
  assert.deepEqual(buildLinkContextMenuItems('', recorder().link), [])
  assert.deepEqual(buildLinkContextMenuItems('https://addom.app', null), [])
})
