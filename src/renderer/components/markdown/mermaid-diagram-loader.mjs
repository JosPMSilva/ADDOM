// Mermaid loads only once a message holds a diagram, so other chats never pay for it.
let rendererPromise = null

export function loadMermaidRenderer() {
  if (!rendererPromise) {
    rendererPromise = import('./mermaid-diagram-runtime.mjs')
      .then((mod) => mod.renderMermaidDiagram)
      // Without Mermaid the diagram still shows as its source.
      .catch(() => null)
  }
  return rendererPromise
}
