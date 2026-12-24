import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { hideCaptureOverlaps, loadLazyPageContent, restoreCaptureOverlaps } from '../../src/main/tools/browser-screenshot-image.mjs'
import { testChromiumPath, testChromiumSkip } from '../helpers/test-chromium.mjs'

const executablePath = testChromiumPath
const skip = testChromiumSkip

async function openPage(t, html) {
  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
  await page.route('https://lazy.test/**', (route) => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  }))
  await page.setContent(html)
  return page
}

test('an element capture hides the fixed header over it, then puts it back', { skip }, async (t) => {
  const page = await openPage(t, `<body style="margin:0">
    <header id="bar" style="position:fixed;top:0;left:0;right:0;height:80px;background:rgb(255,0,0)"></header>
    <div style="height:300px"></div>
    <section id="hero" style="height:400px;background:rgb(0,0,255)"></section>
    <div style="height:2000px"></div></body>`)
  await page.evaluate(() => scrollTo(0, 260))
  const hero = await page.$('#hero')
  assert.equal(await hero.evaluate(hideCaptureOverlaps), 1)
  assert.equal(await page.$eval('#bar', (node) => getComputedStyle(node).visibility), 'hidden')
  const { data, info } = await sharp(await hero.screenshot({ type: 'png' })).raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([...data.subarray(0, 3)], [0, 0, 255], 'the top row is the hero, not the header')
  assert.equal(info.height, 400)
  await page.evaluate(restoreCaptureOverlaps)
  assert.equal(await page.$eval('#bar', (node) => getComputedStyle(node).visibility), 'visible')
  assert.equal(await page.$('[data-addom-capture-hidden]'), null)
})

test('elements away from the capture, and the element itself, stay visible', { skip }, async (t) => {
  const page = await openPage(t, `<body style="margin:0">
    <aside id="side" style="position:fixed;top:0;left:0;width:50px;height:50px"></aside>
    <section id="card" style="position:sticky;top:0;margin-left:100px;height:200px"><nav id="inner" style="position:sticky;top:0;height:20px"></nav></section></body>`)
  const card = await page.$('#card')
  assert.equal(await card.evaluate(hideCaptureOverlaps), 0)
})

test('a full-page capture first loads images that load only when scrolled near', { skip }, async (t) => {
  const page = await openPage(t, `<body style="margin:0"><div style="height:5000px"></div>
    <img id="late" loading="lazy" width="10" height="10" src="https://lazy.test/a.png"><div style="height:500px"></div></body>`)
  await page.evaluate(() => scrollTo(0, 120))
  assert.equal(await page.$eval('#late', (image) => image.complete && image.naturalWidth > 0), false)
  assert.deepEqual(await page.evaluate(loadLazyPageContent, 3000), { pending: 0 })
  assert.equal(await page.$eval('#late', (image) => image.naturalWidth), 1)
  assert.equal(await page.evaluate(() => scrollY), 120, 'the page is back where it was')
})
