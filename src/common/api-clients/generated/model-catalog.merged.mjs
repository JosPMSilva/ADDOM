export const GENERATED_MODEL_CATALOG_MERGED = {
  "providerAliases": {
    "google": "gemini",
    "moonshotai": "moonshot",
    "xai": "grok"
  },
  "providers": [
    {
      "providerId": "anthropic",
      "id": "anthropic",
      "name": "Anthropic",
      "defaultModel": "claude-sonnet-5-6",
      "env": [
        "ANTHROPIC_API_KEY"
      ],
      "keyHint": "sk-ant-api03-...",
      "keyUrl": "https://console.anthropic.com/settings/keys",
      "termsUrl": "https://www.anthropic.com/legal/commercial-terms",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:anthropic"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "claude-opus-5-6",
          "label": "Claude Opus 5.6",
          "group": "Claude 5",
          "aliases": [],
          "releaseDate": "2026-12-21",
          "lastUpdated": "2026-12-21",
          "knowledge": "2026-10",
          "structuredOutput": true,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 4,
            "outputUsdPer1M": 20,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 5,
            "cacheWrite1hUsdPer1M": 8,
            "notes": "Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": null,
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "display": "updates",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "medium"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-sonnet-5-6",
          "label": "Claude Sonnet 5.6",
          "group": "Claude 5",
          "aliases": [],
          "releaseDate": "2026-12-21",
          "lastUpdated": "2026-12-21",
          "knowledge": "2026-10",
          "structuredOutput": true,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "cacheWriteUsdPer1M": 2.5,
            "cacheWrite1hUsdPer1M": 4
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": null,
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "medium"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-opus-5-5",
          "label": "Claude Opus 5.5",
          "group": "Claude 5",
          "aliases": [
            "claude-opus-5",
            "claude-opus-4-8",
            "claude-opus-4-7",
            "claude-opus-4-6",
            "claude-opus-4-5",
            "claude-opus-4-5-20251101"
          ],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 4,
            "outputUsdPer1M": 20,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 5,
            "cacheWrite1hUsdPer1M": 8,
            "notes": "Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key"
                ],
                "request": {
                  "speed": "fast"
                },
                "pricing": "premium",
                "tokenPricing": {
                  "inputUsdPer1M": 8,
                  "outputUsdPer1M": 40,
                  "cacheReadUsdPer1M": 0.4,
                  "cacheWriteUsdPer1M": 10,
                  "cacheWrite1hUsdPer1M": 16,
                  "notes": "Fast mode rates; cache read is 0.05x input, 5-minute write 1.25x, 1-hour write 2x."
                }
              }
            },
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/anthropic",
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "display": "updates",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "medium"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive",
                    "display": "updates"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:anthropic"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
            "sourceFile": "providers/anthropic/models/claude-opus-5-5.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-sonnet-5-5",
          "label": "Claude Sonnet 5.5",
          "group": "Claude 5",
          "aliases": [
            "claude-sonnet-5",
            "claude-sonnet-4-6",
            "claude-sonnet-4-5",
            "claude-sonnet-4-5-20250929"
          ],
          "releaseDate": "2026-09-28",
          "lastUpdated": "2026-09-28",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "cacheWriteUsdPer1M": 2.5,
            "cacheWrite1hUsdPer1M": 4
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/anthropic",
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "high"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:anthropic"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
            "sourceFile": "providers/anthropic/models/claude-sonnet-5-5.toml",
            "verifiedAt": "2026-09-28",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-fable-5-2",
          "label": "Claude Fable 5.2",
          "group": "Claude 5",
          "aliases": [],
          "releaseDate": "2026-11-09",
          "lastUpdated": "2026-12-12",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 8,
            "outputUsdPer1M": 40,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 10,
            "cacheWrite1hUsdPer1M": 16,
            "notes": "Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/anthropic",
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "high"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:anthropic"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
            "sourceFile": "providers/anthropic/models/claude-fable-5-2.toml",
            "verifiedAt": "2026-11-09",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-fable-5-1",
          "label": "Claude Fable 5.1",
          "group": "Claude 5",
          "aliases": [
            "claude-fable-5"
          ],
          "releaseDate": "2026-09-01",
          "lastUpdated": "2026-09-01",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 10,
            "outputUsdPer1M": 50,
            "cacheReadUsdPer1M": 0.25,
            "cacheWriteUsdPer1M": 12.5,
            "cacheWrite1hUsdPer1M": 20,
            "notes": "Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/anthropic",
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "high"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:anthropic"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
            "sourceFile": "providers/anthropic/models/claude-fable-5-1.toml",
            "verifiedAt": "2026-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "claude-haiku-5-5",
          "label": "Claude Haiku 5.5",
          "group": "Claude 5",
          "aliases": [
            "claude-haiku-4-5",
            "claude-haiku-4-5-20251001"
          ],
          "releaseDate": "2026-10-07",
          "lastUpdated": "2026-10-07",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 100001,
                "inputUsdPer1M": 0.5,
                "outputUsdPer1M": 2.5,
                "cacheReadUsdPer1M": 0.05,
                "cacheWriteUsdPer1M": 0.625,
                "cacheWrite1hUsdPer1M": 1,
                "notes": "Requests with more than 100K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 0.1,
            "outputUsdPer1M": 0.5,
            "cacheReadUsdPer1M": 0.01,
            "cacheWriteUsdPer1M": 0.125,
            "cacheWrite1hUsdPer1M": 0.2,
            "notes": "Cache write base price is the 5-minute rate; the 1-hour rate is recorded separately."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "anthropic:effort"
              ],
              "notes": "Adaptive thinking is enabled explicitly; effort is the supported reasoning control."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/anthropic",
          "defaultProviderOptions": {
            "anthropic": {
              "thinking": {
                "type": "adaptive",
                "blockBinding": {
                  "prefixMismatchBehavior": "drop_block"
                }
              },
              "effort": "medium"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "medium"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "high"
                }
              }
            },
            {
              "id": "xhigh",
              "label": "XHigh",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "xhigh"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "anthropic": {
                  "thinking": {
                    "type": "adaptive"
                  },
                  "effort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:anthropic"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
            "sourceFile": "providers/anthropic/models/claude-haiku-5-5.toml",
            "verifiedAt": "2026-10-07",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "deepseek",
      "id": "deepseek",
      "name": "DeepSeek",
      "defaultModel": "deepseek-flash",
      "env": [
        "DEEPSEEK_API_KEY"
      ],
      "keyHint": "sk-...",
      "keyUrl": "https://platform.deepseek.com/api_keys",
      "termsUrl": "https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:deepseek"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
        "sourceFile": "providers/deepseek/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "deepseek-flash",
          "label": "DeepSeek V4.1 Flash",
          "group": "DeepSeek V4",
          "aliases": [
            "deepseek-v4-flash",
            "deepseek-v4-flash-vision-exp"
          ],
          "releaseDate": "2026-09-10",
          "lastUpdated": "2026-10-17",
          "knowledge": "2025-05",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 393216
          },
          "pricing": {
            "tiers": [
              {
                "id": "off-peak",
                "outsideUtcWeekdayHours": [
                  [
                    1,
                    4
                  ],
                  [
                    6,
                    10
                  ]
                ],
                "inputUsdPer1M": 0.15,
                "outputUsdPer1M": 0.6,
                "cacheReadUsdPer1M": 0.003,
                "notes": "Outside weekday peak hours (01:00-04:00 and 06:00-10:00 UTC)."
              },
              {
                "id": "peak",
                "utcWeekdayHours": [
                  [
                    1,
                    4
                  ],
                  [
                    6,
                    10
                  ]
                ],
                "inputUsdPer1M": 0.3,
                "outputUsdPer1M": 1.2,
                "cacheReadUsdPer1M": 0.006,
                "notes": "Weekdays 01:00-04:00 and 06:00-10:00 UTC."
              }
            ],
            "inputUsdPer1M": 0.3,
            "outputUsdPer1M": 1.2,
            "cacheReadUsdPer1M": 0.006,
            "notes": "Base prices use peak rates; off-peak rates apply outside the listed weekday windows. DeepSeek also bills Chinese public holidays off-peak; ADDOM cannot tell them apart and prices those windows at peak."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "deepseek:thinking",
                "deepseek:reasoningEffort"
              ],
              "notes": "DeepSeek V4 thinking is enabled by default and supports none, low, high, and max effort."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai-compatible",
          "defaultProviderOptions": {
            "deepseek": {
              "reasoningEffort": "high",
              "thinking": {
                "type": "enabled"
              }
            }
          },
          "variants": [
            {
              "id": "none",
              "label": "None",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "none",
                  "thinking": {
                    "type": "disabled"
                  }
                }
              }
            },
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "low",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "default": true,
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "high",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "max",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:deepseek"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
            "sourceFile": "providers/deepseek/models/deepseek-flash.toml",
            "verifiedAt": "2026-10-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "deepseek-v4-pro",
          "label": "DeepSeek V4 Pro",
          "group": "DeepSeek V4",
          "aliases": [],
          "releaseDate": "2026-08-13",
          "lastUpdated": "2026-08-13",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 393216
          },
          "pricing": {
            "tiers": [
              {
                "id": "off-peak",
                "outsideUtcWeekdayHours": [
                  [
                    1,
                    4
                  ],
                  [
                    6,
                    10
                  ]
                ],
                "inputUsdPer1M": 0.66,
                "outputUsdPer1M": 1.98,
                "cacheReadUsdPer1M": 0.022,
                "notes": "Outside weekday peak hours (01:00-04:00 and 06:00-10:00 UTC)."
              },
              {
                "id": "peak",
                "utcWeekdayHours": [
                  [
                    1,
                    4
                  ],
                  [
                    6,
                    10
                  ]
                ],
                "inputUsdPer1M": 1.32,
                "outputUsdPer1M": 3.96,
                "cacheReadUsdPer1M": 0.044,
                "notes": "Weekdays 01:00-04:00 and 06:00-10:00 UTC."
              }
            ],
            "inputUsdPer1M": 1.32,
            "outputUsdPer1M": 3.96,
            "cacheReadUsdPer1M": 0.044,
            "notes": "Base prices use peak rates; off-peak rates apply outside the listed weekday windows. DeepSeek also bills Chinese public holidays off-peak; ADDOM cannot tell them apart and prices those windows at peak."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "deepseek:thinking",
                "deepseek:reasoningEffort"
              ],
              "notes": "DeepSeek V4 thinking is enabled by default and supports none, low, high, and max effort."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai-compatible",
          "defaultProviderOptions": {
            "deepseek": {
              "reasoningEffort": "high",
              "thinking": {
                "type": "enabled"
              }
            }
          },
          "variants": [
            {
              "id": "none",
              "label": "None",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "none",
                  "thinking": {
                    "type": "disabled"
                  }
                }
              }
            },
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "low",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "default": true,
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "high",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "providerOptions": {
                "deepseek": {
                  "reasoningEffort": "max",
                  "thinking": {
                    "type": "enabled"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:deepseek"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
            "sourceFile": "providers/deepseek/models/deepseek-v4-pro.toml",
            "verifiedAt": "2026-08-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "gemini",
      "id": "gemini",
      "name": "Google Gemini",
      "defaultModel": "gemini-helium",
      "env": [
        "GOOGLE_API_KEY",
        "GOOGLE_GENERATIVE_AI_API_KEY",
        "GEMINI_API_KEY"
      ],
      "keyHint": "AIza...",
      "keyUrl": "https://aistudio.google.com/app/apikey",
      "termsUrl": "https://ai.google.dev/gemini-api/terms",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:google"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "gemini-4-carbon",
          "label": "Gemini 4 Carbon",
          "group": "Gemini 4",
          "aliases": [],
          "releaseDate": "2026-11-10",
          "lastUpdated": "2026-11-10",
          "knowledge": "2026-03",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "tiers": [
              {
                "id": "2026-12-01",
                "effectiveFrom": "2026-12-01T00:00:00Z",
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 20,
                "cacheReadUsdPer1M": 0.2
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "notes": "Rates through 2026-11-30. Google raises them on 2026-12-01 to $4 input, $20 output and $0.20 cache read per 1M tokens."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "google:thinkingConfig.includeThoughts",
                "google:thinkingConfig.thinkingLevel"
              ],
              "notes": "Gemini 4 reasoning uses provider-supported thinking levels."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "video",
              "audio",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/google",
          "defaultProviderOptions": {
            "google": {
              "thinkingConfig": {
                "includeThoughts": true,
                "thinkingLevel": "medium"
              }
            }
          },
          "variants": [
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "low"
                  }
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "default": true,
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "medium"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "high"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:google"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
            "sourceFile": "providers/google/models/gemini-4-carbon.toml",
            "verifiedAt": "2026-11-10",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gemini-4-neon",
          "label": "Gemini 4 Neon",
          "group": "Gemini 4",
          "aliases": [],
          "releaseDate": "2026-11-18",
          "lastUpdated": "2026-11-18",
          "knowledge": "2026-03",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 3,
            "outputUsdPer1M": 15,
            "cacheReadUsdPer1M": 0.15
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "google:thinkingConfig.includeThoughts",
                "google:thinkingConfig.thinkingLevel"
              ],
              "notes": "Gemini 4 reasoning uses provider-supported thinking levels."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "video",
              "audio",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/google",
          "defaultProviderOptions": {
            "google": {
              "thinkingConfig": {
                "includeThoughts": true,
                "thinkingLevel": "high"
              }
            }
          },
          "variants": [
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "low"
                  }
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "medium"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "default": true,
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "high"
                  }
                }
              }
            },
            {
              "id": "xhigh",
              "label": "Xhigh",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "xhigh"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:google"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
            "sourceFile": "providers/google/models/gemini-4-neon.toml",
            "verifiedAt": "2026-11-18",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gemini-helium",
          "label": "Gemini Helium",
          "group": "Gemini 4",
          "aliases": [],
          "releaseDate": "2026-12-18",
          "lastUpdated": "2026-12-18",
          "knowledge": "2026-03",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 1.5,
            "outputUsdPer1M": 7.5,
            "cacheReadUsdPer1M": 0.075
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "google:thinkingConfig.includeThoughts",
                "google:thinkingConfig.thinkingLevel"
              ],
              "notes": "Gemini 4 reasoning uses provider-supported thinking levels."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "video",
              "audio",
              "pdf",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/google",
          "defaultProviderOptions": {
            "google": {
              "thinkingConfig": {
                "includeThoughts": true,
                "thinkingLevel": "high"
              }
            }
          },
          "variants": [
            {
              "id": "minimal",
              "label": "Minimal",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "minimal"
                  }
                }
              }
            },
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "low"
                  }
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "medium"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "default": true,
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "high"
                  }
                }
              }
            },
            {
              "id": "xhigh",
              "label": "Xhigh",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "xhigh"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              },
              "openWeights": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_open_weights_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gemini-4-hydrogen",
          "label": "Gemini 4 Hydrogen",
          "group": "Gemini 4",
          "aliases": [],
          "releaseDate": "2026-11-12",
          "lastUpdated": "2026-11-12",
          "knowledge": "2026-03",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 1.5,
            "outputUsdPer1M": 7.5,
            "cacheReadUsdPer1M": 0.075
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "google:thinkingConfig.includeThoughts",
                "google:thinkingConfig.thinkingLevel"
              ],
              "notes": "Gemini 4 reasoning uses provider-supported thinking levels."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "video",
              "audio",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/google",
          "defaultProviderOptions": {
            "google": {
              "thinkingConfig": {
                "includeThoughts": true,
                "thinkingLevel": "high"
              }
            }
          },
          "variants": [
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "low"
                  }
                }
              }
            },
            {
              "id": "medium",
              "label": "Medium",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "medium"
                  }
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "default": true,
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "high"
                  }
                }
              }
            },
            {
              "id": "xhigh",
              "label": "Xhigh",
              "providerOptions": {
                "google": {
                  "thinkingConfig": {
                    "includeThoughts": true,
                    "thinkingLevel": "xhigh"
                  }
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:google"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
            "sourceFile": "providers/google/models/gemini-4-hydrogen.toml",
            "verifiedAt": "2026-11-12",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "grok",
      "id": "grok",
      "name": "xAI Grok",
      "defaultModel": "grok-4.7",
      "env": [
        "XAI_API_KEY"
      ],
      "keyHint": "xai-...",
      "keyUrl": "https://console.x.ai/",
      "termsUrl": "https://x.ai/legal/terms-of-service-enterprise",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:xai"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "grok-4.7",
          "label": "Grok 4.7",
          "group": "Grok 4",
          "aliases": [],
          "releaseDate": "2026-09-21",
          "lastUpdated": "2026-09-21",
          "knowledge": "2026-05",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 500000,
            "input": null,
            "output": 500000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 200000,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 12,
                "cacheReadUsdPer1M": 1,
                "notes": "Requests with 200K or more prompt tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 6,
            "cacheReadUsdPer1M": 0.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "xai:reasoningEffort"
              ],
              "notes": "Curated Grok reasoning variants map to xAI reasoning-effort provider options."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/xai",
          "defaultProviderOptions": {
            "xai": {
              "reasoningEffort": "high"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "medium"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "default": true,
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "xhigh"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:xai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.x.ai/docs/models",
            "sourceFile": "providers/xai/models/grok-4.7.toml",
            "verifiedAt": "2026-09-21",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "grok-4.6",
          "label": "Grok 4.6",
          "group": "Grok 4",
          "aliases": [],
          "releaseDate": "2026-08-12",
          "lastUpdated": "2026-08-12",
          "knowledge": "2026-02-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 500000,
            "input": null,
            "output": 500000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 200000,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 12,
                "cacheReadUsdPer1M": 1,
                "notes": "Requests with 200K or more prompt tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 6,
            "cacheReadUsdPer1M": 0.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "xai:reasoningEffort"
              ],
              "notes": "Curated Grok reasoning variants map to xAI reasoning-effort provider options."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/xai",
          "defaultProviderOptions": {
            "xai": {
              "reasoningEffort": "high"
            }
          },
          "variants": [
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "low"
                }
              }
            },
            {
              "id": "balanced",
              "label": "Balanced",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "medium"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "default": true,
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "xhigh"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:xai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.x.ai/docs/models",
            "sourceFile": "providers/xai/models/grok-4.6.toml",
            "verifiedAt": "2026-08-12",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "grok-4.3",
          "label": "Grok 4.3",
          "group": "Grok 4",
          "aliases": [],
          "releaseDate": "2026-04-17",
          "lastUpdated": "2026-04-17",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 30000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 200000,
                "inputUsdPer1M": 2.5,
                "outputUsdPer1M": 5,
                "cacheReadUsdPer1M": 0.4,
                "notes": "Requests with 200K or more prompt tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 2.5,
            "cacheReadUsdPer1M": 0.2
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "xai:reasoningEffort"
              ],
              "notes": "Curated Grok reasoning variants map to xAI reasoning-effort provider options."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/xai",
          "defaultProviderOptions": {
            "xai": {
              "reasoningEffort": "high"
            }
          },
          "variants": [
            {
              "id": "deep",
              "label": "Deep",
              "default": true,
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "xai": {
                  "reasoningEffort": "low"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:xai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.x.ai/docs/models",
            "sourceFile": "providers/xai/models/grok-4.3.toml",
            "verifiedAt": "2026-04-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "groq",
      "id": "groq",
      "name": "Groq",
      "defaultModel": "openai/gpt-oss-120b",
      "env": [
        "GROQ_API_KEY"
      ],
      "keyHint": "gsk_...",
      "keyUrl": "https://console.groq.com/keys",
      "termsUrl": "https://console.groq.com/docs/legal/services-agreement",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:groq"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "openai/gpt-oss-120b",
          "label": "GPT OSS 120B",
          "group": "OSS",
          "aliases": [],
          "releaseDate": "2025-08-05",
          "lastUpdated": "2025-08-05",
          "knowledge": "2024-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 131072,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 0.33,
            "outputUsdPer1M": 0.71,
            "cacheReadUsdPer1M": 0.17
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "groq:reasoningEffort"
              ],
              "notes": "Curated Groq reasoning models expose selectable reasoning effort through Groq provider options."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/groq",
          "defaultProviderOptions": {
            "groq": {
              "reasoningEffort": "medium"
            }
          },
          "variants": [
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "medium"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "low"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:groq"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://console.groq.com/docs/models",
            "sourceFile": "providers/groq/models/openai/gpt-oss-120b.toml",
            "verifiedAt": "2025-08-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "openai/gpt-oss-20b",
          "label": "GPT OSS 20B",
          "group": "OSS",
          "aliases": [],
          "releaseDate": "2025-08-05",
          "lastUpdated": "2025-08-05",
          "knowledge": "2024-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 131072,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 0.17,
            "outputUsdPer1M": 0.36,
            "cacheReadUsdPer1M": 0.09
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "groq:reasoningEffort"
              ],
              "notes": "Curated Groq reasoning models expose selectable reasoning effort through Groq provider options."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/groq",
          "defaultProviderOptions": {
            "groq": {
              "reasoningEffort": "medium"
            }
          },
          "variants": [
            {
              "id": "balanced",
              "label": "Balanced",
              "default": true,
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "medium"
                }
              }
            },
            {
              "id": "deep",
              "label": "Deep",
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "low"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:groq"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://console.groq.com/docs/models",
            "sourceFile": "providers/groq/models/openai/gpt-oss-20b.toml",
            "verifiedAt": "2025-08-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "qwen/qwen3.6-27b",
          "label": "Qwen3.6 27B",
          "group": "Reasoning",
          "aliases": [],
          "limits": {
            "context": null,
            "input": null,
            "output": null
          },
          "pricing": null,
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "groq:reasoningEffort"
              ],
              "notes": "Curated Groq reasoning models expose selectable reasoning effort through Groq provider options."
            },
            "toolCall": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": []
          },
          "providerTransport": null,
          "defaultProviderOptions": {
            "groq": {
              "reasoningEffort": "default"
            }
          },
          "variants": [
            {
              "id": "thinking",
              "label": "Thinking",
              "default": true,
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "default"
                }
              }
            },
            {
              "id": "fast",
              "label": "Fast",
              "providerOptions": {
                "groq": {
                  "reasoningEffort": "none"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "groq/compound",
          "label": "Compound",
          "group": "Groq",
          "aliases": [],
          "limits": {
            "context": null,
            "input": null,
            "output": null
          },
          "pricing": null,
          "capabilities": {
            "reasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Groq Compound accepts Groq-managed built-in tools, not ADDOM custom tools."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": []
          },
          "providerTransport": null,
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "toolCall": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_tool_call_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "groq/compound-mini",
          "label": "Compound Mini",
          "group": "Groq",
          "aliases": [],
          "limits": {
            "context": null,
            "input": null,
            "output": null
          },
          "pricing": null,
          "capabilities": {
            "reasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Groq Compound Mini accepts Groq-managed built-in tools, not ADDOM custom tools."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": []
          },
          "providerTransport": null,
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "toolCall": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_tool_call_until_toml_migration"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "lmstudio",
      "id": "lmstudio",
      "name": "LM Studio (local)",
      "defaultModel": "",
      "keyUrl": "https://lmstudio.ai/",
      "noKeyRequired": true,
      "localAvailable": false,
      "availability": {
        "status": "unknown",
        "requiresKey": false,
        "localAvailable": false,
        "gates": [],
        "notes": null
      },
      "provenance": {
        "source": "addom_curated_registry",
        "sourceUrl": null,
        "sourceFile": null,
        "verifiedAt": null,
        "trustLevel": "override",
        "notes": null,
        "fields": {}
      },
      "models": []
    },
    {
      "providerId": "mistral",
      "id": "mistral",
      "name": "Mistral",
      "defaultModel": "mistral-large-4-0",
      "env": [
        "MISTRAL_API_KEY"
      ],
      "keyHint": "...",
      "keyUrl": "https://console.mistral.ai/api-keys/",
      "termsUrl": "https://legal.mistral.ai/terms/commercial-terms-of-service",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:mistral"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "mistral-large-4-0",
          "label": "Mistral Large 4",
          "group": "Mistral",
          "aliases": [],
          "structuredOutput": true,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": null
          },
          "pricing": {
            "inputUsdPer1M": 0.7,
            "outputUsdPer1M": 2.1,
            "cacheReadUsdPer1M": 0.07
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "mistral:reasoningEffort"
              ],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": null,
          "defaultProviderOptions": {},
          "variants": [
            {
              "id": "low",
              "label": "low",
              "providerOptions": {
                "mistral": {
                  "reasoningEffort": "low"
                }
              }
            },
            {
              "id": "high",
              "label": "high",
              "providerOptions": {
                "mistral": {
                  "reasoningEffort": "high"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": null
          },
          "provenance": {
            "source": "unknown",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": null,
            "trustLevel": "unknown",
            "notes": null,
            "fields": {
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "mistral-small-2603",
          "label": "Mistral Small 4",
          "group": "Mistral",
          "aliases": [],
          "releaseDate": "2026-03-16",
          "lastUpdated": "2026-03-16",
          "knowledge": "2025-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 262144,
            "input": null,
            "output": 256000
          },
          "pricing": {
            "inputUsdPer1M": 0.15,
            "outputUsdPer1M": 0.6,
            "cacheReadUsdPer1M": 0.015
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "mistral:reasoningEffort"
              ],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/mistral",
          "defaultProviderOptions": {},
          "variants": [
            {
              "id": "none",
              "label": "none",
              "providerOptions": {
                "mistral": {
                  "reasoningEffort": "none"
                }
              }
            },
            {
              "id": "high",
              "label": "high",
              "providerOptions": {
                "mistral": {
                  "reasoningEffort": "high"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:mistral"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
            "sourceFile": "providers/mistral/models/mistral-small-2603.toml",
            "verifiedAt": "2026-03-16",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "moonshot",
      "id": "moonshot",
      "name": "Moonshot AI",
      "defaultModel": "kimi-k3.1-pro",
      "env": [
        "MOONSHOT_API_KEY"
      ],
      "keyHint": "sk-...",
      "keyUrl": "https://platform.moonshot.ai/console/api-keys",
      "baseUrl": "https://api.moonshot.ai/v1",
      "termsUrl": "https://platform.moonshot.ai/docs/agreement/modeluse",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:moonshotai"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "kimi-k3.1-pro",
          "label": "Kimi K3.1 Pro",
          "group": "Kimi K3",
          "aliases": [],
          "releaseDate": "2026-10-23",
          "lastUpdated": "2026-10-23",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 1048576
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.2
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "moonshot:reasoningEffort"
              ],
              "notes": "Kimi K3 always reasons and supports low, high, and max effort."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": false,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai-compatible",
          "defaultProviderOptions": {
            "moonshot": {
              "reasoningEffort": "max"
            }
          },
          "variants": [
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "low"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "default": true,
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:moonshotai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
            "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro.toml",
            "verifiedAt": "2026-10-23",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "kimi-k3.1-pro-highspeed",
          "label": "Kimi K3.1 Pro Highspeed",
          "group": "Kimi K3",
          "aliases": [],
          "releaseDate": "2026-10-23",
          "lastUpdated": "2026-10-23",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 1048576
          },
          "pricing": {
            "inputUsdPer1M": 4,
            "outputUsdPer1M": 20,
            "cacheReadUsdPer1M": 0.2
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [
                "moonshot:reasoningEffort"
              ],
              "notes": "Kimi K3 always reasons and supports low, high, and max effort."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": false,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai-compatible",
          "defaultProviderOptions": {
            "moonshot": {
              "reasoningEffort": "max"
            }
          },
          "variants": [
            {
              "id": "low",
              "label": "Low",
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "low"
                }
              }
            },
            {
              "id": "high",
              "label": "High",
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "high"
                }
              }
            },
            {
              "id": "max",
              "label": "Max",
              "default": true,
              "providerOptions": {
                "moonshot": {
                  "reasoningEffort": "max"
                }
              }
            }
          ],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:moonshotai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
            "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro-highspeed.toml",
            "verifiedAt": "2026-10-23",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "ollama",
      "id": "ollama",
      "name": "Ollama (local)",
      "defaultModel": "",
      "keyUrl": "https://ollama.com/download",
      "noKeyRequired": true,
      "localAvailable": false,
      "availability": {
        "status": "unknown",
        "requiresKey": false,
        "localAvailable": false,
        "gates": [],
        "notes": null
      },
      "provenance": {
        "source": "addom_curated_registry",
        "sourceUrl": null,
        "sourceFile": null,
        "verifiedAt": null,
        "trustLevel": "override",
        "notes": null,
        "fields": {}
      },
      "models": []
    },
    {
      "providerId": "openai",
      "id": "openai",
      "name": "OpenAI",
      "defaultModel": "gpt-6-luna",
      "env": [
        "OPENAI_API_KEY"
      ],
      "keyHint": "sk-...",
      "keyUrl": "https://platform.openai.com/api-keys",
      "termsUrl": "https://openai.com/policies/service-terms",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:openai"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "gpt-6.3-astra",
          "label": "GPT-6.3 Astra",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-12-11",
          "lastUpdated": "2026-12-12",
          "knowledge": "2026-05",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 16,
                "outputUsdPer1M": 60,
                "cacheReadUsdPer1M": 0.8,
                "cacheWriteUsdPer1M": 20,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 8,
            "outputUsdPer1M": 40,
            "cacheReadUsdPer1M": 0.4,
            "cacheWriteUsdPer1M": 10,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf",
              "audio"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6.3-astra.toml",
            "verifiedAt": "2026-12-11",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6.2-astra",
          "label": "GPT-6.2 Astra",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-11-17",
          "lastUpdated": "2026-11-19",
          "knowledge": "2026-05",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 16,
                "outputUsdPer1M": 60,
                "cacheReadUsdPer1M": 0.8,
                "cacheWriteUsdPer1M": 20,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 8,
            "outputUsdPer1M": 40,
            "cacheReadUsdPer1M": 0.4,
            "cacheWriteUsdPer1M": 10,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6.2-astra.toml",
            "verifiedAt": "2026-11-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6.2-sol",
          "label": "GPT-6.2 Sol",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-11-17",
          "lastUpdated": "2026-11-19",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 15,
                "cacheReadUsdPer1M": 0.2,
                "cacheWriteUsdPer1M": 5,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "cacheWriteUsdPer1M": 2.5,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6.2-sol.toml",
            "verifiedAt": "2026-11-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6.1-sol",
          "label": "GPT-6.1 Sol",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-09-29",
          "lastUpdated": "2026-09-29",
          "knowledge": "2026-04",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 15,
                "cacheReadUsdPer1M": 0.2,
                "cacheWriteUsdPer1M": 5,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "cacheWriteUsdPer1M": 2.5,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6.1-sol.toml",
            "verifiedAt": "2026-09-29",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6.1-terra",
          "label": "GPT-6.1 Terra",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-10-26",
          "lastUpdated": "2026-10-26",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 2,
                "outputUsdPer1M": 7.5,
                "cacheReadUsdPer1M": 0.1,
                "cacheWriteUsdPer1M": 2.5,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 1,
            "outputUsdPer1M": 5,
            "cacheReadUsdPer1M": 0.05,
            "cacheWriteUsdPer1M": 1.25
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6.1-terra.toml",
            "verifiedAt": "2026-10-26",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6-astra",
          "label": "GPT-6 Astra",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-09-04",
          "lastUpdated": "2026-09-04",
          "knowledge": "2026-04",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 20,
                "outputUsdPer1M": 75,
                "cacheReadUsdPer1M": 2,
                "cacheWriteUsdPer1M": 25,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 10,
            "outputUsdPer1M": 50,
            "cacheReadUsdPer1M": 1,
            "cacheWriteUsdPer1M": 12.5,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6-astra.toml",
            "verifiedAt": "2026-09-04",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6-sol",
          "label": "GPT-6 Sol",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-04",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 15,
                "cacheReadUsdPer1M": 0.4,
                "cacheWriteUsdPer1M": 5,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 2.5,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6-sol.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-6-luna",
          "label": "GPT-6 Luna",
          "group": "GPT-6",
          "aliases": [],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-05",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "long-context",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 0.2,
                "outputUsdPer1M": 0.75,
                "cacheReadUsdPer1M": 0.02,
                "cacheWriteUsdPer1M": 0.25,
                "notes": "Requests with more than 272K input tokens use long-context rates for the full request."
              }
            ],
            "inputUsdPer1M": 0.1,
            "outputUsdPer1M": 0.5,
            "cacheReadUsdPer1M": 0.01,
            "cacheWriteUsdPer1M": 0.125,
            "notes": "Fast mode is priced at 2x the applicable Standard or long-context rates."
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-6-luna.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_pricing_until_toml_migration"
              },
              "limits": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_limit_until_toml_migration"
              },
              "reasoning": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_reasoning_until_toml_migration"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_attachment_until_toml_migration"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              },
              "release": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_release_until_toml_migration"
              },
              "structuredOutput": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_structured_output_until_toml_migration"
              },
              "knowledge": {
                "state": "override",
                "trustLevel": "override",
                "reason": "retained_curated_knowledge_until_toml_migration"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-5.6-sol",
          "label": "GPT-5.6 Sol",
          "group": "GPT-5.6",
          "aliases": [],
          "releaseDate": "2026-07-09",
          "lastUpdated": "2026-07-09",
          "knowledge": "2026-02-16",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 10,
                "outputUsdPer1M": 45,
                "cacheReadUsdPer1M": 1,
                "cacheWriteUsdPer1M": 12.5
              }
            ],
            "inputUsdPer1M": 5,
            "outputUsdPer1M": 30,
            "cacheReadUsdPer1M": 0.5,
            "cacheWriteUsdPer1M": 6.25
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-5.6-sol.toml",
            "verifiedAt": "2026-07-09",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-5.6-terra",
          "label": "GPT-5.6 Terra",
          "group": "GPT-5.6",
          "aliases": [],
          "releaseDate": "2026-07-09",
          "lastUpdated": "2026-07-09",
          "knowledge": "2026-02-16",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 18,
                "cacheReadUsdPer1M": 0.4,
                "cacheWriteUsdPer1M": 5
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 12,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 2.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-5.6-terra.toml",
            "verifiedAt": "2026-07-09",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-5.5",
          "label": "GPT-5.5",
          "group": "GPT-5",
          "aliases": [],
          "releaseDate": "2026-04-23",
          "lastUpdated": "2026-04-23",
          "knowledge": "2025-12-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 10,
                "outputUsdPer1M": 45,
                "cacheReadUsdPer1M": 1
              }
            ],
            "inputUsdPer1M": 5,
            "outputUsdPer1M": 30,
            "cacheReadUsdPer1M": 0.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-5.5.toml",
            "verifiedAt": "2026-04-23",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "gpt-5.4",
          "label": "GPT-5.4",
          "group": "GPT-5",
          "aliases": [],
          "releaseDate": "2026-03-05",
          "lastUpdated": "2026-03-05",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 5,
                "outputUsdPer1M": 22.5,
                "cacheReadUsdPer1M": 0.5
              }
            ],
            "inputUsdPer1M": 2.5,
            "outputUsdPer1M": 15,
            "cacheReadUsdPer1M": 0.25
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": {
              "fast": {
                "authMethods": [
                  "api_key",
                  "chatgpt_plan"
                ],
                "request": {
                  "serviceTier": "priority"
                },
                "pricing": "premium",
                "tokenPricing": null
              }
            },
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/openai",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:openai"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://platform.openai.com/docs/models",
            "sourceFile": "providers/openai/models/gpt-5.4.toml",
            "verifiedAt": "2026-03-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        }
      ]
    },
    {
      "providerId": "openrouter",
      "id": "openrouter",
      "name": "OpenRouter",
      "defaultModel": "openai/gpt-5.6-sol",
      "env": [
        "OPENROUTER_API_KEY"
      ],
      "keyHint": "sk-or-v1-...",
      "keyUrl": "https://openrouter.ai/settings/keys",
      "baseUrl": "https://openrouter.ai/api/v1",
      "termsUrl": "https://openrouter.ai/terms",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:openrouter"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "anthropic/claude-opus-5.6",
          "label": "anthropic/claude-opus-5.6",
          "group": "Anthropic",
          "aliases": [],
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": null,
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": null,
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "addom_curated_registry",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": "2026-09-23",
            "trustLevel": "override",
            "notes": null,
            "fields": {}
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-opus-5-6. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "anthropic/claude-sonnet-5.6",
          "label": "anthropic/claude-sonnet-5.6",
          "group": "Anthropic",
          "aliases": [],
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": null,
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "file"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": null,
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "addom_curated_registry",
            "sourceUrl": null,
            "sourceFile": null,
            "verifiedAt": "2026-09-23",
            "trustLevel": "override",
            "notes": null,
            "fields": {}
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-sonnet-5-6. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "anthropic/claude-opus-5.5",
          "label": "anthropic/claude-opus-5.5",
          "group": "Anthropic",
          "aliases": [],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 4,
            "outputUsdPer1M": 20,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/anthropic/claude-opus-5.5.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-opus-5-5. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "anthropic/claude-sonnet-5.5",
          "label": "anthropic/claude-sonnet-5.5",
          "group": "Anthropic",
          "aliases": [],
          "releaseDate": "2026-09-28",
          "lastUpdated": "2026-09-28",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.1,
            "cacheWriteUsdPer1M": 2.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-5.5.toml",
            "verifiedAt": "2026-09-28",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-sonnet-5-5. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "anthropic/claude-haiku-5.5",
          "label": "anthropic/claude-haiku-5.5",
          "group": "Anthropic",
          "aliases": [],
          "releaseDate": "2026-10-07",
          "lastUpdated": "2026-10-07",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_100000",
                "minPromptTokens": 100001,
                "inputUsdPer1M": 0.5,
                "outputUsdPer1M": 2.5,
                "cacheReadUsdPer1M": 0.05,
                "cacheWriteUsdPer1M": 0.625
              }
            ],
            "inputUsdPer1M": 0.1,
            "outputUsdPer1M": 0.5,
            "cacheReadUsdPer1M": 0.01,
            "cacheWriteUsdPer1M": 0.125
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/anthropic/claude-haiku-5.5.toml",
            "verifiedAt": "2026-10-07",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-haiku-5-5. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "anthropic/claude-fable-5.1",
          "label": "anthropic/claude-fable-5.1",
          "group": "Anthropic",
          "aliases": [],
          "releaseDate": "2026-09-01",
          "lastUpdated": "2026-09-01",
          "knowledge": "2026-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 10,
            "outputUsdPer1M": 50,
            "cacheReadUsdPer1M": 0.25,
            "cacheWriteUsdPer1M": 12.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.1.toml",
            "verifiedAt": "2026-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for anthropic/claude-fable-5-1. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. ID punctuation differs."
        },
        {
          "id": "openai/gpt-6-astra",
          "label": "openai/gpt-6-astra",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-09-04",
          "lastUpdated": "2026-09-04",
          "knowledge": "2026-04-30",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 20,
                "outputUsdPer1M": 75,
                "cacheReadUsdPer1M": 2,
                "cacheWriteUsdPer1M": 25
              }
            ],
            "inputUsdPer1M": 10,
            "outputUsdPer1M": 50,
            "cacheReadUsdPer1M": 1,
            "cacheWriteUsdPer1M": 12.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-6-astra.toml",
            "verifiedAt": "2026-09-04",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-6-astra. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-6-sol",
          "label": "openai/gpt-6-sol",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-04-20",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 15,
                "cacheReadUsdPer1M": 0.4,
                "cacheWriteUsdPer1M": 5
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 2.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-6-sol.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-6-sol. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-6-luna",
          "label": "openai/gpt-6-luna",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-09-22",
          "lastUpdated": "2026-09-22",
          "knowledge": "2026-05-18",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 0.2,
                "outputUsdPer1M": 0.75,
                "cacheReadUsdPer1M": 0.02,
                "cacheWriteUsdPer1M": 0.25
              }
            ],
            "inputUsdPer1M": 0.1,
            "outputUsdPer1M": 0.5,
            "cacheReadUsdPer1M": 0.01,
            "cacheWriteUsdPer1M": 0.125
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-6-luna.toml",
            "verifiedAt": "2026-09-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-6-luna. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.6-sol",
          "label": "openai/gpt-5.6-sol",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-07-09",
          "lastUpdated": "2026-07-09",
          "knowledge": "2026-02-16",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 10,
                "outputUsdPer1M": 45,
                "cacheReadUsdPer1M": 1,
                "cacheWriteUsdPer1M": 12.5
              }
            ],
            "inputUsdPer1M": 5,
            "outputUsdPer1M": 30,
            "cacheReadUsdPer1M": 0.5,
            "cacheWriteUsdPer1M": 6.25
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.6-sol.toml",
            "verifiedAt": "2026-07-09",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.6-sol. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.6-terra",
          "label": "openai/gpt-5.6-terra",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-07-09",
          "lastUpdated": "2026-07-09",
          "knowledge": "2026-02-16",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 18,
                "cacheReadUsdPer1M": 0.4,
                "cacheWriteUsdPer1M": 5
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 12,
            "cacheReadUsdPer1M": 0.2,
            "cacheWriteUsdPer1M": 2.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.6-terra.toml",
            "verifiedAt": "2026-07-09",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.6-terra. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.5",
          "label": "openai/gpt-5.5",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-04-23",
          "lastUpdated": "2026-04-23",
          "knowledge": "2025-12-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 10,
                "outputUsdPer1M": 45,
                "cacheReadUsdPer1M": 1
              }
            ],
            "inputUsdPer1M": 5,
            "outputUsdPer1M": 30,
            "cacheReadUsdPer1M": 0.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.5.toml",
            "verifiedAt": "2026-04-23",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.5. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.5-pro",
          "label": "openai/gpt-5.5-pro",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-04-23",
          "lastUpdated": "2026-04-23",
          "knowledge": "2025-12-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 60,
                "outputUsdPer1M": 270
              }
            ],
            "inputUsdPer1M": 30,
            "outputUsdPer1M": 180
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.5-pro.toml",
            "verifiedAt": "2026-04-23",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.5-pro. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.4-pro",
          "label": "openai/gpt-5.4-pro",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-03-05",
          "lastUpdated": "2026-03-05",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 60,
                "outputUsdPer1M": 270
              }
            ],
            "inputUsdPer1M": 30,
            "outputUsdPer1M": 180
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.4-pro.toml",
            "verifiedAt": "2026-03-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.4-pro. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.4-mini",
          "label": "openai/gpt-5.4-mini",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-03-17",
          "lastUpdated": "2026-03-17",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 0.75,
            "outputUsdPer1M": 4.5,
            "cacheReadUsdPer1M": 0.075
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "pdf",
                "image"
              ],
              "modalities": [
                "pdf",
                "image",
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "pdf",
              "image",
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.4-mini.toml",
            "verifiedAt": "2026-03-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.4-mini. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.4-nano",
          "label": "openai/gpt-5.4-nano",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-03-17",
          "lastUpdated": "2026-03-17",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 0.2,
            "outputUsdPer1M": 1.25,
            "cacheReadUsdPer1M": 0.02
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "pdf",
                "image"
              ],
              "modalities": [
                "pdf",
                "image",
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "pdf",
              "image",
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.4-nano.toml",
            "verifiedAt": "2026-03-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.4-nano. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.4",
          "label": "openai/gpt-5.4",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2026-03-05",
          "lastUpdated": "2026-03-05",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1050000,
            "input": 922000,
            "output": 128000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_272000",
                "minPromptTokens": 272001,
                "inputUsdPer1M": 5,
                "outputUsdPer1M": 22.5,
                "cacheReadUsdPer1M": 0.5
              }
            ],
            "inputUsdPer1M": 2.5,
            "outputUsdPer1M": 15,
            "cacheReadUsdPer1M": 0.25
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.4.toml",
            "verifiedAt": "2026-03-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.4. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.2",
          "label": "openai/gpt-5.2",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-12-11",
          "lastUpdated": "2025-12-11",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 1.75,
            "outputUsdPer1M": 14,
            "cacheReadUsdPer1M": 0.175
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "pdf",
                "image"
              ],
              "modalities": [
                "pdf",
                "image",
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "pdf",
              "image",
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.2.toml",
            "verifiedAt": "2025-12-11",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.2. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.1",
          "label": "openai/gpt-5.1",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-11-13",
          "lastUpdated": "2025-11-13",
          "knowledge": "2024-09-30",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.125
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "image",
                "text",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "image",
              "text",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.1.toml",
            "verifiedAt": "2025-11-13",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.1. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5-mini",
          "label": "openai/gpt-5-mini",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-08-07",
          "lastUpdated": "2025-08-07",
          "knowledge": "2024-05-31",
          "structuredOutput": true,
          "openWeights": false,
          "deprecated": true,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 0.25,
            "outputUsdPer1M": 2,
            "cacheReadUsdPer1M": 0.03
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5-mini.toml",
            "verifiedAt": "2025-08-07",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5-mini. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5-nano",
          "label": "openai/gpt-5-nano",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-08-07",
          "lastUpdated": "2025-08-07",
          "knowledge": "2024-05-31",
          "structuredOutput": true,
          "openWeights": false,
          "deprecated": true,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 0.05,
            "outputUsdPer1M": 0.4,
            "cacheReadUsdPer1M": 0.01
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5-nano.toml",
            "verifiedAt": "2025-08-07",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5-nano. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.2-codex",
          "label": "openai/gpt-5.2-codex",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-12-11",
          "lastUpdated": "2025-12-11",
          "knowledge": "2025-08-31",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 1.75,
            "outputUsdPer1M": 14,
            "cacheReadUsdPer1M": 0.175
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.2-codex.toml",
            "verifiedAt": "2025-12-11",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.2-codex. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.1-codex",
          "label": "openai/gpt-5.1-codex",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-11-13",
          "lastUpdated": "2025-11-13",
          "knowledge": "2024-09-30",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.13
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex.toml",
            "verifiedAt": "2025-11-13",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.1-codex. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.1-codex-mini",
          "label": "openai/gpt-5.1-codex-mini",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-11-13",
          "lastUpdated": "2025-11-13",
          "knowledge": "2024-09-30",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 0.25,
            "outputUsdPer1M": 2,
            "cacheReadUsdPer1M": 0.03
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-mini.toml",
            "verifiedAt": "2025-11-13",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.1-codex-mini. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-5.1-codex-max",
          "label": "openai/gpt-5.1-codex-max",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-11-13",
          "lastUpdated": "2025-11-13",
          "knowledge": "2024-09-30",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 400000,
            "input": 272000,
            "output": 128000
          },
          "pricing": {
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 10,
            "cacheReadUsdPer1M": 0.125
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-max.toml",
            "verifiedAt": "2025-11-13",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-5.1-codex-max. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-4.1-mini",
          "label": "openai/gpt-4.1-mini",
          "group": "OpenAI",
          "aliases": [],
          "releaseDate": "2025-04-14",
          "lastUpdated": "2025-04-14",
          "knowledge": "2024-06",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1047576,
            "input": null,
            "output": 32768
          },
          "pricing": {
            "inputUsdPer1M": 0.4,
            "outputUsdPer1M": 1.6,
            "cacheReadUsdPer1M": 0.1
          },
          "capabilities": {
            "reasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-4.1-mini.toml",
            "verifiedAt": "2025-04-14",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for openai/gpt-4.1-mini. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "google/gemini-3-flash-preview",
          "label": "google/gemini-3-flash-preview",
          "group": "Google Gemini",
          "aliases": [],
          "releaseDate": "2025-12-17",
          "lastUpdated": "2025-12-17",
          "knowledge": "2025-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 0.5,
            "outputUsdPer1M": 3,
            "reasoningUsdPer1M": 3,
            "cacheReadUsdPer1M": 0.05,
            "cacheWriteUsdPer1M": 0.083333,
            "inputAudioUsdPer1M": 1
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "video",
                "audio",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "video",
              "audio",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/google/gemini-3-flash-preview.toml",
            "verifiedAt": "2025-12-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for gemini/gemini-3-flash-preview. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "google/gemini-2.5-flash-lite",
          "label": "google/gemini-2.5-flash-lite",
          "group": "Google Gemini",
          "aliases": [],
          "releaseDate": "2025-07-22",
          "lastUpdated": "2025-07-22",
          "knowledge": "2025-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 65535
          },
          "pricing": {
            "inputUsdPer1M": 0.1,
            "outputUsdPer1M": 0.4,
            "reasoningUsdPer1M": 0.4,
            "cacheReadUsdPer1M": 0.01,
            "cacheWriteUsdPer1M": 0.083333,
            "inputAudioUsdPer1M": 0.3
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "audio",
                "video",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "audio",
              "video",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/google/gemini-2.5-flash-lite.toml",
            "verifiedAt": "2025-07-22",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for gemini/gemini-2.5-flash-lite. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "moonshotai/kimi-k2.5",
          "label": "moonshotai/kimi-k2.5",
          "group": "Moonshot AI",
          "aliases": [],
          "releaseDate": "2026-01-27",
          "lastUpdated": "2026-01-27",
          "knowledge": "2025-01",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 262144,
            "input": null,
            "output": 262144
          },
          "pricing": {
            "inputUsdPer1M": 0.5,
            "outputUsdPer1M": 2.5,
            "cacheReadUsdPer1M": 0.15
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.5.toml",
            "verifiedAt": "2026-01-27",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for moonshot/kimi-k2.5. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "x-ai/grok-4.6",
          "label": "x-ai/grok-4.6",
          "group": "xAI Grok",
          "aliases": [],
          "releaseDate": "2026-08-12",
          "lastUpdated": "2026-08-12",
          "knowledge": "2026-02-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 500000,
            "input": null,
            "output": 500000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_200000",
                "minPromptTokens": 200001,
                "inputUsdPer1M": 4,
                "outputUsdPer1M": 12,
                "cacheReadUsdPer1M": 1
              }
            ],
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 6,
            "cacheReadUsdPer1M": 0.5
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/x-ai/grok-4.6.toml",
            "verifiedAt": "2026-08-12",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for grok/grok-4.6. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "x-ai/grok-4.3",
          "label": "x-ai/grok-4.3",
          "group": "xAI Grok",
          "aliases": [],
          "releaseDate": "2026-04-17",
          "lastUpdated": "2026-04-17",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 1000000,
            "input": null,
            "output": 30000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_200000",
                "minPromptTokens": 200001,
                "inputUsdPer1M": 2.5,
                "outputUsdPer1M": 5,
                "cacheReadUsdPer1M": 0.4
              }
            ],
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 2.5,
            "cacheReadUsdPer1M": 0.2
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/x-ai/grok-4.3.toml",
            "verifiedAt": "2026-04-17",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for grok/grok-4.3. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "x-ai/grok-4.20",
          "label": "x-ai/grok-4.20",
          "group": "xAI Grok",
          "aliases": [],
          "releaseDate": "2026-03-31",
          "lastUpdated": "2026-03-31",
          "knowledge": "2025-09-01",
          "structuredOutput": true,
          "openWeights": false,
          "limits": {
            "context": 2000000,
            "input": null,
            "output": 1800000
          },
          "pricing": {
            "tiers": [
              {
                "id": "context_over_200000",
                "minPromptTokens": 200001,
                "inputUsdPer1M": 2.5,
                "outputUsdPer1M": 5,
                "cacheReadUsdPer1M": 0.4
              }
            ],
            "inputUsdPer1M": 1.25,
            "outputUsdPer1M": 2.5,
            "cacheReadUsdPer1M": 0.2
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image",
                "pdf"
              ],
              "modalities": [
                "text",
                "image",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/x-ai/grok-4.20.toml",
            "verifiedAt": "2026-03-31",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for grok/grok-4.20-0309-reasoning. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Remap from curated model ID to route x-ai/grok-4.20. OpenRouter does not expose the dated reasoning suffix."
        },
        {
          "id": "openai/gpt-oss-120b",
          "label": "openai/gpt-oss-120b",
          "group": "Groq",
          "aliases": [],
          "releaseDate": "2025-08-05",
          "lastUpdated": "2025-08-05",
          "knowledge": "2024-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 131072,
            "input": null,
            "output": 131072
          },
          "pricing": {
            "inputUsdPer1M": 0.09,
            "outputUsdPer1M": 0.36
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-oss-120b.toml",
            "verifiedAt": "2025-08-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for groq/openai/gpt-oss-120b. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-oss-20b",
          "label": "openai/gpt-oss-20b",
          "group": "Groq",
          "aliases": [],
          "releaseDate": "2025-08-05",
          "lastUpdated": "2025-08-05",
          "knowledge": "2024-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 131072,
            "input": null,
            "output": 131072
          },
          "pricing": {
            "inputUsdPer1M": 0.03,
            "outputUsdPer1M": 0.13,
            "cacheReadUsdPer1M": 0.03
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-oss-20b.toml",
            "verifiedAt": "2025-08-05",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for groq/openai/gpt-oss-20b. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "openai/gpt-oss-safeguard-20b",
          "label": "openai/gpt-oss-safeguard-20b",
          "group": "Groq",
          "aliases": [],
          "releaseDate": "2025-10-29",
          "lastUpdated": "2025-10-29",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 131072,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 0.17,
            "outputUsdPer1M": 0.36,
            "cacheReadUsdPer1M": 0.09
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/openai/gpt-oss-safeguard-20b.toml",
            "verifiedAt": "2025-10-29",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for groq/openai/gpt-oss-safeguard-20b. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "mistralai/mistral-small-2603",
          "label": "mistralai/mistral-small-2603",
          "group": "Mistral",
          "aliases": [],
          "releaseDate": "2026-03-16",
          "lastUpdated": "2026-03-16",
          "knowledge": "2025-06",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 262144,
            "input": null,
            "output": 209715
          },
          "pricing": {
            "inputUsdPer1M": 0.15,
            "outputUsdPer1M": 0.6,
            "cacheReadUsdPer1M": 0.015
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/mistralai/mistral-small-2603.toml",
            "verifiedAt": "2026-03-16",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for mistral/mistral-small-2603. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "mistralai/codestral-2508",
          "label": "mistralai/codestral-2508",
          "group": "Mistral",
          "aliases": [],
          "releaseDate": "2025-07-30",
          "lastUpdated": "2025-07-30",
          "structuredOutput": true,
          "openWeights": false,
          "deprecated": true,
          "limits": {
            "context": 256000,
            "input": null,
            "output": 204800
          },
          "pricing": {
            "inputUsdPer1M": 0.3,
            "outputUsdPer1M": 0.9,
            "cacheReadUsdPer1M": 0.03
          },
          "capabilities": {
            "reasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "pdf"
              ],
              "modalities": [
                "text",
                "pdf"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "pdf"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/mistralai/codestral-2508.toml",
            "verifiedAt": "2025-07-30",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for mistral/codestral-2508. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Provider namespace changes."
        },
        {
          "id": "deepseek/deepseek-v4.1-flash",
          "label": "deepseek/deepseek-v4.1-flash",
          "group": "DeepSeek",
          "aliases": [],
          "releaseDate": "2026-09-10",
          "lastUpdated": "2026-09-10",
          "knowledge": "2025-05",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 384000
          },
          "pricing": {
            "inputUsdPer1M": 0.05,
            "outputUsdPer1M": 0.48,
            "cacheReadUsdPer1M": 0.018
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash.toml",
            "verifiedAt": "2026-09-10",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for deepseek/deepseek-flash. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Remap from curated model ID to route deepseek/deepseek-v4.1-flash. OpenRouter uses the marketed version name."
        },
        {
          "id": "deepseek/deepseek-v4-pro",
          "label": "deepseek/deepseek-v4-pro",
          "group": "DeepSeek",
          "aliases": [],
          "releaseDate": "2026-04-24",
          "lastUpdated": "2026-04-24",
          "knowledge": "2025-05",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 1048576,
            "input": null,
            "output": 393216
          },
          "pricing": {
            "inputUsdPer1M": 0.25871,
            "outputUsdPer1M": 1.5791,
            "cacheReadUsdPer1M": 0.24
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reasoning-capable route reviewed for explicit OpenRouter use."
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Reviewed by ADDOM for orchestrating delegated coding tasks."
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": "separate_reasoning_field",
              "providerControls": [
                "openaiCompatible:reasoning_content"
              ],
              "notes": "Thinking streams in reasoning_content and is passed back there on later requests; content is the answer."
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-pro.toml",
            "verifiedAt": "2026-04-24",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for deepseek/deepseek-v4-pro. Explicit OpenRouter selection only; native provider-only runtimes are not carried over."
        },
        {
          "id": "deepseek/deepseek-chat-v3.1",
          "label": "deepseek/deepseek-chat-v3.1",
          "group": "DeepSeek",
          "aliases": [],
          "releaseDate": "2025-08-21",
          "lastUpdated": "2025-08-21",
          "knowledge": "2025-03-31",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 163840,
            "input": null,
            "output": 32768
          },
          "pricing": {
            "inputUsdPer1M": 0.25,
            "outputUsdPer1M": 0.95,
            "cacheReadUsdPer1M": 0.13
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat-v3.1.toml",
            "verifiedAt": "2025-08-21",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for deepseek/deepseek-chat. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Remap from curated model ID to route deepseek/deepseek-chat-v3.1. Current OpenRouter chat route is versioned as v3.1."
        },
        {
          "id": "deepseek/deepseek-v3.2",
          "label": "deepseek/deepseek-v3.2",
          "group": "DeepSeek",
          "aliases": [],
          "releaseDate": "2025-12-01",
          "lastUpdated": "2025-12-01",
          "knowledge": "2024-07",
          "structuredOutput": true,
          "openWeights": true,
          "limits": {
            "context": 163840,
            "input": null,
            "output": 65536
          },
          "pricing": {
            "inputUsdPer1M": 0.28,
            "outputUsdPer1M": 0.42,
            "cacheReadUsdPer1M": 0.028
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": "Generic tool-calling is allowed through the OpenRouter OpenAI-compatible surface."
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": null,
              "family": null,
              "surfaces": [],
              "mode": null,
              "notes": null
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@openrouter/ai-sdk-provider",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "verified",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [],
            "notes": "Reviewed OpenRouter route; explicit selection only."
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://openrouter.ai/models",
            "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.2.toml",
            "verifiedAt": "2025-12-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": "OpenRouter reviewed route for deepseek/deepseek-chat. Explicit OpenRouter selection only; native provider-only runtimes are not carried over. Remap from curated model ID to route deepseek/deepseek-v3.2. Current native DeepSeek chat family corresponds to V3.2; keep the explicit OpenRouter V3.2 route reviewed."
        }
      ]
    },
    {
      "providerId": "perplexity",
      "id": "perplexity",
      "name": "Perplexity",
      "defaultModel": "sonar-pro",
      "env": [
        "PERPLEXITY_API_KEY"
      ],
      "keyHint": "pplx-...",
      "keyUrl": "https://www.perplexity.ai/settings/api",
      "termsUrl": "https://www.perplexity.ai/hub/legal/perplexity-api-terms-of-service",
      "termsVersion": "2026-02-28",
      "availability": {
        "status": "unknown",
        "requiresKey": true,
        "localAvailable": null,
        "gates": [
          "upstream:perplexity"
        ],
        "notes": null
      },
      "provenance": {
        "source": "models.dev",
        "sourceUrl": "https://docs.perplexity.ai",
        "sourceFile": "providers/perplexity/provider.toml",
        "verifiedAt": null,
        "trustLevel": "estimated",
        "notes": null,
        "fields": {
          "defaultModel": {
            "fieldPath": "provider.defaultModel",
            "state": "placeholder",
            "trustLevel": "unknown",
            "requiresOverride": true,
            "reason": "curated_default_model_required"
          }
        }
      },
      "models": [
        {
          "id": "sonar-pro",
          "label": "Sonar Pro",
          "group": "Search",
          "aliases": [],
          "releaseDate": "2025-01-21",
          "lastUpdated": "2025-09-01",
          "knowledge": "2025-09-01",
          "openWeights": false,
          "limits": {
            "context": 200000,
            "input": null,
            "output": 8192
          },
          "pricing": {
            "inputUsdPer1M": 3,
            "outputUsdPer1M": 15
          },
          "capabilities": {
            "reasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": true,
              "family": "perplexity_search",
              "surfaces": [
                "search"
              ],
              "mode": "provider_owned_runtime",
              "notes": "Perplexity search is provider-owned response grounding with citations, not an executable provider tool bundle."
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/perplexity",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:perplexity"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.perplexity.ai",
            "sourceFile": "providers/perplexity/models/sonar-pro.toml",
            "verifiedAt": "2025-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "sonar",
          "label": "Sonar",
          "group": "Search",
          "aliases": [],
          "releaseDate": "2025-01-21",
          "lastUpdated": "2025-09-01",
          "knowledge": "2025-09-01",
          "openWeights": false,
          "limits": {
            "context": 128000,
            "input": null,
            "output": 4096
          },
          "pricing": {
            "inputUsdPer1M": 1,
            "outputUsdPer1M": 1
          },
          "capabilities": {
            "reasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": true,
              "family": "perplexity_search",
              "surfaces": [
                "search"
              ],
              "mode": "provider_owned_runtime",
              "notes": "Perplexity search is provider-owned response grounding with citations, not an executable provider tool bundle."
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/perplexity",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:perplexity"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.perplexity.ai",
            "sourceFile": "providers/perplexity/models/sonar.toml",
            "verifiedAt": "2025-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "sonar-reasoning-pro",
          "label": "Sonar Reasoning Pro",
          "group": "Reasoning",
          "aliases": [],
          "releaseDate": "2024-01-01",
          "lastUpdated": "2025-09-01",
          "knowledge": "2025-09-01",
          "openWeights": false,
          "limits": {
            "context": 128000,
            "input": null,
            "output": 4096
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 8
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": true,
              "kinds": [
                "image"
              ],
              "modalities": [
                "text",
                "image"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": true,
              "family": "perplexity_search",
              "surfaces": [
                "search"
              ],
              "mode": "provider_owned_runtime",
              "notes": "Perplexity search is provider-owned response grounding with citations, not an executable provider tool bundle."
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text",
              "image"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/perplexity",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:perplexity"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.perplexity.ai",
            "sourceFile": "providers/perplexity/models/sonar-reasoning-pro.toml",
            "verifiedAt": "2025-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        },
        {
          "id": "sonar-deep-research",
          "label": "Sonar Deep Research",
          "group": "Research",
          "aliases": [],
          "releaseDate": "2025-02-01",
          "lastUpdated": "2025-09-01",
          "knowledge": "2025-01",
          "openWeights": false,
          "limits": {
            "context": 128000,
            "input": null,
            "output": 32768
          },
          "pricing": {
            "inputUsdPer1M": 2,
            "outputUsdPer1M": 8,
            "reasoningUsdPer1M": 3
          },
          "capabilities": {
            "reasoning": {
              "supported": true,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "toolCall": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "delegation": {
              "supported": null,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "attachment": {
              "supported": false,
              "kinds": [],
              "modalities": [
                "text"
              ],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "providerNativeRuntime": {
              "supported": true,
              "family": "perplexity_research",
              "surfaces": [
                "research"
              ],
              "mode": "provider_owned_runtime",
              "notes": "Perplexity deep research is provider-owned runtime behavior, not an executable provider tool bundle."
            },
            "interleavedReasoning": {
              "supported": false,
              "kinds": [],
              "modalities": [],
              "mode": null,
              "providerControls": [],
              "notes": null
            },
            "processing": null,
            "inputModalities": [
              "text"
            ],
            "outputModalities": [
              "text"
            ]
          },
          "providerTransport": "@ai-sdk/perplexity",
          "defaultProviderOptions": {},
          "variants": [],
          "availability": {
            "status": "unknown",
            "requiresKey": true,
            "localAvailable": null,
            "gates": [
              "upstream:perplexity"
            ],
            "notes": null
          },
          "provenance": {
            "source": "models.dev",
            "sourceUrl": "https://docs.perplexity.ai",
            "sourceFile": "providers/perplexity/models/sonar-deep-research.toml",
            "verifiedAt": "2025-09-01",
            "trustLevel": "estimated",
            "notes": null,
            "fields": {
              "pricing": {
                "fieldPath": "model.pricing",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "limits": {
                "fieldPath": "model.limits",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "reasoning": {
                "fieldPath": "model.capabilities.reasoning",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "toolCall": {
                "fieldPath": "model.capabilities.toolCall",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "attachment": {
                "fieldPath": "model.capabilities.attachment",
                "state": "generated",
                "trustLevel": "estimated",
                "requiresOverride": false,
                "reason": "generated_from_models_dev"
              },
              "availability": {
                "fieldPath": "model.availability",
                "state": "placeholder",
                "trustLevel": "unknown",
                "requiresOverride": true,
                "reason": "availability_must_be_resolved_locally"
              }
            }
          },
          "notes": null
        }
      ]
    }
  ]
}
