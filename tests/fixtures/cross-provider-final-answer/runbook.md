# Cross-provider final-answer fixture runbook

This deterministic corpus tests Markdown rendering and provider stream reconstruction.

The three long answers are original fictional orchard-simulator reviews, authored
in [the generator](../../../../scripts/generate-synthetic-final-answer-fixtures.mjs).
They contain no database captures, real conversation identifiers or external
source excerpts. They are covered by the repository's MPL-2.0 license.

Their shape preserves the earlier rendering coverage:

| Fixture | Length class | Headings | Table rows × columns (including headers) | Lists | Diagrams |
| --- | --- | --- | --- | --- | --- |
| agent-lifecycle | 14–18.5k characters | 6 | 46×3, 10×2, 21×3 | none | 1 Mermaid |
| event-persistence | 14–18.5k characters | 5 | 32×6, 6×2 | ordered 7 and 5 | 1 Mermaid |
| pager-ux | 7–10k characters | 6 | 5×2, 16×3, 13×2 | unordered 5 and 4 | none |

Each long answer retains a completed final-document part and mixed-opaque
stream classification. IDs are stable synthetic fixture IDs. Metadata records
authorship and SHA-256 hashes of the content and canonical parts. The generator
does not read any external response, database or existing answer text.

Regenerate from the repository root:

    node scripts/generate-synthetic-final-answer-fixtures.mjs

Verify without modifying files:

    node scripts/generate-synthetic-final-answer-fixtures.mjs --check
    node --test tests/integration/release-fixture-provenance.test.mjs tests/integration/final-answer-fixture-rendering.test.mjs tests/integration/final-answer-provider-semantic-parity.test.mjs tests/integration/final-answer-stream-projector.test.mjs

Provider-stream fixtures remain synthetic protocol examples. They retain raw
arrival-order events and normalized canonical events. Reload events remain
inline; no separate reload event file is needed. Other Markdown fixtures retain
their individual provenance metadata. Do not replace these fixtures with private
conversation captures.
