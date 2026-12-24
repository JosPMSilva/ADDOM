import { getResolvedAppearanceMode } from '../../../theme/appearance-runtime.mjs'

const SOURCES = {
  bg: '--color-surface-raised',
  surface: '--color-surface-panel',
  border: '--color-surface-border',
  text: '--color-text-primary',
  'text-muted': '--color-text-secondary',
  accent: '--color-accent',
  'on-accent': '--color-on-accent',
  font: '--font-sans',
  'font-mono': '--font-mono',
}

/** The app's colours and fonts as they are now, under the names a mockup uses. */
export function readMockupTheme() {
  const style = getComputedStyle(document.documentElement)
  return {
    dark: getResolvedAppearanceMode() !== 'light',
    values: Object.fromEntries(Object.entries(SOURCES).map(([name, source]) => [name, style.getPropertyValue(source).trim()])),
  }
}
