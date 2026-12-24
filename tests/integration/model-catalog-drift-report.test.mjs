import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { writeNormalizedCatalogSource } from '../../scripts/lib/model-catalog-source.mjs'
import { resolveRegistryModel } from '../../src/common/api-clients/model-registry.mjs'

function runDriftReport({
  provider = 'openai',
  outputFile,
  vendorRoot = null,
} = {}) {
  const args = [
    'scripts/verify-model-catalog-drift.mjs',
    ...(provider ? ['--provider', provider] : []),
    '--output',
    outputFile,
  ]
  if (vendorRoot) {
    args.push('--vendor-root', vendorRoot)
  }

  const result = spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    encoding: 'utf8',
  })

  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `drift report failed with status ${result.status}`)
  }
}

test('offline drift fixtures detect a control-only change and the rest of the reasoning contract', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'addom-reasoning-drift-'))
  const sourcePath = path.join(tempDir, 'models-dev.normalized.json')
  const outputFile = path.join(tempDir, 'report.json')
  const model = resolveRegistryModel('gemini', 'gemini-4-hydrogen').model
  const upstream = { repository: 'https://github.com/anomalyco/models.dev.git', commit: 'a'.repeat(40), tree: 'b'.repeat(40) }
  const compare = async (edit) => {
    const candidate = structuredClone(model)
    edit(candidate)
    await writeNormalizedCatalogSource({ source: { schemaVersion: 1, providerLogos: {},
      catalog: [{ providerId: 'gemini', models: [candidate] }] }, upstream,
    sourcePath, lockPath: path.join(tempDir, 'models-dev.lock.json') })
    runDriftReport({ provider: 'gemini', vendorRoot: sourcePath, outputFile })
    const report = JSON.parse(await readFile(outputFile, 'utf8'))
    return report.providers[0].conflicts.flatMap((entry) => entry.conflicts.map((conflict) => conflict.field))
  }
  assert.deepEqual(await compare(() => {}), [])
  assert.deepEqual(await compare((entry) => { entry.capabilities.reasoning.providerControls = ['google:thinkingConfig.thinkingBudget'] }),
    ['reasoningProviderControls', 'reasoningSupportedValues'])
  assert.ok((await compare((entry) => { entry.defaultProviderOptions.google.thinkingConfig.thinkingLevel = 'low' }))
    .includes('defaultProviderOptions'))
  assert.ok((await compare((entry) => { entry.variants[0].providerOptions.google.thinkingConfig.thinkingLevel = 'max' }))
    .includes('reasoningSupportedValues'))
  assert.ok((await compare((entry) => { entry.variants[0].default = true })).includes('variants'))
  assert.ok((await compare((entry) => { entry.capabilities.interleavedReasoning.mode = 'separate_reasoning_field' }))
    .includes('reasoningReplayMode'))
  assert.deepEqual(await compare((entry) => {
    entry.capabilities.reasoning.providerControls.reverse()
    entry.variants.reverse()
  }), [])
  assert.deepEqual(await compare((entry) => {
    delete entry.capabilities.reasoning.providerControls
    delete entry.capabilities.interleavedReasoning
    delete entry.defaultProviderOptions
    delete entry.variants
  }), [], 'a source that publishes no control contract is not drift')
})

test('drift pairs context prices by token bounds, regardless of tier names', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'addom-tier-drift-'))
  const sourcePath = path.join(dir, 'models-dev.normalized.json')
  const outputFile = path.join(dir, 'report.json')
  const model = structuredClone(resolveRegistryModel('openai', 'gpt-6-astra').model)
  const tier = model.pricing.tiers[0]
  tier.id = 'context_over_272000'
  delete tier.notes
  const original = tier.inputUsdPer1M
  tier.inputUsdPer1M += 1
  await writeNormalizedCatalogSource({
    source: { schemaVersion: 1, providerLogos: {}, catalog: [{ providerId: 'openai', models: [model] }] },
    upstream: { repository: 'https://github.com/anomalyco/models.dev.git', commit: 'a'.repeat(40), tree: 'b'.repeat(40) },
    sourcePath, lockPath: path.join(dir, 'models-dev.lock.json'),
  })
  runDriftReport({ vendorRoot: sourcePath, outputFile })
  const report = JSON.parse(await readFile(outputFile, 'utf8'))
  const changes = report.providers[0].conflicts.flatMap(m => m.conflicts).filter(c => c.field.startsWith('pricing.tiers.'))
  assert.deepEqual(changes.map(c => [c.field, c.current, c.upstream]), [
    ['pricing.tiers.context_over_272000.inputUsdPer1M', original, original + 1],
  ])
})

test('portable drift only reads the same curated providers as refresh', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'addom-drift-scope-'))
  const vendorRoot = path.join(dir, 'providers')
  const outputFile = path.join(dir, 'report.json')
  await mkdir(path.join(vendorRoot, 'google', 'models'), { recursive: true })
  await writeFile(path.join(vendorRoot, 'google', 'provider.toml'), 'name = "Google"\n')
  await mkdir(path.join(vendorRoot, 'lmstudio'))
  await writeFile(path.join(vendorRoot, 'lmstudio', 'provider.toml'), 'invalid toml')
  runDriftReport({ provider: null, vendorRoot, outputFile })
  const report = JSON.parse(await readFile(outputFile, 'utf8'))
  assert.deepEqual(report.providers.map(p => p.providerId), ['gemini'])
})

test('verify-model-catalog-drift does not misreport generated openai input limits as conflicts', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'addom-model-catalog-drift-'))
  const outputFile = path.join(tempDir, 'drift-report.json')

  runDriftReport({ outputFile })

  const parsed = JSON.parse(await readFile(outputFile, 'utf8'))
  assert.equal(parsed.summary.providerCount, 1)
  assert.equal(Array.isArray(parsed.providers), true)
  assert.equal(parsed.providers[0].providerId, 'openai')
  assert.equal(Array.isArray(parsed.providers[0].conflicts), true)
  const gpt54Conflict = parsed.providers[0].conflicts.find((entry) => entry.canonicalModelId === 'gpt-5.4')
  assert.equal(gpt54Conflict?.conflicts.some((conflict) => conflict.field === 'inputLimit') ?? false, false)
})

test('verify-model-catalog-drift reports audio and tiered pricing conflicts for Gemini TOML fixtures', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'addom-model-catalog-drift-gemini-'))
  const vendorRoot = path.join(tempDir, 'providers')
  const providerRoot = path.join(vendorRoot, 'google')
  const modelsRoot = path.join(providerRoot, 'models')
  const outputFile = path.join(tempDir, 'gemini-drift-report.json')

  await mkdir(modelsRoot, { recursive: true })
  await writeFile(path.join(providerRoot, 'provider.toml'), [
    'name = "Google Gemini"',
    'doc = "https://ai.google.dev/gemini-api/docs/models"',
  ].join('\n'), 'utf8')
  await writeFile(path.join(modelsRoot, 'gemini-4-carbon.toml'), [
    'schema = 2',
    'name = "Gemini 4 Carbon"',
    'family = "gemini-pro"',
    'release_date = "2025-06-17"',
    'last_updated = "2025-06-17"',
    '',
    '[modalities]',
    'input = ["text", "image/png", "audio/wav", "video/mp4", "application/pdf"]',
    'output = ["text"]',
    '',
    '[capabilities]',
    'tools = { supported = true }',
    'reasoning = { supported = true }',
    'structured_output = true',
    '',
    '[limit]',
    'context = 1_048_576',
    'output = 65_536',
    '',
    '[cost.text.input]',
    'price = 0.30',
    'cache = { read = 0.03 }',
    '',
    '[[cost.text.input.overrides]]',
    'when = { context = { gt = 200_000 } }',
    'price = 0.60',
    '',
    '[cost.text.output]',
    'price = 2.50',
    '',
    '[[cost.text.output.overrides]]',
    'when = { context = { gt = 200_000 } }',
    'price = 3.50',
    '',
    '[cost.audio.input]',
    'price = 1.25',
  ].join('\n'), 'utf8')

  runDriftReport({
    provider: 'gemini',
    outputFile,
    vendorRoot,
  })

  const parsed = JSON.parse(await readFile(outputFile, 'utf8'))
  assert.equal(parsed.summary.providerCount, 1)
  assert.equal(parsed.providers[0].providerId, 'gemini')
  const modelConflict = parsed.providers[0].conflicts.find((entry) => entry.canonicalModelId === 'gemini-4-carbon')
  assert.ok(modelConflict)
  assert.ok(modelConflict.conflicts.some((conflict) => conflict.field === 'pricing.inputAudioUsdPer1M'))
  assert.ok(modelConflict.conflicts.some((conflict) => conflict.field === 'pricing.tiers.context_over_200000.inputUsdPer1M'))
})

test('verify-model-catalog-drift suppresses intentional openrouter moonshot tool-policy deltas', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'addom-model-catalog-drift-openrouter-'))
  const outputFile = path.join(tempDir, 'openrouter-drift-report.json')

  runDriftReport({
    provider: 'openrouter',
    outputFile,
  })

  const parsed = JSON.parse(await readFile(outputFile, 'utf8'))
  assert.equal(parsed.summary.providerCount, 1)
  assert.equal(parsed.providers[0].providerId, 'openrouter')
  const kimiConflict = parsed.providers[0].conflicts.find((entry) => entry.canonicalModelId === 'moonshotai/kimi-k2.5')
  assert.equal(kimiConflict?.conflicts.some((conflict) => conflict.field === 'toolCall') ?? false, false)
})
