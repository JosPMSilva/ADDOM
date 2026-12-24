import { buildTerminalTheme } from '../../theme/specialized-theme-adapters.mjs'
import { getResolvedAppearanceMode, subscribeAppearanceChanges } from '../../theme/appearance-runtime.mjs'

/** Paints the terminal on its host's background now and on every appearance change; returns the unsubscribe. */
export function followHostTheme(terminal, hostElement) {
  terminal.options.theme = terminalThemeForHost(hostElement, getResolvedAppearanceMode())
  return subscribeAppearanceChanges(({ resolvedMode, palette }) => {
    terminal.options.theme = terminalThemeForHost(hostElement, resolvedMode, palette)
  })
}

/**
 * The terminal theme on the background its host sits on: a region with its own color (Settings →
 * Custom colors) re-points the surface, and the terminal paints that instead of the Background.
 */
export function terminalThemeForHost(hostElement, resolvedMode, palette = null) {
  const theme = buildTerminalTheme(resolvedMode, palette)
  const surface = typeof getComputedStyle === 'function' && hostElement
    ? getComputedStyle(hostElement).getPropertyValue('--color-surface').trim()
    : ''
  if (!/^#[0-9a-f]{6}$/i.test(surface) || surface.toLowerCase() === String(theme.background).toLowerCase()) return theme
  return { ...theme, background: surface, black: surface, cursorAccent: surface, overviewRulerBorder: surface }
}
