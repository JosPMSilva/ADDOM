import React from 'react'

// ADDOM's Electron CSP restricts img-src to 'self', data:, blob:, and addom-attachment:.
// Staged artifacts render via GeneratedArtifactImage; external http(s) markdown images are
// blocked by CSP, so render their alt text directly without issuing a failing network request.
export default function AnswerImage({ alt }) {
  return alt ? <span className="text-text-secondary">{alt}</span> : null
}
