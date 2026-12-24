import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, test } from 'node:test'
import hljs from 'highlight.js'
import {
  CUSTOM_MONACO_LANGUAGE_IDS,
  detectEditorLanguage,
  detectHighlightLanguage,
  extensionsForLanguage,
  isKnownBinaryFileName,
  isMarkdownLanguage,
} from '../../src/common/editor/file-languages.mjs'
import { normalizeLanguageId } from '../../src/main/editor/editor-language-service-manager-shared.mjs'
import { formatTextWithRouter } from '../../src/main/ipc-handlers/editor-format-core.mjs'
import { isFormatOnlyLanguage } from '../../src/main/ipc-handlers/editor-format-support.mjs'
import { listProjectTree } from '../../src/main/ipc-handlers/file-tree-listing.mjs'
import { FILE_TYPE_ICON_BODIES } from '../../src/renderer/components/editor/file-type-icon-data.mjs'
import {
  listResolvableFileTypeIcons,
  resolveFileTypeIconName,
} from '../../src/renderer/components/editor/file-type-icons.mjs'
import { EXTRA_HIGHLIGHT_LANGUAGES } from '../../src/renderer/syntax/highlight-extra-languages.mjs'

const MONACO_DEFINITIONS = path.resolve('node_modules/monaco-editor/esm/vs/languages/definitions')

function readMonacoLanguages() {
  return fs.readdirSync(MONACO_DEFINITIONS).flatMap((folder) => {
    const file = path.join(MONACO_DEFINITIONS, folder, 'register.js')
    if (!fs.existsSync(file)) return []
    const source = fs.readFileSync(file, 'utf8')
    return [...source.matchAll(/id:\s*["']([^"']+)["'],\s*extensions:\s*\[([^\]]*)\]/g)].map(([, id, list]) => ({
      id,
      extensions: [...list.matchAll(/["']([^"']+)["']/g)].map((match) => match[1].toLowerCase()),
    }))
  })
}

// Monaco lists these under two languages; the table keeps the likelier one.
const OVERRIDDEN_MONACO_EXTENSIONS = new Map([
  ['.h', 'cpp'],
  ['.pp', 'pascal'],
  ['.ml', 'fsharp'],
])

describe('file language table', () => {
  test('every extension Monaco ships reaches its language', () => {
    const wrong = readMonacoLanguages().flatMap(({ id, extensions }) => extensions.flatMap((extension) => {
      const expected = OVERRIDDEN_MONACO_EXTENSIONS.get(extension) || id
      const actual = detectEditorLanguage(`sample${extension}`)
      return actual === expected ? [] : [`${extension}: ${actual}, expected ${expected}`]
    }))
    assert.deepEqual(wrong, [])
  })

  test('picks real languages for names and multi-part suffixes', () => {
    const cases = {
      'CMakeLists.txt': 'cmake',
      Dockerfile: 'dockerfile',
      'Dockerfile.dev': 'dockerfile',
      Gemfile: 'ruby',
      Jenkinsfile: 'groovy',
      Makefile: 'makefile',
      Rakefile: 'ruby',
      '.bashrc': 'shell',
      '.editorconfig': 'ini',
      '.env': 'ini',
      '.env.local': 'ini',
      '.gitconfig': 'ini',
      '.gitignore': 'ignore',
      '.npmrc': 'ini',
      'a.html.liquid': 'liquid',
      'a.json5': 'json5',
      'a.jsonl': 'jsonl',
      'a.mdx': 'mdx',
      'a.mts': 'typescript',
      'a.r': 'r',
      'a.rst': 'restructuredtext',
      'a.sass': 'sass',
      'a.svelte': 'svelte',
      'a.toml': 'toml',
      'a.vue': 'vue',
      'a.zig': 'zig',
      'src/deep/path.tf': 'hcl',
      'C:\\win\\style.scss': 'scss',
      LICENSE: 'plaintext',
      'unknown.xyz': 'plaintext',
    }
    for (const [name, language] of Object.entries(cases)) {
      assert.equal(detectEditorLanguage(name), language, name)
    }
  })

  test('every custom language can be reached from a file', () => {
    for (const id of CUSTOM_MONACO_LANGUAGE_IDS.filter((language) => language !== 'ignore')) {
      assert.ok(extensionsForLanguage(id).length > 0, id)
    }
  })

  test('chat highlighting has a grammar for every language in the table', () => {
    const known = new Set(hljs.listLanguages())
    for (const name of Object.keys(EXTRA_HIGHLIGHT_LANGUAGES)) known.add(name)
    const files = ['a.toml', 'a.vue', 'a.zig', 'a.sol', 'a.tf', 'Dockerfile', 'a.ps1', 'a.dart', 'a.ex', 'a.tex', 'Makefile', 'a.scala']
    for (const file of files) {
      const language = detectHighlightLanguage(file)
      assert.equal(known.has(language) || Boolean(hljs.getLanguage(language)), true, `${file}: ${language}`)
    }
    assert.equal(detectHighlightLanguage('unknown.xyz'), 'text')
  })

  test('language services get the same answer, keeping jsonc apart', () => {
    assert.equal(normalizeLanguageId('', 'src/a.mts'), 'typescript')
    assert.equal(normalizeLanguageId('', 'src/a.cts'), 'typescript')
    assert.equal(normalizeLanguageId('', 'src/a.jsonc'), 'jsonc')
    assert.equal(normalizeLanguageId('', 'src/a.go'), 'go')
    assert.equal(normalizeLanguageId('C++', 'a.txt'), 'cpp')
  })

  test('MDX keeps the Markdown preview', () => {
    assert.equal(isMarkdownLanguage('mdx'), true)
    assert.equal(isMarkdownLanguage(' Markdown '), true)
    assert.equal(isMarkdownLanguage('html'), false)
  })
})

describe('project tree', () => {
  test('offers every file to the editor except known binaries', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-file-languages-'))
    const textFiles = [
      'a.lua', 'a.cc', 'a.hxx', 'a.mts', 'a.vue', 'a.zig', 'a.csproj', 'a.markdown', 'a.ipynb', 'a.ts.map', 'a.conf',
      '.env.local', 'Dockerfile.dev', 'LICENSE', 'unknown.xyz', '.gitignore',
    ]
    const binaryFiles = ['a.png', 'a.zip', 'a.tar.gz', 'a.exe', 'a.pdf', 'a.woff2', 'a.sqlite', 'b.PNG']
    try {
      for (const name of [...textFiles, ...binaryFiles]) fs.writeFileSync(path.join(root, name), 'x')
      const nodes = await listProjectTree(root)
      const byName = new Map(nodes.map((node) => [node.name, node]))
      for (const name of textFiles) assert.equal(byName.get(name)?.isText, true, name)
      for (const name of binaryFiles) assert.equal(byName.get(name)?.isText, false, name)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  test('only a whole suffix counts as binary', () => {
    assert.equal(isKnownBinaryFileName('a.pdf.txt'), false)
    assert.equal(isKnownBinaryFileName('png'), false)
    assert.equal(isKnownBinaryFileName('dir/a.jpeg'), true)
  })
})

describe('file type icons', () => {
  test('every icon the lookups return has a body', () => {
    const missing = listResolvableFileTypeIcons().filter((name) => !FILE_TYPE_ICON_BODIES[name])
    assert.deepEqual(missing, [])
  })

  test('bodies carry no fixed colors, so light mode can swap the palette', () => {
    for (const [name, body] of Object.entries(FILE_TYPE_ICON_BODIES)) {
      assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/, name)
    }
  })

  test('both palettes define every color the icons use', () => {
    const css = fs.readFileSync('src/renderer/styles/file-type-icons.css', 'utf8')
    const [dark, light] = css.split(":root[data-app-theme='light']")
    const used = new Set(Object.values(FILE_TYPE_ICON_BODIES).flatMap((body) => (
      [...body.matchAll(/var\((--file-icon-[a-z0-9]+)\)/g)].map((match) => match[1])
    )))
    assert.ok(used.size > 0)
    for (const variable of used) {
      assert.match(dark, new RegExp(`${variable}:`), variable)
      assert.match(light, new RegExp(`${variable}:`), variable)
    }
  })

  test('resolves by exact name, then prefix, then longest suffix', () => {
    const cases = {
      'package.json': 'package-json',
      'package-lock.json': 'npm-lock',
      'README.md': 'readme',
      'notes.md': 'markdown',
      '.env.production': 'env',
      'Dockerfile.dev': 'docker',
      'vite.config.ts': 'vite',
      'tsconfig.node.json': 'typescript-config',
      'types.d.ts': 'typescript-def',
      'a.test.ts': 'typescript-test',
      'a.ts': 'typescript',
      'App.tsx': 'typescript-react',
      'a.png': 'image',
      'a.tar.gz': 'zip',
      'a.unknown': 'file',
      LICENSE: 'license',
    }
    for (const [name, icon] of Object.entries(cases)) {
      assert.equal(resolveFileTypeIconName(name), icon, name)
    }
  })
})

describe('MDX formatting', () => {
  test('MDX formats as MDX, with JSX, under its own language id', async (t) => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-mdx-format-'))
    t.after(() => fs.rmSync(project, { recursive: true, force: true }))
    const language = detectEditorLanguage('page.mdx')
    assert.equal(language, 'mdx')
    const content = '## Hello\n\n<MyButton   title="hi" />\n'
    const result = await formatTextWithRouter({ project, filePath: 'page.mdx', content, language })
    assert.equal(result.available, true)
    assert.equal(result.formatted, '## Hello\n\n<MyButton title="hi" />\n')
    assert.equal(isFormatOnlyLanguage('page.mdx', language), true)
  })
})

test('extra highlight grammars load only when a code block asks for one', async () => {
  const languages = await import('../../src/renderer/syntax/highlight-languages.mjs')
  // This file also imports the full highlight.js, which shares lib/common's core instance, so the
  // checks read the loader and the Markdown plugin rather than which grammars hljs holds.
  const { ensureHighlightLanguage } = await import('../../src/renderer/syntax/highlighter.mjs')
  const { getHighlightRehypePlugin, requestFenceLanguages } = await import('../../src/renderer/components/markdown/markdown-highlight-plugin.mjs')
  let notified = 0
  const unsubscribe = languages.subscribeHighlightLanguages(() => { notified += 1 })

  // Common languages, aliases and plain text never fetch the extra grammars.
  assert.equal(ensureHighlightLanguage('python'), true)
  assert.equal(ensureHighlightLanguage('vue'), true)
  requestFenceLanguages('```js\nconst a = 1\n```\n\n```text\nplain\n```\n~~~sass\na: b\n~~~')
  assert.equal(languages.loadedExtraHighlightLanguages(), null)
  const commonPlugin = getHighlightRehypePlugin()
  assert.equal(Object.hasOwn(commonPlugin[1].languages, 'zig'), false)

  // A fence in an extra language loads them once; views are told and the plugin gains them.
  requestFenceLanguages('```zig\nconst x = 1;\n```')
  assert.equal(languages.loadedExtraHighlightLanguages(), null)
  await languages.loadExtraHighlightLanguages()
  assert.equal(notified, 1)
  assert.equal(ensureHighlightLanguage('zig'), true)
  assert.equal(ensureHighlightLanguage('terraform'), true)
  const fullPlugin = getHighlightRehypePlugin()
  assert.notEqual(fullPlugin, commonPlugin)
  assert.equal(Object.hasOwn(fullPlugin[1].languages, 'zig'), true)
  assert.equal(getHighlightRehypePlugin(), fullPlugin)
  assert.deepEqual([...languages.fenceLanguagesIn('```ts title="a"\n```\n   ~~~~ Solidity\n')], ['ts', 'solidity'])
  unsubscribe()
})
