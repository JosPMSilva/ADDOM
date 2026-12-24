import js from '@eslint/js'
import globals from 'globals'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import { reactRefresh } from 'eslint-plugin-react-refresh'

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-electron/**',
      '**/.vite/**',
      '**/coverage/**',
      'src/preload/generated/**',
      'scripts/_tmp-*.mjs',
      'scripts/inspect-debug-*.mjs',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      react,
      'react-hooks': reactHooks,
    },
    rules: {
      'react/jsx-uses-vars': 'error',
      'react/jsx-uses-react': 'error',
      ...reactHooks.configs.recommended.rules,
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  // Process boundaries. Code that runs in more than one process lives in src/common.
  // The rule sees static imports only, not import() or require().
  ...[
    ['src/renderer', ['main', 'preload'], 'The renderer runs in the browser; move shared code to src/common.'],
    ['src/main', ['renderer', 'preload'], 'Main must not depend on renderer or preload code; move shared code to src/common.'],
    ['src/preload', ['main', 'renderer'], 'Preload must not depend on main or renderer code; move shared code to src/common.'],
    ['src/common', ['main', 'renderer', 'preload'], 'src/common is shared by every process and imports only from src/common.'],
  ].map(([folder, banned, message]) => ({
    files: [`${folder}/**/*.{js,jsx,mjs,cjs}`],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{ regex: `^(\\.\\./)+(${banned.join('|')})/`, message }],
      }],
    },
  })),
  // A renderer .jsx file exports only components (constants allowed), so an edit hot-swaps in
  // place; any other export makes Vite's React plugin invalidate it and reload the page.
  // main.jsx is the entry module: an edit there always reloads the page.
  {
    ...reactRefresh.configs.vite(),
    files: ['src/renderer/**/*.jsx'],
    ignores: ['src/renderer/main.jsx'],
  },
]
