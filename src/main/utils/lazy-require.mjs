// A package needed only on some paths, loaded the first time one runs instead of at startup, through
// its CommonJS entry, so the call stays synchronous. Every user of a package lazy-loaded here loads
// it this way, so it is one instance.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export function lazyRequire(specifier) {
  let loaded
  return () => (loaded ??= require(specifier))
}
