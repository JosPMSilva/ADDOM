import test from 'node:test'
import assert from 'node:assert/strict'

import { ACCENT_IDS } from '../../src/common/ui/accent-settings.mjs'
import { BACKGROUND_TONE_IDS, LIGHT_BACKGROUND_TONE_IDS } from '../../src/common/ui/background-tone-settings.mjs'
import { contrastRatio, ensureContrast, relativeLuminance } from '../../src/common/ui/color-math.mjs'
import { CONTRAST_IDS } from '../../src/common/ui/contrast-settings.mjs'
import { SYNTAX_SCHEME_IDS, normalizeSyntaxScheme } from '../../src/common/ui/syntax-schemes.mjs'
import { buildThemeCssVariables, resolveThemePalette } from '../../src/common/ui/theme-color-contract.mjs'
import { resolveAppThemePalette } from '../../src/common/ui/theme-resolver.mjs'
import { buildMonacoThemeData } from '../../src/renderer/theme/specialized-theme-adapters.mjs'

const TOKENS = ['syntaxText', 'syntaxKeyword', 'syntaxEntity', 'syntaxConstant', 'syntaxString',
  'syntaxVariable', 'syntaxComment', 'syntaxTag', 'syntaxSection', 'syntaxBullet']
const MODES = [['dark', BACKGROUND_TONE_IDS, 'tone'], ['light', LIGHT_BACKGROUND_TONE_IDS, 'lightTone']]

test('ensureContrast only moves colors that fail', () => {
  assert.equal(ensureContrast('#ffffff', '#000000'), '#ffffff')
  const fixed = ensureContrast('#777777', '#808080')
  assert.ok(contrastRatio(fixed, '#808080') >= 4.5)
})

test('every code token is WCAG AA where it is drawn: chat blocks, editor and editor current line', () => {
  for (const [appearance, toneIds, toneKey] of MODES) {
    for (const syntax of SYNTAX_SCHEME_IDS) {
      for (const toneId of toneIds) {
        for (const accent of ACCENT_IDS) {
          for (const contrast of CONTRAST_IDS) {
            const palette = resolveAppThemePalette({
              appearance,
              backgroundTone: { [toneKey]: toneId },
              appearanceSettings: { syntax, accent, accentHue: 0, contrast },
            })
            const editor = buildMonacoThemeData(appearance, palette)
            const backgrounds = {
              chat: palette.specialized.syntaxBackground,
              editor: editor.colors['editor.background'],
              currentLine: editor.colors['editor.lineHighlightBackground'],
            }
            for (const token of TOKENS) {
              for (const [where, background] of Object.entries(backgrounds)) {
                assert.ok(
                  contrastRatio(palette.specialized[token], background) >= 4.5,
                  `${appearance}/${syntax}/${toneId}/${accent}/${contrast}: ${token} on ${where}`,
                )
              }
            }
          }
        }
      }
    }
  }
})

test('matched follows the palette; github keeps the shipped token colors where they already pass', () => {
  const matched = resolveAppThemePalette({ appearance: 'dark', backgroundTone: { tone: 'ash' } })
  assert.equal(matched.specialized.syntaxBackground, matched.colors.surfacePanelAlt)
  assert.equal(matched.specialized.syntaxString, matched.colors.success)
  const github = resolveAppThemePalette({ appearance: 'dark', appearanceSettings: { syntax: 'github' } })
  const shipped = resolveThemePalette('dark').specialized
  // Every scheme draws code on the app's own panel color, never its own background.
  for (const syntax of ['matched', 'github', 'one']) {
    for (const appearance of ['dark', 'light']) {
      const palette = resolveAppThemePalette({ appearance, appearanceSettings: { syntax } })
      assert.equal(palette.specialized.syntaxBackground, palette.colors.surfacePanelAlt, `${syntax} ${appearance}`)
    }
  }
  // Colors that already read on every code background are left as shipped.
  assert.equal(github.specialized.syntaxKeyword, shipped.syntaxKeyword)
  assert.equal(normalizeSyntaxScheme('nope'), 'matched')
})

test('chat code variables and Monaco tokens use the same scheme', () => {
  const palette = resolveAppThemePalette({ appearance: 'light', appearanceSettings: { syntax: 'one' } })
  const cssVars = buildThemeCssVariables('light', palette)
  const monaco = buildMonacoThemeData('light', palette)
  const keyword = monaco.rules.find((rule) => rule.token === 'keyword').foreground
  assert.equal(`#${keyword}`, cssVars['--color-syntax-keyword'])
  assert.equal(cssVars['--color-syntax-background'], palette.specialized.syntaxBackground)
})

test("Monaco's own token colors are mapped back to the scheme, so none of its defaults leak", () => {
  for (const appearance of ['light', 'dark']) {
    const palette = resolveAppThemePalette({ appearance })
    const { rules, colors } = buildMonacoThemeData(appearance, palette)
    const schemeColors = new Set(Object.entries(palette.specialized)
      .filter(([key]) => key.startsWith('syntax'))
      .map(([, value]) => String(value).replace(/^#/, '').toLowerCase()))
    for (const token of ['keyword.flow', 'keyword.json', 'string.key.json', 'string.value.json', 'tag', 'attribute.name',
      'attribute.value', 'metatag', 'delimiter.html', 'regexp', 'variable.predefined', 'number.hex']) {
      const rule = rules.find((entry) => entry.token === token)
      assert.ok(rule, `${appearance}: ${token} has a rule`)
      assert.ok(schemeColors.has(rule.foreground.toLowerCase()), `${appearance}: ${token} uses a scheme color`)
    }
    for (const level of [1, 2, 3]) {
      const bracket = colors[`editorBracketHighlight.foreground${level}`]
      assert.ok(schemeColors.has(String(bracket).replace(/^#/, '').toLowerCase()), `${appearance}: bracket level ${level} uses a scheme color`)
    }
    if (appearance === 'dark') assert.equal(colors['minimap.background'], colors['editor.background'])
    assert.equal(colors['editorLineNumber.foreground'], palette.colors.textMuted)
  }
})

test('a light minimap is lifted slightly and a dark one is left alone', () => {
  const paletteFor = (appearance) => resolveAppThemePalette({ appearance })
  const light = buildMonacoThemeData('light', paletteFor('light')).colors
  const dark = buildMonacoThemeData('dark', paletteFor('dark')).colors
  assert.equal(light['minimap.foregroundOpacity'], '#000000cc')
  assert.equal(light['editorOverviewRuler.background'], light['minimap.background'])
  const editorLuminance = relativeLuminance(light['editor.background'])
  const lifted = relativeLuminance(light['minimap.background'])
  const panelLuminance = relativeLuminance(paletteFor('light').colors.surfacePanelAlt)
  assert.ok(lifted < editorLuminance && lifted > panelLuminance, 'the light minimap stays between the editor and the panel')
  assert.equal(dark['minimap.foregroundOpacity'], '#000000a6')
  assert.ok(light['minimapSlider.background'].endsWith('14'))
  assert.ok(dark['minimapSlider.background'].endsWith('0d'))
})

test('word highlights are a soft wash that keeps the token readable', () => {
  for (const appearance of ['light', 'dark']) {
    const { colors } = buildMonacoThemeData(appearance, resolveAppThemePalette({ appearance }))
    assert.ok(colors['editor.wordHighlightBackground'].endsWith('12'))
    assert.ok(colors['editor.wordHighlightStrongBackground'].endsWith('1a'))
    assert.ok(colors['editor.wordHighlightTextBackground'].endsWith('12'))
  }
})
