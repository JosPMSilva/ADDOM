/** Monarch grammars for programming languages Monaco does not ship. */
import { GDSCRIPT_CONSTANTS, GDSCRIPT_KEYWORDS, GDSCRIPT_TYPES } from '../../common/editor/gdscript-language.mjs'

export const gdscriptLanguage = {
  defaultToken: '',
  tokenPostfix: '.gd',
  keywords: GDSCRIPT_KEYWORDS,
  types: GDSCRIPT_TYPES,
  constants: GDSCRIPT_CONSTANTS,
  tokenizer: {
    root: [
      [/#.*$/, 'comment'],
      [/@[A-Za-z_]\w*/, 'annotation'],
      [/\b(func|signal)(\s+)([A-Za-z_]\w*)/, ['keyword', '', 'function']],
      [/\b(class|class_name|extends|enum)(\s+)([A-Za-z_]\w*)/, ['keyword', '', 'type']],
      // A member may share a keyword's or type's name.
      [/(\.)([A-Za-z_]\w*)/, ['delimiter', 'variable']],
      [/r"""/, 'string', '@rawTripleDouble'],
      [/r'''/, 'string', '@rawTripleSingle'],
      [/r"(?:[^"\\]|\\.)*"|r'(?:[^'\\]|\\.)*'/, 'string'],
      [/[&^$]?"""/, 'string', '@tripleDouble'],
      [/[&^$]?'''/, 'string', '@tripleSingle'],
      [/[&^$]?"/, 'string', '@string."'],
      [/[&^$]?'/, 'string', "@string.'"],
      [/\$%?[A-Za-z_]\w*(?:\/%?[A-Za-z_]\w*)*/, 'string'],
      [/[A-Za-z_]\w*/, {
        cases: { '@keywords': 'keyword', '@types': 'type', '@constants': 'constant', '@default': 'variable' },
      }],
      [/0x[0-9a-fA-F_]+|0b[01_]+/, 'number'],
      [/\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?/, 'number'],
      [/[{}()[\];,.:]/, 'delimiter'],
    ],
    string: [
      [/\\$/, 'string.escape'],
      [/\\./, 'string.escape'],
      [/["']/, { cases: { '$#==$S2': { token: 'string', next: '@pop' }, '@default': 'string' } }],
      [/[^"'\\]+$/, 'string', '@pop'],
      [/[^"'\\]+/, 'string'],
    ],
    tripleDouble: [[/"""/, 'string', '@pop'], [/\\./, 'string.escape'], [/[^"\\]+|./, 'string']],
    tripleSingle: [[/'''/, 'string', '@pop'], [/\\./, 'string.escape'], [/[^'\\]+|./, 'string']],
    rawTripleDouble: [[/"""/, 'string', '@pop'], [/\\.|[^"\\]+|./, 'string']],
    rawTripleSingle: [[/'''/, 'string', '@pop'], [/\\.|[^'\\]+|./, 'string']],
  },
}

export const zigLanguage = {
  defaultToken: '',
  tokenPostfix: '.zig',
  keywords: [
    'addrspace', 'align', 'allowzero', 'and', 'anyframe', 'anytype', 'asm', 'async', 'await', 'break', 'callconv',
    'catch', 'comptime', 'const', 'continue', 'defer', 'else', 'enum', 'errdefer', 'error', 'export', 'extern',
    'fn', 'for', 'if', 'inline', 'linksection', 'noalias', 'noinline', 'nosuspend', 'opaque', 'or', 'orelse',
    'packed', 'pub', 'resume', 'return', 'struct', 'suspend', 'switch', 'test', 'threadlocal', 'try', 'union',
    'unreachable', 'usingnamespace', 'var', 'volatile', 'while',
  ],
  types: [
    'anyerror', 'anyopaque', 'bool', 'c_char', 'c_int', 'c_long', 'c_longlong', 'c_longdouble', 'c_short', 'c_uint',
    'c_ulong', 'c_ulonglong', 'c_ushort', 'comptime_float', 'comptime_int', 'f16', 'f32', 'f64', 'f80', 'f128',
    'isize', 'noreturn', 'type', 'usize', 'void',
  ],
  constants: ['true', 'false', 'null', 'undefined'],
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\\\\.*$/, 'string'],
      [/"/, 'string', '@string'],
      [/'(?:[^'\\]|\\.)*'/, 'string'],
      [/@[A-Za-z_]\w*/, 'function'],
      [/\b(fn)(\s+)([A-Za-z_]\w*)/, ['keyword', '', 'function']],
      [/\b[iu]\d+\b/, 'type'],
      [/[A-Za-z_]\w*/, {
        cases: { '@keywords': 'keyword', '@types': 'type', '@constants': 'constant', '@default': 'variable' },
      }],
      [/0x[0-9a-fA-F_.]+(?:[pP][+-]?\d+)?|0o[0-7_]+|0b[01_]+/, 'number'],
      [/\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/, 'number'],
      [/[{}()[\];,.:]/, 'delimiter'],
    ],
    string: [
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^"\\]+/, 'string'],
      [/./, 'string'],
    ],
  },
}

export const groovyLanguage = {
  defaultToken: '',
  tokenPostfix: '.groovy',
  keywords: [
    'abstract', 'as', 'assert', 'break', 'case', 'catch', 'class', 'const', 'continue', 'def', 'default', 'do',
    'else', 'enum', 'extends', 'final', 'finally', 'for', 'goto', 'if', 'implements', 'import', 'in', 'instanceof',
    'interface', 'native', 'new', 'package', 'private', 'protected', 'public', 'record', 'return', 'static',
    'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'trait', 'transient', 'try', 'var', 'void',
    'volatile', 'while',
  ],
  constants: ['true', 'false', 'null'],
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@blockComment'],
      [/@[A-Za-z_]\w*/, 'annotation'],
      [/"""/, 'string', '@tripleDouble'],
      [/'''/, 'string', '@tripleSingle'],
      [/"/, 'string', '@double'],
      [/'/, 'string', '@single'],
      [/([=(,]\s*)(\/(?![/*])(?:[^/\\]|\\.)+\/)/, ['delimiter', 'regexp']],
      [/\b[A-Z]\w*/, 'type'],
      [/[A-Za-z_$][\w$]*/, { cases: { '@keywords': 'keyword', '@constants': 'constant', '@default': 'variable' } }],
      [/0[xX][0-9a-fA-F_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?[gGlLfFdD]?/, 'number'],
      [/[{}()[\];,.:]/, 'delimiter'],
    ],
    blockComment: [
      [/\*\//, 'comment', '@pop'],
      [/./, 'comment'],
    ],
    double: [
      [/\$\{[^}]*\}|\$[A-Za-z_][\w.]*/, 'variable'],
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/./, 'string'],
    ],
    single: [
      [/\\./, 'string.escape'],
      [/'/, 'string', '@pop'],
      [/./, 'string'],
    ],
    tripleDouble: [
      [/\$\{[^}]*\}|\$[A-Za-z_][\w.]*/, 'variable'],
      [/\\./, 'string.escape'],
      [/"""/, 'string', '@pop'],
      [/./, 'string'],
    ],
    tripleSingle: [
      [/\\./, 'string.escape'],
      [/'''/, 'string', '@pop'],
      [/./, 'string'],
    ],
  },
}

export const haskellLanguage = {
  defaultToken: '',
  tokenPostfix: '.haskell',
  keywords: [
    'as', 'case', 'class', 'data', 'default', 'deriving', 'do', 'else', 'family', 'forall', 'foreign', 'hiding',
    'if', 'import', 'in', 'infix', 'infixl', 'infixr', 'instance', 'let', 'mdo', 'module', 'newtype', 'of',
    'proc', 'qualified', 'rec', 'then', 'type', 'where',
  ],
  tokenizer: {
    root: [
      [/\{-#/, 'annotation', '@pragma'],
      [/\{-/, 'comment', '@blockComment'],
      [/--(?![!#$%&*+./<=>?@\\^|~-]).*$/, 'comment'],
      [/"/, 'string', '@string'],
      [/'(?:[^'\\]|\\[^']*)'/, 'string'],
      [/\b[A-Z][\w']*/, 'type'],
      [/^[a-z_][\w']*(?=.*(?:::|=))/, { cases: { '@keywords': 'keyword', '@default': 'function' } }],
      [/[a-z_][\w']*/, { cases: { '@keywords': 'keyword', '@default': 'variable' } }],
      [/0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+/, 'number'],
      [/\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/, 'number'],
      [/[()[\]{},;`]/, 'delimiter'],
    ],
    pragma: [
      [/#-\}/, 'annotation', '@pop'],
      [/./, 'annotation'],
    ],
    blockComment: [
      [/\{-/, 'comment', '@push'],
      [/-\}/, 'comment', '@pop'],
      [/./, 'comment'],
    ],
    string: [
      [/\\./, 'string.escape'],
      [/"/, 'string', '@pop'],
      [/[^"\\]+/, 'string'],
      [/./, 'string'],
    ],
  },
}

export const latexLanguage = {
  defaultToken: '',
  tokenPostfix: '.latex',
  tokenizer: {
    root: [
      [/%.*$/, 'comment'],
      [/(\\(?:begin|end))(\{)([^}]*)(\})/, ['keyword', 'delimiter', 'type', 'delimiter']],
      [/\\(?:part|chapter|(?:sub){0,2}section|paragraph|subparagraph)\*?(?=[[{])/, 'markup.heading'],
      [/\\\[/, 'string', '@displayMath'],
      [/\\\(/, 'string', '@inlineParenMath'],
      [/\$\$/, 'string', '@doubleDollarMath'],
      [/\$/, 'string', '@dollarMath'],
      [/\\[A-Za-z@]+\*?/, 'keyword'],
      [/\\./, 'string.escape'],
      [/@[A-Za-z]+(?=\s*\{)/, 'keyword'],
      [/[{}[\]&]/, 'delimiter'],
    ],
    displayMath: [
      [/\\\]/, 'string', '@pop'],
      [/./, 'string'],
    ],
    inlineParenMath: [
      [/\\\)/, 'string', '@pop'],
      [/./, 'string'],
    ],
    doubleDollarMath: [
      [/\$\$/, 'string', '@pop'],
      [/./, 'string'],
    ],
    dollarMath: [
      [/\\\$/, 'string'],
      [/\$/, 'string', '@pop'],
      [/./, 'string'],
    ],
  },
}

export const sassLanguage = {
  defaultToken: '',
  tokenPostfix: '.sass',
  tokenizer: {
    root: [
      [/\/\/.*$/, 'comment'],
      [/\/\*/, 'comment', '@blockComment'],
      [/@[A-Za-z-]+/, 'keyword'],
      [/^\s*[=+][A-Za-z_-][\w-]*/, 'keyword'],
      [/\$[A-Za-z_-][\w-]*/, 'variable'],
      [/^\s*[A-Za-z-]+(?=:\s)/, 'attribute.name'],
      [/^\s*(?:[.#&%][\w-]*|[A-Za-z][\w-]*)(?=[\s.#:,[]|$)/, 'tag'],
      [/[.#][A-Za-z_-][\w-]*/, 'tag'],
      [/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/, 'string'],
      [/#[0-9a-fA-F]{3,8}\b/, 'number'],
      [/-?\d*\.?\d+(?:px|em|rem|vh|vw|vmin|vmax|ch|ex|fr|deg|rad|turn|ms|s|%)?/, 'number'],
      [/!(?:default|global|important|optional)\b/, 'keyword'],
      [/[A-Za-z-]+(?=\()/, 'function'],
      [/[{}()[\],;:]/, 'delimiter'],
    ],
    blockComment: [
      [/\*\//, 'comment', '@pop'],
      [/./, 'comment'],
    ],
  },
}
