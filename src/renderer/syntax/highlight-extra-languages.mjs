/**
 * Languages chat and diff highlighting add on top of the highlight.js common set. They load on
 * first use (highlight-languages.mjs), apart from the boot chunk; both the hljs instance and the
 * Markdown renderer's lowlight instance register this list once it has loaded.
 */
import apache from 'highlight.js/lib/languages/apache'
import armasm from 'highlight.js/lib/languages/armasm'
import clojure from 'highlight.js/lib/languages/clojure'
import cmake from 'highlight.js/lib/languages/cmake'
import coffeescript from 'highlight.js/lib/languages/coffeescript'
import crystal from 'highlight.js/lib/languages/crystal'
import dart from 'highlight.js/lib/languages/dart'
import delphi from 'highlight.js/lib/languages/delphi'
import django from 'highlight.js/lib/languages/django'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import dos from 'highlight.js/lib/languages/dos'
import elixir from 'highlight.js/lib/languages/elixir'
import elm from 'highlight.js/lib/languages/elm'
import erlang from 'highlight.js/lib/languages/erlang'
import fortran from 'highlight.js/lib/languages/fortran'
import fsharp from 'highlight.js/lib/languages/fsharp'
import gradle from 'highlight.js/lib/languages/gradle'
import groovy from 'highlight.js/lib/languages/groovy'
import handlebars from 'highlight.js/lib/languages/handlebars'
import haskell from 'highlight.js/lib/languages/haskell'
import http from 'highlight.js/lib/languages/http'
import julia from 'highlight.js/lib/languages/julia'
import latex from 'highlight.js/lib/languages/latex'
import lisp from 'highlight.js/lib/languages/lisp'
import matlab from 'highlight.js/lib/languages/matlab'
import mipsasm from 'highlight.js/lib/languages/mipsasm'
import nginx from 'highlight.js/lib/languages/nginx'
import nim from 'highlight.js/lib/languages/nim'
import nix from 'highlight.js/lib/languages/nix'
import ocaml from 'highlight.js/lib/languages/ocaml'
import pgsql from 'highlight.js/lib/languages/pgsql'
import powershell from 'highlight.js/lib/languages/powershell'
import properties from 'highlight.js/lib/languages/properties'
import protobuf from 'highlight.js/lib/languages/protobuf'
import scala from 'highlight.js/lib/languages/scala'
import scheme from 'highlight.js/lib/languages/scheme'
import stylus from 'highlight.js/lib/languages/stylus'
import tcl from 'highlight.js/lib/languages/tcl'
import twig from 'highlight.js/lib/languages/twig'
import verilog from 'highlight.js/lib/languages/verilog'
import vhdl from 'highlight.js/lib/languages/vhdl'
import vim from 'highlight.js/lib/languages/vim'
import x86asm from 'highlight.js/lib/languages/x86asm'
import { GDSCRIPT_CONSTANTS, GDSCRIPT_KEYWORDS, GDSCRIPT_TYPES } from '../../common/editor/gdscript-language.mjs'

function gdscript(hljs) {
  const string = (begin, end, illegal) => ({ scope: 'string', begin, end, ...(illegal ? { illegal } : {}), contains: [hljs.BACKSLASH_ESCAPE] })
  return {
    name: 'GDScript',
    aliases: ['gd', 'godot'],
    keywords: { keyword: [...GDSCRIPT_KEYWORDS], literal: [...GDSCRIPT_CONSTANTS], type: [...GDSCRIPT_TYPES] },
    contains: [
      hljs.HASH_COMMENT_MODE,
      string(/[r&^$]?"""/, /"""/),
      string(/[r&^$]?'''/, /'''/),
      string(/[r&^$]?"/, /"/),
      string(/[r&^$]?'/, /'/),
      { scope: 'string', match: /\$%?[A-Za-z_]\w*(?:\/%?[A-Za-z_]\w*)*/ },
      { scope: 'meta', match: /@[A-Za-z_]\w*/ },
      { match: [/\b(?:func|signal)/, /\s+/, /[A-Za-z_]\w*/], scope: { 1: 'keyword', 3: 'title.function' } },
      { match: [/\b(?:class|class_name|extends|enum)/, /\s+/, /[A-Za-z_]\w*/], scope: { 1: 'keyword', 3: 'title.class' } },
      { match: /\.[A-Za-z_]\w*/, relevance: 0 },
      hljs.C_NUMBER_MODE,
    ],
  }
}

function hcl(hljs) {
  return {
    name: 'HCL',
    aliases: ['terraform', 'tf', 'tfvars'],
    keywords: {
      keyword: 'resource data module variable output locals provider terraform for in if else endif endfor dynamic',
      literal: 'true false null',
    },
    contains: [
      hljs.HASH_COMMENT_MODE,
      hljs.C_LINE_COMMENT_MODE,
      hljs.C_BLOCK_COMMENT_MODE,
      hljs.QUOTE_STRING_MODE,
      hljs.C_NUMBER_MODE,
      { scope: 'attr', match: /[A-Za-z_][\w-]*(?=\s*=[^=])/ },
    ],
  }
}

function solidity(hljs) {
  return {
    name: 'Solidity',
    aliases: ['sol'],
    keywords: {
      keyword: 'abstract anonymous as assembly break calldata catch constant constructor continue contract delete do else emit enum error event external fallback for function if immutable import indexed interface internal is library mapping memory modifier new override payable pragma private public pure receive return returns revert storage struct throw try type using view virtual while',
      type: 'address bool bytes string int uint int8 int16 int32 int64 int128 int256 uint8 uint16 uint32 uint64 uint128 uint256 bytes4 bytes8 bytes16 bytes32',
      literal: 'true false wei gwei ether seconds minutes hours days weeks',
      built_in: 'msg block tx abi require assert this super',
    },
    contains: [
      hljs.C_LINE_COMMENT_MODE,
      hljs.C_BLOCK_COMMENT_MODE,
      hljs.QUOTE_STRING_MODE,
      hljs.APOS_STRING_MODE,
      hljs.C_NUMBER_MODE,
    ],
  }
}

function zig(hljs) {
  return {
    name: 'Zig',
    keywords: {
      keyword: 'addrspace align allowzero and anyframe anytype asm async await break callconv catch comptime const continue defer else enum errdefer error export extern fn for if inline linksection noalias noinline nosuspend opaque or orelse packed pub resume return struct suspend switch test threadlocal try union unreachable usingnamespace var volatile while',
      type: 'anyerror anyopaque bool comptime_float comptime_int f16 f32 f64 f80 f128 isize noreturn type usize void i8 i16 i32 i64 i128 u8 u16 u32 u64 u128',
      literal: 'true false null undefined',
    },
    contains: [
      hljs.C_LINE_COMMENT_MODE,
      hljs.QUOTE_STRING_MODE,
      hljs.APOS_STRING_MODE,
      hljs.C_NUMBER_MODE,
      { scope: 'built_in', match: /@[A-Za-z_]\w*/ },
      { scope: 'string', match: /\\\\.*$/ },
    ],
  }
}

export const EXTRA_HIGHLIGHT_LANGUAGES = Object.freeze({
  apache, armasm, clojure, cmake, coffeescript, crystal, dart, delphi, django, dockerfile, dos, elixir, elm,
  erlang, fortran, fsharp, gdscript, gradle, groovy, handlebars, haskell, hcl, http, julia, latex, lisp, matlab, mipsasm,
  nginx, nim, nix, ocaml, pgsql, powershell, properties, protobuf, scala, scheme, solidity, stylus, tcl, twig,
  verilog, vhdl, vim, x86asm, zig,
})
