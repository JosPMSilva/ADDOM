/**
 * The one table of file types. A row is
 * [Monaco language id, highlight.js language id, extensions, exact file names].
 * Lookups try the exact name, then a name prefix, then the longest suffix, so
 * `CMakeLists.txt`, `.env.local` and `page.html.liquid` beat their last extension.
 *
 * Monaco ids listed in CUSTOM_MONACO_LANGUAGE_IDS are registered by ADDOM; the rest
 * ship with Monaco, and a test keeps this table in step with Monaco's own list.
 */
const LANGUAGE_ROWS = Object.freeze([
  ['abap', null, ['.abap']],
  ['aes', null, ['.aes']],
  ['apex', 'java', ['.cls']],
  ['astro', 'xml', ['.astro']],
  ['azcli', 'bash', ['.azcli']],
  ['bat', 'dos', ['.bat', '.cmd']],
  ['bicep', null, ['.bicep']],
  ['c', 'c', ['.c']],
  ['cameligo', null, ['.mligo']],
  ['clojure', 'clojure', ['.clj', '.cljs', '.cljc', '.edn']],
  ['cmake', 'cmake', ['.cmake'], ['cmakelists.txt']],
  ['coffeescript', 'coffeescript', ['.coffee']],
  ['cpp', 'cpp', ['.cpp', '.cc', '.cxx', '.c++', '.h', '.hh', '.hpp', '.hxx', '.h++', '.inl', '.ipp', '.tpp']],
  ['csharp', 'csharp', ['.cs', '.csx', '.cake']],
  ['csp', null, ['.csp']],
  ['css', 'css', ['.css', '.pcss', '.postcss']],
  ['cypher', null, ['.cypher', '.cyp']],
  ['dart', 'dart', ['.dart']],
  ['diff', 'diff', ['.diff', '.patch', '.rej']],
  ['dockerfile', 'dockerfile', ['.dockerfile'], ['dockerfile', 'containerfile']],
  ['ecl', null, ['.ecl']],
  ['elixir', 'elixir', ['.ex', '.exs']],
  ['flow9', null, ['.flow']],
  ['freemarker2', null, ['.ftl', '.ftlh', '.ftlx']],
  ['fsharp', 'fsharp', ['.fs', '.fsi', '.fsx', '.fsscript']],
  ['fsharp', 'ocaml', ['.ml', '.mli']],
  ['gdscript', 'gdscript', ['.gd']],
  ['go', 'go', ['.go']],
  ['graphql', 'graphql', ['.graphql', '.gql', '.graphqls']],
  ['groovy', 'groovy', ['.groovy', '.gvy', '.gradle'], ['jenkinsfile']],
  ['handlebars', 'handlebars', ['.handlebars', '.hbs']],
  ['haskell', 'haskell', ['.hs', '.lhs']],
  ['hcl', 'hcl', ['.tf', '.tfvars', '.hcl']],
  ['html', 'xml', ['.html', '.htm', '.shtml', '.xhtml', '.mdoc', '.jsp', '.asp', '.aspx', '.jshtm', '.ejs', '.erb']],
  ['ignore', null, [], [
    '.gitignore', '.dockerignore', '.npmignore', '.eslintignore', '.prettierignore',
    '.stylelintignore', '.hgignore', '.vscodeignore', '.gcloudignore',
  ]],
  ['ini', 'ini', ['.ini', '.properties', '.gitconfig', '.conf', '.cfg', '.env', '.editorconfig'], [
    'config', '.gitattributes', '.gitconfig', '.gitmodules', '.editorconfig', '.env', '.npmrc', '.yarnrc',
    '.pypirc', '.flake8', '.pylintrc', '.coveragerc',
  ]],
  ['java', 'java', ['.java', '.jav']],
  ['javascript', 'javascript', ['.js', '.es6', '.jsx', '.mjs', '.cjs'], ['jakefile']],
  ['json', 'json', [
    '.json', '.jsonc', '.har', '.ipynb', '.map', '.webmanifest', '.code-workspace', '.code-snippets',
  ], ['.babelrc', '.eslintrc', '.prettierrc', '.swcrc', '.jshintrc', '.bowerrc', '.stylelintrc', '.nycrc']],
  ['json5', 'json', ['.json5']],
  ['jsonl', 'json', ['.jsonl', '.ndjson']],
  ['julia', 'julia', ['.jl']],
  ['kotlin', 'kotlin', ['.kt', '.kts']],
  ['latex', 'latex', ['.tex', '.ltx', '.sty', '.bib']],
  ['less', 'less', ['.less']],
  ['lexon', null, ['.lex']],
  ['liquid', 'django', ['.liquid', '.html.liquid']],
  ['lua', 'lua', ['.lua', '.luau']],
  ['m3', null, ['.m3', '.i3', '.mg', '.ig']],
  ['makefile', 'makefile', ['.mk', '.mak'], ['makefile', 'gnumakefile']],
  ['markdown', 'markdown', ['.md', '.markdown', '.mdown', '.mkdn', '.mkd', '.mdwn', '.mdtxt', '.mdtext']],
  ['mdx', 'markdown', ['.mdx']],
  ['mips', 'mipsasm', ['.s']],
  ['mips', 'x86asm', ['.asm', '.nasm']],
  ['msdax', null, ['.dax', '.msdax']],
  ['nix', 'nix', ['.nix']],
  ['objective-c', 'objectivec', ['.m', '.mm']],
  ['pascal', 'delphi', ['.pas', '.p', '.pp', '.dpr', '.lpr']],
  ['pascaligo', null, ['.ligo']],
  ['perl', 'perl', ['.pl', '.pm', '.t']],
  ['php', 'php', ['.php', '.php4', '.php5', '.phtml', '.ctp']],
  ['pla', null, ['.pla']],
  ['plaintext', null, ['.txt', '.text', '.log', '.csv', '.tsv', '.lock']],
  ['plaintext', 'erlang', ['.erl', '.hrl']],
  ['postiats', null, ['.dats', '.sats', '.hats']],
  ['powerquery', null, ['.pq', '.pqm']],
  ['powershell', 'powershell', ['.ps1', '.psm1', '.psd1']],
  ['proto', 'protobuf', ['.proto']],
  ['pug', null, ['.jade', '.pug']],
  ['python', 'python', ['.py', '.rpy', '.pyw', '.pyi', '.cpy', '.gyp', '.gypi']],
  ['qsharp', null, ['.qs']],
  ['r', 'r', ['.r', '.rhistory', '.rmd', '.rprofile', '.rt']],
  ['razor', 'xml', ['.cshtml']],
  ['redis', null, ['.redis']],
  ['restructuredtext', null, ['.rst']],
  ['ruby', 'ruby', ['.rb', '.rbx', '.rjs', '.gemspec', '.rake', '.ru'], [
    'rakefile', 'gemfile', 'guardfile', 'podfile', 'fastfile', 'brewfile', 'vagrantfile', 'capfile', 'appfile',
  ]],
  ['ruby', 'crystal', ['.cr']],
  ['rust', 'rust', ['.rs', '.rlib']],
  ['sass', 'scss', ['.sass']],
  ['sb', null, ['.sb']],
  ['scala', 'scala', ['.scala', '.sc', '.sbt']],
  ['scheme', 'scheme', ['.scm', '.ss', '.sch', '.rkt']],
  ['scheme', 'lisp', ['.lisp', '.lsp', '.el']],
  ['scss', 'scss', ['.scss']],
  ['shell', 'bash', ['.sh', '.bash', '.zsh', '.fish', '.ksh'], [
    '.bashrc', '.bash_profile', '.bash_aliases', '.bash_logout', '.zshrc', '.zshenv', '.zprofile', '.zlogin',
    '.zlogout', '.profile', '.kshrc', 'pkgbuild',
  ]],
  ['sol', 'solidity', ['.sol']],
  ['sparql', null, ['.rq', '.sparql']],
  ['sql', 'sql', ['.sql']],
  ['st', null, ['.st', '.iecst', '.iecplc', '.lc3lib', '.tcpou', '.tcdut', '.tcgvl', '.tcio']],
  ['svelte', 'xml', ['.svelte']],
  ['swift', 'swift', ['.swift']],
  ['systemverilog', 'verilog', ['.sv', '.svh']],
  ['tcl', 'tcl', ['.tcl']],
  ['toml', 'toml', ['.toml'], ['pipfile', 'cargo.lock', 'poetry.lock', 'uv.lock']],
  ['twig', 'twig', ['.twig', '.njk', '.jinja', '.jinja2', '.j2']],
  ['typescript', 'typescript', ['.ts', '.tsx', '.cts', '.mts']],
  ['typespec', null, ['.tsp']],
  ['vb', 'vbnet', ['.vb']],
  ['verilog', 'verilog', ['.v', '.vh']],
  ['vue', 'xml', ['.vue']],
  ['wgsl', null, ['.wgsl']],
  ['xml', 'xml', [
    '.xml', '.xsd', '.dtd', '.ascx', '.csproj', '.fsproj', '.vbproj', '.vcxproj', '.config', '.props',
    '.targets', '.nuspec', '.resx', '.wxi', '.wxl', '.wxs', '.xaml', '.svg', '.svgz', '.opf', '.xslt', '.xsl',
    '.plist', '.kml', '.gpx', '.storyboard', '.xib',
  ]],
  ['yaml', 'yaml', ['.yaml', '.yml']],
  ['zig', 'zig', ['.zig', '.zon']],
])

/** Languages Monaco lacks; `src/renderer/monaco-grammars/` registers them. */
export const CUSTOM_MONACO_LANGUAGE_IDS = Object.freeze([
  'astro', 'cmake', 'diff', 'gdscript', 'groovy', 'haskell', 'ignore', 'json5', 'jsonl', 'latex', 'makefile', 'nix',
  'sass', 'svelte', 'toml', 'vue', 'zig',
])

const NAME_PREFIXES = Object.freeze([
  ['dockerfile.', 'dockerfile', 'dockerfile'],
  ['containerfile.', 'dockerfile', 'dockerfile'],
  ['makefile.', 'makefile', 'makefile'],
  ['.env.', 'ini', 'ini'],
])

/**
 * File kinds that are never text. The tree offers everything else to the editor, whose
 * read step checks the content, so an unfamiliar text file is never locked out.
 */
const KNOWN_BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.jfif', '.gif', '.webp', '.bmp', '.ico', '.icns', '.tif', '.tiff', '.avif', '.heic',
  '.heif', '.psd', '.xcf', '.raw', '.dng', '.svgz',
  '.mp3', '.wav', '.ogg', '.oga', '.flac', '.aac', '.m4a', '.opus', '.wma', '.aiff',
  '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.avi', '.wmv', '.flv', '.mpg', '.mpeg', '.3gp',
  '.zip', '.tar', '.gz', '.tgz', '.bz2', '.xz', '.7z', '.rar', '.zst', '.jar', '.war', '.ear', '.apk', '.aab',
  '.ipa', '.deb', '.rpm', '.dmg', '.iso', '.msi', '.msix', '.appx', '.nupkg', '.cab', '.vsix', '.crx',
  '.exe', '.dll', '.so', '.dylib', '.lib', '.a', '.o', '.obj', '.ko', '.pdb', '.node', '.wasm', '.class',
  '.pyc', '.pyo', '.pyd', '.bin', '.sys', '.ocx', '.lockb',
  '.ttf', '.otf', '.ttc', '.woff', '.woff2', '.eot',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp', '.pages', '.numbers',
  '.sqlite', '.sqlite3', '.db', '.mdb', '.accdb', '.parquet', '.feather', '.arrow', '.npy', '.npz',
  '.pkl', '.pickle', '.h5', '.hdf5', '.onnx', '.pt', '.pth', '.safetensors', '.gguf', '.ckpt',
  '.blend', '.fbx', '.glb', '.dwg', '.rvt', '.skp', '.3dm',
])

const BY_NAME = new Map()
const BY_SUFFIX = new Map()
for (const [monaco, hljs, extensions, names = []] of LANGUAGE_ROWS) {
  for (const extension of extensions) BY_SUFFIX.set(extension, { monaco, hljs })
  for (const name of names) BY_NAME.set(name, { monaco, hljs })
}

export function fileBaseName(filePath = '') {
  return String(filePath || '').trim().replace(/\\/g, '/').split('/').pop() || ''
}

/** The dot-led suffixes of a file name, longest first: `a.d.ts` gives `.d.ts`, `.ts`. */
export function fileNameSuffixes(lowerName = '') {
  const suffixes = []
  for (let dot = lowerName.indexOf('.', 1); dot !== -1; dot = lowerName.indexOf('.', dot + 1)) {
    suffixes.push(lowerName.slice(dot))
  }
  return suffixes
}

function lookupFileLanguage(filePath) {
  const lower = fileBaseName(filePath).toLowerCase()
  const exact = BY_NAME.get(lower)
  if (exact) return exact
  for (const [prefix, monaco, hljs] of NAME_PREFIXES) {
    if (lower.startsWith(prefix)) return { monaco, hljs }
  }
  for (const suffix of fileNameSuffixes(lower)) {
    const match = BY_SUFFIX.get(suffix)
    if (match) return match
  }
  return null
}

/** The Monaco language for a file path. */
export function detectEditorLanguage(filePath = '') {
  return lookupFileLanguage(filePath)?.monaco || 'plaintext'
}

/** The highlight.js language for a file path, or 'text' when there is none. */
export function detectHighlightLanguage(filePath = '') {
  return lookupFileLanguage(filePath)?.hljs || 'text'
}

/** The extensions of one Monaco language, for registering ADDOM's own grammars. */
export function extensionsForLanguage(languageId) {
  return LANGUAGE_ROWS.filter(([monaco]) => monaco === languageId).flatMap(([, , extensions]) => extensions)
}

export function isKnownBinaryFileName(fileName = '') {
  const lower = fileBaseName(fileName).toLowerCase()
  return fileNameSuffixes(lower).some((suffix) => KNOWN_BINARY_EXTENSIONS.has(suffix))
}

// Image types Chromium can draw, by extension, for the editor's image preview.
const IMAGE_PREVIEW_TYPES = Object.freeze({
  '.apng': 'image/apng',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.jfif': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
})

/** The media type for previewing a file as an image, or '' when it is not one. */
export function editorImagePreviewType(fileName = '') {
  const lower = fileBaseName(fileName).toLowerCase()
  const dot = lower.lastIndexOf('.')
  return dot > 0 ? IMAGE_PREVIEW_TYPES[lower.slice(dot)] || '' : ''
}

/** PDF files open in the editor's PDF preview. */
export function isEditorPdfPreview(fileName = '') {
  return fileBaseName(fileName).toLowerCase().endsWith('.pdf')
}

/** Markdown and MDX both open in the Markdown preview. */
export function isMarkdownLanguage(language = '') {
  const normalized = String(language || '').trim().toLowerCase()
  return normalized === 'markdown' || normalized === 'mdx'
}
