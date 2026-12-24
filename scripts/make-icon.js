'use strict'
/**
 * make-icon.js — generates desktop, tray, Microsoft Store AppX, macOS iconset, and NSIS installer
 * sidebar assets from the ADDOM mark.
 */
const fs = require('fs')
const path = require('path')
const cp = require('child_process')
const sharp = require('sharp')

const ASSETS = path.join(__dirname, '..', 'assets')
const ICONSET = path.join(ASSETS, 'icon.iconset')
const APPX_ASSETS = path.join(ASSETS, 'appx')
const TILE_BG = '#181615'
const TILE_BORDER = '#363331'
const TRAY_INK = '#f4eeec'
const WINDOWS_MARK_INK = '#fff7f2'
fs.mkdirSync(ASSETS, { recursive: true })

// ── SVG templates ─────────────────────────────────────────────────────────────

// Windows icons are a colored tile with a light mark: a dark tile blends into a dark taskbar, which leaves
// only the mark visible and makes the icon look smaller than its neighbours.
const WINDOWS_TASKBAR_MAX_SIZE = 96

function windowsTileFill(width, height, rx = 0) {
  return `<defs><linearGradient id="windows-tile" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#e39a88"/><stop offset="0.55" stop-color="#aa7183"/><stop offset="1" stop-color="#806093"/>
  </linearGradient></defs>
  <rect width="${width}" height="${height}" rx="${rx}" fill="url(#windows-tile)"/>`
}

function lightMark(mark, x, y, box) {
  return `<svg x="${x}" y="${y}" width="${box}" height="${box}" viewBox="${mark.ADDOM_MARK_VIEWBOX}">
    <path d="${mark.ADDOM_MARK_PATH}" fill="${WINDOWS_MARK_INK}"/>
  </svg>`
}

function buildWindowsTileSvg(mark, size) {
  const pad = size * (size <= WINDOWS_TASKBAR_MAX_SIZE ? 0.09 : 0.135)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${windowsTileFill(size, size, Number((size * 0.22).toFixed(2)))}
  ${lightMark(mark, pad, pad, size - pad * 2)}
</svg>`
}

function buildTileSvg(mark, size) {
  const tight = size <= 20
  const rx = Number((size * 0.22).toFixed(2))
  const pad = tight ? size * 0.085 : size * 0.135
  const inner = size - pad * 2
  const strokeW = tight ? 0 : Math.max(1, size * 0.022)
  const inset = strokeW / 2
  const borderRect = tight
    ? `<rect width="${size}" height="${size}" rx="${rx}" fill="${TILE_BG}"/>`
    : `<rect x="${inset}" y="${inset}" width="${size - strokeW}" height="${size - strokeW}" rx="${rx}" fill="${TILE_BG}" stroke="${TILE_BORDER}" stroke-width="${strokeW}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${borderRect}
  <svg x="${pad}" y="${pad}" width="${inner}" height="${inner}" viewBox="${mark.ADDOM_MARK_VIEWBOX}">
    ${mark.buildAddomDuskSvgMarkup({ idPrefix: `tile-${size}` })}
  </svg>
</svg>`
}

function buildTraySvg(mark, size) {
  const pad = size * 0.06
  const inner = size - pad * 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <svg x="${pad}" y="${pad}" width="${inner}" height="${inner}" viewBox="${mark.ADDOM_MARK_VIEWBOX}">
    <path d="${mark.ADDOM_MARK_PATH}" fill="${TRAY_INK}"/>
  </svg>
</svg>`
}

function buildAppxSvg(mark, width, height) {
  const base = Math.min(width, height)
  const markBox = base * 0.68
  const x = (width - markBox) / 2
  const y = (height - markBox) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  ${windowsTileFill(width, height)}
  ${lightMark(mark, x, y, markBox)}
</svg>`
}

function buildInstallerSidebarSvg(mark, width, height) {
  const tileSize = 96
  const x = Math.round((width - tileSize) / 2)
  // Top edge level with the first line of the page heading beside it (finish and uninstall pages).
  const y = 18
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#0d0c0b"/>
  <g transform="translate(${x}, ${y})">
    ${buildWindowsTileSvg(mark, tileSize)}
  </g>
</svg>`
}

// ── Raster & binary format helpers ────────────────────────────────────────────

async function renderPngBuffer(svg, width, height) {
  return sharp(Buffer.from(svg), { density: 300 })
    .resize(width, height, { fit: 'fill' })
    .png()
    .toBuffer()
}

async function renderRgbaPixels(svg, width, height) {
  const { data } = await sharp(Buffer.from(svg), { density: 300 })
    .resize(width, height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return data
}

// NSIS reads plain 24-bit bitmaps: BGR pixels, rows bottom-to-top, each padded to 4 bytes.
function makeBMP(pixels, w, h) {
  const rowBytes = Math.ceil((w * 3) / 4) * 4
  const pixelData = Buffer.alloc(rowBytes * h)
  for (let y = 0; y < h; y++) {
    const srcRow = h - 1 - y
    for (let x = 0; x < w; x++) {
      const src = (srcRow * w + x) * 4
      const dst = y * rowBytes + x * 3
      pixelData[dst] = pixels[src + 2]
      pixelData[dst + 1] = pixels[src + 1]
      pixelData[dst + 2] = pixels[src]
    }
  }
  const header = Buffer.alloc(54)
  header.write('BM', 0, 'ascii')
  header.writeUInt32LE(54 + pixelData.length, 2)
  header.writeUInt32LE(54, 10)
  header.writeInt32LE(40, 14)
  header.writeInt32LE(w, 18)
  header.writeInt32LE(h, 22)
  header.writeInt16LE(1, 26)
  header.writeInt16LE(24, 28)
  header.writeUInt32LE(pixelData.length, 34)
  header.writeInt32LE(2835, 38)
  header.writeInt32LE(2835, 42)
  return Buffer.concat([header, pixelData])
}

// Build a 32-bit BGRA BMP image data block + 1-bit transparency AND mask for ICO.
function makeBMPForICO(pixels, w, h) {
  const bih = Buffer.alloc(40)
  bih.writeInt32LE(40, 0)
  bih.writeInt32LE(w, 4)
  bih.writeInt32LE(h * 2, 8)
  bih.writeInt16LE(1, 12)
  bih.writeInt16LE(32, 14)
  bih.writeInt32LE(0, 16)
  bih.writeInt32LE(w * h * 4, 20)

  const pixelData = Buffer.alloc(w * h * 4)
  const maskRowBytes = Math.ceil(w / 32) * 4
  const mask = Buffer.alloc(maskRowBytes * h, 0)

  for (let y = 0; y < h; y++) {
    const srcRow = h - 1 - y
    for (let x = 0; x < w; x++) {
      const src = (srcRow * w + x) * 4
      const dst = (y * w + x) * 4
      const alpha = pixels[src + 3]
      pixelData[dst] = pixels[src + 2]
      pixelData[dst + 1] = pixels[src + 1]
      pixelData[dst + 2] = pixels[src]
      pixelData[dst + 3] = alpha
      if (alpha === 0) {
        mask[y * maskRowBytes + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }
  }

  return Buffer.concat([bih, pixelData, mask])
}

function makeICO(entries) {
  const payloads = entries.map(({ size, pixels }) => makeBMPForICO(pixels, size, size))
  const numImages = entries.length
  const headerSize = 6 + numImages * 16
  let offset = headerSize

  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(numImages, 4)

  const dirs = []
  for (let i = 0; i < numImages; i++) {
    const dir = Buffer.alloc(16)
    const sz = entries[i].size
    dir[0] = sz === 256 ? 0 : sz
    dir[1] = sz === 256 ? 0 : sz
    dir[2] = 0
    dir[3] = 0
    dir.writeUInt16LE(1, 4)
    dir.writeUInt16LE(32, 6)
    dir.writeUInt32LE(payloads[i].length, 8)
    dir.writeUInt32LE(offset, 12)
    offset += payloads[i].length
    dirs.push(dir)
  }

  return Buffer.concat([header, ...dirs, ...payloads])
}

// ── Generate ──────────────────────────────────────────────────────────────────

async function main() {
  const mark = await import('../src/common/ui/addom-mark.mjs')

  // Monochrome 16x16 tray icon
  const trayPng = await renderPngBuffer(buildTraySvg(mark, 16), 16, 16)
  fs.writeFileSync(path.join(ASSETS, 'tray-icon.png'), trayPng)
  console.log(`Wrote assets/tray-icon.png (${trayPng.length} bytes)`)

  // Windows ICO, with the exact taskbar sizes for each display scale so none is resized.
  const icoSizes = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 96, 256]
  const icoEntries = []
  for (const size of icoSizes) {
    const pixels = await renderRgbaPixels(buildWindowsTileSvg(mark, size), size, size)
    icoEntries.push({ size, pixels })
  }
  const ico = makeICO(icoEntries)
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), ico)
  console.log(`Wrote assets/icon.ico (${ico.length} bytes)`)

  // Desktop & web PNG sizes
  const pngSizes = [16, 32, 64, 128, 256, 512, 1024]
  const pngCache = new Map()
  for (const size of pngSizes) {
    const png = await renderPngBuffer(buildTileSvg(mark, size), size, size)
    pngCache.set(size, png)
    fs.writeFileSync(path.join(ASSETS, `icon-${size}.png`), png)
    console.log(`Wrote assets/icon-${size}.png (${png.length} bytes)`)
  }

  const linuxPng = pngCache.get(512)
  fs.writeFileSync(path.join(ASSETS, 'icon.png'), linuxPng)
  console.log(`Wrote assets/icon.png (${linuxPng.length} bytes)`)

  // NSIS installer sidebar (164x314 24-bit BMP)
  const sidebarPixels = await renderRgbaPixels(buildInstallerSidebarSvg(mark, 164, 314), 164, 314)
  const sidebar = makeBMP(sidebarPixels, 164, 314)
  fs.writeFileSync(path.join(ASSETS, 'installerSidebar.bmp'), sidebar)
  console.log(`Wrote assets/installerSidebar.bmp (${sidebar.length} bytes)`)

  // Microsoft Store AppX tiles
  fs.mkdirSync(APPX_ASSETS, { recursive: true })
  const appxAssets = [
    ['StoreLogo.png', 50, 50],
    ['Square44x44Logo.png', 44, 44],
    ['Square150x150Logo.png', 150, 150],
    ['Wide310x150Logo.png', 310, 150],
  ]
  for (const [filename, width, height] of appxAssets) {
    const png = await renderPngBuffer(buildAppxSvg(mark, width, height), width, height)
    fs.writeFileSync(path.join(APPX_ASSETS, filename), png)
    console.log(`Wrote assets/appx/${filename} (${png.length} bytes)`)
  }

  // Taskbar and Start icons. Without the unplated files Windows shrinks the icon onto a plate.
  // Microsoft Learn, "Construct your Windows app's icon", updated 2026-08-05.
  for (const size of [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]) {
    const tile = await renderPngBuffer(buildWindowsTileSvg(mark, size), size, size)
    const plated = await renderPngBuffer(buildAppxSvg(mark, size, size), size, size)
    const name = `Square44x44Logo.targetsize-${size}`
    fs.writeFileSync(path.join(APPX_ASSETS, `${name}.png`), plated)
    fs.writeFileSync(path.join(APPX_ASSETS, `${name}_altform-unplated.png`), tile)
    fs.writeFileSync(path.join(APPX_ASSETS, `${name}_altform-lightunplated.png`), tile)
  }
  console.log('Wrote assets/appx/Square44x44Logo target sizes')

  // macOS iconset
  fs.rmSync(ICONSET, { recursive: true, force: true })
  fs.mkdirSync(ICONSET, { recursive: true })
  const macIconsetEntries = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024],
  ]
  for (const [filename, size] of macIconsetEntries) {
    const png = pngCache.get(size) || await renderPngBuffer(buildTileSvg(mark, size), size, size)
    fs.writeFileSync(path.join(ICONSET, filename), png)
  }
  console.log('Wrote assets/icon.iconset')

  if (process.platform === 'darwin') {
    const icnsPath = path.join(ASSETS, 'icon.icns')
    cp.execFileSync('iconutil', ['-c', 'icns', ICONSET, '-o', icnsPath])
    const stat = fs.statSync(icnsPath)
    console.log(`Wrote assets/icon.icns (${stat.size} bytes)`)
  } else {
    console.log('Skipped assets/icon.icns generation because iconutil is only available on macOS')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
