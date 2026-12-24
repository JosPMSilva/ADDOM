// KaTeX and its fonts load only once a message holds math, so other chats never pay for them.
let mathPluginPromise = null
let mathPlugin = null

export function loadMathRehypePlugin() {
  if (!mathPluginPromise) {
    mathPluginPromise = import('./markdown-math-runtime.mjs')
      .then((mod) => { mathPlugin = mod.MATH_REHYPE_PLUGIN; return mathPlugin })
      // Without KaTeX the formula still shows as its source.
      .catch(() => null)
  }
  return mathPluginPromise
}

export function loadedMathRehypePlugin() {
  return mathPlugin
}
