import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import {
  costV2ToV1,
  fromPortablePathSegment,
  labModelToV1,
  loadPortableModelsDevProvider,
  omitModelFields,
  parsePortableToml,
  providerModelToV1,
  resolveBaseModel,
  toPortablePathSegment,
} from '../../scripts/lib/models-dev-portable.mjs'
import { buildCatalogSnapshot } from '../../scripts/generate-model-catalog.mjs'
import { buildPricingFromRawCost } from '../../scripts/lib/model-catalog-pricing.mjs'

// Real models.dev schema-2 files (MIT, see the fixture's LICENSE).
const FIXTURE_ROOT = path.resolve('tests/fixtures/models-dev-portable-sample')

test('portable TOML parser reads schema-2 syntax: comments, nested inline tables, array tables', () => {
  const parsed = parsePortableToml(`
# Source: https://example.com/pricing
schema = 2
base_model = "openai/gpt-5" # trailing comment

[capabilities]
tools = { supported = true, choice = ["auto", "none"] }
cache = { implicit = { ttl = ["24h"], min_tokens = 1_024 } }

[cost.text.input]
price = 2.5

[[cost.text.input.overrides]]
when = { context = { gt = 272_000 } }
price = 5

[[cost.text.input.overrides]]
when = { service_tier = { equals = "priority" } }
price = 10
`)

  assert.equal(parsed.schema, 2)
  assert.equal(parsed.base_model, 'openai/gpt-5')
  assert.deepEqual({ ...parsed.capabilities.tools }, { supported: true, choice: ['auto', 'none'] })
  assert.equal(parsed.capabilities.cache.implicit.min_tokens, 1024)
  assert.equal(parsed.cost.text.input.overrides.length, 2)
  assert.equal(parsed.cost.text.input.overrides[0].when.context.gt, 272000)
})

test('portable TOML parser keeps multi-line strings and rejects invalid TOML', () => {
  assert.equal(parsePortableToml('a = """\nline one\nline two"""\n').a, 'line one\nline two')
  assert.throws(() => parsePortableToml('a = \n'))
})

test('portable path segments round-trip characters Windows forbids', () => {
  assert.equal(toPortablePathSegment('deepseek-r1:free.toml'), 'deepseek-r1__58__free.toml')
  assert.equal(fromPortablePathSegment('deepseek-r1__58__free'), 'deepseek-r1:free')
  assert.equal(fromPortablePathSegment(toPortablePathSegment('a<b>c"d|e?f*g')), 'a<b>c"d|e?f*g')
  assert.equal(fromPortablePathSegment('plain__name'), 'plain__name')
})

test('schema-2 cost becomes v1 prices with context tiers only', () => {
  const cost = costV2ToV1({
    text: {
      input: {
        price: 2.5,
        cache: { read: 0.25, write: { '5m': 3.125, '1h': 5 } },
        overrides: [
          { when: { context: { gt: 272000 } }, price: 5, cache: { read: 0.5 } },
          { when: { service_tier: { equals: 'priority' } }, price: 10 },
        ],
      },
      output: { price: 15, overrides: [{ when: { context: { gt: 272000 } }, price: 22.5 }] },
    },
    web_search: { price: 10 },
  })

  assert.deepEqual(cost, {
    input: 2.5,
    output: 15,
    cache_read: 0.25,
    cache_write: 3.125,
    tiers: [{ tier: { type: 'context', size: 272000 }, input: 5, output: 22.5, cache_read: 0.5 }],
  })
  assert.deepEqual(buildPricingFromRawCost(cost), {
    inputUsdPer1M: 2.5,
    outputUsdPer1M: 15,
    cacheReadUsdPer1M: 0.25,
    cacheWriteUsdPer1M: 3.125,
    tiers: [{
      id: 'context_over_272000',
      minPromptTokens: 272001,
      maxPromptTokens: null,
      inputUsdPer1M: 5,
      outputUsdPer1M: 22.5,
      cacheReadUsdPer1M: 0.5,
    }],
  })
  assert.equal(costV2ToV1({ image: { output: { price: 0.04, unit: 'image' } } }), undefined)
})

test('base_model inheritance merges the lab model, then omits and prunes emptied parents', () => {
  const lab = labModelToV1({
    schema: 2,
    name: 'Lab Model',
    family: 'lab',
    release_date: '2026-01-01',
    modalities: { input: ['text', 'image/png', 'image/jpeg', 'application/pdf'], output: ['text'] },
    capabilities: { tools: { supported: true }, reasoning: { supported: true } },
    limit: { context: 1000, output: 100 },
    benchmarks: [{ name: 'x', score: 1 }],
  })
  assert.deepEqual(lab.modalities.input, ['text', 'image', 'pdf'])
  assert.equal(lab.attachment, true)
  assert.equal(lab.last_updated, '2026-01-01')
  assert.equal(lab.benchmarks, undefined)

  const providerModel = providerModelToV1({
    schema: 2,
    base_model: 'lab/model',
    base_model_omit: ['limit.output', 'limit.context'],
    name: 'Hosted Model',
    capabilities: { structured_output: true },
    api: { 'chat-completions': { compatibility: { reasoning_field: 'reasoning_content' } } },
  })
  const resolved = resolveBaseModel(providerModel, lab, 'lab/model')
  assert.equal(resolved.name, 'Hosted Model')
  assert.equal(resolved.family, 'lab')
  assert.equal(resolved.tool_call, true)
  assert.equal(resolved.structured_output, true)
  assert.deepEqual(resolved.interleaved, { field: 'reasoning_content' })
  assert.equal('limit' in resolved, false)
  assert.equal('base_model' in resolved, false)
  assert.equal(lab.limit.output, 100, 'the shared lab model is not mutated')
  assert.throws(() => resolveBaseModel(providerModel, null, 'lab/missing'), /Unable to resolve base_model: lab\/missing/)

  assert.deepEqual(omitModelFields({ a: { b: 1, c: 2 } }, ['a.b', 'a.x.y', 'z']), { a: { c: 2 } })
})

test('context pricing preserves inclusive thresholds and ignores the duplicate v1 compatibility price', () => {
  const cost = costV2ToV1({ text: {
    input: { price: 2, overrides: [{ when: { context: { gte: 200000 } }, price: 4 }] },
    output: { price: 6, overrides: [{ when: { context: { gte: 200000 } }, price: 12 }] },
  } })
  const { tiers } = buildPricingFromRawCost({ ...cost, context_over_200k: { input: 4, output: 12 } })
  assert.equal(tiers.length, 1)
  assert.equal(tiers[0].minPromptTokens, 200000)
  assert.equal(tiers[0].outputUsdPer1M, 12)
})

test('model files without schema 2 are rejected', () => {
  assert.throws(() => providerModelToV1({ name: 'Old' }, 'old.toml'), /not schema 2: old\.toml/)
})

async function writeToml(filePath, contents) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, contents, 'utf8')
}

test('provider loader keeps upstream ids, skips v2-only and decision models, and reads aliases', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'addom-models-dev-loader-'))
  const providers = path.join(root, 'providers')
  await writeToml(path.join(root, 'models', 'lab', 'decider.toml'), `schema = 2
name = "Decider"
type = "decision"
release_date = "2026-01-01"
modalities = { input = ["text"], output = ["decision"] }
capabilities = { tools = { supported = false }, reasoning = { supported = false } }
`)
  await writeToml(path.join(providers, 'host', 'provider.toml'), 'name = "Host"\nenv = ["HOST_KEY"]\nopencodeai = "@opencode/x"\n')
  await writeToml(path.join(providers, 'host', 'models', 'vendor', 'chat__58__free.toml'), `schema = 2
name = "Chat (free)"
release_date = "2026-02-01"
modalities = { input = ["text"], output = ["text"] }
capabilities = { tools = { supported = true }, reasoning = { supported = false } }

[cost.text.input]
price = 0

[cost.text.output]
price = 0
reasoning = 1
`)
  await writeToml(path.join(providers, 'host', 'models', 'speech.toml'), 'schema = 2\nv2_only = true\ntype = "speech"\n')
  await writeToml(path.join(providers, 'host', 'models', 'new.toml'), 'schema = 2\nv2_only = true\n')
  await writeToml(path.join(providers, 'host', 'models', 'hidden.toml'), 'schema = 2\nv2_only = true\nbase_model = "lab/decider"\n')
  await writeToml(path.join(providers, 'host', 'models', 'chat.toml'), 'schema = 2\nv2_only = true\ntype = "chat"\n')
  await writeToml(path.join(providers, 'host', 'models', 'decider.toml'), 'schema = 2\nbase_model = "lab/decider"\n')
  await writeToml(path.join(providers, 'alias', 'provider.toml'), 'name = "Alias"\n[v1_alias]\nprovider = "host"\n')
  await writeToml(path.join(providers, 'empty', 'provider.toml'), 'name = "Empty"\n')

  const host = await loadPortableModelsDevProvider(providers, 'host')
  assert.deepEqual(host.skippedChatIds, ['chat', 'new'])
  assert.deepEqual(host.models.map((model) => model.id), ['vendor/chat:free'])
  assert.equal(host.provider.opencodeai, undefined)
  assert.deepEqual(host.models[0].cost, { input: 0, output: 0 }, 'non-reasoning models drop the reasoning price')

  const alias = await loadPortableModelsDevProvider(providers, 'alias')
  assert.equal(alias.v1Alias, 'host')
  assert.deepEqual(alias.models, [])

  await assert.rejects(loadPortableModelsDevProvider(providers, 'empty'), /"empty" has no models directory/)
})

test('catalog snapshot fails when a curated provider becomes an alias', () => {
  assert.throws(
    () => buildCatalogSnapshot({ openai: { id: 'openai', v1Alias: 'azure', models: {} } }),
    /"openai" is now an alias of "azure"/,
  )
})

function runGenerator(inputPath, outputFile) {
  const result = spawnSync(process.execPath, [
    'scripts/generate-model-catalog.mjs',
    '--input',
    inputPath,
    '--output',
    outputFile,
  ], {
    cwd: process.cwd(),
    encoding: 'utf8',
  })

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `generator failed with status ${result.status}`)
  }
}

test('generate-model-catalog reads a schema-2 portable export deterministically', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'addom-model-catalog-toml-'))
  const inputDir = path.join(tempDir, 'providers')
  const firstOutput = path.join(tempDir, 'first.mjs')
  const secondOutput = path.join(tempDir, 'second.mjs')
  const firstLookup = path.join(tempDir, 'first.lookup.mjs')
  const firstLogos = path.join(tempDir, 'first.provider-logos.mjs')
  const firstProvenance = path.join(tempDir, 'first.provenance-map.mjs')

  await cp(path.join(FIXTURE_ROOT, 'providers'), inputDir, { recursive: true })
  await cp(path.join(FIXTURE_ROOT, 'models'), path.join(tempDir, 'models'), { recursive: true })

  await writeToml(path.join(inputDir, 'unrelated', 'provider.toml'), 'name = "Unrelated"\n')
  await writeToml(path.join(inputDir, 'unrelated', 'models', 'unused.toml'), 'schema = 2\nname = "Unused"\n')
  await writeFile(path.join(inputDir, 'unrelated', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>\n', 'utf8')
  await writeToml(path.join(inputDir, 'unrelated-alias', 'provider.toml'), 'name = "Unrelated Alias"\n[v1_alias]\nprovider = "openai"\n')

  runGenerator(inputDir, firstOutput)
  runGenerator(inputDir, secondOutput)

  const firstContents = await readFile(firstOutput, 'utf8')
  const secondContents = await readFile(secondOutput, 'utf8')
  const lookupModule = await import(pathToFileURL(firstLookup).href)
  const logosModule = await import(pathToFileURL(firstLogos).href)
  const provenanceModule = await import(pathToFileURL(firstProvenance).href)
  const snapshot = (await import(pathToFileURL(firstOutput).href)).GENERATED_MODEL_CATALOG_SNAPSHOT
  const findModel = (providerId, modelId) => snapshot
    .find((provider) => provider.providerId === providerId)
    ?.models.find((model) => model.id === modelId)

  assert.equal(firstContents, secondContents)
  assert.deepEqual(snapshot.map((provider) => provider.providerId), ['openai', 'anthropic', 'gemini', 'groq'])
  assert.deepEqual(
    snapshot.flatMap((provider) => provider.models.map((model) => `${provider.providerId}/${model.id}`)),
    [
      'openai/gpt-5.3-codex',
      'anthropic/claude-haiku-4-5',
      'gemini/gemini-2.5-pro',
      'gemini/gemini-3.1-pro-preview',
      'groq/openai/gpt-oss-20b',
      'groq/qwen/qwen3.8-27b',
    ],
  )

  // A model without base_model, with comments, multipliers and modes upstream.
  const codex = findModel('openai', 'gpt-5.3-codex')
  assert.equal(codex.label, 'GPT-5.3 Codex')
  assert.deepEqual(codex.limits, { context: 400000, input: 272000, output: 128000 })
  assert.equal(codex.pricing.inputUsdPer1M, 1.75)
  assert.equal(codex.capabilities.reasoning.supported, true)
  assert.deepEqual(codex.capabilities.inputModalities, ['text', 'image', 'pdf'])
  assert.equal(codex.providerTransport, '@ai-sdk/openai')

  // Context overrides become a v1 tier.
  const gemini31 = findModel('gemini', 'gemini-3.1-pro-preview')
  assert.deepEqual(gemini31.pricing.tiers, [{
    id: 'context_over_200000',
    minPromptTokens: 200001,
    inputUsdPer1M: 4,
    outputUsdPer1M: 18,
    cacheReadUsdPer1M: 0.4,
  }])

  // base_model inheritance from models/<lab>/, including a nested provider id.
  const haiku = findModel('anthropic', 'claude-haiku-4-5')
  assert.equal(haiku.label, 'Claude Haiku 4.5 (latest)')
  assert.deepEqual(haiku.limits, { context: 200000, input: null, output: 64000 })
  assert.equal(haiku.releaseDate, '2025-10-15')
  const qwen = findModel('groq', 'qwen/qwen3.8-27b')
  assert.equal(qwen.label, 'Qwen3.8 27B')
  assert.equal(qwen.limits.output, 16384)

  assert.equal(
    lookupModule.GENERATED_MODEL_CATALOG_LOOKUP.providersById.openai.logoPath,
    'provider-logos/openai.svg',
  )
  assert.equal(
    lookupModule.GENERATED_MODEL_CATALOG_LOOKUP.modelsByProviderId.openai['gpt-5.3-codex'].sourceFile,
    'providers/openai/models/gpt-5.3-codex.toml',
  )
  assert.equal(logosModule.GENERATED_MODEL_CATALOG_PROVIDER_LOGOS.gemini.path, 'provider-logos/gemini.svg')
  assert.equal(logosModule.GENERATED_MODEL_CATALOG_PROVIDER_LOGOS.unrelated, undefined)
  assert.equal(
    provenanceModule.GENERATED_MODEL_CATALOG_PROVENANCE_MAP.modelsByProviderId.groq['openai/gpt-oss-20b'].sourceFile,
    'providers/groq/models/openai/gpt-oss-20b.toml',
  )
})
