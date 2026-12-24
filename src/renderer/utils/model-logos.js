// Catalog logos as text: each is cropped to its artwork (see tightLogoUrl) and served as a data URL,
// so the files are bundled once. App logos (LM Studio) stay files.
const LOGO_SOURCES = import.meta.glob('../../common/api-clients/generated/provider-logos/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const APP_PROVIDER_LOGO_ASSETS = import.meta.glob('../assets/provider-logos/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
})
const ALL_LOGO_ASSETS = { ...LOGO_SOURCES, ...APP_PROVIDER_LOGO_ASSETS }
const tightLogoUrls = new Map()

// getBBox measures geometry only; a stroked mark reaches half its stroke past that, and a miter join
// further. Pad by the widest stroke, which covers miters up to a 2:1 ratio.
function strokePadding(source) {
  if (!/\bstroke="(?!none")/.test(source)) return 0
  const widths = [...source.matchAll(/stroke-width="([\d.]+)"/g)].map((match) => Number(match[1])).filter(Number.isFinite)
  return widths.length ? Math.max(...widths) : 1
}

// Catalog logos carry 15–25% empty space inside their viewBox, so a 14px mark drew the artwork at
// about 10px. Crop each to a square around its artwork, centred, so it fills the box it is given.
// The mark itself is unchanged; only the empty margin goes. App logos (LM Studio) keep their files.
// Measured once per logo and cached; until the document has a body, the file is used uncropped and
// nothing is cached, so a later call still crops it. Any failure keeps the file as it is.
function tightLogoUrl(key) {
  if (tightLogoUrls.has(key)) return tightLogoUrls.get(key)
  const source = LOGO_SOURCES[key]
  const fileUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`
  if (!source || typeof document === 'undefined' || !document.body) return fileUrl
  let url = fileUrl
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:absolute;left:-10000px;top:0;width:0;height:0;overflow:hidden'
  try {
    host.innerHTML = source
    document.body.appendChild(host)
    const svg = host.querySelector('svg')
    const box = typeof svg?.getBBox === 'function' ? svg.getBBox() : null
    if (box && box.width > 0 && box.height > 0) {
      const pad = strokePadding(source)
      const side = Math.max(box.width, box.height) + pad * 2
      const x = box.x + box.width / 2 - side / 2
      const y = box.y + box.height / 2 - side / 2
      svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
      svg.setAttribute('viewBox', `${x} ${y} ${side} ${side}`)
      svg.setAttribute('width', '24')
      svg.setAttribute('height', '24')
      url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.outerHTML)}`
    }
  } catch {
    url = fileUrl
  } finally {
    host.remove()
  }
  tightLogoUrls.set(key, url)
  return url
}

export const getLogoUrl = (logoPath) => {
  if (!logoPath) return null
  const normalizedPath = logoPath.replace(/\\/g, '/')
  const key = Object.keys(ALL_LOGO_ASSETS).find(k => k.endsWith(normalizedPath))
  if (!key) return null
  return key in LOGO_SOURCES ? tightLogoUrl(key) : ALL_LOGO_ASSETS[key]
}
