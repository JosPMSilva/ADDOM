import { hexToOklch, oklchToHex } from './color-math.mjs'

/** Palette color keys that make up a surface ladder (backgrounds and borders). */
export const SURFACE_LADDER_KEYS = Object.freeze([
  'surface',
  'surfaceRaised',
  'surfacePanelAlt',
  'surfacePanel',
  'surfacePanelHover',
  'surfacePanelStrong',
  'surfaceBorder',
  'borderStrong',
  'borderHover',
])

/**
 * Derives a new surface ladder from a reference ladder in OKLCH space.
 *
 * - `lightnessShift` moves every step up or down in perceptual lightness.
 * - `stepScale` widens (>1) or tightens (<1) the gaps between steps, measured
 *   from the reference surface, which is what a contrast control adjusts.
 * - `hue` re-tints every step; omit it to keep each step's own hue.
 * - `chromaScale` makes the tint stronger (>1) or more neutral (<1).
 *
 * With the defaults the reference is returned exactly.
 */
export function deriveSurfaceLadder(reference, {
  lightnessShift = 0,
  stepScale = 1,
  hue = null,
  chromaScale = 1,
} = {}) {
  const base = hexToOklch(reference.surface)
  const ladder = {}
  for (const key of SURFACE_LADDER_KEYS) {
    const source = hexToOklch(reference[key])
    if (!source || !base) {
      ladder[key] = reference[key]
      continue
    }
    if (lightnessShift === 0 && stepScale === 1 && hue === null && chromaScale === 1) {
      ladder[key] = reference[key]
      continue
    }
    const lightness = base.l + (source.l - base.l) * stepScale + lightnessShift
    ladder[key] = oklchToHex({
      l: Math.min(1, Math.max(0, lightness)),
      c: source.c * chromaScale,
      h: hue === null ? source.h : hue,
    })
  }
  return Object.freeze(ladder)
}
