/**
 * Monarch grammars for config and build files Monaco has no real grammar for.
 * Token names are the ones the ADDOM Monaco theme already colors.
 */

const STRING_ESCAPES = /\\(?:[btnfr"'\\/]|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})/

const tomlValues = [
  [/#.*$/, 'comment'],
  [/"""/, 'string', '@multiBasic'],
  [/'''/, 'string', '@multiLiteral'],
  [/"[^"\n]*"(?=\s*=)/, 'attribute.name'],
  [/"/, 'string', '@basic'],
  [/'[^']*'/, 'string'],
  [/\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?/, 'number'],
  [/\d{2}:\d{2}:\d{2}(?:\.\d+)?/, 'number'],
  [/[A-Za-z0-9_-]+(?=\s*(?:\.\s*[A-Za-z0-9_"'-]+\s*)*=)/, 'attribute.name'],
  [/\b(?:true|false)\b/, 'keyword'],
  [/[+-]?\b(?:inf|nan)\b/, 'number'],
  [/0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+/, 'number'],
  [/[+-]?\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/, 'number'],
  [/[=.,]/, 'delimiter'],
]

export const tomlLanguage = {
  defaultToken: '',
  tokenPostfix: '.toml',
  tokenizer: {
    root: [
      [/^\s*\[\[?[^\]\n]*\]\]?/, 'type'],
      [/\[/, 'delimiter', '@array'],
      [/\{/, 'delimiter', '@table'],
      { include: '@values' },
    ],
    values: tomlValues,
    array: [
      [/\[/, 'delimiter', '@push'],
      [/\{/, 'delimiter', '@table'],
      [/\]/, 'delimiter', '@pop'],
      { include: '@values' },
    ],
    table: [
      [/\{/, 'delimiter', '@push'],
      [/\[/, 'delimiter', '@array'],
      [/\}/, 'delimiter', '@pop'],
      { include: '@values' },
    ],
    basic: [
      [STRING_ESCAPES, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^"\\]+/, 'string'],
      [/./, 'string'],
    ],
    multiBasic: [
      [STRING_ESCAPES, 'string.escape'],
      [/"""/, 'string', '@pop'],
      [/[^"\\]+/, 'string'],
      [/./, 'string'],
    ],
    multiLiteral: [
      [/'''/, 'string', '@pop'],
      [/[^']+/, 'string'],
      [/./, 'string'],
    ],
  },
}

const MAKE_FUNCTIONS = /\b(?:abspath|addprefix|addsuffix|and|basename|call|dir|error|eval|file|filter|filter-out|findstring|firstword|flavor|foreach|if|info|join|lastword|notdir|or|origin|patsubst|realpath|shell|sort|strip|subst|suffix|value|warning|wildcard|word|wordlist|words)\b/

export const makefileLanguage = {
  defaultToken: '',
  tokenPostfix: '.makefile',
  tokenizer: {
    root: [
      [/^\t/, { token: '', next: '@recipe' }],
      [/^\s*#.*$/, 'comment'],
      [/^\s*(?:-?include|sinclude|ifeq|ifneq|ifdef|ifndef|else|endif|define|endef|export|unexport|override|undefine|vpath)\b/, 'keyword'],
      [/^\s*[A-Za-z_][\w.-]*(?=\s*(?:\?=|::?=|\+=|!=|=))/, 'attribute.name'],
      [/^[^\s#:=][^#:=]*(?=:(?!=))/, 'type'],
      [/#.*$/, 'comment'],
      { include: '@references' },
      [/[:=?+!|]/, 'delimiter'],
    ],
    references: [
      { include: '@substitutions' },
      [/"/, 'string', '@doubleQuoted'],
      [/'[^']*'/, 'string'],
    ],
    substitutions: [
      [/\$[({]/, 'variable.predefined', '@reference'],
      [/\$[@<^+?*%|]/, 'variable.predefined'],
      [/\$\$\w*/, 'variable.predefined'],
    ],
    reference: [
      [/\$[({]/, 'variable.predefined', '@push'],
      [/[)}]/, 'variable.predefined', '@pop'],
      [MAKE_FUNCTIONS, 'function'],
      [/[\w.-]+/, 'variable.predefined'],
    ],
    doubleQuoted: [
      { include: '@substitutions' },
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/$/, 'string', '@pop'],
      [/[^"\\$]+/, 'string'],
      [/./, 'string'],
    ],
    recipe: [
      [/^(?!\t)/, { token: '@rematch', next: '@pop' }],
      [/#.*$/, 'comment'],
      { include: '@references' },
    ],
  },
}

export const cmakeLanguage = {
  defaultToken: '',
  tokenPostfix: '.cmake',
  tokenizer: {
    root: [
      [/#\[\[/, 'comment', '@blockComment'],
      [/#.*$/, 'comment'],
      [/^\s*(?:if|elseif|else|endif|foreach|endforeach|while|endwhile|function|endfunction|macro|endmacro|return|break|continue)\b/, 'keyword'],
      [/^\s*[A-Za-z_]\w*(?=\s*\()/, 'function'],
      [/\$(?:ENV)?\{/, 'variable', '@reference'],
      [/"/, 'string', '@string'],
      [/\b[A-Z][A-Z0-9_]+\b/, 'constant'],
      [/\b\d+(?:\.\d+)*\b/, 'number'],
      [/[()]/, 'delimiter'],
    ],
    blockComment: [
      [/\]\]/, 'comment', '@pop'],
      [/./, 'comment'],
    ],
    reference: [
      [/\$\{/, 'variable', '@push'],
      [/\}/, 'variable', '@pop'],
      [/[^${}]+/, 'variable'],
    ],
    string: [
      [/\$(?:ENV)?\{/, 'variable', '@reference'],
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^"\\$]+/, 'string'],
      [/./, 'string'],
    ],
  },
}

export const nixLanguage = {
  defaultToken: '',
  tokenPostfix: '.nix',
  keywords: ['assert', 'else', 'if', 'import', 'in', 'inherit', 'let', 'or', 'rec', 'then', 'with'],
  constants: ['true', 'false', 'null'],
  tokenizer: {
    root: [
      [/#.*$/, 'comment'],
      [/\/\*/, 'comment', '@blockComment'],
      [/''/, 'string', '@indentedString'],
      [/"/, 'string', '@string'],
      [/[A-Za-z_][\w'-]*(?=\s*(?:\.\s*[A-Za-z_][\w'-]*\s*)*=(?!=))/, 'attribute.name'],
      [/[A-Za-z_][\w'-]*/, { cases: { '@keywords': 'keyword', '@constants': 'constant', '@default': 'variable' } }],
      [/\.{0,2}\/[\w./+-]+|<[\w./+-]+>/, 'string'],
      [/\d+(?:\.\d+)?/, 'number'],
      [/[{}()[\];:,@=.?]/, 'delimiter'],
    ],
    blockComment: [
      [/\*\//, 'comment', '@pop'],
      [/./, 'comment'],
    ],
    string: [
      [/\$\{/, 'variable', '@interpolation'],
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^"\\$]+/, 'string'],
      [/./, 'string'],
    ],
    indentedString: [
      [/\$\{/, 'variable', '@interpolation'],
      [/'''|''\$|''\\./, 'string.escape'],
      [/''/, 'string', '@pop'],
      [/[^'$]+/, 'string'],
      [/./, 'string'],
    ],
    interpolation: [
      [/\{/, 'variable', '@push'],
      [/\}/, 'variable', '@pop'],
      { include: '@root' },
    ],
  },
}

export const diffLanguage = {
  defaultToken: '',
  tokenPostfix: '.diff',
  tokenizer: {
    root: [
      [/^(?:diff |index |new file|deleted file|old mode|new mode|similarity |dissimilarity |rename |copy |Binary files |Only in |---|\+\+\+|\*\*\*).*$/, 'markup.heading'],
      [/^@@.*$/, 'markup.range'],
      [/^\d+(?:,\d+)?[acd]\d+(?:,\d+)?$/, 'markup.range'],
      [/^[+>].*$/, 'markup.inserted'],
      [/^[-<].*$/, 'markup.deleted'],
      [/^\\ .*$/, 'comment'],
    ],
  },
}

export const ignoreLanguage = {
  defaultToken: '',
  tokenPostfix: '.ignore',
  tokenizer: {
    root: [
      [/^\s*#.*$/, 'comment'],
      [/^!/, 'keyword'],
    ],
  },
}

const jsonTokenizer = {
  root: [
    [/\/\/.*$/, 'comment'],
    [/\/\*/, 'comment', '@blockComment'],
    [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'string.key.json'],
    [/'(?:[^'\\]|\\.)*'(?=\s*:)/, 'string.key.json'],
    [/[A-Za-z_$][\w$]*(?=\s*:)/, 'string.key.json'],
    [/"(?:[^"\\]|\\.)*"/, 'string.value.json'],
    [/'(?:[^'\\]|\\.)*'/, 'string.value.json'],
    [/\b(?:true|false|null)\b/, 'keyword.json'],
    [/[+-]?(?:Infinity|NaN)\b/, 'number'],
    [/[+-]?0[xX][0-9a-fA-F]+/, 'number'],
    [/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/, 'number'],
    [/[{}[\],:]/, 'delimiter'],
  ],
  blockComment: [
    [/\*\//, 'comment', '@pop'],
    [/./, 'comment'],
  ],
}

/** JSON5 and JSON Lines stay out of Monaco's JSON worker, which reports both as invalid JSON. */
export const json5Language = { defaultToken: '', tokenPostfix: '.json', tokenizer: jsonTokenizer }
export const jsonlLanguage = { defaultToken: '', tokenPostfix: '.json', tokenizer: jsonTokenizer }
