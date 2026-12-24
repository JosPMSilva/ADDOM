import {
  ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
  ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  ANTHROPIC_ADAPTIVE_REASONING_VARIANTS,
  ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_VARIANTS,
  ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_VARIANTS,
} from './model-registry-anthropic-reasoning-data.mjs'

export const DELEGATION_CAPABILITY = Object.freeze({
  supported: true,
  notes: 'Reviewed by ADDOM for orchestrating delegated coding tasks.',
})

export const OPENAI_FAST_PROCESSING_CAPABILITY = Object.freeze({
  fast: {
    // The ChatGPT plan lists Fast as service tier "priority" for every model it offers
    // (plan model listing, 2026-11-11); there it uses plan limits at 2.5x the Standard rate.
    authMethods: ['api_key', 'chatgpt_plan'],
    request: { serviceTier: 'priority' },
    pricing: 'premium',
  },
})

export const ANTHROPIC_FAST_PROCESSING_CAPABILITY = Object.freeze({
  fast: {
    authMethods: ['api_key'],
    request: { speed: 'fast' },
    pricing: 'premium',
    // Opus 5.5 is the only model with this capability. Fast mode is $8/$40;
    // the usual Opus 5.5 cache multipliers apply on top of it.
    tokenPricing: {
      inputUsdPer1M: 8,
      outputUsdPer1M: 40,
      cacheReadUsdPer1M: 0.4,
      cacheWriteUsdPer1M: 10,
      cacheWrite1hUsdPer1M: 16,
      notes: 'Fast mode rates; cache read is 0.05x input, 5-minute write 1.25x, 1-hour write 2x.',
    },
  },
})

export const OPENAI_ASTRA_PRICING = Object.freeze({
  inputUsdPer1M: 10,
  outputUsdPer1M: 50,
  cacheReadUsdPer1M: 1,
  cacheWriteUsdPer1M: 12.5,
  tiers: [{
    id: 'long-context',
    minPromptTokens: 272_001,
    inputUsdPer1M: 20,
    outputUsdPer1M: 75,
    cacheReadUsdPer1M: 2,
    cacheWriteUsdPer1M: 25,
    notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
  }],
  notes: 'Fast mode is priced at 2x the applicable Standard or long-context rates.',
})

export const OPENAI_SOL_PRICING = Object.freeze({
  inputUsdPer1M: 2,
  outputUsdPer1M: 10,
  cacheReadUsdPer1M: 0.2,
  cacheWriteUsdPer1M: 2.5,
  tiers: [{
    id: 'long-context',
    minPromptTokens: 272_001,
    inputUsdPer1M: 4,
    outputUsdPer1M: 15,
    cacheReadUsdPer1M: 0.4,
    cacheWriteUsdPer1M: 5,
    notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
  }],
  notes: 'Fast mode is priced at 2x the applicable Standard or long-context rates.',
})

export const OPENAI_LUNA_PRICING = Object.freeze({
  inputUsdPer1M: 0.1,
  outputUsdPer1M: 0.5,
  cacheReadUsdPer1M: 0.01,
  cacheWriteUsdPer1M: 0.125,
  tiers: [{
    id: 'long-context',
    minPromptTokens: 272_001,
    inputUsdPer1M: 0.2,
    outputUsdPer1M: 0.75,
    cacheReadUsdPer1M: 0.02,
    cacheWriteUsdPer1M: 0.25,
    notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
  }],
  notes: 'Fast mode is priced at 2x the applicable Standard or long-context rates.',
})

export const ANTHROPIC_OPUS_55_CATALOG_DATA = Object.freeze({
  authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
  reasoning: true,
  vision: true,
  supportsPdf: true,
  structuredOutput: true,
  releaseDate: '2026-09-22',
  lastUpdated: '2026-09-22',
  knowledge: '2026-06',
  contextWindowTokens: 1_000_000,
  maxOutputTokens: 128_000,
  pricing: {
    inputUsdPer1M: 4,
    outputUsdPer1M: 20,
    cacheReadUsdPer1M: 0.2,
    cacheWriteUsdPer1M: 5,
    cacheWrite1hUsdPer1M: 8,
    notes: 'Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately.',
  },
  capabilities: {
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    reasoning: ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
    toolCall: { supported: true },
    attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
    delegation: DELEGATION_CAPABILITY,
    processing: ANTHROPIC_FAST_PROCESSING_CAPABILITY,
  },
  defaultProviderOptions: ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  variants: ANTHROPIC_PROGRESS_ADAPTIVE_REASONING_VARIANTS,
})

function openAiGpt6CatalogData({ knowledge, pricing }) {
  return {
    authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
    reasoning: true,
    vision: true,
    supportsPdf: true,
    structuredOutput: true,
    releaseDate: '2026-09-22',
    lastUpdated: '2026-09-22',
    knowledge,
    contextWindowTokens: 1_050_000,
    maxOutputTokens: 128_000,
    pricing,
    capabilities: {
      reasoning: { supported: true },
      toolCall: { supported: true },
      attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
      delegation: DELEGATION_CAPABILITY,
      processing: OPENAI_FAST_PROCESSING_CAPABILITY,
    },
  }
}

export const OPENAI_SOL_CATALOG_DATA = Object.freeze(openAiGpt6CatalogData({
  knowledge: '2026-04',
  pricing: OPENAI_SOL_PRICING,
}))

// Verified against each provider's model documentation on 2026-09-30.
export const OPENAI_SOL_61_CATALOG_DATA = Object.freeze({
  ...OPENAI_SOL_CATALOG_DATA,
  releaseDate: '2026-09-29',
  lastUpdated: '2026-09-29',
  pricing: {
    ...OPENAI_SOL_PRICING,
    cacheReadUsdPer1M: 0.1,
    tiers: OPENAI_SOL_PRICING.tiers.map((tier) => ({ ...tier, cacheReadUsdPer1M: 0.2 })),
  },
})

// GPT-6.1 Terra, from OpenAI's model page on 2026-11-11: text and image input (no PDF listed),
// effort none to max, no Fast tier listed. Over 272K input tokens the whole request costs 2x input
// and cache and 1.5x output. OpenAI lists no cache-write price; ADDOM records 1.25x input as for the others.
export const OPENAI_TERRA_61_PRICING = Object.freeze({
  inputUsdPer1M: 1,
  outputUsdPer1M: 5,
  cacheReadUsdPer1M: 0.05,
  cacheWriteUsdPer1M: 1.25,
  tiers: [{
    id: 'long-context',
    minPromptTokens: 272_001,
    inputUsdPer1M: 2,
    outputUsdPer1M: 7.5,
    cacheReadUsdPer1M: 0.1,
    cacheWriteUsdPer1M: 2.5,
    notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
  }],
})

export const OPENAI_TERRA_61_CATALOG_DATA = Object.freeze({
  ...openAiGpt6CatalogData({ knowledge: '2026-06', pricing: OPENAI_TERRA_61_PRICING }),
  authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'knowledge', 'structuredOutput'],
  supportsPdf: false,
  lastUpdated: '2026-11-11',
  capabilities: {
    reasoning: { supported: true },
    toolCall: { supported: true },
    attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
    delegation: DELEGATION_CAPABILITY,
    // API pricing 2026-11-11: Fast is 2x Standard ($2 / $10).
    processing: OPENAI_FAST_PROCESSING_CAPABILITY,
  },
})

// GPT-6.2 Astra and Sol, from OpenAI's model pages and changelog on 2026-11-19: released
// 2026-11-17, text and image input (no PDF listed), effort low to max (none is rejected), Fast at
// 2x Standard. Over 272K input tokens the whole request costs 2x input and cache and 1.5x output.
function openAiGpt62CatalogData({ knowledge, pricing }) {
  return {
    ...openAiGpt6CatalogData({ knowledge, pricing }),
    supportsPdf: false,
    releaseDate: '2026-11-17',
    lastUpdated: '2026-11-19',
    capabilities: {
      reasoning: { supported: true },
      toolCall: { supported: true },
      attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
      delegation: DELEGATION_CAPABILITY,
      processing: OPENAI_FAST_PROCESSING_CAPABILITY,
    },
  }
}

export const OPENAI_ASTRA_62_CATALOG_DATA = Object.freeze(openAiGpt62CatalogData({
  knowledge: '2026-05',
  pricing: {
    inputUsdPer1M: 8,
    outputUsdPer1M: 40,
    cacheReadUsdPer1M: 0.4,
    cacheWriteUsdPer1M: 10,
    tiers: [{
      id: 'long-context',
      minPromptTokens: 272_001,
      inputUsdPer1M: 16,
      outputUsdPer1M: 60,
      cacheReadUsdPer1M: 0.8,
      cacheWriteUsdPer1M: 20,
      notes: 'Requests with more than 272K input tokens use long-context rates for the full request.',
    }],
    notes: 'Fast mode is priced at 2x the applicable Standard or long-context rates.',
  },
}))

// GPT-6.3 Astra, from OpenAI's model and pricing pages on 2026-12-12: same prices and limits as
// GPT-6.2 Astra, effort low to max, Fast at 2x Standard (no Ultrafast). The page adds audio input,
// which ADDOM does not attach, so attachments stay text and image. The models.dev snapshot
// supplies the release date, so clear the date inherited from GPT-6.2 Astra.
export const OPENAI_ASTRA_63_CATALOG_DATA = Object.freeze({
  ...OPENAI_ASTRA_62_CATALOG_DATA,
  releaseDate: undefined,
  lastUpdated: '2026-12-12',
})

export const OPENAI_SOL_62_CATALOG_DATA = Object.freeze(openAiGpt62CatalogData({
  knowledge: '2026-06',
  pricing: OPENAI_SOL_61_CATALOG_DATA.pricing,
}))

export const ANTHROPIC_SONNET_55_CATALOG_DATA = Object.freeze({
  authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
  reasoning: true,
  vision: true,
  supportsPdf: true,
  structuredOutput: true,
  releaseDate: '2026-09-28',
  lastUpdated: '2026-09-28',
  knowledge: '2026-06',
  contextWindowTokens: 1_000_000,
  maxOutputTokens: 128_000,
  pricing: {
    inputUsdPer1M: 2,
    outputUsdPer1M: 10,
    cacheReadUsdPer1M: 0.1,
    cacheWriteUsdPer1M: 2.5,
    cacheWrite1hUsdPer1M: 4,
  },
  capabilities: {
    inputModalities: ['text', 'image'], outputModalities: ['text'],
    reasoning: ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
    toolCall: { supported: true },
    attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
    delegation: DELEGATION_CAPABILITY,
  },
  defaultProviderOptions: ANTHROPIC_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  variants: ANTHROPIC_ADAPTIVE_REASONING_VARIANTS,
})

// Claude Opus 5.6 and Sonnet 5.6, from Anthropic's model pages, migration guides and fast mode page
// on 2026-12-21: same limits and prices as the 5.5 models, adaptive thinking always on, medium
// effort by default. Opus 5.6 has no fast mode on the Claude API, only on Google Cloud.
const ANTHROPIC_56_RELEASE = Object.freeze({ releaseDate: '2026-12-21', lastUpdated: '2026-12-21', knowledge: '2026-10' })

export const ANTHROPIC_OPUS_56_CATALOG_DATA = Object.freeze({
  ...ANTHROPIC_OPUS_55_CATALOG_DATA,
  ...ANTHROPIC_56_RELEASE,
  capabilities: { ...ANTHROPIC_OPUS_55_CATALOG_DATA.capabilities, processing: undefined },
})

export const ANTHROPIC_SONNET_56_CATALOG_DATA = Object.freeze({
  ...ANTHROPIC_SONNET_55_CATALOG_DATA,
  ...ANTHROPIC_56_RELEASE,
  defaultProviderOptions: ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  variants: ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_VARIANTS,
})

export const ANTHROPIC_HAIKU_55_CATALOG_DATA = Object.freeze({
  authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'knowledge', 'structuredOutput'],
  reasoning: true,
  vision: true,
  supportsPdf: true,
  structuredOutput: true,
  releaseDate: '2026-10-07',
  lastUpdated: '2026-10-07',
  knowledge: '2026-06',
  contextWindowTokens: 1_000_000,
  maxOutputTokens: 128_000,
  pricing: {
    inputUsdPer1M: 0.1,
    outputUsdPer1M: 0.5,
    cacheReadUsdPer1M: 0.01,
    cacheWriteUsdPer1M: 0.125,
    cacheWrite1hUsdPer1M: 0.2,
    tiers: [{
      id: 'long-context',
      minPromptTokens: 100_001,
      inputUsdPer1M: 0.5,
      outputUsdPer1M: 2.5,
      cacheReadUsdPer1M: 0.05,
      cacheWriteUsdPer1M: 0.625,
      cacheWrite1hUsdPer1M: 1,
      notes: 'Requests with more than 100K input tokens use long-context rates for the full request.',
    }],
    notes: 'Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately.',
  },
  capabilities: {
    inputModalities: ['text', 'image'], outputModalities: ['text'],
    reasoning: ANTHROPIC_ADAPTIVE_REASONING_CAPABILITY,
    toolCall: { supported: true },
    attachment: { supported: true, kinds: ['image', 'pdf'], modalities: ['text', 'image', 'pdf'] },
    delegation: DELEGATION_CAPABILITY,
  },
  defaultProviderOptions: ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_DEFAULT_PROVIDER_OPTIONS,
  variants: ANTHROPIC_MEDIUM_ADAPTIVE_REASONING_VARIANTS,
})

export const OPENAI_LUNA_CATALOG_DATA = Object.freeze(openAiGpt6CatalogData({
  knowledge: '2026-05',
  pricing: OPENAI_LUNA_PRICING,
}))

export const GROQ_COMPOUND_CUSTOM_TOOL_CAPABILITY = Object.freeze({
  supported: false,
  notes: 'Groq Compound accepts Groq-managed built-in tools, not ADDOM custom tools.',
})

export const GROQ_COMPOUND_MINI_CUSTOM_TOOL_CAPABILITY = Object.freeze({
  supported: false,
  notes: 'Groq Compound Mini accepts Groq-managed built-in tools, not ADDOM custom tools.',
})

export const MOONSHOT_K3_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['moonshot:reasoningEffort'],
  notes: 'Kimi K3 always reasons and supports low, high, and max effort.',
})

function moonshotK3ReasoningOptions(reasoningEffort) {
  return { moonshot: { reasoningEffort } }
}

export const MOONSHOT_K3_REASONING_DEFAULT_PROVIDER_OPTIONS = Object.freeze(
  moonshotK3ReasoningOptions('max'),
)

export const MOONSHOT_K3_REASONING_VARIANTS = Object.freeze([
  {
    id: 'low',
    label: 'Low',
    providerOptions: moonshotK3ReasoningOptions('low'),
  },
  {
    id: 'high',
    label: 'High',
    providerOptions: moonshotK3ReasoningOptions('high'),
  },
  {
    id: 'max',
    label: 'Max',
    default: true,
    providerOptions: moonshotK3ReasoningOptions('max'),
  },
])

export const XAI_46_REASONING_VARIANTS = Object.freeze([
  {
    id: 'fast',
    label: 'Fast',
    providerOptions: { xai: { reasoningEffort: 'low' } },
  },
  {
    id: 'balanced',
    label: 'Balanced',
    providerOptions: { xai: { reasoningEffort: 'medium' } },
  },
  {
    id: 'deep',
    label: 'Deep',
    default: true,
    providerOptions: { xai: { reasoningEffort: 'high' } },
  },
  {
    id: 'max',
    label: 'Max',
    providerOptions: { xai: { reasoningEffort: 'xhigh' } },
  },
])

// xAI rate card, checked 2026-10-25. A prompt of 200K tokens or more bills the
// whole request at the long-context rates.
function xaiPricing({ input, output, cacheRead, longInput, longOutput, longCacheRead }) {
  return {
    inputUsdPer1M: input,
    outputUsdPer1M: output,
    cacheReadUsdPer1M: cacheRead,
    tiers: [{
      id: 'long-context',
      minPromptTokens: 200_000,
      inputUsdPer1M: longInput,
      outputUsdPer1M: longOutput,
      cacheReadUsdPer1M: longCacheRead,
      notes: 'Requests with 200K or more prompt tokens use long-context rates for the full request.',
    }],
  }
}

export const XAI_47_PRICING = Object.freeze(xaiPricing({ input: 2, output: 6, cacheRead: 0.5, longInput: 4, longOutput: 12, longCacheRead: 1 }))
export const XAI_46_PRICING = Object.freeze(xaiPricing({
  input: 2, output: 6, cacheRead: 0.5, longInput: 4, longOutput: 12, longCacheRead: 1,
}))

export const XAI_43_PRICING = Object.freeze(xaiPricing({
  input: 1.25, output: 2.5, cacheRead: 0.2, longInput: 2.5, longOutput: 5, longCacheRead: 0.4,
}))

// Mistral rate card, checked 2026-10-25.
// Mistral Large 4, from its model card and Mistral's API pricing on 2026-12-12 (Standard tier).
export const MISTRAL_LARGE_4_PRICING = Object.freeze({
  inputUsdPer1M: 0.7,
  outputUsdPer1M: 2.1,
  cacheReadUsdPer1M: 0.07,
})

export const MISTRAL_SMALL_4_PRICING = Object.freeze({
  inputUsdPer1M: 0.15,
  outputUsdPer1M: 0.6,
  cacheReadUsdPer1M: 0.015,
})

// Google rate card (Standard paid tier), checked 2026-11-19. No prompt-size tier is listed, and
// Gemini 4 caches implicitly only. Carbon doubles on 2026-12-01.
export const GEMINI_4_CARBON_PRICING = Object.freeze({
  inputUsdPer1M: 2,
  outputUsdPer1M: 10,
  cacheReadUsdPer1M: 0.1,
  tiers: [{ id: '2026-12-01', effectiveFrom: '2026-12-01T00:00:00Z',
    inputUsdPer1M: 4, outputUsdPer1M: 20, cacheReadUsdPer1M: 0.2 }],
  notes: 'Rates through 2026-11-30. Google raises them on 2026-12-01 to $4 input, $20 output '
    + 'and $0.20 cache read per 1M tokens.',
})

export const GEMINI_4_NEON_PRICING = Object.freeze({
  inputUsdPer1M: 3,
  outputUsdPer1M: 15,
  cacheReadUsdPer1M: 0.15,
})

// Gemini Helium (Standard paid tier, implicit caching only), checked 2026-12-20.
// https://aistudio.google.com/docs/models/gemini-helium
export const GEMINI_HELIUM_PRICING = Object.freeze({
  inputUsdPer1M: 1.5,
  outputUsdPer1M: 7.5,
  cacheReadUsdPer1M: 0.075,
})

export const GEMINI_4_HYDROGEN_PRICING = Object.freeze({
  inputUsdPer1M: 1.5,
  outputUsdPer1M: 7.5,
  cacheReadUsdPer1M: 0.075,
})

export const DEEPSEEK_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  providerControls: ['deepseek:thinking', 'deepseek:reasoningEffort'],
  notes: 'DeepSeek V4 thinking is enabled by default and supports none, low, high, and max effort.',
})

function deepseekThinkingOptions(reasoningEffort, thinkingType = 'enabled') {
  return {
    deepseek: {
      reasoningEffort,
      thinking: { type: thinkingType },
    },
  }
}

export const DEEPSEEK_REASONING_DEFAULT_PROVIDER_OPTIONS = Object.freeze(
  deepseekThinkingOptions('high'),
)

export const DEEPSEEK_REASONING_VARIANTS = Object.freeze([
  {
    id: 'none',
    label: 'None',
    providerOptions: deepseekThinkingOptions('none', 'disabled'),
  },
  {
    id: 'low',
    label: 'Low',
    providerOptions: deepseekThinkingOptions('low'),
  },
  {
    id: 'high',
    label: 'High',
    default: true,
    providerOptions: deepseekThinkingOptions('high'),
  },
  {
    id: 'max',
    label: 'Max',
    providerOptions: deepseekThinkingOptions('max'),
  },
])

// Weekday peak windows in UTC hours, start inclusive and end exclusive.
const DEEPSEEK_PEAK_UTC_WEEKDAY_HOURS = [[1, 4], [6, 10]]

function deepseekTimeTieredPricing({ input, output, cacheRead }) {
  return {
    inputUsdPer1M: input,
    outputUsdPer1M: output,
    cacheReadUsdPer1M: cacheRead,
    tiers: [
      {
        id: 'off-peak',
        inputUsdPer1M: input / 2,
        outputUsdPer1M: output / 2,
        cacheReadUsdPer1M: cacheRead / 2,
        outsideUtcWeekdayHours: DEEPSEEK_PEAK_UTC_WEEKDAY_HOURS,
        notes: 'Outside weekday peak hours (01:00-04:00 and 06:00-10:00 UTC).',
      },
      {
        id: 'peak',
        inputUsdPer1M: input,
        outputUsdPer1M: output,
        cacheReadUsdPer1M: cacheRead,
        utcWeekdayHours: DEEPSEEK_PEAK_UTC_WEEKDAY_HOURS,
        notes: 'Weekdays 01:00-04:00 and 06:00-10:00 UTC.',
      },
    ],
    notes: 'Base prices use peak rates; off-peak rates apply outside the listed weekday windows. '
      + 'DeepSeek also bills Chinese public holidays off-peak; ADDOM cannot tell them apart and prices those windows at peak.',
  }
}

export const DEEPSEEK_FLASH_PRICING = Object.freeze(deepseekTimeTieredPricing({
  input: 0.3,
  output: 1.2,
  cacheRead: 0.006,
}))

export const DEEPSEEK_PRO_PRICING = Object.freeze(deepseekTimeTieredPricing({
  input: 1.32,
  output: 3.96,
  cacheRead: 0.044,
}))

// DeepSeek streams thinking in reasoning_content and the answer in content.
// Only the replay field applies: the answer text stays in the answer lane.
export const DEEPSEEK_INTERLEAVED_REASONING_CAPABILITY = Object.freeze({
  supported: true,
  mode: 'separate_reasoning_field',
  providerControls: ['openaiCompatible:reasoning_content'],
  notes: 'Thinking streams in reasoning_content and is passed back there on later requests; content is the answer.',
})

// Kimi K3 thinking works the same way: reasoning_content carries the
// thinking, content carries the answer.
export const MOONSHOT_INTERLEAVED_REASONING_CAPABILITY = DEEPSEEK_INTERLEAVED_REASONING_CAPABILITY

export const MOONSHOT_K3_CATALOG_DATA = Object.freeze({
  authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'release', 'structuredOutput', 'openWeights'],
  reasoning: true,
  vision: true,
  structuredOutput: true,
  openWeights: true,
  releaseDate: '2026-07-16',
  lastUpdated: '2026-07-16',
  contextWindowTokens: 1_048_576,
  maxOutputTokens: 1_048_576,
  pricing: {
    inputUsdPer1M: 3,
    outputUsdPer1M: 15,
    cacheReadUsdPer1M: 0.3,
  },
  capabilities: {
    inputModalities: ['text', 'image'],
    outputModalities: ['text'],
    reasoning: MOONSHOT_K3_REASONING_CAPABILITY,
    toolCall: { supported: true },
    attachment: { supported: true, kinds: ['image'], modalities: ['text', 'image'] },
    providerNativeRuntime: { supported: false },
    interleavedReasoning: MOONSHOT_INTERLEAVED_REASONING_CAPABILITY,
  },
  defaultProviderOptions: MOONSHOT_K3_REASONING_DEFAULT_PROVIDER_OPTIONS,
  variants: MOONSHOT_K3_REASONING_VARIANTS,
})

// Kimi K3.1 Pro shares K3's window, output cap, effort values (low, high,
// max; default max) and reasoning_content lane. Kimi rate card checked
// 2026-10-25; the 5m cache write is billed at the input rate. Use K3.1 release
// and open-weight metadata from the snapshot instead of inheriting K3 dates.
function moonshotK31CatalogData(pricing) {
  const k3 = { ...MOONSHOT_K3_CATALOG_DATA }
  for (const key of ['releaseDate', 'lastUpdated', 'openWeights']) delete k3[key]
  return Object.freeze({
    ...k3,
    authoritativeFields: ['limits', 'pricing', 'reasoning', 'attachment', 'structuredOutput'],
    pricing,
  })
}

export const MOONSHOT_K31_PRO_CATALOG_DATA = moonshotK31CatalogData(Object.freeze({
  inputUsdPer1M: 2,
  outputUsdPer1M: 10,
  cacheReadUsdPer1M: 0.2,
}))

export const MOONSHOT_K31_PRO_HIGHSPEED_CATALOG_DATA = moonshotK31CatalogData(Object.freeze({
  inputUsdPer1M: 4,
  outputUsdPer1M: 20,
  cacheReadUsdPer1M: 0.2,
}))
