/**
 * Small, dependency-free color helpers for the theme engine: hex <-> sRGB,
 * sRGB <-> OKLCH (perceptual lightness, chroma, hue), and WCAG contrast.
 */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

export function parseHexColor(hex) {
  const normalized = String(hex || '').trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null
  return [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16))
}

export function rgbToHex([red, green, blue]) {
  return `#${[red, green, blue]
    .map((channel) => clamp(Math.round(channel), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`
}

/** `top` laid over `base` at `weight` (0..1) in sRGB, as one solid color; null if either is not a hex. */
export function mixHex(top, base, weight) {
  const a = parseHexColor(top)
  const b = parseHexColor(base)
  if (!a || !b) return null
  if (!Number.isFinite(Number(weight))) return null
  const w = clamp(Number(weight), 0, 1)
  return rgbToHex(a.map((channel, index) => channel * w + b[index] * (1 - w)))
}

/** "R G B" channel string used by the rgb(var(--x-rgb) / alpha) CSS pattern. */
export function hexToChannels(hex, fallback = '0 0 0') {
  const rgb = parseHexColor(hex)
  return rgb ? rgb.join(' ') : fallback
}

function srgbToLinear(channel) {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function linearToSrgb(value) {
  const encoded = value <= 0.0031308 ? value * 12.92 : 1.055 * (value ** (1 / 2.4)) - 0.055
  return encoded * 255
}

export function hexToOklch(hex) {
  const rgb = parseHexColor(hex)
  if (!rgb) return null
  const [r, g, b] = rgb.map(srgbToLinear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.sqrt(a * a + bAxis * bAxis)
  const hue = chroma < 1e-6 ? 0 : (Math.atan2(bAxis, a) * 180 / Math.PI + 360) % 360
  return { l: lightness, c: chroma, h: hue }
}

export function oklchToHex({ l, c, h }) {
  const radians = (h * Math.PI) / 180
  const a = c * Math.cos(radians)
  const bAxis = c * Math.sin(radians)
  const lPrime = (l + 0.3963377774 * a + 0.2158037573 * bAxis) ** 3
  const mPrime = (l - 0.1055613458 * a - 0.0638541728 * bAxis) ** 3
  const sPrime = (l - 0.0894841775 * a - 1.291485548 * bAxis) ** 3
  const r = 4.0767416621 * lPrime - 3.3077115913 * mPrime + 0.2309699292 * sPrime
  const g = -1.2684380046 * lPrime + 2.6097574011 * mPrime - 0.3413193965 * sPrime
  const b = -0.0041960863 * lPrime - 0.7034186147 * mPrime + 1.707614701 * sPrime
  return rgbToHex([r, g, b].map((value) => linearToSrgb(clamp(value, 0, 1))))
}

export function relativeLuminance(hex) {
  const rgb = parseHexColor(hex)
  if (!rgb) return 0
  const [r, g, b] = rgb.map(srgbToLinear)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2.x contrast ratio between two hex colors (1 to 21). */
export function contrastRatio(foreground, background) {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

/**
 * Returns `foreground`, adjusted in OKLCH lightness (hue and chroma kept) just
 * enough to reach `minRatio` against `background`. Tries darker and lighter
 * and keeps the smaller change that passes (or the best one if neither can).
 * Colors that already pass are returned unchanged.
 */
export function ensureContrast(foreground, background, minRatio = 4.5) {
  if (contrastRatio(foreground, background) >= minRatio) return foreground
  const color = hexToOklch(foreground)
  if (!color || !parseHexColor(background)) return foreground
  const search = (direction) => {
    let lightness = color.l
    let candidate = foreground
    let steps = 0
    while (steps < 200 && contrastRatio(candidate, background) < minRatio) {
      lightness = Math.min(1, Math.max(0, lightness + direction * 0.005))
      candidate = oklchToHex({ l: lightness, c: color.c, h: color.h })
      steps += 1
      if (lightness === 0 || lightness === 1) break
    }
    return { candidate, steps, passes: contrastRatio(candidate, background) >= minRatio }
  }
  const options = [search(-1), search(1)]
  const passing = options.filter((option) => option.passes).sort((a, b) => a.steps - b.steps)
  if (passing.length > 0) return passing[0].candidate
  return options.sort((a, b) => contrastRatio(b.candidate, background) - contrastRatio(a.candidate, background))[0].candidate
}
