import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { clickPlace } from '../../src/main/tools/browser-tool-pointer.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

// An image over a box, with the box's own words in front of it, as inline images paint over block backgrounds.
const PAGE = `<style>body{margin:0}div{position:relative}#tile,#card,#buried,#plain{width:200px;height:120px;background:#ccc;border:4px solid}
  img{position:absolute;left:0;top:0;width:208px;height:128px;z-index:1}b{position:relative;z-index:2}</style>
  <div><div id="tile" onclick="hits.push('tile')">x<br><b>Start</b></div><img></div>
  <div><div id="card" onclick="hits.push('card')"><b><button onclick="hits.push('button')">Delete</button></b></div><img></div>
  <div><div id="buried" onclick="hits.push('buried')">Under</div><img></div>
  <div style="margin-top:2000px"><div id="plain" onclick="hits.push('plain')">Plain</div></div><script>const hits = []</script>`

test('a click lands on the part of an element that can be reached', { skip: testChromiumSkip }, async (t) => {
  const browser = await chromium.launch({ executablePath: testChromiumPath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  await page.setContent(PAGE)
  const place = async (selector) => clickPlace(await page.$(selector), 1000)

  const { position } = await place('#tile')
  await (await page.$('#tile')).click({ position, timeout: 1000 })
  assert.deepEqual(await page.evaluate("hits"), ['tile'])
  // The middle is used whenever it works, below the fold too.
  assert.deepEqual(await place('#plain'), {})
  // A button inside the element is never clicked in its stead, and a covered element is left to fail.
  assert.deepEqual(await place('#card'), {})
  assert.deepEqual(await place('#buried'), {})
  assert.deepEqual(await clickPlace({ scrollIntoViewIfNeeded: async () => { throw new Error('detached') } }, 10), {})
})
