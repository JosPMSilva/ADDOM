import { MOCKUP_SCHEME, shortenMockupData } from '../common/chat/mockup-spec.mjs'

// The frame a chat mockup runs in. Every mockup gets a host of its own, so it runs in its own process:
// one stuck in a loop cannot hold the app. Nothing loads or connects, whatever the page tries.
const POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data: blob:',
  "form-action 'none'",
  "base-uri 'none'",
  'sandbox allow-scripts',
  "require-trusted-types-for 'script'",
  'trusted-types default',
].join('; ')

// WebRTC is outside the content policy, so its constructors go before the mockup arrives. A nested
// srcdoc frame would have fresh ones, so no markup or script can give a frame a srcdoc.
const SHELL = `<!doctype html><meta charset="utf-8"><script>
for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'XSLTProcessor']) Object.defineProperty(self, name, { value: undefined })
trustedTypes.createPolicy('default', {
  createHTML: (text, _type, sink) => /srcdoc/i.test(sink) ? '' : text.replace(/srcdoc/gi, 'srcdo_'),
  createScript: (text) => text,
  createScriptURL: (text) => text,
})
const shorten = ${shortenMockupData}
const place = (type, base64) => URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type }))
addEventListener('message', (event) => {
  if (event.source !== parent || typeof event.data !== 'string') return
  document.open(); document.write(shorten(event.data, place)); document.close()
}, { once: true })
parent.postMessage({ mockup: 'ready' }, '*')
</script>`

export function createMockupFrameResponse() {
  return new Response(SHELL, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': POLICY,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      // Looking up a name the mockup mentions would already tell that name's server something.
      'X-DNS-Prefetch-Control': 'off',
    },
  })
}

export function registerMockupProtocol(protocol) {
  protocol?.handle?.(MOCKUP_SCHEME, createMockupFrameResponse)
}
