export const GENERATED_MODEL_CATALOG_LOOKUP = {
  "providersById": {
    "openai": {
      "index": 0,
      "providerId": "openai",
      "name": "OpenAI",
      "defaultModel": "gpt-4.1",
      "sourceFile": "providers/openai/provider.toml",
      "logoPath": "provider-logos/openai.svg",
      "upstreamProviderId": "openai"
    },
    "anthropic": {
      "index": 1,
      "providerId": "anthropic",
      "name": "Anthropic",
      "defaultModel": "claude-fable-5",
      "sourceFile": "providers/anthropic/provider.toml",
      "logoPath": "provider-logos/anthropic.svg",
      "upstreamProviderId": "anthropic"
    },
    "gemini": {
      "index": 2,
      "providerId": "gemini",
      "name": "Google Gemini",
      "defaultModel": "deep-research-max-preview-04-2026",
      "sourceFile": "providers/google/provider.toml",
      "logoPath": "provider-logos/gemini.svg",
      "upstreamProviderId": "google"
    },
    "moonshot": {
      "index": 3,
      "providerId": "moonshot",
      "name": "Moonshot AI",
      "defaultModel": "kimi-k2.6",
      "sourceFile": "providers/moonshotai/provider.toml",
      "logoPath": "provider-logos/moonshot.svg",
      "upstreamProviderId": "moonshotai"
    },
    "grok": {
      "index": 4,
      "providerId": "grok",
      "name": "xAI Grok",
      "defaultModel": "grok-4.20-0309-non-reasoning",
      "sourceFile": "providers/xai/provider.toml",
      "logoPath": "provider-logos/grok.svg",
      "upstreamProviderId": "xai"
    },
    "groq": {
      "index": 5,
      "providerId": "groq",
      "name": "Groq",
      "defaultModel": "allam-2-7b",
      "sourceFile": "providers/groq/provider.toml",
      "logoPath": "provider-logos/groq.svg",
      "upstreamProviderId": "groq"
    },
    "mistral": {
      "index": 6,
      "providerId": "mistral",
      "name": "Mistral",
      "defaultModel": "codestral-2508",
      "sourceFile": "providers/mistral/provider.toml",
      "logoPath": "provider-logos/mistral.svg",
      "upstreamProviderId": "mistral"
    },
    "deepseek": {
      "index": 7,
      "providerId": "deepseek",
      "name": "DeepSeek",
      "defaultModel": "deepseek-flash",
      "sourceFile": "providers/deepseek/provider.toml",
      "logoPath": "provider-logos/deepseek.svg",
      "upstreamProviderId": "deepseek"
    },
    "perplexity": {
      "index": 8,
      "providerId": "perplexity",
      "name": "Perplexity",
      "defaultModel": "sonar",
      "sourceFile": "providers/perplexity/provider.toml",
      "logoPath": "provider-logos/perplexity.svg",
      "upstreamProviderId": "perplexity"
    },
    "openrouter": {
      "index": 9,
      "providerId": "openrouter",
      "name": "OpenRouter",
      "defaultModel": "~anthropic/claude-fable-latest",
      "sourceFile": "providers/openrouter/provider.toml",
      "logoPath": "provider-logos/openrouter.svg",
      "upstreamProviderId": "openrouter"
    }
  },
  "modelsByProviderId": {
    "openai": {
      "gpt-4.1": {
        "index": 0,
        "id": "gpt-4.1",
        "label": "GPT-4.1",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-4.1.toml",
        "deprecated": true
      },
      "gpt-4.1-mini": {
        "index": 1,
        "id": "gpt-4.1-mini",
        "label": "GPT-4.1 mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openai/models/gpt-4.1-mini.toml",
        "deprecated": true
      },
      "gpt-4o": {
        "index": 2,
        "id": "gpt-4o",
        "label": "GPT-4o",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-4o.toml",
        "deprecated": true
      },
      "gpt-4o-2024-08-06": {
        "index": 3,
        "id": "gpt-4o-2024-08-06",
        "label": "GPT-4o (2024-08-06)",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-4o-2024-08-06.toml",
        "deprecated": true
      },
      "gpt-4o-2024-11-20": {
        "index": 4,
        "id": "gpt-4o-2024-11-20",
        "label": "GPT-4o (2024-11-20)",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-4o-2024-11-20.toml",
        "deprecated": true
      },
      "gpt-4o-mini": {
        "index": 5,
        "id": "gpt-4o-mini",
        "label": "GPT-4o mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openai/models/gpt-4o-mini.toml",
        "deprecated": true
      },
      "gpt-5": {
        "index": 6,
        "id": "gpt-5",
        "label": "GPT-5",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-5.toml",
        "deprecated": true
      },
      "gpt-5-mini": {
        "index": 7,
        "id": "gpt-5-mini",
        "label": "GPT-5 Mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openai/models/gpt-5-mini.toml",
        "deprecated": true
      },
      "gpt-5-nano": {
        "index": 8,
        "id": "gpt-5-nano",
        "label": "GPT-5 Nano",
        "group": "gpt-nano",
        "sourceFile": "providers/openai/models/gpt-5-nano.toml",
        "deprecated": true
      },
      "gpt-5-pro": {
        "index": 9,
        "id": "gpt-5-pro",
        "label": "GPT-5 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openai/models/gpt-5-pro.toml",
        "deprecated": true
      },
      "gpt-5.1": {
        "index": 10,
        "id": "gpt-5.1",
        "label": "GPT-5.1",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-5.1.toml",
        "deprecated": true
      },
      "gpt-5.2": {
        "index": 11,
        "id": "gpt-5.2",
        "label": "GPT-5.2",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-5.2.toml",
        "deprecated": false
      },
      "gpt-5.2-pro": {
        "index": 12,
        "id": "gpt-5.2-pro",
        "label": "GPT-5.2 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openai/models/gpt-5.2-pro.toml",
        "deprecated": false
      },
      "gpt-5.3-codex": {
        "index": 13,
        "id": "gpt-5.3-codex",
        "label": "GPT-5.3 Codex",
        "group": "gpt-codex",
        "sourceFile": "providers/openai/models/gpt-5.3-codex.toml",
        "deprecated": true
      },
      "gpt-5.4": {
        "index": 14,
        "id": "gpt-5.4",
        "label": "GPT-5.4",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-5.4.toml",
        "deprecated": false
      },
      "gpt-5.4-mini": {
        "index": 15,
        "id": "gpt-5.4-mini",
        "label": "GPT-5.4 mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openai/models/gpt-5.4-mini.toml",
        "deprecated": false
      },
      "gpt-5.4-nano": {
        "index": 16,
        "id": "gpt-5.4-nano",
        "label": "GPT-5.4 nano",
        "group": "gpt-nano",
        "sourceFile": "providers/openai/models/gpt-5.4-nano.toml",
        "deprecated": true
      },
      "gpt-5.4-pro": {
        "index": 17,
        "id": "gpt-5.4-pro",
        "label": "GPT-5.4 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openai/models/gpt-5.4-pro.toml",
        "deprecated": false
      },
      "gpt-5.5": {
        "index": 18,
        "id": "gpt-5.5",
        "label": "GPT-5.5",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-5.5.toml",
        "deprecated": false
      },
      "gpt-5.5-pro": {
        "index": 19,
        "id": "gpt-5.5-pro",
        "label": "GPT-5.5 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openai/models/gpt-5.5-pro.toml",
        "deprecated": false
      },
      "gpt-5.6": {
        "index": 20,
        "id": "gpt-5.6",
        "label": "GPT-5.6",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-5.6.toml",
        "deprecated": false
      },
      "gpt-5.6-luna": {
        "index": 21,
        "id": "gpt-5.6-luna",
        "label": "GPT-5.6 Luna",
        "group": "gpt-luna",
        "sourceFile": "providers/openai/models/gpt-5.6-luna.toml",
        "deprecated": false
      },
      "gpt-5.6-sol": {
        "index": 22,
        "id": "gpt-5.6-sol",
        "label": "GPT-5.6 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-5.6-sol.toml",
        "deprecated": false
      },
      "gpt-5.6-terra": {
        "index": 23,
        "id": "gpt-5.6-terra",
        "label": "GPT-5.6 Terra",
        "group": "gpt-terra",
        "sourceFile": "providers/openai/models/gpt-5.6-terra.toml",
        "deprecated": false
      },
      "gpt-6-astra": {
        "index": 24,
        "id": "gpt-6-astra",
        "label": "GPT-6 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openai/models/gpt-6-astra.toml",
        "deprecated": false
      },
      "gpt-6-astra-healthcare": {
        "index": 25,
        "id": "gpt-6-astra-healthcare",
        "label": "GPT-6 Astra Healthcare",
        "group": "gpt-astra",
        "sourceFile": "providers/openai/models/gpt-6-astra-healthcare.toml",
        "deprecated": false
      },
      "gpt-6-luna": {
        "index": 26,
        "id": "gpt-6-luna",
        "label": "GPT-6 Luna",
        "group": "gpt-luna",
        "sourceFile": "providers/openai/models/gpt-6-luna.toml",
        "deprecated": false
      },
      "gpt-6-sol": {
        "index": 27,
        "id": "gpt-6-sol",
        "label": "GPT-6 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-6-sol.toml",
        "deprecated": false
      },
      "gpt-6.1-sol": {
        "index": 28,
        "id": "gpt-6.1-sol",
        "label": "GPT-6.1 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-6.1-sol.toml",
        "deprecated": false
      },
      "gpt-6.1-sol-healthcare": {
        "index": 29,
        "id": "gpt-6.1-sol-healthcare",
        "label": "GPT-6.1 Sol Healthcare",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-6.1-sol-healthcare.toml",
        "deprecated": false
      },
      "gpt-6.1-terra": {
        "index": 30,
        "id": "gpt-6.1-terra",
        "label": "GPT-6.1 Terra",
        "group": "gpt-terra",
        "sourceFile": "providers/openai/models/gpt-6.1-terra.toml",
        "deprecated": false
      },
      "gpt-6.2-astra": {
        "index": 31,
        "id": "gpt-6.2-astra",
        "label": "GPT-6.2 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openai/models/gpt-6.2-astra.toml",
        "deprecated": false
      },
      "gpt-6.2-astra-healthcare": {
        "index": 32,
        "id": "gpt-6.2-astra-healthcare",
        "label": "GPT-6.2 Astra Healthcare",
        "group": "gpt-astra",
        "sourceFile": "providers/openai/models/gpt-6.2-astra-healthcare.toml",
        "deprecated": false
      },
      "gpt-6.2-sol": {
        "index": 33,
        "id": "gpt-6.2-sol",
        "label": "GPT-6.2 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-6.2-sol.toml",
        "deprecated": false
      },
      "gpt-6.2-sol-healthcare": {
        "index": 34,
        "id": "gpt-6.2-sol-healthcare",
        "label": "GPT-6.2 Sol Healthcare",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-6.2-sol-healthcare.toml",
        "deprecated": false
      },
      "gpt-6.3-astra": {
        "index": 35,
        "id": "gpt-6.3-astra",
        "label": "GPT-6.3 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openai/models/gpt-6.3-astra.toml",
        "deprecated": false
      },
      "gpt-daybreak-blue-latest": {
        "index": 36,
        "id": "gpt-daybreak-blue-latest",
        "label": "Daybreak Blue",
        "group": "gpt-sol",
        "sourceFile": "providers/openai/models/gpt-daybreak-blue-latest.toml",
        "deprecated": true
      },
      "gpt-daybreak-red-latest": {
        "index": 37,
        "id": "gpt-daybreak-red-latest",
        "label": "Daybreak Red",
        "group": "gpt",
        "sourceFile": "providers/openai/models/gpt-daybreak-red-latest.toml",
        "deprecated": true
      },
      "gpt-image-2": {
        "index": 38,
        "id": "gpt-image-2",
        "label": "gpt-image-2",
        "group": "gpt-image",
        "sourceFile": "providers/openai/models/gpt-image-2.toml",
        "deprecated": true
      },
      "o3": {
        "index": 39,
        "id": "o3",
        "label": "o3",
        "group": "o",
        "sourceFile": "providers/openai/models/o3.toml",
        "deprecated": true
      },
      "o3-pro": {
        "index": 40,
        "id": "o3-pro",
        "label": "o3-pro",
        "group": "o-pro",
        "sourceFile": "providers/openai/models/o3-pro.toml",
        "deprecated": true
      },
      "text-embedding-3-large": {
        "index": 41,
        "id": "text-embedding-3-large",
        "label": "text-embedding-3-large",
        "group": "text-embedding",
        "sourceFile": "providers/openai/models/text-embedding-3-large.toml",
        "deprecated": false
      },
      "text-embedding-3-small": {
        "index": 42,
        "id": "text-embedding-3-small",
        "label": "text-embedding-3-small",
        "group": "text-embedding",
        "sourceFile": "providers/openai/models/text-embedding-3-small.toml",
        "deprecated": false
      },
      "text-embedding-ada-002": {
        "index": 43,
        "id": "text-embedding-ada-002",
        "label": "text-embedding-ada-002",
        "group": "text-embedding",
        "sourceFile": "providers/openai/models/text-embedding-ada-002.toml",
        "deprecated": false
      }
    },
    "anthropic": {
      "claude-fable-5": {
        "index": 0,
        "id": "claude-fable-5",
        "label": "Claude Fable 5",
        "group": "claude-fable",
        "sourceFile": "providers/anthropic/models/claude-fable-5.toml",
        "deprecated": false
      },
      "claude-fable-5-1": {
        "index": 1,
        "id": "claude-fable-5-1",
        "label": "Claude Fable 5.1",
        "group": "claude-fable",
        "sourceFile": "providers/anthropic/models/claude-fable-5-1.toml",
        "deprecated": false
      },
      "claude-fable-5-2": {
        "index": 2,
        "id": "claude-fable-5-2",
        "label": "Claude Fable 5.2",
        "group": "claude-fable",
        "sourceFile": "providers/anthropic/models/claude-fable-5-2.toml",
        "deprecated": false
      },
      "claude-haiku-4-5": {
        "index": 3,
        "id": "claude-haiku-4-5",
        "label": "Claude Haiku 4.5 (latest)",
        "group": "claude-haiku",
        "sourceFile": "providers/anthropic/models/claude-haiku-4-5.toml",
        "deprecated": false
      },
      "claude-haiku-4-5-20251001": {
        "index": 4,
        "id": "claude-haiku-4-5-20251001",
        "label": "Claude Haiku 4.5",
        "group": "claude-haiku",
        "sourceFile": "providers/anthropic/models/claude-haiku-4-5-20251001.toml",
        "deprecated": false
      },
      "claude-haiku-5-5": {
        "index": 5,
        "id": "claude-haiku-5-5",
        "label": "Claude Haiku 5.5",
        "group": "claude-haiku",
        "sourceFile": "providers/anthropic/models/claude-haiku-5-5.toml",
        "deprecated": false
      },
      "claude-opus-4-5": {
        "index": 6,
        "id": "claude-opus-4-5",
        "label": "Claude Opus 4.5 (latest)",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-4-5.toml",
        "deprecated": true
      },
      "claude-opus-4-5-20251101": {
        "index": 7,
        "id": "claude-opus-4-5-20251101",
        "label": "Claude Opus 4.5",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-4-5-20251101.toml",
        "deprecated": true
      },
      "claude-opus-4-6": {
        "index": 8,
        "id": "claude-opus-4-6",
        "label": "Claude Opus 4.6",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-4-6.toml",
        "deprecated": false
      },
      "claude-opus-4-7": {
        "index": 9,
        "id": "claude-opus-4-7",
        "label": "Claude Opus 4.7",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-4-7.toml",
        "deprecated": false
      },
      "claude-opus-4-8": {
        "index": 10,
        "id": "claude-opus-4-8",
        "label": "Claude Opus 4.8",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-4-8.toml",
        "deprecated": false
      },
      "claude-opus-5": {
        "index": 11,
        "id": "claude-opus-5",
        "label": "Claude Opus 5",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-5.toml",
        "deprecated": false
      },
      "claude-opus-5-5": {
        "index": 12,
        "id": "claude-opus-5-5",
        "label": "Claude Opus 5.5",
        "group": "claude-opus",
        "sourceFile": "providers/anthropic/models/claude-opus-5-5.toml",
        "deprecated": false
      },
      "claude-sonnet-4-6": {
        "index": 13,
        "id": "claude-sonnet-4-6",
        "label": "Claude Sonnet 4.6",
        "group": "claude-sonnet",
        "sourceFile": "providers/anthropic/models/claude-sonnet-4-6.toml",
        "deprecated": false
      },
      "claude-sonnet-5": {
        "index": 14,
        "id": "claude-sonnet-5",
        "label": "Claude Sonnet 5",
        "group": "claude-sonnet",
        "sourceFile": "providers/anthropic/models/claude-sonnet-5.toml",
        "deprecated": false
      },
      "claude-sonnet-5-5": {
        "index": 15,
        "id": "claude-sonnet-5-5",
        "label": "Claude Sonnet 5.5",
        "group": "claude-sonnet",
        "sourceFile": "providers/anthropic/models/claude-sonnet-5-5.toml",
        "deprecated": false
      }
    },
    "gemini": {
      "deep-research-max-preview-04-2026": {
        "index": 0,
        "id": "deep-research-max-preview-04-2026",
        "label": "Deep Research Max Preview (Apr-21-2026)",
        "group": "gemini-deep-research-max",
        "sourceFile": "providers/google/models/deep-research-max-preview-04-2026.toml",
        "deprecated": false
      },
      "deep-research-preview-04-2026": {
        "index": 1,
        "id": "deep-research-preview-04-2026",
        "label": "Deep Research Preview (Apr-21-2026)",
        "group": "gemini-deep-research",
        "sourceFile": "providers/google/models/deep-research-preview-04-2026.toml",
        "deprecated": false
      },
      "gemini-2.5-flash": {
        "index": 2,
        "id": "gemini-2.5-flash",
        "label": "Gemini 2.5 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-2.5-flash.toml",
        "deprecated": true
      },
      "gemini-2.5-flash-image": {
        "index": 3,
        "id": "gemini-2.5-flash-image",
        "label": "Nano Banana",
        "group": "nano-banana",
        "sourceFile": "providers/google/models/gemini-2.5-flash-image.toml",
        "deprecated": true
      },
      "gemini-2.5-flash-lite": {
        "index": 4,
        "id": "gemini-2.5-flash-lite",
        "label": "Gemini 2.5 Flash-Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/google/models/gemini-2.5-flash-lite.toml",
        "deprecated": false
      },
      "gemini-2.5-flash-preview-tts": {
        "index": 5,
        "id": "gemini-2.5-flash-preview-tts",
        "label": "Gemini 2.5 Flash Preview TTS",
        "group": "gemini-tts-flash",
        "sourceFile": "providers/google/models/gemini-2.5-flash-preview-tts.toml",
        "deprecated": true
      },
      "gemini-2.5-pro": {
        "index": 6,
        "id": "gemini-2.5-pro",
        "label": "Gemini 2.5 Pro",
        "group": "gemini-pro",
        "sourceFile": "providers/google/models/gemini-2.5-pro.toml",
        "deprecated": true
      },
      "gemini-2.5-pro-preview-tts": {
        "index": 7,
        "id": "gemini-2.5-pro-preview-tts",
        "label": "Gemini 2.5 Pro Preview TTS",
        "group": "gemini-tts-pro",
        "sourceFile": "providers/google/models/gemini-2.5-pro-preview-tts.toml",
        "deprecated": true
      },
      "gemini-3-flash-preview": {
        "index": 8,
        "id": "gemini-3-flash-preview",
        "label": "Gemini 3 Flash Preview",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-3-flash-preview.toml",
        "deprecated": false
      },
      "gemini-3-pro-image": {
        "index": 9,
        "id": "gemini-3-pro-image",
        "label": "Nano Banana Pro",
        "group": "nano-banana-pro",
        "sourceFile": "providers/google/models/gemini-3-pro-image.toml",
        "deprecated": false
      },
      "gemini-3.1-flash-image": {
        "index": 10,
        "id": "gemini-3.1-flash-image",
        "label": "Nano Banana 2",
        "group": "nano-banana",
        "sourceFile": "providers/google/models/gemini-3.1-flash-image.toml",
        "deprecated": true
      },
      "gemini-3.1-flash-lite": {
        "index": 11,
        "id": "gemini-3.1-flash-lite",
        "label": "Gemini 3.1 Flash Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/google/models/gemini-3.1-flash-lite.toml",
        "deprecated": true
      },
      "gemini-3.1-flash-lite-image": {
        "index": 12,
        "id": "gemini-3.1-flash-lite-image",
        "label": "Nano Banana 2 Lite",
        "group": "nano-banana-lite",
        "sourceFile": "providers/google/models/gemini-3.1-flash-lite-image.toml",
        "deprecated": false
      },
      "gemini-3.1-flash-live-preview": {
        "index": 13,
        "id": "gemini-3.1-flash-live-preview",
        "label": "Gemini 3.1 Flash Live Preview",
        "group": "gemini-live",
        "sourceFile": "providers/google/models/gemini-3.1-flash-live-preview.toml",
        "deprecated": false
      },
      "gemini-3.1-flash-tts-preview": {
        "index": 14,
        "id": "gemini-3.1-flash-tts-preview",
        "label": "Gemini 3.1 Flash TTS Preview",
        "group": "gemini-tts-flash",
        "sourceFile": "providers/google/models/gemini-3.1-flash-tts-preview.toml",
        "deprecated": true
      },
      "gemini-3.1-pro-preview": {
        "index": 15,
        "id": "gemini-3.1-pro-preview",
        "label": "Gemini 3.1 Pro Preview",
        "group": "gemini-pro",
        "sourceFile": "providers/google/models/gemini-3.1-pro-preview.toml",
        "deprecated": false
      },
      "gemini-3.1-pro-preview-customtools": {
        "index": 16,
        "id": "gemini-3.1-pro-preview-customtools",
        "label": "Gemini 3.1 Pro Preview Custom Tools",
        "group": "gemini-pro",
        "sourceFile": "providers/google/models/gemini-3.1-pro-preview-customtools.toml",
        "deprecated": false
      },
      "gemini-3.5-flash": {
        "index": 17,
        "id": "gemini-3.5-flash",
        "label": "Gemini 3.5 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-3.5-flash.toml",
        "deprecated": true
      },
      "gemini-3.5-flash-lite": {
        "index": 18,
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/google/models/gemini-3.5-flash-lite.toml",
        "deprecated": false
      },
      "gemini-3.5-live-translate-preview": {
        "index": 19,
        "id": "gemini-3.5-live-translate-preview",
        "label": "Gemini 3.5 Live Translate Preview",
        "group": "gemini-live-translate",
        "sourceFile": "providers/google/models/gemini-3.5-live-translate-preview.toml",
        "deprecated": false
      },
      "gemini-3.6-flash": {
        "index": 20,
        "id": "gemini-3.6-flash",
        "label": "Gemini 3.6 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-3.6-flash.toml",
        "deprecated": false
      },
      "gemini-3.7-flash": {
        "index": 21,
        "id": "gemini-3.7-flash",
        "label": "Gemini 3.7 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-3.7-flash.toml",
        "deprecated": true
      },
      "gemini-3.8-flash": {
        "index": 22,
        "id": "gemini-3.8-flash",
        "label": "Gemini 3.8 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-3.8-flash.toml",
        "deprecated": false
      },
      "gemini-4-argon": {
        "index": 23,
        "id": "gemini-4-argon",
        "label": "Gemini 4 Argon",
        "group": "gemini",
        "sourceFile": "providers/google/models/gemini-4-argon.toml",
        "deprecated": true
      },
      "gemini-4-carbon": {
        "index": 24,
        "id": "gemini-4-carbon",
        "label": "Gemini 4 Carbon",
        "group": "gemini",
        "sourceFile": "providers/google/models/gemini-4-carbon.toml",
        "deprecated": false
      },
      "gemini-4-hydrogen": {
        "index": 25,
        "id": "gemini-4-hydrogen",
        "label": "Gemini 4 Hydrogen",
        "group": "gemini",
        "sourceFile": "providers/google/models/gemini-4-hydrogen.toml",
        "deprecated": false
      },
      "gemini-4-neon": {
        "index": 26,
        "id": "gemini-4-neon",
        "label": "Gemini 4 Neon",
        "group": "gemini",
        "sourceFile": "providers/google/models/gemini-4-neon.toml",
        "deprecated": false
      },
      "gemini-embedding-001": {
        "index": 27,
        "id": "gemini-embedding-001",
        "label": "Gemini Embedding 001",
        "group": "gemini-embedding",
        "sourceFile": "providers/google/models/gemini-embedding-001.toml",
        "deprecated": true
      },
      "gemini-embedding-2": {
        "index": 28,
        "id": "gemini-embedding-2",
        "label": "Gemini Embedding 2",
        "group": "gemini-embedding",
        "sourceFile": "providers/google/models/gemini-embedding-2.toml",
        "deprecated": false
      },
      "gemini-flash-latest": {
        "index": 29,
        "id": "gemini-flash-latest",
        "label": "Gemini Flash Latest",
        "group": "gemini-flash",
        "sourceFile": "providers/google/models/gemini-flash-latest.toml",
        "deprecated": false
      },
      "gemini-flash-lite-latest": {
        "index": 30,
        "id": "gemini-flash-lite-latest",
        "label": "Gemini Flash-Lite Latest",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/google/models/gemini-flash-lite-latest.toml",
        "deprecated": false
      },
      "gemini-pro-latest": {
        "index": 31,
        "id": "gemini-pro-latest",
        "label": "Gemini Pro Latest",
        "group": "gemini-pro",
        "sourceFile": "providers/google/models/gemini-pro-latest.toml",
        "deprecated": false
      },
      "gemma-4-26b-a4b-it": {
        "index": 32,
        "id": "gemma-4-26b-a4b-it",
        "label": "Gemma 4 26B A4B IT",
        "group": "gemma",
        "sourceFile": "providers/google/models/gemma-4-26b-a4b-it.toml",
        "deprecated": false
      },
      "gemma-4-31b-it": {
        "index": 33,
        "id": "gemma-4-31b-it",
        "label": "Gemma 4 31B IT",
        "group": "gemma",
        "sourceFile": "providers/google/models/gemma-4-31b-it.toml",
        "deprecated": false
      },
      "lyria-3-clip-preview": {
        "index": 34,
        "id": "lyria-3-clip-preview",
        "label": "Lyria 3 Clip Preview",
        "group": "lyria-clip",
        "sourceFile": "providers/google/models/lyria-3-clip-preview.toml",
        "deprecated": false
      },
      "lyria-3-pro-preview": {
        "index": 35,
        "id": "lyria-3-pro-preview",
        "label": "Lyria 3 Pro Preview",
        "group": "lyria-pro",
        "sourceFile": "providers/google/models/lyria-3-pro-preview.toml",
        "deprecated": false
      }
    },
    "moonshot": {
      "kimi-k2.6": {
        "index": 0,
        "id": "kimi-k2.6",
        "label": "Kimi K2.6",
        "group": "kimi",
        "sourceFile": "providers/moonshotai/models/kimi-k2.6.toml",
        "deprecated": true
      },
      "kimi-k2.7-code": {
        "index": 1,
        "id": "kimi-k2.7-code",
        "label": "Kimi K2.7 Code",
        "group": "kimi-code",
        "sourceFile": "providers/moonshotai/models/kimi-k2.7-code.toml",
        "deprecated": true
      },
      "kimi-k2.7-code-highspeed": {
        "index": 2,
        "id": "kimi-k2.7-code-highspeed",
        "label": "Kimi K2.7 Code HighSpeed",
        "group": "kimi-code",
        "sourceFile": "providers/moonshotai/models/kimi-k2.7-code-highspeed.toml",
        "deprecated": true
      },
      "kimi-k3": {
        "index": 3,
        "id": "kimi-k3",
        "label": "Kimi K3",
        "group": "kimi",
        "sourceFile": "providers/moonshotai/models/kimi-k3.toml",
        "deprecated": false
      },
      "kimi-k3.1-pro": {
        "index": 4,
        "id": "kimi-k3.1-pro",
        "label": "Kimi K3.1 Pro",
        "group": "kimi-pro",
        "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro.toml",
        "deprecated": false
      },
      "kimi-k3.1-pro-highspeed": {
        "index": 5,
        "id": "kimi-k3.1-pro-highspeed",
        "label": "Kimi K3.1 Pro Highspeed",
        "group": "kimi-pro",
        "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro-highspeed.toml",
        "deprecated": false
      }
    },
    "grok": {
      "grok-4.20-0309-non-reasoning": {
        "index": 0,
        "id": "grok-4.20-0309-non-reasoning",
        "label": "Grok 4.20 (Non-Reasoning)",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.20-0309-non-reasoning.toml",
        "deprecated": false
      },
      "grok-4.20-0309-reasoning": {
        "index": 1,
        "id": "grok-4.20-0309-reasoning",
        "label": "Grok 4.20 (Reasoning)",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.20-0309-reasoning.toml",
        "deprecated": false
      },
      "grok-4.20-multi-agent-0309": {
        "index": 2,
        "id": "grok-4.20-multi-agent-0309",
        "label": "Grok 4.20 Multi-Agent",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.20-multi-agent-0309.toml",
        "deprecated": false
      },
      "grok-4.3": {
        "index": 3,
        "id": "grok-4.3",
        "label": "Grok 4.3",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.3.toml",
        "deprecated": false
      },
      "grok-4.5": {
        "index": 4,
        "id": "grok-4.5",
        "label": "Grok 4.5",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.5.toml",
        "deprecated": false
      },
      "grok-4.6": {
        "index": 5,
        "id": "grok-4.6",
        "label": "Grok 4.6",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.6.toml",
        "deprecated": false
      },
      "grok-4.7": {
        "index": 6,
        "id": "grok-4.7",
        "label": "Grok 4.7",
        "group": "grok",
        "sourceFile": "providers/xai/models/grok-4.7.toml",
        "deprecated": false
      },
      "grok-imagine-image": {
        "index": 7,
        "id": "grok-imagine-image",
        "label": "Grok Imagine Image",
        "group": "grok-imagine-image",
        "sourceFile": "providers/xai/models/grok-imagine-image.toml",
        "deprecated": false
      },
      "grok-imagine-video": {
        "index": 8,
        "id": "grok-imagine-video",
        "label": "Grok Imagine Video",
        "group": "grok-imagine-video",
        "sourceFile": "providers/xai/models/grok-imagine-video.toml",
        "deprecated": false
      },
      "grok-imagine-video-1.5": {
        "index": 9,
        "id": "grok-imagine-video-1.5",
        "label": "Grok Imagine Video 1.5",
        "group": "grok-imagine-video",
        "sourceFile": "providers/xai/models/grok-imagine-video-1.5.toml",
        "deprecated": false
      },
      "grok-imagine-video-1.5-lite": {
        "index": 10,
        "id": "grok-imagine-video-1.5-lite",
        "label": "Grok Imagine Video 1.5 Lite",
        "group": "grok-imagine-video-lite",
        "sourceFile": "providers/xai/models/grok-imagine-video-1.5-lite.toml",
        "deprecated": false
      }
    },
    "groq": {
      "allam-2-7b": {
        "index": 0,
        "id": "allam-2-7b",
        "label": "ALLaM-2-7b",
        "group": "allam",
        "sourceFile": "providers/groq/models/allam-2-7b.toml",
        "deprecated": false
      },
      "canopylabs/orpheus-arabic-saudi": {
        "index": 1,
        "id": "canopylabs/orpheus-arabic-saudi",
        "label": "Canopy Labs Orpheus Arabic Saudi",
        "group": "orpheus",
        "sourceFile": "providers/groq/models/canopylabs/orpheus-arabic-saudi.toml",
        "deprecated": false
      },
      "canopylabs/orpheus-v1-english": {
        "index": 2,
        "id": "canopylabs/orpheus-v1-english",
        "label": "Canopy Labs Orpheus V1 English",
        "group": "orpheus",
        "sourceFile": "providers/groq/models/canopylabs/orpheus-v1-english.toml",
        "deprecated": false
      },
      "llama-3.1-8b-instant": {
        "index": 3,
        "id": "llama-3.1-8b-instant",
        "label": "Llama 3.1 8B",
        "group": "llama",
        "sourceFile": "providers/groq/models/llama-3.1-8b-instant.toml",
        "deprecated": true
      },
      "llama-3.3-70b-versatile": {
        "index": 4,
        "id": "llama-3.3-70b-versatile",
        "label": "Llama 3.3 70B",
        "group": "llama",
        "sourceFile": "providers/groq/models/llama-3.3-70b-versatile.toml",
        "deprecated": true
      },
      "meta-llama/llama-prompt-guard-2-22m": {
        "index": 5,
        "id": "meta-llama/llama-prompt-guard-2-22m",
        "label": "Llama Prompt Guard 2 22M",
        "group": "llama-prompt-guard",
        "sourceFile": "providers/groq/models/meta-llama/llama-prompt-guard-2-22m.toml",
        "deprecated": false
      },
      "meta-llama/llama-prompt-guard-2-86m": {
        "index": 6,
        "id": "meta-llama/llama-prompt-guard-2-86m",
        "label": "Prompt Guard 2 86M",
        "group": "llama-prompt-guard",
        "sourceFile": "providers/groq/models/meta-llama/llama-prompt-guard-2-86m.toml",
        "deprecated": false
      },
      "openai/gpt-oss-120b": {
        "index": 7,
        "id": "openai/gpt-oss-120b",
        "label": "GPT OSS 120B",
        "group": "gpt-oss",
        "sourceFile": "providers/groq/models/openai/gpt-oss-120b.toml",
        "deprecated": false
      },
      "openai/gpt-oss-20b": {
        "index": 8,
        "id": "openai/gpt-oss-20b",
        "label": "GPT OSS 20B",
        "group": "gpt-oss",
        "sourceFile": "providers/groq/models/openai/gpt-oss-20b.toml",
        "deprecated": false
      },
      "openai/gpt-oss-safeguard-20b": {
        "index": 9,
        "id": "openai/gpt-oss-safeguard-20b",
        "label": "Safety GPT OSS 20B",
        "group": "gpt-oss-safeguard",
        "sourceFile": "providers/groq/models/openai/gpt-oss-safeguard-20b.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-27b": {
        "index": 10,
        "id": "qwen/qwen3.8-27b",
        "label": "Qwen3.8 27B",
        "group": "qwen",
        "sourceFile": "providers/groq/models/qwen/qwen3.8-27b.toml",
        "deprecated": false
      },
      "whisper-large-v3": {
        "index": 11,
        "id": "whisper-large-v3",
        "label": "Whisper",
        "group": "whisper",
        "sourceFile": "providers/groq/models/whisper-large-v3.toml",
        "deprecated": false
      },
      "whisper-large-v3-turbo": {
        "index": 12,
        "id": "whisper-large-v3-turbo",
        "label": "Whisper Large V3 Turbo",
        "group": "whisper",
        "sourceFile": "providers/groq/models/whisper-large-v3-turbo.toml",
        "deprecated": false
      }
    },
    "mistral": {
      "codestral-2508": {
        "index": 0,
        "id": "codestral-2508",
        "label": "Codestral 25.08",
        "group": "codestral",
        "sourceFile": "providers/mistral/models/codestral-2508.toml",
        "deprecated": true
      },
      "codestral-latest": {
        "index": 1,
        "id": "codestral-latest",
        "label": "Codestral (latest)",
        "group": "codestral",
        "sourceFile": "providers/mistral/models/codestral-latest.toml",
        "deprecated": true
      },
      "deepseek-v4-1-flash-1017": {
        "index": 2,
        "id": "deepseek-v4-1-flash-1017",
        "label": "DeepSeek V4.1 Flash 1017",
        "group": "deepseek-flash",
        "sourceFile": "providers/mistral/models/deepseek-v4-1-flash-1017.toml",
        "deprecated": false
      },
      "magistral-medium-latest": {
        "index": 3,
        "id": "magistral-medium-latest",
        "label": "Magistral Medium (latest)",
        "group": "magistral-medium",
        "sourceFile": "providers/mistral/models/magistral-medium-latest.toml",
        "deprecated": true
      },
      "ministral-14b-2512": {
        "index": 4,
        "id": "ministral-14b-2512",
        "label": "Ministral 3 14B",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-14b-2512.toml",
        "deprecated": false
      },
      "ministral-14b-latest": {
        "index": 5,
        "id": "ministral-14b-latest",
        "label": "Ministral 3 14B (latest)",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-14b-latest.toml",
        "deprecated": false
      },
      "ministral-3b-2512": {
        "index": 6,
        "id": "ministral-3b-2512",
        "label": "Ministral 3 3B",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-3b-2512.toml",
        "deprecated": false
      },
      "ministral-3b-latest": {
        "index": 7,
        "id": "ministral-3b-latest",
        "label": "Ministral 3 3B (latest)",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-3b-latest.toml",
        "deprecated": false
      },
      "ministral-8b-2512": {
        "index": 8,
        "id": "ministral-8b-2512",
        "label": "Ministral 3 8B",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-8b-2512.toml",
        "deprecated": false
      },
      "ministral-8b-latest": {
        "index": 9,
        "id": "ministral-8b-latest",
        "label": "Ministral 3 8B (latest)",
        "group": "ministral",
        "sourceFile": "providers/mistral/models/ministral-8b-latest.toml",
        "deprecated": false
      },
      "mistral-embed": {
        "index": 10,
        "id": "mistral-embed",
        "label": "Mistral Embed",
        "group": "mistral-embed",
        "sourceFile": "providers/mistral/models/mistral-embed.toml",
        "deprecated": false
      },
      "mistral-large-2512": {
        "index": 11,
        "id": "mistral-large-2512",
        "label": "Mistral Large 3",
        "group": "mistral-large",
        "sourceFile": "providers/mistral/models/mistral-large-2512.toml",
        "deprecated": true
      },
      "mistral-large-4": {
        "index": 12,
        "id": "mistral-large-4",
        "label": "Mistral Large 4",
        "group": "mistral-large",
        "sourceFile": "providers/mistral/models/mistral-large-4.toml",
        "deprecated": false
      },
      "mistral-large-latest": {
        "index": 13,
        "id": "mistral-large-latest",
        "label": "Mistral Large (latest)",
        "group": "mistral-large",
        "sourceFile": "providers/mistral/models/mistral-large-latest.toml",
        "deprecated": false
      },
      "mistral-medium-2604": {
        "index": 14,
        "id": "mistral-medium-2604",
        "label": "Mistral Medium 3.5",
        "group": "mistral-medium",
        "sourceFile": "providers/mistral/models/mistral-medium-2604.toml",
        "deprecated": true
      },
      "mistral-medium-latest": {
        "index": 15,
        "id": "mistral-medium-latest",
        "label": "Mistral Medium (latest)",
        "group": "mistral-medium",
        "sourceFile": "providers/mistral/models/mistral-medium-latest.toml",
        "deprecated": true
      },
      "mistral-small-2603": {
        "index": 16,
        "id": "mistral-small-2603",
        "label": "Mistral Small 4",
        "group": "mistral-small",
        "sourceFile": "providers/mistral/models/mistral-small-2603.toml",
        "deprecated": false
      },
      "mistral-small-latest": {
        "index": 17,
        "id": "mistral-small-latest",
        "label": "Mistral Small (latest)",
        "group": "mistral-small",
        "sourceFile": "providers/mistral/models/mistral-small-latest.toml",
        "deprecated": false
      },
      "voxtral-mini-latest": {
        "index": 18,
        "id": "voxtral-mini-latest",
        "label": "Voxtral Mini (latest)",
        "group": "voxtral-transcribe",
        "sourceFile": "providers/mistral/models/voxtral-mini-latest.toml",
        "deprecated": true
      },
      "voxtral-mini-tts-latest": {
        "index": 19,
        "id": "voxtral-mini-tts-latest",
        "label": "Voxtral Mini TTS (latest)",
        "group": "voxtral-tts",
        "sourceFile": "providers/mistral/models/voxtral-mini-tts-latest.toml",
        "deprecated": true
      },
      "voxtral-small-2507": {
        "index": 20,
        "id": "voxtral-small-2507",
        "label": "Voxtral Small",
        "group": "voxtral-small",
        "sourceFile": "providers/mistral/models/voxtral-small-2507.toml",
        "deprecated": false
      },
      "voxtral-small-latest": {
        "index": 21,
        "id": "voxtral-small-latest",
        "label": "Voxtral Small (latest)",
        "group": "voxtral-small",
        "sourceFile": "providers/mistral/models/voxtral-small-latest.toml",
        "deprecated": false
      },
      "zai-glm-5-3": {
        "index": 22,
        "id": "zai-glm-5-3",
        "label": "GLM-5.3",
        "group": "glm",
        "sourceFile": "providers/mistral/models/zai-glm-5-3.toml",
        "deprecated": false
      },
      "zai-glm-5-3-flash": {
        "index": 23,
        "id": "zai-glm-5-3-flash",
        "label": "GLM-5.3-Flash",
        "group": "glm-flash",
        "sourceFile": "providers/mistral/models/zai-glm-5-3-flash.toml",
        "deprecated": false
      },
      "zai-glm-5-4": {
        "index": 24,
        "id": "zai-glm-5-4",
        "label": "GLM-5.4",
        "group": "glm",
        "sourceFile": "providers/mistral/models/zai-glm-5-4.toml",
        "deprecated": false
      }
    },
    "deepseek": {
      "deepseek-flash": {
        "index": 0,
        "id": "deepseek-flash",
        "label": "DeepSeek V4.1 Flash 1017",
        "group": "deepseek-flash",
        "sourceFile": "providers/deepseek/models/deepseek-flash.toml",
        "deprecated": false
      },
      "deepseek-v4-flash": {
        "index": 1,
        "id": "deepseek-v4-flash",
        "label": "DeepSeek V4 Flash",
        "group": "deepseek-flash",
        "sourceFile": "providers/deepseek/models/deepseek-v4-flash.toml",
        "deprecated": true
      },
      "deepseek-v4-flash-vision-exp": {
        "index": 2,
        "id": "deepseek-v4-flash-vision-exp",
        "label": "DeepSeek V4 Flash Vision Exp",
        "group": "deepseek-flash",
        "sourceFile": "providers/deepseek/models/deepseek-v4-flash-vision-exp.toml",
        "deprecated": true
      },
      "deepseek-v4-pro": {
        "index": 3,
        "id": "deepseek-v4-pro",
        "label": "DeepSeek V4 Pro",
        "group": "deepseek-pro",
        "sourceFile": "providers/deepseek/models/deepseek-v4-pro.toml",
        "deprecated": false
      }
    },
    "perplexity": {
      "sonar": {
        "index": 0,
        "id": "sonar",
        "label": "Sonar",
        "group": "sonar",
        "sourceFile": "providers/perplexity/models/sonar.toml",
        "deprecated": true
      },
      "sonar-deep-research": {
        "index": 1,
        "id": "sonar-deep-research",
        "label": "Perplexity Sonar Deep Research",
        "group": "sonar-deep-research",
        "sourceFile": "providers/perplexity/models/sonar-deep-research.toml",
        "deprecated": true
      },
      "sonar-pro": {
        "index": 2,
        "id": "sonar-pro",
        "label": "Sonar Pro",
        "group": "sonar-pro",
        "sourceFile": "providers/perplexity/models/sonar-pro.toml",
        "deprecated": true
      },
      "sonar-reasoning-pro": {
        "index": 3,
        "id": "sonar-reasoning-pro",
        "label": "Sonar Reasoning Pro",
        "group": "sonar-reasoning-pro",
        "sourceFile": "providers/perplexity/models/sonar-reasoning-pro.toml",
        "deprecated": true
      }
    },
    "openrouter": {
      "~anthropic/claude-fable-latest": {
        "index": 0,
        "id": "~anthropic/claude-fable-latest",
        "label": "Claude Fable Latest",
        "group": "claude-fable",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-fable-latest.toml",
        "deprecated": false
      },
      "~anthropic/claude-haiku-latest": {
        "index": 1,
        "id": "~anthropic/claude-haiku-latest",
        "label": "Claude Haiku Latest",
        "group": "claude-haiku",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-haiku-latest.toml",
        "deprecated": false
      },
      "~anthropic/claude-opus-latest": {
        "index": 2,
        "id": "~anthropic/claude-opus-latest",
        "label": "Claude Opus Latest",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-opus-latest.toml",
        "deprecated": false
      },
      "~anthropic/claude-sonnet-latest": {
        "index": 3,
        "id": "~anthropic/claude-sonnet-latest",
        "label": "Claude Sonnet Latest",
        "group": "claude-sonnet",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-sonnet-latest.toml",
        "deprecated": false
      },
      "~deepseek/deepseek-flash-latest": {
        "index": 4,
        "id": "~deepseek/deepseek-flash-latest",
        "label": "DeepSeek Flash Latest",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-flash-latest.toml",
        "deprecated": false
      },
      "~deepseek/deepseek-flash-latest:tee": {
        "index": 5,
        "id": "~deepseek/deepseek-flash-latest:tee",
        "label": "DeepSeek Flash Latest (TEE)",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-flash-latest:tee.toml",
        "deprecated": false
      },
      "~deepseek/deepseek-pro-latest": {
        "index": 6,
        "id": "~deepseek/deepseek-pro-latest",
        "label": "DeepSeek Pro Latest",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-pro-latest.toml",
        "deprecated": false
      },
      "~deepseek/deepseek-v4-flash-latest": {
        "index": 7,
        "id": "~deepseek/deepseek-v4-flash-latest",
        "label": "DeepSeek V4 Flash Latest",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-v4-flash-latest.toml",
        "deprecated": false
      },
      "~google/gemini-carbon-latest": {
        "index": 8,
        "id": "~google/gemini-carbon-latest",
        "label": "Gemini Carbon Latest",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/~google/gemini-carbon-latest.toml",
        "deprecated": false
      },
      "~google/gemini-flash-latest": {
        "index": 9,
        "id": "~google/gemini-flash-latest",
        "label": "Gemini Flash Latest",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/~google/gemini-flash-latest.toml",
        "deprecated": false
      },
      "~google/gemini-hydrogen-latest": {
        "index": 10,
        "id": "~google/gemini-hydrogen-latest",
        "label": "Gemini Hydrogen Latest",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/~google/gemini-hydrogen-latest.toml",
        "deprecated": false
      },
      "~google/gemini-neon-latest": {
        "index": 11,
        "id": "~google/gemini-neon-latest",
        "label": "Gemini Neon Latest",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/~google/gemini-neon-latest.toml",
        "deprecated": false
      },
      "~google/gemini-pro-latest": {
        "index": 12,
        "id": "~google/gemini-pro-latest",
        "label": "Gemini Pro Latest",
        "group": "gemini-pro",
        "sourceFile": "providers/openrouter/models/~google/gemini-pro-latest.toml",
        "deprecated": false
      },
      "~moonshotai/kimi-latest": {
        "index": 13,
        "id": "~moonshotai/kimi-latest",
        "label": "Kimi Latest",
        "group": "kimi",
        "sourceFile": "providers/openrouter/models/~moonshotai/kimi-latest.toml",
        "deprecated": false
      },
      "~moonshotai/kimi-pro-latest": {
        "index": 14,
        "id": "~moonshotai/kimi-pro-latest",
        "label": "Kimi Pro Latest",
        "group": "kimi-pro",
        "sourceFile": "providers/openrouter/models/~moonshotai/kimi-pro-latest.toml",
        "deprecated": false
      },
      "~openai/gpt-astra-latest": {
        "index": 15,
        "id": "~openai/gpt-astra-latest",
        "label": "GPT Astra Latest",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/~openai/gpt-astra-latest.toml",
        "deprecated": false
      },
      "~openai/gpt-luna-latest": {
        "index": 16,
        "id": "~openai/gpt-luna-latest",
        "label": "GPT Luna Latest",
        "group": "gpt-luna",
        "sourceFile": "providers/openrouter/models/~openai/gpt-luna-latest.toml",
        "deprecated": false
      },
      "~openai/gpt-mini-latest": {
        "index": 17,
        "id": "~openai/gpt-mini-latest",
        "label": "GPT Mini Latest",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/~openai/gpt-mini-latest.toml",
        "deprecated": false
      },
      "~openai/gpt-sol-latest": {
        "index": 18,
        "id": "~openai/gpt-sol-latest",
        "label": "GPT Sol Latest",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/~openai/gpt-sol-latest.toml",
        "deprecated": false
      },
      "~openai/gpt-terra-latest": {
        "index": 19,
        "id": "~openai/gpt-terra-latest",
        "label": "GPT Terra Latest",
        "group": "gpt-terra",
        "sourceFile": "providers/openrouter/models/~openai/gpt-terra-latest.toml",
        "deprecated": false
      },
      "~x-ai/grok-latest": {
        "index": 20,
        "id": "~x-ai/grok-latest",
        "label": "Grok Latest",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/~x-ai/grok-latest.toml",
        "deprecated": false
      },
      "~z-ai/glm-flash-latest": {
        "index": 21,
        "id": "~z-ai/glm-flash-latest",
        "label": "GLM Flash Latest",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-flash-latest.toml",
        "deprecated": false
      },
      "~z-ai/glm-flash-latest:tee": {
        "index": 22,
        "id": "~z-ai/glm-flash-latest:tee",
        "label": "GLM Flash Latest (TEE)",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-flash-latest:tee.toml",
        "deprecated": false
      },
      "~z-ai/glm-latest": {
        "index": 23,
        "id": "~z-ai/glm-latest",
        "label": "GLM Latest",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-latest.toml",
        "deprecated": false
      },
      "aion-labs/aion-2.0": {
        "index": 24,
        "id": "aion-labs/aion-2.0",
        "label": "Aion-2.0",
        "group": "aion",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-2.0.toml",
        "deprecated": false
      },
      "aion-labs/aion-3.0": {
        "index": 25,
        "id": "aion-labs/aion-3.0",
        "label": "Aion-3.0",
        "group": "aion",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.0.toml",
        "deprecated": false
      },
      "aion-labs/aion-3.0-mini": {
        "index": 26,
        "id": "aion-labs/aion-3.0-mini",
        "label": "Aion-3.0-Mini",
        "group": "aion-mini",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.0-mini.toml",
        "deprecated": false
      },
      "aion-labs/aion-3.5": {
        "index": 27,
        "id": "aion-labs/aion-3.5",
        "label": "Aion 3.5",
        "group": "aion",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.5.toml",
        "deprecated": false
      },
      "aion-labs/aion-3.5-mini": {
        "index": 28,
        "id": "aion-labs/aion-3.5-mini",
        "label": "Aion 3.5 Mini",
        "group": "aion",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.5-mini.toml",
        "deprecated": false
      },
      "aion-labs/aion-rp-llama-3.1-8b": {
        "index": 29,
        "id": "aion-labs/aion-rp-llama-3.1-8b",
        "label": "Aion-RP 1.0 (8B)",
        "group": "aion-rp",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-rp-llama-3.1-8b.toml",
        "deprecated": false
      },
      "amazon/ergo-1.0": {
        "index": 30,
        "id": "amazon/ergo-1.0",
        "label": "Ergo 1.0",
        "group": "ergo",
        "sourceFile": "providers/openrouter/models/amazon/ergo-1.0.toml",
        "deprecated": false
      },
      "amazon/ergo-1.0:tee": {
        "index": 31,
        "id": "amazon/ergo-1.0:tee",
        "label": "Amazon Ergo (TEE)",
        "group": "ergo",
        "sourceFile": "providers/openrouter/models/amazon/ergo-1.0:tee.toml",
        "deprecated": false
      },
      "amazon/nova-2-lite-v1": {
        "index": 32,
        "id": "amazon/nova-2-lite-v1",
        "label": "Nova 2 Lite",
        "group": "nova-lite",
        "sourceFile": "providers/openrouter/models/amazon/nova-2-lite-v1.toml",
        "deprecated": false
      },
      "amazon/nova-lite-v1": {
        "index": 33,
        "id": "amazon/nova-lite-v1",
        "label": "Nova Lite 1.0",
        "group": "nova-lite",
        "sourceFile": "providers/openrouter/models/amazon/nova-lite-v1.toml",
        "deprecated": false
      },
      "amazon/nova-micro-v1": {
        "index": 34,
        "id": "amazon/nova-micro-v1",
        "label": "Nova Micro 1.0",
        "group": "nova-micro",
        "sourceFile": "providers/openrouter/models/amazon/nova-micro-v1.toml",
        "deprecated": false
      },
      "amazon/nova-pro-v1": {
        "index": 35,
        "id": "amazon/nova-pro-v1",
        "label": "Nova Pro 1.0",
        "group": "nova-pro",
        "sourceFile": "providers/openrouter/models/amazon/nova-pro-v1.toml",
        "deprecated": false
      },
      "anthropic/claude-fable-5": {
        "index": 36,
        "id": "anthropic/claude-fable-5",
        "label": "Claude Fable 5",
        "group": "claude-fable",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.toml",
        "deprecated": false
      },
      "anthropic/claude-fable-5.1": {
        "index": 37,
        "id": "anthropic/claude-fable-5.1",
        "label": "Claude Fable 5.1",
        "group": "claude-fable",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.1.toml",
        "deprecated": false
      },
      "anthropic/claude-fable-5.2": {
        "index": 38,
        "id": "anthropic/claude-fable-5.2",
        "label": "Claude Fable 5.2",
        "group": "claude-fable",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.2.toml",
        "deprecated": false
      },
      "anthropic/claude-haiku-4.5": {
        "index": 39,
        "id": "anthropic/claude-haiku-4.5",
        "label": "Claude Haiku 4.5 (latest)",
        "group": "claude-haiku",
        "sourceFile": "providers/openrouter/models/anthropic/claude-haiku-4.5.toml",
        "deprecated": false
      },
      "anthropic/claude-haiku-5.5": {
        "index": 40,
        "id": "anthropic/claude-haiku-5.5",
        "label": "Claude Haiku 5.5",
        "group": "claude-haiku",
        "sourceFile": "providers/openrouter/models/anthropic/claude-haiku-5.5.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-4.1": {
        "index": 41,
        "id": "anthropic/claude-opus-4.1",
        "label": "Claude Opus 4.1 (latest)",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.1.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-4.5": {
        "index": 42,
        "id": "anthropic/claude-opus-4.5",
        "label": "Claude Opus 4.5 (latest)",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.5.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-4.6": {
        "index": 43,
        "id": "anthropic/claude-opus-4.6",
        "label": "Claude Opus 4.6",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.6.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-4.7": {
        "index": 44,
        "id": "anthropic/claude-opus-4.7",
        "label": "Claude Opus 4.7",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.7.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-4.8": {
        "index": 45,
        "id": "anthropic/claude-opus-4.8",
        "label": "Claude Opus 4.8",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.8.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-5": {
        "index": 46,
        "id": "anthropic/claude-opus-5",
        "label": "Claude Opus 5",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-5.toml",
        "deprecated": false
      },
      "anthropic/claude-opus-5.5": {
        "index": 47,
        "id": "anthropic/claude-opus-5.5",
        "label": "Claude Opus 5.5",
        "group": "claude-opus",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-5.5.toml",
        "deprecated": false
      },
      "anthropic/claude-sonnet-4.5": {
        "index": 48,
        "id": "anthropic/claude-sonnet-4.5",
        "label": "Claude Sonnet 4.5 (latest)",
        "group": "claude-sonnet",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-4.5.toml",
        "deprecated": false
      },
      "anthropic/claude-sonnet-4.6": {
        "index": 49,
        "id": "anthropic/claude-sonnet-4.6",
        "label": "Claude Sonnet 4.6",
        "group": "claude-sonnet",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-4.6.toml",
        "deprecated": false
      },
      "anthropic/claude-sonnet-5": {
        "index": 50,
        "id": "anthropic/claude-sonnet-5",
        "label": "Claude Sonnet 5",
        "group": "claude-sonnet",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-5.toml",
        "deprecated": false
      },
      "anthropic/claude-sonnet-5.5": {
        "index": 51,
        "id": "anthropic/claude-sonnet-5.5",
        "label": "Claude Sonnet 5.5",
        "group": "claude-sonnet",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-5.5.toml",
        "deprecated": false
      },
      "baidu/ernie-5.5-flash-preview": {
        "index": 52,
        "id": "baidu/ernie-5.5-flash-preview",
        "label": "ERNIE-5.5-Flash-Preview",
        "group": "ernie",
        "sourceFile": "providers/openrouter/models/baidu/ernie-5.5-flash-preview.toml",
        "deprecated": false
      },
      "baidu/ernie-light-dt-1.0-intl": {
        "index": 53,
        "id": "baidu/ernie-light-dt-1.0-intl",
        "label": "ERNIE-Light-DT-1.0",
        "group": "ernie",
        "sourceFile": "providers/openrouter/models/baidu/ernie-light-dt-1.0-intl.toml",
        "deprecated": false
      },
      "bytedance-seed/seed-2-1-turbo": {
        "index": 54,
        "id": "bytedance-seed/seed-2-1-turbo",
        "label": "Seed 2.1 Turbo",
        "group": "seed-turbo",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2-1-turbo.toml",
        "deprecated": false
      },
      "bytedance-seed/seed-2.0-lite": {
        "index": 55,
        "id": "bytedance-seed/seed-2.0-lite",
        "label": "Seed 2.0 Lite",
        "group": "seed-lite",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2.0-lite.toml",
        "deprecated": false
      },
      "bytedance-seed/seed-2.0-mini": {
        "index": 56,
        "id": "bytedance-seed/seed-2.0-mini",
        "label": "Seed 2.0 Mini",
        "group": "seed-mini",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2.0-mini.toml",
        "deprecated": false
      },
      "bytedance/ui-tars-1.5-7b": {
        "index": 57,
        "id": "bytedance/ui-tars-1.5-7b",
        "label": "UI-TARS 1.5 7B",
        "group": "ui-tars",
        "sourceFile": "providers/openrouter/models/bytedance/ui-tars-1.5-7b.toml",
        "deprecated": false
      },
      "cognitivecomputations/dolphin-mistral-24b-venice-edition": {
        "index": 58,
        "id": "cognitivecomputations/dolphin-mistral-24b-venice-edition",
        "label": "Uncensored",
        "group": "dolphin",
        "sourceFile": "providers/openrouter/models/cognitivecomputations/dolphin-mistral-24b-venice-edition.toml",
        "deprecated": false
      },
      "cohere/command-a": {
        "index": 59,
        "id": "cohere/command-a",
        "label": "Command A",
        "group": "command-a",
        "sourceFile": "providers/openrouter/models/cohere/command-a.toml",
        "deprecated": false
      },
      "cohere/command-a-plus": {
        "index": 60,
        "id": "cohere/command-a-plus",
        "label": "Command A+",
        "group": "command-a-plus",
        "sourceFile": "providers/openrouter/models/cohere/command-a-plus.toml",
        "deprecated": false
      },
      "cohere/command-r-08-2024": {
        "index": 61,
        "id": "cohere/command-r-08-2024",
        "label": "Command R",
        "group": "command-r",
        "sourceFile": "providers/openrouter/models/cohere/command-r-08-2024.toml",
        "deprecated": false
      },
      "cohere/command-r-plus-08-2024": {
        "index": 62,
        "id": "cohere/command-r-plus-08-2024",
        "label": "Command R+",
        "group": "command-r-plus",
        "sourceFile": "providers/openrouter/models/cohere/command-r-plus-08-2024.toml",
        "deprecated": false
      },
      "cohere/command-r7b-12-2024": {
        "index": 63,
        "id": "cohere/command-r7b-12-2024",
        "label": "Command R7B",
        "group": "command-r",
        "sourceFile": "providers/openrouter/models/cohere/command-r7b-12-2024.toml",
        "deprecated": false
      },
      "deepseek/deepseek-chat": {
        "index": 64,
        "id": "deepseek/deepseek-chat",
        "label": "DeepSeek Chat",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat.toml",
        "deprecated": false
      },
      "deepseek/deepseek-chat-v3-0324": {
        "index": 65,
        "id": "deepseek/deepseek-chat-v3-0324",
        "label": "DeepSeek V3 0324",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat-v3-0324.toml",
        "deprecated": false
      },
      "deepseek/deepseek-chat-v3.1": {
        "index": 66,
        "id": "deepseek/deepseek-chat-v3.1",
        "label": "DeepSeek V3.1",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat-v3.1.toml",
        "deprecated": false
      },
      "deepseek/deepseek-r1-0528": {
        "index": 67,
        "id": "deepseek/deepseek-r1-0528",
        "label": "DeepSeek R1 0528",
        "group": "deepseek-r",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-r1-0528.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v3.1-terminus": {
        "index": 68,
        "id": "deepseek/deepseek-v3.1-terminus",
        "label": "DeepSeek-V3.1-Terminus",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.1-terminus.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v3.2": {
        "index": 69,
        "id": "deepseek/deepseek-v3.2",
        "label": "DeepSeek V3.2",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.2.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v3.2-exp": {
        "index": 70,
        "id": "deepseek/deepseek-v3.2-exp",
        "label": "DeepSeek-V3.2-Exp",
        "group": "deepseek",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.2-exp.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4-flash": {
        "index": 71,
        "id": "deepseek/deepseek-v4-flash",
        "label": "DeepSeek V4 Flash",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4-flash-0731": {
        "index": 72,
        "id": "deepseek/deepseek-v4-flash-0731",
        "label": "DeepSeek V4 Flash 0731",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash-0731.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4-flash-vision-exp": {
        "index": 73,
        "id": "deepseek/deepseek-v4-flash-vision-exp",
        "label": "DeepSeek V4 Flash Vision Exp",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash-vision-exp.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4-pro": {
        "index": 74,
        "id": "deepseek/deepseek-v4-pro",
        "label": "DeepSeek V4 Pro",
        "group": "deepseek-pro",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-pro.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4-pro-0813": {
        "index": 75,
        "id": "deepseek/deepseek-v4-pro-0813",
        "label": "DeepSeek V4 Pro 0813",
        "group": "deepseek-pro",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-pro-0813.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4.1-flash": {
        "index": 76,
        "id": "deepseek/deepseek-v4.1-flash",
        "label": "DeepSeek V4.1 Flash",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4.1-flash-1017": {
        "index": 77,
        "id": "deepseek/deepseek-v4.1-flash-1017",
        "label": "DeepSeek V4.1 Flash 1017",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash-1017.toml",
        "deprecated": false
      },
      "deepseek/deepseek-v4.1-flash-1017:tee": {
        "index": 78,
        "id": "deepseek/deepseek-v4.1-flash-1017:tee",
        "label": "DeepSeek V4.1 Flash 1017 (TEE)",
        "group": "deepseek-flash",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash-1017:tee.toml",
        "deprecated": false
      },
      "elorian/glimpse": {
        "index": 79,
        "id": "elorian/glimpse",
        "label": "Glimpse",
        "group": "glimpse",
        "sourceFile": "providers/openrouter/models/elorian/glimpse.toml",
        "deprecated": false
      },
      "fireworks/ember-1": {
        "index": 80,
        "id": "fireworks/ember-1",
        "label": "Ember-1",
        "group": "ember",
        "sourceFile": "providers/openrouter/models/fireworks/ember-1.toml",
        "deprecated": false
      },
      "google/gemini-2.5-flash-image": {
        "index": 81,
        "id": "google/gemini-2.5-flash-image",
        "label": "Nano Banana",
        "group": "nano-banana",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-flash-image.toml",
        "deprecated": false
      },
      "google/gemini-2.5-flash-lite": {
        "index": 82,
        "id": "google/gemini-2.5-flash-lite",
        "label": "Gemini 2.5 Flash-Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-flash-lite.toml",
        "deprecated": false
      },
      "google/gemini-2.5-pro-preview": {
        "index": 83,
        "id": "google/gemini-2.5-pro-preview",
        "label": "Gemini 2.5 Pro Preview 06-05",
        "group": "gemini-pro",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-pro-preview.toml",
        "deprecated": false
      },
      "google/gemini-3-flash-preview": {
        "index": 84,
        "id": "google/gemini-3-flash-preview",
        "label": "Gemini 3 Flash Preview",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-3-flash-preview.toml",
        "deprecated": false
      },
      "google/gemini-3-pro-image": {
        "index": 85,
        "id": "google/gemini-3-pro-image",
        "label": "Nano Banana Pro",
        "group": "nano-banana-pro",
        "sourceFile": "providers/openrouter/models/google/gemini-3-pro-image.toml",
        "deprecated": false
      },
      "google/gemini-3-pro-image-preview": {
        "index": 86,
        "id": "google/gemini-3-pro-image-preview",
        "label": "Nano Banana Pro Preview",
        "group": "nano-banana-pro",
        "sourceFile": "providers/openrouter/models/google/gemini-3-pro-image-preview.toml",
        "deprecated": false
      },
      "google/gemini-3.1-flash-image": {
        "index": 87,
        "id": "google/gemini-3.1-flash-image",
        "label": "Nano Banana 2",
        "group": "nano-banana",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-image.toml",
        "deprecated": false
      },
      "google/gemini-3.1-flash-image-preview": {
        "index": 88,
        "id": "google/gemini-3.1-flash-image-preview",
        "label": "Nano Banana 2 Preview",
        "group": "nano-banana",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-image-preview.toml",
        "deprecated": false
      },
      "google/gemini-3.1-flash-lite": {
        "index": 89,
        "id": "google/gemini-3.1-flash-lite",
        "label": "Gemini 3.1 Flash Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite.toml",
        "deprecated": false
      },
      "google/gemini-3.1-flash-lite-image": {
        "index": 90,
        "id": "google/gemini-3.1-flash-lite-image",
        "label": "Nano Banana 2 Lite",
        "group": "nano-banana-lite",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite-image.toml",
        "deprecated": false
      },
      "google/gemini-3.1-flash-lite-preview": {
        "index": 91,
        "id": "google/gemini-3.1-flash-lite-preview",
        "label": "Gemini 3.1 Flash Lite Preview",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite-preview.toml",
        "deprecated": false
      },
      "google/gemini-3.1-pro-preview": {
        "index": 92,
        "id": "google/gemini-3.1-pro-preview",
        "label": "Gemini 3.1 Pro Preview",
        "group": "gemini-pro",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-pro-preview.toml",
        "deprecated": false
      },
      "google/gemini-3.1-pro-preview-customtools": {
        "index": 93,
        "id": "google/gemini-3.1-pro-preview-customtools",
        "label": "Gemini 3.1 Pro Preview Custom Tools",
        "group": "gemini-pro",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-pro-preview-customtools.toml",
        "deprecated": false
      },
      "google/gemini-3.5-flash": {
        "index": 94,
        "id": "google/gemini-3.5-flash",
        "label": "Gemini 3.5 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-3.5-flash.toml",
        "deprecated": false
      },
      "google/gemini-3.5-flash-lite": {
        "index": 95,
        "id": "google/gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash Lite",
        "group": "gemini-flash-lite",
        "sourceFile": "providers/openrouter/models/google/gemini-3.5-flash-lite.toml",
        "deprecated": false
      },
      "google/gemini-3.6-flash": {
        "index": 96,
        "id": "google/gemini-3.6-flash",
        "label": "Gemini 3.6 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-3.6-flash.toml",
        "deprecated": false
      },
      "google/gemini-3.7-flash": {
        "index": 97,
        "id": "google/gemini-3.7-flash",
        "label": "Gemini 3.7 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-3.7-flash.toml",
        "deprecated": false
      },
      "google/gemini-3.8-flash": {
        "index": 98,
        "id": "google/gemini-3.8-flash",
        "label": "Gemini 3.8 Flash",
        "group": "gemini-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-3.8-flash.toml",
        "deprecated": false
      },
      "google/gemini-4-argon": {
        "index": 99,
        "id": "google/gemini-4-argon",
        "label": "Gemini 4 Argon",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/google/gemini-4-argon.toml",
        "deprecated": false
      },
      "google/gemini-4-carbon": {
        "index": 100,
        "id": "google/gemini-4-carbon",
        "label": "Gemini 4 Carbon",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/google/gemini-4-carbon.toml",
        "deprecated": false
      },
      "google/gemini-4-hydrogen": {
        "index": 101,
        "id": "google/gemini-4-hydrogen",
        "label": "Gemini 4 Hydrogen",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/google/gemini-4-hydrogen.toml",
        "deprecated": false
      },
      "google/gemini-4-neon": {
        "index": 102,
        "id": "google/gemini-4-neon",
        "label": "Gemini 4 Neon",
        "group": "gemini",
        "sourceFile": "providers/openrouter/models/google/gemini-4-neon.toml",
        "deprecated": false
      },
      "google/gemini-nano-banana-2.1": {
        "index": 103,
        "id": "google/gemini-nano-banana-2.1",
        "label": "Nano Banana 2.1",
        "group": "nano-banana",
        "sourceFile": "providers/openrouter/models/google/gemini-nano-banana-2.1.toml",
        "deprecated": false
      },
      "google/gemini-nano-banana-3": {
        "index": 104,
        "id": "google/gemini-nano-banana-3",
        "label": "Nano Banana 3",
        "group": "nano-banana",
        "sourceFile": "providers/openrouter/models/google/gemini-nano-banana-3.toml",
        "deprecated": false
      },
      "google/gemini-omni-1.1-flash": {
        "index": 105,
        "id": "google/gemini-omni-1.1-flash",
        "label": "Gemini Omni 1.1 Flash",
        "group": "gemini-omni-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-omni-1.1-flash.toml",
        "deprecated": false
      },
      "google/gemini-omni-1.2-flash": {
        "index": 106,
        "id": "google/gemini-omni-1.2-flash",
        "label": "Gemini Omni 1.2 Flash",
        "group": "gemini-omni-flash",
        "sourceFile": "providers/openrouter/models/google/gemini-omni-1.2-flash.toml",
        "deprecated": false
      },
      "google/gemma-2-27b-it": {
        "index": 107,
        "id": "google/gemma-2-27b-it",
        "label": "Gemma 2 27B",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-2-27b-it.toml",
        "deprecated": false
      },
      "google/gemma-3-12b-it": {
        "index": 108,
        "id": "google/gemma-3-12b-it",
        "label": "Gemma 3 12B IT",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-3-12b-it.toml",
        "deprecated": false
      },
      "google/gemma-3-27b-it": {
        "index": 109,
        "id": "google/gemma-3-27b-it",
        "label": "Gemma 3 27B IT",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-3-27b-it.toml",
        "deprecated": false
      },
      "google/gemma-3-4b-it": {
        "index": 110,
        "id": "google/gemma-3-4b-it",
        "label": "Gemma 3 4B IT",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-3-4b-it.toml",
        "deprecated": false
      },
      "google/gemma-4-26b-a4b-it": {
        "index": 111,
        "id": "google/gemma-4-26b-a4b-it",
        "label": "Gemma 4 26B A4B IT",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it.toml",
        "deprecated": false
      },
      "google/gemma-4-26b-a4b-it:free": {
        "index": 112,
        "id": "google/gemma-4-26b-a4b-it:free",
        "label": "Gemma 4 26B A4B  (free)",
        "group": "gemma-free",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it:free.toml",
        "deprecated": false
      },
      "google/gemma-4-26b-a4b-it:tee": {
        "index": 113,
        "id": "google/gemma-4-26b-a4b-it:tee",
        "label": "Gemma 4 26B A4B  (TEE)",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it:tee.toml",
        "deprecated": false
      },
      "google/gemma-4-31b-it": {
        "index": 114,
        "id": "google/gemma-4-31b-it",
        "label": "Gemma 4 31B IT",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it.toml",
        "deprecated": false
      },
      "google/gemma-4-31b-it:free": {
        "index": 115,
        "id": "google/gemma-4-31b-it:free",
        "label": "Gemma 4 31B (free)",
        "group": "gemma-free",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it:free.toml",
        "deprecated": false
      },
      "google/gemma-4-31b-it:tee": {
        "index": 116,
        "id": "google/gemma-4-31b-it:tee",
        "label": "Gemma 4 31B (TEE)",
        "group": "gemma",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it:tee.toml",
        "deprecated": false
      },
      "google/lyria-3-clip-preview": {
        "index": 117,
        "id": "google/lyria-3-clip-preview",
        "label": "Lyria 3 Clip Preview",
        "group": "lyria-clip",
        "sourceFile": "providers/openrouter/models/google/lyria-3-clip-preview.toml",
        "deprecated": false
      },
      "google/lyria-3-pro-preview": {
        "index": 118,
        "id": "google/lyria-3-pro-preview",
        "label": "Lyria 3 Pro Preview",
        "group": "lyria-pro",
        "sourceFile": "providers/openrouter/models/google/lyria-3-pro-preview.toml",
        "deprecated": false
      },
      "gryphe/mythomax-l2-13b": {
        "index": 119,
        "id": "gryphe/mythomax-l2-13b",
        "label": "MythoMax L2 13B",
        "group": "mythomax",
        "sourceFile": "providers/openrouter/models/gryphe/mythomax-l2-13b.toml",
        "deprecated": false
      },
      "ibm-granite/granite-4.2-8b": {
        "index": 120,
        "id": "ibm-granite/granite-4.2-8b",
        "label": "Granite 4.2 8B",
        "group": "granite",
        "sourceFile": "providers/openrouter/models/ibm-granite/granite-4.2-8b.toml",
        "deprecated": false
      },
      "inclusionai/ling-3.0-flash": {
        "index": 121,
        "id": "inclusionai/ling-3.0-flash",
        "label": "Ling 3.0 Flash",
        "group": "ling-flash",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.0-flash.toml",
        "deprecated": false
      },
      "inclusionai/ling-3.0-flash-vl": {
        "index": 122,
        "id": "inclusionai/ling-3.0-flash-vl",
        "label": "Ling 3.0 Flash VL",
        "group": "ling-flash",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.0-flash-vl.toml",
        "deprecated": true
      },
      "inclusionai/ling-3.1-flash": {
        "index": 123,
        "id": "inclusionai/ling-3.1-flash",
        "label": "Ling 3.1 Flash",
        "group": "ling-flash",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.1-flash.toml",
        "deprecated": false
      },
      "inclusionai/ling-3.2-air": {
        "index": 124,
        "id": "inclusionai/ling-3.2-air",
        "label": "Ling 3.2 Air",
        "group": "ling-air",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.2-air.toml",
        "deprecated": false
      },
      "inclusionai/ling-3.2-flash": {
        "index": 125,
        "id": "inclusionai/ling-3.2-flash",
        "label": "Ling 3.2 Flash",
        "group": "ling-flash",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.2-flash.toml",
        "deprecated": false
      },
      "inclusionai/lingsante-3.1-air-vl": {
        "index": 126,
        "id": "inclusionai/lingsante-3.1-air-vl",
        "label": "LingSante 3.1 Air VL",
        "group": "lingsante",
        "sourceFile": "providers/openrouter/models/inclusionai/lingsante-3.1-air-vl.toml",
        "deprecated": true
      },
      "inference-net/schematron-v2-small": {
        "index": 127,
        "id": "inference-net/schematron-v2-small",
        "label": "Schematron V2 Small",
        "group": "schematron-small",
        "sourceFile": "providers/openrouter/models/inference-net/schematron-v2-small.toml",
        "deprecated": false
      },
      "inference-net/schematron-v2-turbo": {
        "index": 128,
        "id": "inference-net/schematron-v2-turbo",
        "label": "Schematron V2 Turbo",
        "group": "schematron-turbo",
        "sourceFile": "providers/openrouter/models/inference-net/schematron-v2-turbo.toml",
        "deprecated": false
      },
      "kt/midm-k-3.0-pro": {
        "index": 129,
        "id": "kt/midm-k-3.0-pro",
        "label": "Mi:dm K 3.0 Pro",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/kt/midm-k-3.0-pro.toml",
        "deprecated": false
      },
      "liquid/lfm-2.5-24b-a2b": {
        "index": 130,
        "id": "liquid/lfm-2.5-24b-a2b",
        "label": "LFM2.5-24B-A2B",
        "group": "lfm",
        "sourceFile": "providers/openrouter/models/liquid/lfm-2.5-24b-a2b.toml",
        "deprecated": false
      },
      "liquid/lfm-3-1.7b": {
        "index": 131,
        "id": "liquid/lfm-3-1.7b",
        "label": "LFM3-1.7B",
        "group": "lfm",
        "sourceFile": "providers/openrouter/models/liquid/lfm-3-1.7b.toml",
        "deprecated": false
      },
      "liquid/lfm-3-1.7b:free": {
        "index": 132,
        "id": "liquid/lfm-3-1.7b:free",
        "label": "LFM3-1.7B (free)",
        "group": "lfm-free",
        "sourceFile": "providers/openrouter/models/liquid/lfm-3-1.7b:free.toml",
        "deprecated": false
      },
      "meta-llama/llama-3.1-70b-instruct": {
        "index": 133,
        "id": "meta-llama/llama-3.1-70b-instruct",
        "label": "Llama-3.1-70B-Instruct",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.1-70b-instruct.toml",
        "deprecated": false
      },
      "meta-llama/llama-3.1-8b-instruct": {
        "index": 134,
        "id": "meta-llama/llama-3.1-8b-instruct",
        "label": "Llama-3.1-8B-Instruct",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.1-8b-instruct.toml",
        "deprecated": false
      },
      "meta-llama/llama-3.2-3b-instruct": {
        "index": 135,
        "id": "meta-llama/llama-3.2-3b-instruct",
        "label": "Llama 3.2 3B Instruct",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.2-3b-instruct.toml",
        "deprecated": false
      },
      "meta-llama/llama-3.3-70b-instruct": {
        "index": 136,
        "id": "meta-llama/llama-3.3-70b-instruct",
        "label": "Llama-3.3-70B-Instruct",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.3-70b-instruct.toml",
        "deprecated": false
      },
      "meta-llama/llama-4-maverick": {
        "index": 137,
        "id": "meta-llama/llama-4-maverick",
        "label": "Llama 4 Maverick",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-4-maverick.toml",
        "deprecated": false
      },
      "meta-llama/llama-4-scout": {
        "index": 138,
        "id": "meta-llama/llama-4-scout",
        "label": "Llama 4 Scout",
        "group": "llama",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-4-scout.toml",
        "deprecated": false
      },
      "meta-llama/llama-guard-4-12b": {
        "index": 139,
        "id": "meta-llama/llama-guard-4-12b",
        "label": "Llama Guard 4 12B",
        "group": "llama-guard",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-guard-4-12b.toml",
        "deprecated": false
      },
      "meta/muse-ember": {
        "index": 140,
        "id": "meta/muse-ember",
        "label": "Muse Ember",
        "group": "muse-ember",
        "sourceFile": "providers/openrouter/models/meta/muse-ember.toml",
        "deprecated": false
      },
      "meta/muse-ember-1.1:free": {
        "index": 141,
        "id": "meta/muse-ember-1.1:free",
        "label": "Muse Ember 1.1 (free)",
        "group": "muse-ember",
        "sourceFile": "providers/openrouter/models/meta/muse-ember-1.1:free.toml",
        "deprecated": false
      },
      "meta/muse-glimmer-30b": {
        "index": 142,
        "id": "meta/muse-glimmer-30b",
        "label": "Muse Glimmer 30B",
        "group": "muse-glimmer",
        "sourceFile": "providers/openrouter/models/meta/muse-glimmer-30b.toml",
        "deprecated": false
      },
      "meta/muse-spark-1.1": {
        "index": 143,
        "id": "meta/muse-spark-1.1",
        "label": "Muse Spark 1.1",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.1.toml",
        "deprecated": false
      },
      "meta/muse-spark-1.2": {
        "index": 144,
        "id": "meta/muse-spark-1.2",
        "label": "Muse Spark 1.2",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.2.toml",
        "deprecated": false
      },
      "meta/muse-spark-1.2-contributor": {
        "index": 145,
        "id": "meta/muse-spark-1.2-contributor",
        "label": "Muse Spark 1.2 Contributor",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.2-contributor.toml",
        "deprecated": false
      },
      "meta/muse-spark-1.3": {
        "index": 146,
        "id": "meta/muse-spark-1.3",
        "label": "Muse Spark 1.3",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.3.toml",
        "deprecated": false
      },
      "meta/muse-spark-1.3-contributor": {
        "index": 147,
        "id": "meta/muse-spark-1.3-contributor",
        "label": "Muse Spark 1.3 Contributor",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.3-contributor.toml",
        "deprecated": false
      },
      "meta/muse-spark-open": {
        "index": 148,
        "id": "meta/muse-spark-open",
        "label": "Muse Spark Open",
        "group": "muse-spark",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-open.toml",
        "deprecated": false
      },
      "meta/muse-wonder": {
        "index": 149,
        "id": "meta/muse-wonder",
        "label": "Muse Wonder",
        "group": "muse-wonder",
        "sourceFile": "providers/openrouter/models/meta/muse-wonder.toml",
        "deprecated": false
      },
      "microsoft/phi-4": {
        "index": 150,
        "id": "microsoft/phi-4",
        "label": "Phi-4",
        "group": "phi",
        "sourceFile": "providers/openrouter/models/microsoft/phi-4.toml",
        "deprecated": true
      },
      "minimax/minimax-m2.5": {
        "index": 151,
        "id": "minimax/minimax-m2.5",
        "label": "MiniMax-M2.5",
        "group": "minimax-m",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m2.5.toml",
        "deprecated": false
      },
      "minimax/minimax-m2.7": {
        "index": 152,
        "id": "minimax/minimax-m2.7",
        "label": "MiniMax-M2.7",
        "group": "minimax-m",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m2.7.toml",
        "deprecated": false
      },
      "minimax/minimax-m3": {
        "index": 153,
        "id": "minimax/minimax-m3",
        "label": "MiniMax-M3",
        "group": "minimax-m",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m3.toml",
        "deprecated": false
      },
      "minimax/minimax-m3.1-flash": {
        "index": 154,
        "id": "minimax/minimax-m3.1-flash",
        "label": "MiniMax-M3.1-Flash",
        "group": "minimax-m-flash",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m3.1-flash.toml",
        "deprecated": false
      },
      "minimax/minimax-m4": {
        "index": 155,
        "id": "minimax/minimax-m4",
        "label": "MiniMax-M4",
        "group": "minimax-m",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m4.toml",
        "deprecated": false
      },
      "mistralai/codestral-2508": {
        "index": 156,
        "id": "mistralai/codestral-2508",
        "label": "Codestral 25.08",
        "group": "codestral",
        "sourceFile": "providers/openrouter/models/mistralai/codestral-2508.toml",
        "deprecated": true
      },
      "mistralai/ministral-14b-2512": {
        "index": 157,
        "id": "mistralai/ministral-14b-2512",
        "label": "Ministral 3 14B 2512",
        "group": "ministral",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-14b-2512.toml",
        "deprecated": false
      },
      "mistralai/ministral-3b-2512": {
        "index": 158,
        "id": "mistralai/ministral-3b-2512",
        "label": "Ministral 3 3B 2512",
        "group": "ministral",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-3b-2512.toml",
        "deprecated": false
      },
      "mistralai/ministral-8b-2512": {
        "index": 159,
        "id": "mistralai/ministral-8b-2512",
        "label": "Ministral 3 8B 2512",
        "group": "ministral",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-8b-2512.toml",
        "deprecated": false
      },
      "mistralai/mistral-large-2512": {
        "index": 160,
        "id": "mistralai/mistral-large-2512",
        "label": "Mistral Large 3",
        "group": "mistral-large",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-large-2512.toml",
        "deprecated": false
      },
      "mistralai/mistral-large-4-0": {
        "index": 161,
        "id": "mistralai/mistral-large-4-0",
        "label": "Mistral Large 4",
        "group": "mistral-large",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-large-4-0.toml",
        "deprecated": false
      },
      "mistralai/mistral-medium-3-5": {
        "index": 162,
        "id": "mistralai/mistral-medium-3-5",
        "label": "Mistral Medium 3.5",
        "group": "mistral-medium",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-medium-3-5.toml",
        "deprecated": true
      },
      "mistralai/mistral-nemo": {
        "index": 163,
        "id": "mistralai/mistral-nemo",
        "label": "Mistral Nemo",
        "group": "mistral-nemo",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-nemo.toml",
        "deprecated": false
      },
      "mistralai/mistral-small-24b-instruct-2501": {
        "index": 164,
        "id": "mistralai/mistral-small-24b-instruct-2501",
        "label": "Mistral Small 3",
        "group": "mistral-small",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-24b-instruct-2501.toml",
        "deprecated": false
      },
      "mistralai/mistral-small-2603": {
        "index": 165,
        "id": "mistralai/mistral-small-2603",
        "label": "Mistral Small 4",
        "group": "mistral-small",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-2603.toml",
        "deprecated": false
      },
      "mistralai/mistral-small-3.1-24b-instruct": {
        "index": 166,
        "id": "mistralai/mistral-small-3.1-24b-instruct",
        "label": "Mistral Small 3.1 24B",
        "group": "mistral-small",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-3.1-24b-instruct.toml",
        "deprecated": false
      },
      "mistralai/mistral-small-3.2-24b-instruct": {
        "index": 167,
        "id": "mistralai/mistral-small-3.2-24b-instruct",
        "label": "Mistral Small 3.2 24B",
        "group": "mistral-small",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-3.2-24b-instruct.toml",
        "deprecated": false
      },
      "mistralai/pixtral-large-2502": {
        "index": 168,
        "id": "mistralai/pixtral-large-2502",
        "label": "Pixtral Large (25.02)",
        "group": "pixtral-large",
        "sourceFile": "providers/openrouter/models/mistralai/pixtral-large-2502.toml",
        "deprecated": false
      },
      "mistralai/voxtral-small-24b-2507": {
        "index": 169,
        "id": "mistralai/voxtral-small-24b-2507",
        "label": "Voxtral Small 24B 2507",
        "group": "voxtral-small",
        "sourceFile": "providers/openrouter/models/mistralai/voxtral-small-24b-2507.toml",
        "deprecated": false
      },
      "moonshotai/kimi-k2.5": {
        "index": 170,
        "id": "moonshotai/kimi-k2.5",
        "label": "Kimi K2.5",
        "group": "kimi",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.5.toml",
        "deprecated": false
      },
      "moonshotai/kimi-k2.6": {
        "index": 171,
        "id": "moonshotai/kimi-k2.6",
        "label": "Kimi K2.6",
        "group": "kimi",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.6.toml",
        "deprecated": false
      },
      "moonshotai/kimi-k2.7-code": {
        "index": 172,
        "id": "moonshotai/kimi-k2.7-code",
        "label": "Kimi K2.7 Code",
        "group": "kimi-code",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.7-code.toml",
        "deprecated": false
      },
      "moonshotai/kimi-k3": {
        "index": 173,
        "id": "moonshotai/kimi-k3",
        "label": "Kimi K3",
        "group": "kimi",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k3.toml",
        "deprecated": false
      },
      "moonshotai/kimi-k3.1-pro": {
        "index": 174,
        "id": "moonshotai/kimi-k3.1-pro",
        "label": "Kimi K3.1 Pro",
        "group": "kimi-pro",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k3.1-pro.toml",
        "deprecated": false
      },
      "morph/morph-v3-fast": {
        "index": 175,
        "id": "morph/morph-v3-fast",
        "label": "Morph V3 Fast",
        "group": "morph-fast",
        "sourceFile": "providers/openrouter/models/morph/morph-v3-fast.toml",
        "deprecated": false
      },
      "morph/morph-v3-large": {
        "index": 176,
        "id": "morph/morph-v3-large",
        "label": "Morph V3 Large",
        "group": "morph-large",
        "sourceFile": "providers/openrouter/models/morph/morph-v3-large.toml",
        "deprecated": false
      },
      "motif-technologies/motif-3": {
        "index": 177,
        "id": "motif-technologies/motif-3",
        "label": "Motif 3",
        "group": "motif",
        "sourceFile": "providers/openrouter/models/motif-technologies/motif-3.toml",
        "deprecated": false
      },
      "nousresearch/hermes-4-405b": {
        "index": 178,
        "id": "nousresearch/hermes-4-405b",
        "label": "Hermes 4 405B",
        "group": "hermes",
        "sourceFile": "providers/openrouter/models/nousresearch/hermes-4-405b.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3-nano-30b-a3b": {
        "index": 179,
        "id": "nvidia/nemotron-3-nano-30b-a3b",
        "label": "Nemotron 3 Nano 30B A3B",
        "group": "nemotron-nano",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-nano-30b-a3b.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": {
        "index": 180,
        "id": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        "label": "Nemotron 3 Nano Omni (free)",
        "group": "nemotron-nano-free",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3-super-120b-a12b": {
        "index": 181,
        "id": "nvidia/nemotron-3-super-120b-a12b",
        "label": "Nemotron 3 Super 120B A12B",
        "group": "nemotron-super",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-super-120b-a12b.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3-ultra-550b-a55b": {
        "index": 182,
        "id": "nvidia/nemotron-3-ultra-550b-a55b",
        "label": "Nemotron 3 Ultra 550B A55B",
        "group": "nemotron-ultra",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-ultra-550b-a55b.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3-ultra-550b-a55b:free": {
        "index": 183,
        "id": "nvidia/nemotron-3-ultra-550b-a55b:free",
        "label": "Nemotron 3 Ultra (free)",
        "group": "nemotron-ultra-free",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-ultra-550b-a55b:free.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3.5-lightning": {
        "index": 184,
        "id": "nvidia/nemotron-3.5-lightning",
        "label": "Nemotron 3.5 Lightning 30B A3B",
        "group": "nemotron-lightning",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-lightning.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3.5-lightning:free": {
        "index": 185,
        "id": "nvidia/nemotron-3.5-lightning:free",
        "label": "Nemotron 3.5 Lightning (free)",
        "group": "nemotron-lightning-free",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-lightning:free.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3.5-super-vl": {
        "index": 186,
        "id": "nvidia/nemotron-3.5-super-vl",
        "label": "Nemotron 3.5 Super VL",
        "group": "nemotron-super",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-super-vl.toml",
        "deprecated": false
      },
      "nvidia/nemotron-3.5-super-vl:free": {
        "index": 187,
        "id": "nvidia/nemotron-3.5-super-vl:free",
        "label": "Nemotron 3.5 Super VL (free)",
        "group": "nemotron-super-free",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-super-vl:free.toml",
        "deprecated": false
      },
      "openai/gpt-4.1": {
        "index": 188,
        "id": "openai/gpt-4.1",
        "label": "GPT-4.1",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1.toml",
        "deprecated": false
      },
      "openai/gpt-4.1-mini": {
        "index": 189,
        "id": "openai/gpt-4.1-mini",
        "label": "GPT-4.1 mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1-mini.toml",
        "deprecated": false
      },
      "openai/gpt-4.1-nano": {
        "index": 190,
        "id": "openai/gpt-4.1-nano",
        "label": "GPT-4.1 nano",
        "group": "gpt-nano",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1-nano.toml",
        "deprecated": false
      },
      "openai/gpt-4o": {
        "index": 191,
        "id": "openai/gpt-4o",
        "label": "GPT-4o",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o.toml",
        "deprecated": false
      },
      "openai/gpt-4o-2024-05-13": {
        "index": 192,
        "id": "openai/gpt-4o-2024-05-13",
        "label": "GPT-4o (2024-05-13)",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-05-13.toml",
        "deprecated": true
      },
      "openai/gpt-4o-2024-08-06": {
        "index": 193,
        "id": "openai/gpt-4o-2024-08-06",
        "label": "GPT-4o (2024-08-06)",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-08-06.toml",
        "deprecated": false
      },
      "openai/gpt-4o-2024-11-20": {
        "index": 194,
        "id": "openai/gpt-4o-2024-11-20",
        "label": "GPT-4o (2024-11-20)",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-11-20.toml",
        "deprecated": false
      },
      "openai/gpt-4o-mini": {
        "index": 195,
        "id": "openai/gpt-4o-mini",
        "label": "GPT-4o mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-mini.toml",
        "deprecated": false
      },
      "openai/gpt-4o-mini-2024-07-18": {
        "index": 196,
        "id": "openai/gpt-4o-mini-2024-07-18",
        "label": "GPT-4o-mini (2024-07-18)",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-mini-2024-07-18.toml",
        "deprecated": false
      },
      "openai/gpt-5": {
        "index": 197,
        "id": "openai/gpt-5",
        "label": "GPT-5",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.toml",
        "deprecated": true
      },
      "openai/gpt-5-mini": {
        "index": 198,
        "id": "openai/gpt-5-mini",
        "label": "GPT-5 Mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-5-mini.toml",
        "deprecated": true
      },
      "openai/gpt-5-nano": {
        "index": 199,
        "id": "openai/gpt-5-nano",
        "label": "GPT-5 Nano",
        "group": "gpt-nano",
        "sourceFile": "providers/openrouter/models/openai/gpt-5-nano.toml",
        "deprecated": true
      },
      "openai/gpt-5.1": {
        "index": 200,
        "id": "openai/gpt-5.1",
        "label": "GPT-5.1",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1.toml",
        "deprecated": false
      },
      "openai/gpt-5.1-codex": {
        "index": 201,
        "id": "openai/gpt-5.1-codex",
        "label": "GPT-5.1 Codex",
        "group": "gpt-codex",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex.toml",
        "deprecated": false
      },
      "openai/gpt-5.1-codex-max": {
        "index": 202,
        "id": "openai/gpt-5.1-codex-max",
        "label": "GPT-5.1 Codex Max",
        "group": "gpt-codex",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-max.toml",
        "deprecated": false
      },
      "openai/gpt-5.1-codex-mini": {
        "index": 203,
        "id": "openai/gpt-5.1-codex-mini",
        "label": "GPT-5.1 Codex mini",
        "group": "gpt-codex-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-mini.toml",
        "deprecated": false
      },
      "openai/gpt-5.2": {
        "index": 204,
        "id": "openai/gpt-5.2",
        "label": "GPT-5.2",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2.toml",
        "deprecated": false
      },
      "openai/gpt-5.2-codex": {
        "index": 205,
        "id": "openai/gpt-5.2-codex",
        "label": "GPT-5.2 Codex",
        "group": "gpt-codex",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2-codex.toml",
        "deprecated": false
      },
      "openai/gpt-5.2-pro": {
        "index": 206,
        "id": "openai/gpt-5.2-pro",
        "label": "GPT-5.2 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2-pro.toml",
        "deprecated": false
      },
      "openai/gpt-5.3-codex": {
        "index": 207,
        "id": "openai/gpt-5.3-codex",
        "label": "GPT-5.3 Codex",
        "group": "gpt-codex",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.3-codex.toml",
        "deprecated": false
      },
      "openai/gpt-5.4": {
        "index": 208,
        "id": "openai/gpt-5.4",
        "label": "GPT-5.4",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4.toml",
        "deprecated": false
      },
      "openai/gpt-5.4-image-2": {
        "index": 209,
        "id": "openai/gpt-5.4-image-2",
        "label": "GPT-5.4 Image 2",
        "group": "gpt-image",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-image-2.toml",
        "deprecated": false
      },
      "openai/gpt-5.4-mini": {
        "index": 210,
        "id": "openai/gpt-5.4-mini",
        "label": "GPT-5.4 mini",
        "group": "gpt-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-mini.toml",
        "deprecated": false
      },
      "openai/gpt-5.4-nano": {
        "index": 211,
        "id": "openai/gpt-5.4-nano",
        "label": "GPT-5.4 nano",
        "group": "gpt-nano",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-nano.toml",
        "deprecated": false
      },
      "openai/gpt-5.4-pro": {
        "index": 212,
        "id": "openai/gpt-5.4-pro",
        "label": "GPT-5.4 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-pro.toml",
        "deprecated": false
      },
      "openai/gpt-5.5": {
        "index": 213,
        "id": "openai/gpt-5.5",
        "label": "GPT-5.5",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.5.toml",
        "deprecated": false
      },
      "openai/gpt-5.5-pro": {
        "index": 214,
        "id": "openai/gpt-5.5-pro",
        "label": "GPT-5.5 Pro",
        "group": "gpt-pro",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.5-pro.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-luna": {
        "index": 215,
        "id": "openai/gpt-5.6-luna",
        "label": "GPT-5.6 Luna",
        "group": "gpt-luna",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-luna.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-luna-pro": {
        "index": 216,
        "id": "openai/gpt-5.6-luna-pro",
        "label": "GPT-5.6 Luna Pro",
        "group": "gpt-luna",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-luna-pro.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-sol": {
        "index": 217,
        "id": "openai/gpt-5.6-sol",
        "label": "GPT-5.6 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-sol.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-sol-pro": {
        "index": 218,
        "id": "openai/gpt-5.6-sol-pro",
        "label": "GPT-5.6 Sol Pro",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-sol-pro.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-terra": {
        "index": 219,
        "id": "openai/gpt-5.6-terra",
        "label": "GPT-5.6 Terra",
        "group": "gpt-terra",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-terra.toml",
        "deprecated": false
      },
      "openai/gpt-5.6-terra-pro": {
        "index": 220,
        "id": "openai/gpt-5.6-terra-pro",
        "label": "GPT-5.6 Terra Pro",
        "group": "gpt-terra",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-terra-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6-astra": {
        "index": 221,
        "id": "openai/gpt-6-astra",
        "label": "GPT-6 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-astra.toml",
        "deprecated": false
      },
      "openai/gpt-6-astra-pro": {
        "index": 222,
        "id": "openai/gpt-6-astra-pro",
        "label": "GPT-6 Astra Pro",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-astra-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6-luna": {
        "index": 223,
        "id": "openai/gpt-6-luna",
        "label": "GPT-6 Luna",
        "group": "gpt-luna",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-luna.toml",
        "deprecated": false
      },
      "openai/gpt-6-luna-pro": {
        "index": 224,
        "id": "openai/gpt-6-luna-pro",
        "label": "GPT-6 Luna Pro",
        "group": "gpt-luna",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-luna-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6-sol": {
        "index": 225,
        "id": "openai/gpt-6-sol",
        "label": "GPT-6 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-sol.toml",
        "deprecated": false
      },
      "openai/gpt-6-sol-pro": {
        "index": 226,
        "id": "openai/gpt-6-sol-pro",
        "label": "GPT-6 Sol Pro",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-sol-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6.1-sol": {
        "index": 227,
        "id": "openai/gpt-6.1-sol",
        "label": "GPT-6.1 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-sol.toml",
        "deprecated": false
      },
      "openai/gpt-6.1-sol-pro": {
        "index": 228,
        "id": "openai/gpt-6.1-sol-pro",
        "label": "GPT-6.1 Sol Pro",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-sol-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6.1-terra": {
        "index": 229,
        "id": "openai/gpt-6.1-terra",
        "label": "GPT-6.1 Terra",
        "group": "gpt-terra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-terra.toml",
        "deprecated": false
      },
      "openai/gpt-6.1-terra-pro": {
        "index": 230,
        "id": "openai/gpt-6.1-terra-pro",
        "label": "GPT-6.1 Terra Pro",
        "group": "gpt-terra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-terra-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6.2-astra": {
        "index": 231,
        "id": "openai/gpt-6.2-astra",
        "label": "GPT-6.2 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-astra.toml",
        "deprecated": false
      },
      "openai/gpt-6.2-astra-pro": {
        "index": 232,
        "id": "openai/gpt-6.2-astra-pro",
        "label": "GPT-6.2 Astra Pro",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-astra-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6.2-sol": {
        "index": 233,
        "id": "openai/gpt-6.2-sol",
        "label": "GPT-6.2 Sol",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-sol.toml",
        "deprecated": false
      },
      "openai/gpt-6.2-sol-pro": {
        "index": 234,
        "id": "openai/gpt-6.2-sol-pro",
        "label": "GPT-6.2 Sol Pro",
        "group": "gpt-sol",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-sol-pro.toml",
        "deprecated": false
      },
      "openai/gpt-6.3-astra": {
        "index": 235,
        "id": "openai/gpt-6.3-astra",
        "label": "GPT-6.3 Astra",
        "group": "gpt-astra",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.3-astra.toml",
        "deprecated": false
      },
      "openai/gpt-audio": {
        "index": 236,
        "id": "openai/gpt-audio",
        "label": "GPT-Audio",
        "group": "gpt-audio",
        "sourceFile": "providers/openrouter/models/openai/gpt-audio.toml",
        "deprecated": false
      },
      "openai/gpt-audio-mini": {
        "index": 237,
        "id": "openai/gpt-audio-mini",
        "label": "GPT-Audio Mini",
        "group": "gpt-audio-mini",
        "sourceFile": "providers/openrouter/models/openai/gpt-audio-mini.toml",
        "deprecated": false
      },
      "openai/gpt-chat-latest": {
        "index": 238,
        "id": "openai/gpt-chat-latest",
        "label": "GPT Chat Latest",
        "group": "gpt",
        "sourceFile": "providers/openrouter/models/openai/gpt-chat-latest.toml",
        "deprecated": false
      },
      "openai/gpt-oss-120b": {
        "index": 239,
        "id": "openai/gpt-oss-120b",
        "label": "GPT OSS 120B",
        "group": "gpt-oss",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-120b.toml",
        "deprecated": false
      },
      "openai/gpt-oss-20b": {
        "index": 240,
        "id": "openai/gpt-oss-20b",
        "label": "GPT OSS 20B",
        "group": "gpt-oss",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-20b.toml",
        "deprecated": false
      },
      "openai/gpt-oss-safeguard-20b": {
        "index": 241,
        "id": "openai/gpt-oss-safeguard-20b",
        "label": "GPT OSS Safeguard 20B",
        "group": "gpt-oss-safeguard",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-safeguard-20b.toml",
        "deprecated": false
      },
      "openrouter/auto": {
        "index": 242,
        "id": "openrouter/auto",
        "label": "Auto Router",
        "group": "auto",
        "sourceFile": "providers/openrouter/models/openrouter/auto.toml",
        "deprecated": false
      },
      "openrouter/free": {
        "index": 243,
        "id": "openrouter/free",
        "label": "Free Models Router",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/openrouter/free.toml",
        "deprecated": false
      },
      "openrouter/fusion": {
        "index": 244,
        "id": "openrouter/fusion",
        "label": "Fusion",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/openrouter/fusion.toml",
        "deprecated": false
      },
      "openrouter/pareto-code": {
        "index": 245,
        "id": "openrouter/pareto-code",
        "label": "Pareto Code Router",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/openrouter/pareto-code.toml",
        "deprecated": false
      },
      "particle-ai/particle-1": {
        "index": 246,
        "id": "particle-ai/particle-1",
        "label": "Particle-1",
        "group": "particle",
        "sourceFile": "providers/openrouter/models/particle-ai/particle-1.toml",
        "deprecated": false
      },
      "perceptron/perceptron-mk1": {
        "index": 247,
        "id": "perceptron/perceptron-mk1",
        "label": "Perceptron Mk1",
        "group": "perceptron-mk",
        "sourceFile": "providers/openrouter/models/perceptron/perceptron-mk1.toml",
        "deprecated": false
      },
      "perceptron/perceptron-mk1.5": {
        "index": 248,
        "id": "perceptron/perceptron-mk1.5",
        "label": "Perceptron Mk1.5",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/perceptron/perceptron-mk1.5.toml",
        "deprecated": false
      },
      "perplexity/sonar": {
        "index": 249,
        "id": "perplexity/sonar",
        "label": "Sonar",
        "group": "sonar",
        "sourceFile": "providers/openrouter/models/perplexity/sonar.toml",
        "deprecated": false
      },
      "perplexity/sonar-deep-research": {
        "index": 250,
        "id": "perplexity/sonar-deep-research",
        "label": "Sonar Deep Research",
        "group": "sonar-deep-research",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-deep-research.toml",
        "deprecated": false
      },
      "perplexity/sonar-pro": {
        "index": 251,
        "id": "perplexity/sonar-pro",
        "label": "Sonar Pro",
        "group": "sonar-pro",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-pro.toml",
        "deprecated": false
      },
      "perplexity/sonar-pro-search": {
        "index": 252,
        "id": "perplexity/sonar-pro-search",
        "label": "Sonar Pro Search",
        "group": "sonar-pro",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-pro-search.toml",
        "deprecated": false
      },
      "perplexity/sonar-reasoning-pro": {
        "index": 253,
        "id": "perplexity/sonar-reasoning-pro",
        "label": "Sonar Reasoning Pro",
        "group": "sonar-reasoning-pro",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-reasoning-pro.toml",
        "deprecated": false
      },
      "prism-ml/ternary-bonsai-2-27b": {
        "index": 254,
        "id": "prism-ml/ternary-bonsai-2-27b",
        "label": "Ternary Bonsai 2 27B",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/prism-ml/ternary-bonsai-2-27b.toml",
        "deprecated": false
      },
      "prism-ml/ternary-bonsai-2-9b": {
        "index": 255,
        "id": "prism-ml/ternary-bonsai-2-9b",
        "label": "Ternary Bonsai 2 9B",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/prism-ml/ternary-bonsai-2-9b.toml",
        "deprecated": false
      },
      "qwen/qwen-2.5-72b-instruct": {
        "index": 256,
        "id": "qwen/qwen-2.5-72b-instruct",
        "label": "Qwen2.5 72B Instruct",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen-2.5-72b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen-2.5-coder-32b-instruct": {
        "index": 257,
        "id": "qwen/qwen-2.5-coder-32b-instruct",
        "label": "Qwen2.5-Coder-32B-Instruct",
        "group": "qwen-coder",
        "sourceFile": "providers/openrouter/models/qwen/qwen-2.5-coder-32b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen-plus": {
        "index": 258,
        "id": "qwen/qwen-plus",
        "label": "Qwen Plus",
        "group": "qwen-plus",
        "sourceFile": "providers/openrouter/models/qwen/qwen-plus.toml",
        "deprecated": false
      },
      "qwen/qwen2.5-vl-72b-instruct": {
        "index": 259,
        "id": "qwen/qwen2.5-vl-72b-instruct",
        "label": "Qwen2.5-VL 72B Instruct",
        "group": "qwen-vl",
        "sourceFile": "providers/openrouter/models/qwen/qwen2.5-vl-72b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3-14b": {
        "index": 260,
        "id": "qwen/qwen3-14b",
        "label": "Qwen3 14B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-14b.toml",
        "deprecated": false
      },
      "qwen/qwen3-235b-a22b-2507": {
        "index": 261,
        "id": "qwen/qwen3-235b-a22b-2507",
        "label": "Qwen3 235B A22B Instruct 2507",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-235b-a22b-2507.toml",
        "deprecated": false
      },
      "qwen/qwen3-30b-a3b": {
        "index": 262,
        "id": "qwen/qwen3-30b-a3b",
        "label": "Qwen3 30B A3B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-30b-a3b.toml",
        "deprecated": false
      },
      "qwen/qwen3-30b-a3b-instruct-2507": {
        "index": 263,
        "id": "qwen/qwen3-30b-a3b-instruct-2507",
        "label": "Qwen3 30B-A3B Instruct 2507",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-30b-a3b-instruct-2507.toml",
        "deprecated": false
      },
      "qwen/qwen3-32b": {
        "index": 264,
        "id": "qwen/qwen3-32b",
        "label": "Qwen3 32B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-32b.toml",
        "deprecated": false
      },
      "qwen/qwen3-coder": {
        "index": 265,
        "id": "qwen/qwen3-coder",
        "label": "Qwen3 Coder 480B A35B",
        "group": "qwen-coder",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder.toml",
        "deprecated": false
      },
      "qwen/qwen3-coder-30b-a3b-instruct": {
        "index": 266,
        "id": "qwen/qwen3-coder-30b-a3b-instruct",
        "label": "Qwen3-Coder 30B-A3B Instruct",
        "group": "qwen-coder",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-30b-a3b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3-coder-flash": {
        "index": 267,
        "id": "qwen/qwen3-coder-flash",
        "label": "Qwen3 Coder Flash",
        "group": "qwen-coder-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-flash.toml",
        "deprecated": false
      },
      "qwen/qwen3-coder-next": {
        "index": 268,
        "id": "qwen/qwen3-coder-next",
        "label": "Qwen3 Coder Next",
        "group": "qwen-coder",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-next.toml",
        "deprecated": false
      },
      "qwen/qwen3-next-80b-a3b-instruct": {
        "index": 269,
        "id": "qwen/qwen3-next-80b-a3b-instruct",
        "label": "Qwen3-Next 80B-A3B Instruct",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-next-80b-a3b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3-vl-235b-a22b-instruct": {
        "index": 270,
        "id": "qwen/qwen3-vl-235b-a22b-instruct",
        "label": "Qwen3 VL 235B A22B Instruct",
        "group": "qwen-vl",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-235b-a22b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3-vl-30b-a3b-instruct": {
        "index": 271,
        "id": "qwen/qwen3-vl-30b-a3b-instruct",
        "label": "Qwen3 VL 30B A3B Instruct",
        "group": "qwen-vl",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-30b-a3b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3-vl-8b-instruct": {
        "index": 272,
        "id": "qwen/qwen3-vl-8b-instruct",
        "label": "Qwen3 VL 8B Instruct",
        "group": "qwen-vl",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-8b-instruct.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-122b-a10b": {
        "index": 273,
        "id": "qwen/qwen3.5-122b-a10b",
        "label": "Qwen3.5 122B-A10B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-122b-a10b.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-27b": {
        "index": 274,
        "id": "qwen/qwen3.5-27b",
        "label": "Qwen3.5 27B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-27b.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-27b:tee": {
        "index": 275,
        "id": "qwen/qwen3.5-27b:tee",
        "label": "Qwen3.5-27B (TEE)",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-27b:tee.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-35b-a3b": {
        "index": 276,
        "id": "qwen/qwen3.5-35b-a3b",
        "label": "Qwen3.5 35B-A3B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-35b-a3b.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-397b-a17b": {
        "index": 277,
        "id": "qwen/qwen3.5-397b-a17b",
        "label": "Qwen3.5 397B-A17B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-397b-a17b.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-9b": {
        "index": 278,
        "id": "qwen/qwen3.5-9b",
        "label": "Qwen3.5 9B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-9b.toml",
        "deprecated": true
      },
      "qwen/qwen3.5-flash-02-23": {
        "index": 279,
        "id": "qwen/qwen3.5-flash-02-23",
        "label": "Qwen3.5-Flash",
        "group": "qwen-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-flash-02-23.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-plus-02-15": {
        "index": 280,
        "id": "qwen/qwen3.5-plus-02-15",
        "label": "Qwen3.5 Plus 2026-02-15",
        "group": "qwen-plus",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-plus-02-15.toml",
        "deprecated": false
      },
      "qwen/qwen3.5-plus-20260420": {
        "index": 281,
        "id": "qwen/qwen3.5-plus-20260420",
        "label": "Qwen3.5 Plus 2026-04-20",
        "group": "qwen-plus",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-plus-20260420.toml",
        "deprecated": false
      },
      "qwen/qwen3.6-27b": {
        "index": 282,
        "id": "qwen/qwen3.6-27b",
        "label": "Qwen3.6 27B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-27b.toml",
        "deprecated": false
      },
      "qwen/qwen3.6-27b:tee": {
        "index": 283,
        "id": "qwen/qwen3.6-27b:tee",
        "label": "Qwen3.6 27B (TEE)",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-27b:tee.toml",
        "deprecated": false
      },
      "qwen/qwen3.6-35b-a3b": {
        "index": 284,
        "id": "qwen/qwen3.6-35b-a3b",
        "label": "Qwen3.6 35B-A3B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-35b-a3b.toml",
        "deprecated": false
      },
      "qwen/qwen3.6-flash": {
        "index": 285,
        "id": "qwen/qwen3.6-flash",
        "label": "Qwen3.6 Flash",
        "group": "qwen-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-flash.toml",
        "deprecated": false
      },
      "qwen/qwen3.6-plus": {
        "index": 286,
        "id": "qwen/qwen3.6-plus",
        "label": "Qwen3.6 Plus",
        "group": "qwen-plus",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-plus.toml",
        "deprecated": false
      },
      "qwen/qwen3.7-flash": {
        "index": 287,
        "id": "qwen/qwen3.7-flash",
        "label": "Qwen3.7 Flash",
        "group": "qwen-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-flash.toml",
        "deprecated": false
      },
      "qwen/qwen3.7-max": {
        "index": 288,
        "id": "qwen/qwen3.7-max",
        "label": "Qwen3.7 Max",
        "group": "qwen-max",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-max.toml",
        "deprecated": false
      },
      "qwen/qwen3.7-plus": {
        "index": 289,
        "id": "qwen/qwen3.7-plus",
        "label": "Qwen3.7 Plus",
        "group": "qwen-plus",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-plus.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-2.4t-a95b": {
        "index": 290,
        "id": "qwen/qwen3.8-2.4t-a95b",
        "label": "Qwen3.8 2.4T A95B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-2.4t-a95b.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-27b": {
        "index": 291,
        "id": "qwen/qwen3.8-27b",
        "label": "Qwen3.8 27B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-27b.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-27b:tee": {
        "index": 292,
        "id": "qwen/qwen3.8-27b:tee",
        "label": "Qwen3.8 27B (TEE)",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-27b:tee.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-flash": {
        "index": 293,
        "id": "qwen/qwen3.8-flash",
        "label": "Qwen3.8 Flash",
        "group": "qwen-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-flash.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-max-0902": {
        "index": 294,
        "id": "qwen/qwen3.8-max-0902",
        "label": "Qwen3.8 Max 0902",
        "group": "qwen-max",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-max-0902.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-max-prime": {
        "index": 295,
        "id": "qwen/qwen3.8-max-prime",
        "label": "Qwen 3.8 Max Prime",
        "group": "qwen-max",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-max-prime.toml",
        "deprecated": false
      },
      "qwen/qwen3.8-omni-flash": {
        "index": 296,
        "id": "qwen/qwen3.8-omni-flash",
        "label": "Qwen3.8 Omni Flash",
        "group": "qwen-omni-flash",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-omni-flash.toml",
        "deprecated": false
      },
      "qwen/qwen4-35b-a3b": {
        "index": 297,
        "id": "qwen/qwen4-35b-a3b",
        "label": "Qwen4 35B-A3B",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-35b-a3b.toml",
        "deprecated": false
      },
      "qwen/qwen4-35b-a3b:tee": {
        "index": 298,
        "id": "qwen/qwen4-35b-a3b:tee",
        "label": "Qwen4 35B A3B (TEE)",
        "group": "qwen",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-35b-a3b:tee.toml",
        "deprecated": false
      },
      "qwen/qwen4-max": {
        "index": 299,
        "id": "qwen/qwen4-max",
        "label": "Qwen4 Max",
        "group": "qwen-max",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-max.toml",
        "deprecated": false
      },
      "radixark/daisyrose-27b": {
        "index": 300,
        "id": "radixark/daisyrose-27b",
        "label": "DaisyRose-27B",
        "group": "daisyrose",
        "sourceFile": "providers/openrouter/models/radixark/daisyrose-27b.toml",
        "deprecated": false
      },
      "recursive/flint-v1.1:free": {
        "index": 301,
        "id": "recursive/flint-v1.1:free",
        "label": "Flint 1.1 (free)",
        "group": "flint",
        "sourceFile": "providers/openrouter/models/recursive/flint-v1.1:free.toml",
        "deprecated": false
      },
      "reflection/beam-1.0-501b-a23b": {
        "index": 302,
        "id": "reflection/beam-1.0-501b-a23b",
        "label": "Beam 1.0 501B A23B",
        "group": "beam",
        "sourceFile": "providers/openrouter/models/reflection/beam-1.0-501b-a23b.toml",
        "deprecated": false
      },
      "rekaai/reka-edge": {
        "index": 303,
        "id": "rekaai/reka-edge",
        "label": "Reka Edge",
        "group": "reka",
        "sourceFile": "providers/openrouter/models/rekaai/reka-edge.toml",
        "deprecated": false
      },
      "rekaai/reka-flash-3": {
        "index": 304,
        "id": "rekaai/reka-flash-3",
        "label": "Reka Flash 3",
        "group": "reka",
        "sourceFile": "providers/openrouter/models/rekaai/reka-flash-3.toml",
        "deprecated": false
      },
      "relace/relace-apply-3": {
        "index": 305,
        "id": "relace/relace-apply-3",
        "label": "Relace Apply 3",
        "group": "relace-apply",
        "sourceFile": "providers/openrouter/models/relace/relace-apply-3.toml",
        "deprecated": false
      },
      "relace/relace-search": {
        "index": 306,
        "id": "relace/relace-search",
        "label": "Relace Search",
        "group": "relace-search",
        "sourceFile": "providers/openrouter/models/relace/relace-search.toml",
        "deprecated": false
      },
      "ricursiveai/ripple-65b-preview": {
        "index": 307,
        "id": "ricursiveai/ripple-65b-preview",
        "label": "Ripple 65B Preview",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/ricursiveai/ripple-65b-preview.toml",
        "deprecated": false
      },
      "sakana/fugu-max": {
        "index": 308,
        "id": "sakana/fugu-max",
        "label": "Fugu Max",
        "group": "fugu-max",
        "sourceFile": "providers/openrouter/models/sakana/fugu-max.toml",
        "deprecated": false
      },
      "sakana/fugu-ultra": {
        "index": 309,
        "id": "sakana/fugu-ultra",
        "label": "Fugu Ultra",
        "group": "fugu-ultra",
        "sourceFile": "providers/openrouter/models/sakana/fugu-ultra.toml",
        "deprecated": false
      },
      "sakana/fugu-ultra-v2": {
        "index": 310,
        "id": "sakana/fugu-ultra-v2",
        "label": "Fugu Ultra v2",
        "group": "fugu-ultra",
        "sourceFile": "providers/openrouter/models/sakana/fugu-ultra-v2.toml",
        "deprecated": false
      },
      "sakana/sakana-namazu": {
        "index": 311,
        "id": "sakana/sakana-namazu",
        "label": "Sakana Namazu",
        "group": "sakana-namazu",
        "sourceFile": "providers/openrouter/models/sakana/sakana-namazu.toml",
        "deprecated": false
      },
      "sao10k/l3-lunaris-8b": {
        "index": 312,
        "id": "sao10k/l3-lunaris-8b",
        "label": "Llama 3 8B Lunaris",
        "group": "lunaris",
        "sourceFile": "providers/openrouter/models/sao10k/l3-lunaris-8b.toml",
        "deprecated": true
      },
      "scaledown/extract": {
        "index": 313,
        "id": "scaledown/extract",
        "label": "Extract",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/scaledown/extract.toml",
        "deprecated": false
      },
      "scaledown/summarize": {
        "index": 314,
        "id": "scaledown/summarize",
        "label": "Summarize",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/scaledown/summarize.toml",
        "deprecated": false
      },
      "scaledown/toolcall:free": {
        "index": 315,
        "id": "scaledown/toolcall:free",
        "label": "Toolcall (free)",
        "group": "Other",
        "sourceFile": "providers/openrouter/models/scaledown/toolcall:free.toml",
        "deprecated": false
      },
      "stepfun/step-3.7-flash": {
        "index": 316,
        "id": "stepfun/step-3.7-flash",
        "label": "Step 3.7 Flash",
        "group": "step-flash",
        "sourceFile": "providers/openrouter/models/stepfun/step-3.7-flash.toml",
        "deprecated": false
      },
      "stepfun/step-5": {
        "index": 317,
        "id": "stepfun/step-5",
        "label": "Step 5",
        "group": "step",
        "sourceFile": "providers/openrouter/models/stepfun/step-5.toml",
        "deprecated": false
      },
      "tencent/hy-mt2-1.8b": {
        "index": 318,
        "id": "tencent/hy-mt2-1.8b",
        "label": "Hy-MT2-1.8B",
        "group": "hy-mt",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-1.8b.toml",
        "deprecated": false
      },
      "tencent/hy-mt2-30b-a3b": {
        "index": 319,
        "id": "tencent/hy-mt2-30b-a3b",
        "label": "Hy-MT2-30B-A3B",
        "group": "hy-mt",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-30b-a3b.toml",
        "deprecated": false
      },
      "tencent/hy-mt2-7b": {
        "index": 320,
        "id": "tencent/hy-mt2-7b",
        "label": "Hy-MT2-7B",
        "group": "hy-mt",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-7b.toml",
        "deprecated": false
      },
      "tencent/hy4": {
        "index": 321,
        "id": "tencent/hy4",
        "label": "Hy4",
        "group": "hy",
        "sourceFile": "providers/openrouter/models/tencent/hy4.toml",
        "deprecated": false
      },
      "tencent/hy4-flash": {
        "index": 322,
        "id": "tencent/hy4-flash",
        "label": "Hy4 flash",
        "group": "hy-flash",
        "sourceFile": "providers/openrouter/models/tencent/hy4-flash.toml",
        "deprecated": false
      },
      "thedrummer/cydonia-24b-v4.1": {
        "index": 323,
        "id": "thedrummer/cydonia-24b-v4.1",
        "label": "Cydonia 24B V4.1",
        "group": "cydonia",
        "sourceFile": "providers/openrouter/models/thedrummer/cydonia-24b-v4.1.toml",
        "deprecated": false
      },
      "thedrummer/skyfall-36b-v2": {
        "index": 324,
        "id": "thedrummer/skyfall-36b-v2",
        "label": "Skyfall 36B V2",
        "group": "skyfall",
        "sourceFile": "providers/openrouter/models/thedrummer/skyfall-36b-v2.toml",
        "deprecated": false
      },
      "thedrummer/unslopnemo-12b": {
        "index": 325,
        "id": "thedrummer/unslopnemo-12b",
        "label": "UnslopNemo 12B",
        "group": "unslopnemo",
        "sourceFile": "providers/openrouter/models/thedrummer/unslopnemo-12b.toml",
        "deprecated": false
      },
      "thinkingmachines/inkling": {
        "index": 326,
        "id": "thinkingmachines/inkling",
        "label": "Inkling",
        "group": "inkling",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling.toml",
        "deprecated": false
      },
      "thinkingmachines/inkling-2-mini": {
        "index": 327,
        "id": "thinkingmachines/inkling-2-mini",
        "label": "Inkling 2 Mini",
        "group": "inkling-mini",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-mini.toml",
        "deprecated": false
      },
      "thinkingmachines/inkling-2-mini:tee": {
        "index": 328,
        "id": "thinkingmachines/inkling-2-mini:tee",
        "label": "Inkling 2 Mini (TEE)",
        "group": "inkling-mini",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-mini:tee.toml",
        "deprecated": false
      },
      "thinkingmachines/inkling-2-small": {
        "index": 329,
        "id": "thinkingmachines/inkling-2-small",
        "label": "Inkling 2 Small",
        "group": "inkling-small",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-small.toml",
        "deprecated": false
      },
      "thinkingmachines/inkling-small": {
        "index": 330,
        "id": "thinkingmachines/inkling-small",
        "label": "Inkling Small",
        "group": "inkling-small",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-small.toml",
        "deprecated": false
      },
      "tngtech/deepseek-r1t2-chimera": {
        "index": 331,
        "id": "tngtech/deepseek-r1t2-chimera",
        "label": "DeepSeek R1T2 Chimera",
        "group": "chimera",
        "sourceFile": "providers/openrouter/models/tngtech/deepseek-r1t2-chimera.toml",
        "deprecated": false
      },
      "upstage/solar-mini-4-5": {
        "index": 332,
        "id": "upstage/solar-mini-4-5",
        "label": "Solar Mini 4.5",
        "group": "solar-mini",
        "sourceFile": "providers/openrouter/models/upstage/solar-mini-4-5.toml",
        "deprecated": false
      },
      "upstage/solar-pro-4-contributor": {
        "index": 333,
        "id": "upstage/solar-pro-4-contributor",
        "label": "Solar Pro 4 Contributor",
        "group": "solar-pro",
        "sourceFile": "providers/openrouter/models/upstage/solar-pro-4-contributor.toml",
        "deprecated": false
      },
      "upstage/solar-pro4": {
        "index": 334,
        "id": "upstage/solar-pro4",
        "label": "Solar Pro 4",
        "group": "solar-pro",
        "sourceFile": "providers/openrouter/models/upstage/solar-pro4.toml",
        "deprecated": false
      },
      "writer/palmyra-x5": {
        "index": 335,
        "id": "writer/palmyra-x5",
        "label": "Palmyra X5",
        "group": "palmyra",
        "sourceFile": "providers/openrouter/models/writer/palmyra-x5.toml",
        "deprecated": false
      },
      "x-ai/grok-4.20": {
        "index": 336,
        "id": "x-ai/grok-4.20",
        "label": "Grok 4.20",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.20.toml",
        "deprecated": false
      },
      "x-ai/grok-4.20-multi-agent": {
        "index": 337,
        "id": "x-ai/grok-4.20-multi-agent",
        "label": "Grok 4.20 Multi-Agent",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.20-multi-agent.toml",
        "deprecated": false
      },
      "x-ai/grok-4.3": {
        "index": 338,
        "id": "x-ai/grok-4.3",
        "label": "Grok 4.3",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.3.toml",
        "deprecated": false
      },
      "x-ai/grok-4.5": {
        "index": 339,
        "id": "x-ai/grok-4.5",
        "label": "Grok 4.5",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.5.toml",
        "deprecated": false
      },
      "x-ai/grok-4.6": {
        "index": 340,
        "id": "x-ai/grok-4.6",
        "label": "Grok 4.6",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.6.toml",
        "deprecated": false
      },
      "x-ai/grok-4.7": {
        "index": 341,
        "id": "x-ai/grok-4.7",
        "label": "Grok 4.7",
        "group": "grok",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.7.toml",
        "deprecated": false
      },
      "xiaomi/mimo-v2.6-flash": {
        "index": 342,
        "id": "xiaomi/mimo-v2.6-flash",
        "label": "MiMo-V2.6-Flash",
        "group": "mimo-flash",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-flash.toml",
        "deprecated": false
      },
      "xiaomi/mimo-v2.6-flash-mopd": {
        "index": 343,
        "id": "xiaomi/mimo-v2.6-flash-mopd",
        "label": "MiMo-V2.6-Flash-MOPD",
        "group": "mimo-flash",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-flash-mopd.toml",
        "deprecated": false
      },
      "xiaomi/mimo-v2.6-pro": {
        "index": 344,
        "id": "xiaomi/mimo-v2.6-pro",
        "label": "MiMo-V2.6-Pro",
        "group": "mimo-pro",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-pro.toml",
        "deprecated": false
      },
      "xiaomi/mimo-v2.6-pro-ultraspeed": {
        "index": 345,
        "id": "xiaomi/mimo-v2.6-pro-ultraspeed",
        "label": "MiMo-V2.6-Pro-UltraSpeed",
        "group": "mimo-pro",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-pro-ultraspeed.toml",
        "deprecated": false
      },
      "z-ai/glm-4.5": {
        "index": 346,
        "id": "z-ai/glm-4.5",
        "label": "GLM-4.5",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5.toml",
        "deprecated": true
      },
      "z-ai/glm-4.5-air": {
        "index": 347,
        "id": "z-ai/glm-4.5-air",
        "label": "GLM-4.5-Air",
        "group": "glm-air",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5-air.toml",
        "deprecated": false
      },
      "z-ai/glm-4.5v": {
        "index": 348,
        "id": "z-ai/glm-4.5v",
        "label": "GLM-4.5V",
        "group": "glmv",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5v.toml",
        "deprecated": true
      },
      "z-ai/glm-4.6": {
        "index": 349,
        "id": "z-ai/glm-4.6",
        "label": "GLM-4.6",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.6.toml",
        "deprecated": false
      },
      "z-ai/glm-4.6v": {
        "index": 350,
        "id": "z-ai/glm-4.6v",
        "label": "GLM-4.6V",
        "group": "glmv",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.6v.toml",
        "deprecated": false
      },
      "z-ai/glm-4.7": {
        "index": 351,
        "id": "z-ai/glm-4.7",
        "label": "GLM-4.7",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.7.toml",
        "deprecated": false
      },
      "z-ai/glm-4.7-flash": {
        "index": 352,
        "id": "z-ai/glm-4.7-flash",
        "label": "GLM-4.7-Flash",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.7-flash.toml",
        "deprecated": false
      },
      "z-ai/glm-5": {
        "index": 353,
        "id": "z-ai/glm-5",
        "label": "GLM-5",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.toml",
        "deprecated": false
      },
      "z-ai/glm-5-turbo": {
        "index": 354,
        "id": "z-ai/glm-5-turbo",
        "label": "GLM-5-Turbo",
        "group": "glm-turbo",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5-turbo.toml",
        "deprecated": false
      },
      "z-ai/glm-5.1": {
        "index": 355,
        "id": "z-ai/glm-5.1",
        "label": "GLM-5.1",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.1.toml",
        "deprecated": false
      },
      "z-ai/glm-5.1:tee": {
        "index": 356,
        "id": "z-ai/glm-5.1:tee",
        "label": "GLM 5.1 (TEE)",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.1:tee.toml",
        "deprecated": false
      },
      "z-ai/glm-5.2": {
        "index": 357,
        "id": "z-ai/glm-5.2",
        "label": "GLM-5.2",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.2.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3": {
        "index": 358,
        "id": "z-ai/glm-5.3",
        "label": "GLM-5.3",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3-flash": {
        "index": 359,
        "id": "z-ai/glm-5.3-flash",
        "label": "GLM-5.3-Flash",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flash.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3-flash:tee": {
        "index": 360,
        "id": "z-ai/glm-5.3-flash:tee",
        "label": "GLM 5.3 Flash (TEE)",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flash:tee.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3-flashx": {
        "index": 361,
        "id": "z-ai/glm-5.3-flashx",
        "label": "GLM-5.3-FlashX",
        "group": "glm-flash",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flashx.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3-flashx-legal": {
        "index": 362,
        "id": "z-ai/glm-5.3-flashx-legal",
        "label": "GLM-5.3-FlashX-Legal",
        "group": "glm-flash-legal",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flashx-legal.toml",
        "deprecated": false
      },
      "z-ai/glm-5.3-prime": {
        "index": 363,
        "id": "z-ai/glm-5.3-prime",
        "label": "GLM 5.3 Prime",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-prime.toml",
        "deprecated": false
      },
      "z-ai/glm-5.4": {
        "index": 364,
        "id": "z-ai/glm-5.4",
        "label": "GLM-5.4",
        "group": "glm",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.4.toml",
        "deprecated": false
      },
      "z-ai/glm-5v-turbo": {
        "index": 365,
        "id": "z-ai/glm-5v-turbo",
        "label": "GLM-5V-Turbo",
        "group": "glmv-turbo",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5v-turbo.toml",
        "deprecated": false
      }
    }
  }
}
