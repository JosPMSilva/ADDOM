import { applyAccentToPalette } from './accent-settings.mjs'
import { applyBackgroundToneToPalette, resolveActiveBackgroundToneId } from './background-tone-settings.mjs'
import { applyContrastToPalette, applyStatusLegibilityFloor, applyTextLegibilityFloor } from './contrast-settings.mjs'
import { applySyntaxSchemeToPalette } from './syntax-schemes.mjs'
import { applyThemeOverridesToPalette, selectToneOverrides } from './theme-overrides.mjs'
import { contrastRatio, ensureContrast, hexToChannels, hexToOklch, oklchToHex } from './color-math.mjs'
import { resolveThemePalette } from './theme-color-contract.mjs'

const STATUS_BACKGROUND_KEYS = Object.freeze([
  'successBackground', 'successBackgroundHover',
  'warningBackground', 'warningBackgroundHover',
  'dangerBackground', 'dangerBackgroundHover',
])
// The amber block shown for an agent's raw output has its own surfaces, tuned the same way.
const SPECIALIZED_BACKGROUND_KEYS = Object.freeze(['rawFallbackSurface', 'rawFallbackHeader', 'rawFallbackBorder'])

/**
 * Status backgrounds (diff lines, success, warning and danger fills, the raw-output block) are tuned on the base
 * palette's background. On any other background (a tone, a contrast level, a custom Background)
 * each keeps the same lightness step from it, with its own hue and chroma, so a tint stays as
 * visible as on the base.
 */
function keepStatusBackgroundsOnSurface(palette, appearance) {
  const surface = hexToOklch(palette?.colors?.surface)
  const baseSurface = hexToOklch(resolveThemePalette(appearance).colors.surface)
  if (!surface || !baseSurface) return palette
  const shift = surface.l - baseSurface.l
  if (Math.abs(shift) < 0.002) return palette
  const shifted = (hex) => {
    const color = hexToOklch(hex)
    return color ? oklchToHex({ ...color, l: Math.min(1, Math.max(0, color.l + shift)) }) : hex
  }
  const base = resolveThemePalette(appearance)
  // The text on a moved background keeps the contrast it had on the base palette (at most 4.5:1):
  // where the step alone would cost readability, the background gives back the lightness it needs.
  const readable = (background, text, baseBackground, baseText) => {
    if (!background || !text || !baseBackground || !baseText) return background
    return ensureContrast(background, text, Math.min(4.5, contrastRatio(baseText, baseBackground)))
  }
  const colors = { ...palette.colors }
  for (const key of STATUS_BACKGROUND_KEYS) {
    const text = key.replace(/Background(?:Hover)?$/, '')
    colors[key] = readable(shifted(colors[key]), colors[text], base.colors[key], base.colors[text])
  }
  const specialized = palette.specialized ? { ...palette.specialized } : palette.specialized
  for (const key of SPECIALIZED_BACKGROUND_KEYS) {
    if (!specialized?.[key]) continue
    specialized[key] = key === 'rawFallbackBorder'
      ? shifted(specialized[key])
      : readable(shifted(specialized[key]), specialized.rawFallbackText, base.specialized?.[key], base.specialized?.rawFallbackText)
  }
  const channels = { ...palette.channels }
  for (const key of ['successBackground', 'dangerBackground']) {
    if (key in channels) channels[key] = hexToChannels(colors[key])
  }
  return Object.freeze({
    colors: Object.freeze(colors),
    channels: Object.freeze(channels),
    specialized: specialized ? Object.freeze(specialized) : specialized,
  })
}

/**
 * Single source of truth for the palette ADDOM renders with. Every consumer
 * (CSS variables, Monaco, xterm, native window, splash) resolves through this
 * so a background tone reaches all surfaces instead of only the CSS layer.
 */
export function normalizeResolvedAppearance(appearance = 'dark') {
  return String(appearance || '').trim().toLowerCase() === 'light' ? 'light' : 'dark'
}

/**
 * `appearance` is the resolved mode ('dark' | 'light'); `appearanceSettings`
 * carries accent, contrast, code scheme and custom colors
 * (`{ accent, accentHue, contrast, syntax, overrides }`).
 */
export function resolveAppThemePalette({ appearance = 'dark', backgroundTone = null, appearanceSettings = null } = {}) {
  const resolvedAppearance = normalizeResolvedAppearance(appearance)
  const toned = applyBackgroundToneToPalette(
    resolveThemePalette(resolvedAppearance),
    backgroundTone || undefined,
    resolvedAppearance,
  )
  // Order matters: contrast reshapes the toned surfaces, text is lifted to
  // its legibility floor on them, then the accent is recolored on top and
  // accent and status colors get the same floor.
  const contrasted = applyTextLegibilityFloor(applyContrastToPalette(toned, appearanceSettings?.contrast))
  const accented = applyStatusLegibilityFloor(applyAccentToPalette(contrasted, appearanceSettings || undefined))
  const overridden = keepStatusBackgroundsOnSurface(
    applyThemeOverridesToPalette(
      accented,
      // Custom colors belong to the tone they were made on.
      selectToneOverrides(appearanceSettings?.overrides, resolvedAppearance, resolveActiveBackgroundToneId(backgroundTone || undefined, resolvedAppearance)),
      resolvedAppearance,
    ),
    resolvedAppearance,
  )
  // Syntax colors come last: the matched scheme is built from the final palette.
  return applySyntaxSchemeToPalette(overridden, appearanceSettings?.syntax, resolvedAppearance)
}
