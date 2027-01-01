# Renderer CSP Threat Model

## Scope
- Applies to the renderer window CSP set in `src/main/app-content-security-policy.mjs`.
- Covers production runtime only. Dev mode intentionally skips CSP header injection for Vite HMR.

## Renderer model
- Monaco is bundled as local ESM with dedicated local workers.
- The packaged renderer does not require `unsafe-eval` or remote script origins.

## Compensating Controls
- `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` in BrowserWindow.
- `default-src 'self'`.
- `script-src` restricted to `'self'` (no remote script origins, `unsafe-inline`, or `unsafe-eval`).
- `connect-src 'self'` only.
- `img-src 'self' data: blob: addom-attachment:` and `media-src 'self' addom-attachment:` only.
- `worker-src 'self' blob:` for Monaco workers.
- `style-src 'self' 'unsafe-inline'`: inline styles are allowed, inline scripts are not.
- `object-src 'none'`, `frame-ancestors 'none'`.
- `frame-src addom-mockup:`: the only frames are live mockups.
- `base-uri 'self'`, `form-action 'self'`.

## Live mockups
A mockup is HTML and script a model wrote, so it is treated as untrusted.
- Each one runs in a sandboxed frame (`sandbox="allow-scripts"`) with its own origin and process, apart from
  the app. It has no preload API and cannot read the app's page.
- Its own policy starts at `default-src 'none'`: only inline scripts and styles, and images and fonts from
  `data:` or from `blob:`, which the frame makes from its own text. Nothing else loads or connects.
- It cannot read files. Images and fonts it names as `project:<path>` are put into its text by the main process,
  only from a project the user added, by the file's real path too, and only for a fixed list of types.
  `attachment:<id>` works the same way, only for an image that belongs to the chat showing the mockup.
- WebRTC is outside a content policy, so its constructors are removed before the mockup runs.
- See `src/main/chat-mockup-protocol.mjs` and `src/main/chat/mockup-images.mjs`.

## Residual Risk
- A renderer script-execution flaw could invoke the exposed preload API, so the main process must continue to validate every privileged IPC request.
- Data exfiltration blast radius is constrained by `connect-src 'self'` and no remote script sources.

## Verification
- Invariant regression test: `tests/integration/security-csp-invariants.test.mjs`.
- Sandbox regression test: `tests/integration/security-sandbox-config.test.mjs`.
