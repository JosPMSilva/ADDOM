# Model Catalog Maintenance

ADDOM uses models.dev as upstream evidence. Builds run offline.
The application and CI generate runtime catalog artifacts from the reviewed,
tracked snapshot in `catalog-source/models-dev.normalized.json`. Its lock file
binds that snapshot to an upstream repository, commit, tree, content digest,
and expected provider/model counts.

## Normal builds and CI

`npm run catalog:generate` regenerates runtime artifacts from the tracked
snapshot without network access.

`npm run catalog:check:generated` performs the same generation in a temporary
directory and compares it byte-for-byte with the committed runtime artifacts.
It deliberately ignores machine-local models.dev caches.

## Reviewing an upstream update

1. Run `npm run catalog:sync:windows` to update the local bare mirror, create a
   portable export, and write a candidate under
   `.cache/model-catalog-review`.
2. Review `.cache/model-catalog-review/refresh-report.md`. Check removals,
   excluded chat models, deprecations, pricing, limits and capabilities.
   Compare the candidate with the curated registry using
   `npm run catalog:drift -- --vendor-root .cache/model-catalog-review/models-dev.normalized.json --output .cache/model-catalog-review/drift.json`.
3. Run `npm run catalog:accept:refresh` only after the candidate is acceptable.
4. Inspect the Git diff and run `npm run catalog:check:generated`. It should
   pass immediately. The generator builds curated overrides and OpenRouter
   routes from the same snapshot it writes.

## How the upstream data is read

- The sync reads the upstream default branch from `git ls-remote --symref`
  and fetches only that branch into the bare mirror.
- `scripts/export-models-dev-portable.mjs` writes the mirror's HEAD tree with
  one `git ls-tree -r -z` and one `git cat-file --batch`, so file bytes are kept
  exactly. Name characters Windows forbids are written as `__<code>__` (for
  example `:` as `__58__`), and `.path-map.json` lists the renamed paths. The
  loader turns them back, so model ids keep upstream's `:`.
- Model files use models.dev schema 2. `scripts/lib/models-dev-portable.mjs`
  translates them to the v1 fields ADDOM reads, the same way upstream's
  `packages/core/src/translate.ts` and `generate.ts` do. That covers
  `base_model` inheritance from `models/<lab>/`, `base_model_omit`, and
  context-size price overrides as tiers. ADDOM skips `decision` and `v2_only`
  models. The report lists excluded `v2_only` chat IDs, including inherited
  and default chat types. If a curated provider becomes a `[v1_alias]`,
  the refresh fails.
- Context tiers start at the stated size for `gte` and one token above it
  for `gt`. Drift checks match context tiers by their token bounds and
  other tiers by ID. The v1 `context_over_200k` key duplicates a tier.
- When checking against [the v1 API](https://models.dev/api.json), compare
  model IDs and fields after excluding file provenance and the provider
  `api` URL. The portable loader uses the SDK package for transport. The
  [upstream translator](https://github.com/anomalyco/models.dev/blob/24f254f0bef0f9ebb2f92de71f1c1aa3ce7af63a/packages/core/src/translate.ts)
  loses the distinction between `gt` and `gte`, so check inclusive boundaries
  against TOML. Also check for upstream commits since the export.

## Provider checks on 2026-12-12

- [Google deprecated Argon](https://ai.google.dev/gemini-api/docs/models/gemini-4-argon).
  ADDOM uses [Carbon's default synchronous limit of 65,536 tokens](https://aistudio.google.com/docs/models/gemini-4-carbon)
  for streaming. The [32,768-token cap](https://aistudio.google.com/docs/thinking) applies to non-streaming calls.
- [Kimi's release](https://www.kimi.com/en/blog/kimi-k3-1-pro) covers Pro and
  Highspeed. The [weights](https://huggingface.co/moonshotai/Kimi-K3.1-Pro)
  are public.
- [xAI pricing](https://docs.x.ai/developers/pricing) starts the long-context
  rate at exactly 200,000 tokens.
- The [OpenRouter model list](https://openrouter.ai/docs/api/api-reference/models/get-models)
  and the refreshed snapshot both omit GPT-5 Codex, Gemini 2.5 Flash,
  Kimi K2 0905, Kimi K2 Thinking, Mistral Medium 3.1 and Devstral 2512.
  These routes were removed from the reviewed set.
- [OpenRouter endpoints](https://openrouter.ai/api/v1/models/deepseek/deepseek-v4.1-flash/endpoints)
  report different output limits for DeepSeek V4.1 Flash. The offline route
  uses the snapshot's 384,000. Live discovery uses the gateway's current
  top provider limit.
- [Perplexity retired Sonar Chat Completions](https://docs.perplexity.ai/docs/agent-api/migrate-from-sonar/overview).
  ADDOM uses those four IDs for Agent API presets, so they remain available
  when the provider is enabled.

Refresh and acceptance are intentionally separate. Fetching upstream data
never changes ADDOM's tracked last-known-good catalog by itself. Removals and
capability changes therefore remain visible review decisions instead of
silently changing the product.
