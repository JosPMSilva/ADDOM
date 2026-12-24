// Canonical ADDOM mark geometry (05D-T1: 1.35:1, 17-degree slant, flat baseline foot, parallel angled cut).
// Shared across the empty state, launch screen, startup splash, and OS icon generator.

export const ADDOM_MARK_VIEWBOX = '5.71 14 756.72 576'
export const ADDOM_MARK_VIEWBOX_WIDTH = 756.72
export const ADDOM_MARK_VIEWBOX_HEIGHT = 576

export const ADDOM_MARK_PATH = 'M 37.66 549.08 L 151.11 178 C 176.18 96 234 42 284 42 C 334 42 391.82 96 416.89 178 L 483.54 396 C 496.43 438.16 514.91 464 540.43 464 C 594.19 464 636.43 390.96 636.43 298 C 636.43 205.04 589.79 132 530.43 132 L 505.59 132 C 501.44 132 497.24 128.89 496.03 124.92 L 474.62 54.92 C 472.41 47.69 476.62 42 484.19 42 H 538.43 C 650.15 42 734.43 153.8 734.43 302 C 734.43 450.2 649.29 562 536.43 562 C 470.17 562 418.11 510.32 392.33 426 L 333.63 234 C 322.01 196 302 142 284 142 C 266 142 245.99 196 234.37 234 L 136.26 554.92 C 135.05 558.89 130.84 562 126.69 562 L 47.22 562 C 39.65 562 35.45 556.31 37.66 549.08 Z'

// Single-stroke spine for the entrance draw-in animation (clipped to ADDOM_MARK_PATH).
export const ADDOM_MARK_CENTERLINE = 'M 86 558 L 194 206 C 216 134 252 92 284 92 C 316 92 352 134 374 206 L 438 412 C 460 482 494 514 538 514 C 622 514 686 420 686 300 C 686 178 622 87 534 87 L 486 87'

// Entrance timings (80% speed): stroke traces in, base fill settles, trace overlay fades out.
export const ADDOM_MARK_TRACE_MS = 815
export const ADDOM_MARK_SETTLE_MS = 1025
export const ADDOM_MARK_FADE_MS = 1075

export function buildAddomDuskSvgMarkup({
  idPrefix = 'addom-dusk',
  canvasWidth = 920,
  canvasHeight = 620,
} = {}) {
  const clipId = `${idPrefix}-clip`
  const tintId = `${idPrefix}-tint`
  const s0Id = `${idPrefix}-s0`
  const s1Id = `${idPrefix}-s1`
  const s2Id = `${idPrefix}-s2`
  return `<defs>
    <clipPath id="${clipId}"><path d="${ADDOM_MARK_PATH}"/></clipPath>
    <linearGradient id="${tintId}" gradientUnits="userSpaceOnUse" x1="100" y1="50" x2="730" y2="430">
      <stop offset="0" stop-color="#d9847a"/>
      <stop offset="0.24" stop-color="#d89d95"/>
      <stop offset="0.56" stop-color="#aa7183"/>
      <stop offset="0.76" stop-color="#866080"/>
      <stop offset="1" stop-color="#a287ac"/>
    </linearGradient>
    <radialGradient id="${s0Id}" gradientUnits="userSpaceOnUse" cx="530" cy="110" r="245">
      <stop offset="0" stop-color="#ffc2a3" stop-opacity="1"/>
      <stop offset="0.45" stop-color="#ffc2a3" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#ffc2a3" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${s1Id}" gradientUnits="userSpaceOnUse" cx="730" cy="245" r="275">
      <stop offset="0" stop-color="#cf91a1" stop-opacity="0.6"/>
      <stop offset="1" stop-color="#cf91a1" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${s2Id}" gradientUnits="userSpaceOnUse" cx="195" cy="465" r="245">
      <stop offset="0" stop-color="#986682" stop-opacity="0.92"/>
      <stop offset="1" stop-color="#986682" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g clip-path="url(#${clipId})">
    <rect width="${canvasWidth}" height="${canvasHeight}" fill="url(#${tintId})"/>
    <rect width="${canvasWidth}" height="${canvasHeight}" fill="url(#${s0Id})"/>
    <rect width="${canvasWidth}" height="${canvasHeight}" fill="url(#${s1Id})"/>
    <rect width="${canvasWidth}" height="${canvasHeight}" fill="url(#${s2Id})"/>
  </g>`
}
