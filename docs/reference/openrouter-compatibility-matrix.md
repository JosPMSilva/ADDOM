# OpenRouter Compatibility

ADDOM keeps a reviewed list of which of its models can also be reached through OpenRouter. The list is
data, not a table in this page, so it cannot fall behind the app:
[`openrouter-compatibility-data.mjs`](../../src/common/api-clients/openrouter-compatibility-data.mjs).

## Status Meanings

- `direct`: the route is an exact OpenRouter catalog ID for the model.
- `remap`: the provider and OpenRouter IDs differ, and ADDOM uses an explicit reviewed mapping.
- `unsupported`: no exact safe route was found. ADDOM does not guess one.

## Routing Policy

- The provider's own connection is preferred when it has a credential.
- A route on OpenRouter does not mean it matches the provider's own service. Hosted tools, provider
  runtimes, reasoning events, attachments, background jobs and processing modes can differ.
- Every remap is reviewed data, never a rewritten string.
- Ollama and LM Studio are local, so they are not part of this list.

## Related References

- [OpenRouter Setup and Compatibility](../openrouter-byok-and-smoke.md)
- [Model Catalog Maintenance](../model-catalog-maintenance.md)
