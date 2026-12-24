// Serializable in both Page.evaluate(input) and ElementHandle.evaluate(node, input).
export async function evaluateBrowserScript(nodeOrInput, input) {
  const node = input ? nodeOrInput : null
  const { source, ordinaryScript, targetOrigin } = input || nodeOrInput
  if (node) {
    // Same origin rule as withApprovedBrowserDocument: blank and error pages count as about:blank.
    const origin = location.href === 'about:blank' || location.protocol === 'chrome-error:' ? 'about:blank' : location.origin
    if (node.ownerDocument !== document || origin !== targetOrigin) {
      throw new Error('Browser document or origin changed after approval. Request a new approval.')
    }
  }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  if (ordinaryScript) return globalThis.eval(source)
  let run
  try { run = new AsyncFunction(`return (\n${source}\n)`) } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    run = new AsyncFunction(source)
  }
  return run()
}
