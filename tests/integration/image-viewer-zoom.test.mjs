import test from 'node:test'
import assert from 'node:assert/strict'
import { fittedImageSize, imageZoomAnchor, anchoredImageScroll, clampImageZoom } from '../../src/renderer/components/chat/final-document/image-viewer-zoom.mjs'

test('zoom scales the fitted image itself, including below fit and beyond the viewport', () => {
  const input = { naturalWidth: 747, naturalHeight: 776, viewportWidth: 1707, viewportHeight: 864 }
  for (const zoom of [0.5, 0.75, 1, 1.25, 2, 4]) {
    const size = fittedImageSize({ ...input, zoom })
    assert.equal(size.width, 747 * zoom)
    assert.equal(size.height, 776 * zoom)
  }
  assert.ok(fittedImageSize({ ...input, zoom: 4 }).width > input.viewportWidth)
})

test('fit respects both viewport axes, preserves aspect ratio and keeps the frame on the image', () => {
  const input = { naturalWidth: 3000, naturalHeight: 2000, viewportWidth: 1000, viewportHeight: 600, frameWidth: 26, frameHeight: 26 }
  for (const zoom of [0.5, 1, 2]) {
    const size = fittedImageSize({ ...input, zoom })
    assert.equal(size.height, 542 * zoom + 26)
    assert.equal((size.width - 26) / (size.height - 26), 1.5)
    if (zoom <= 1) {
      assert.ok(size.width + 32 <= input.viewportWidth)
      assert.ok(size.height + 32 <= input.viewportHeight)
    }
  }
})

test('unknown images or collapsed viewports have no display size', () => {
  for (const missing of ['naturalWidth', 'naturalHeight', 'viewportWidth', 'viewportHeight']) {
    assert.deepEqual(fittedImageSize({ naturalWidth: 100, naturalHeight: 100, viewportWidth: 800, viewportHeight: 600, [missing]: 0, zoom: 1 }), { width: 0, height: 0 })
  }
})

test('cursor anchor preserves an image point after zoom in a scrolled viewport', () => {
  const viewport = { left: 20, top: 48, width: 800, height: 600 }
  const before = { left: -380, top: -152, width: 1000, height: 800 }
  const cursor = { x: 220, y: 148 }
  const anchor = imageZoomAnchor(before, viewport, cursor)
  assert.deepEqual(anchor, { x: 200, y: 100, fractionX: 0.6, fractionY: 0.375 })
  const after = { ...before, width: 1250, height: 1000 }
  const scroll = anchoredImageScroll({ left: 400, top: 200 }, after, viewport, anchor)
  assert.deepEqual(scroll, { left: 550, top: 275 })
  assert.equal(after.left - (scroll.left - 400) + anchor.fractionX * after.width, cursor.x)
  assert.equal(after.top - (scroll.top - 200) + anchor.fractionY * after.height, cursor.y)
})

test('button and keyboard zoom default to the viewport center, with browser clamping at edges', () => {
  const viewport = { left: 0, top: 48, width: 800, height: 600 }
  const image = { left: 200, top: 148, width: 400, height: 400 }
  const anchor = imageZoomAnchor(image, viewport)
  assert.deepEqual(anchor, { x: 400, y: 300, fractionX: 0.5, fractionY: 0.5 })
  assert.deepEqual(anchoredImageScroll({ left: 0, top: 0 }, image, viewport, anchor), { left: 0, top: 0 })
  assert.equal(clampImageZoom(-1), 0.5)
  assert.equal(clampImageZoom(8), 4)
})
