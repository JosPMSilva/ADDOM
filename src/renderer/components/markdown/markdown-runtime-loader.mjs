// The Markdown runtime loads on first use in the app; server rendering loads it up front.
let clientMarkdownRuntimePromise = null

export function loadClientMarkdownRuntime() {
  if (!clientMarkdownRuntimePromise) {
    clientMarkdownRuntimePromise = import('./MarkdownRuntimeClient.jsx')
  }
  return clientMarkdownRuntimePromise
}

export let ServerMarkdownContent = null

if (import.meta.env.SSR) {
  const serverMarkdownRuntimeModule = await import('./MarkdownRuntimeServer.jsx')
  ServerMarkdownContent = serverMarkdownRuntimeModule.default || null
}
