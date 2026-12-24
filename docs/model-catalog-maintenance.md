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

Refresh and acceptance are intentionally separate. Fetching upstream data
never changes ADDOM's tracked last-known-good catalog by itself. Removals and
capability changes therefore remain visible review decisions instead of
silently changing the product.
