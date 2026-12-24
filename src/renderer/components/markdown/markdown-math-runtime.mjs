import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import '../../styles/markdown-math.css'

// Model text is untrusted: no \href, \url or HTML commands (trust stays off), bounded sizes and
// macro expansion, and a formula KaTeX cannot read shows its source in the text colour instead of
// failing the message (a reply still streaming has unfinished formulas).
export const KATEX_OPTIONS = Object.freeze({
  throwOnError: false,
  errorColor: 'inherit',
  strict: 'ignore',
  trust: false,
  maxSize: 20,
  maxExpand: 500,
  output: 'htmlAndMathml',
})

export const MATH_REHYPE_PLUGIN = Object.freeze([rehypeKatex, KATEX_OPTIONS])
