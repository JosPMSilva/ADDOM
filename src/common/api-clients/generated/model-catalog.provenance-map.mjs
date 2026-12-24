export const GENERATED_MODEL_CATALOG_PROVENANCE_MAP = {
  "providersById": {
    "openai": {
      "source": "models.dev",
      "sourceUrl": "https://platform.openai.com/docs/models",
      "sourceFile": "providers/openai/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "anthropic": {
      "source": "models.dev",
      "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
      "sourceFile": "providers/anthropic/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "gemini": {
      "source": "models.dev",
      "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
      "sourceFile": "providers/google/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "moonshot": {
      "source": "models.dev",
      "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
      "sourceFile": "providers/moonshotai/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "grok": {
      "source": "models.dev",
      "sourceUrl": "https://docs.x.ai/docs/models",
      "sourceFile": "providers/xai/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "groq": {
      "source": "models.dev",
      "sourceUrl": "https://console.groq.com/docs/models",
      "sourceFile": "providers/groq/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "mistral": {
      "source": "models.dev",
      "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
      "sourceFile": "providers/mistral/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "deepseek": {
      "source": "models.dev",
      "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
      "sourceFile": "providers/deepseek/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "perplexity": {
      "source": "models.dev",
      "sourceUrl": "https://docs.perplexity.ai",
      "sourceFile": "providers/perplexity/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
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
    "openrouter": {
      "source": "models.dev",
      "sourceUrl": "https://openrouter.ai/models",
      "sourceFile": "providers/openrouter/provider.toml",
      "verifiedAt": null,
      "trustLevel": "estimated",
      "fields": {
        "defaultModel": {
          "fieldPath": "provider.defaultModel",
          "state": "placeholder",
          "trustLevel": "unknown",
          "requiresOverride": true,
          "reason": "curated_default_model_required"
        }
      }
    }
  },
  "modelsByProviderId": {
    "openai": {
      "gpt-4.1": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4.1.toml",
        "verifiedAt": "2025-04-14",
        "trustLevel": "estimated",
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
      "gpt-4.1-mini": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4.1-mini.toml",
        "verifiedAt": "2025-04-14",
        "trustLevel": "estimated",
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
      "gpt-4o": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4o.toml",
        "verifiedAt": "2024-08-06",
        "trustLevel": "estimated",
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
      "gpt-4o-2024-08-06": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4o-2024-08-06.toml",
        "verifiedAt": "2024-08-06",
        "trustLevel": "estimated",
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
      "gpt-4o-2024-11-20": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4o-2024-11-20.toml",
        "verifiedAt": "2024-11-20",
        "trustLevel": "estimated",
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
      "gpt-4o-mini": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-4o-mini.toml",
        "verifiedAt": "2024-07-18",
        "trustLevel": "estimated",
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
      "gpt-5": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "gpt-5-mini": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5-mini.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "gpt-5-nano": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5-nano.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "gpt-5-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5-pro.toml",
        "verifiedAt": "2025-10-06",
        "trustLevel": "estimated",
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
      "gpt-5.1": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.1.toml",
        "verifiedAt": "2025-11-13",
        "trustLevel": "estimated",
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
      "gpt-5.2": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.2.toml",
        "verifiedAt": "2025-12-11",
        "trustLevel": "estimated",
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
      "gpt-5.2-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.2-pro.toml",
        "verifiedAt": "2025-12-11",
        "trustLevel": "estimated",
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
      "gpt-5.3-codex": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.3-codex.toml",
        "verifiedAt": "2026-02-05",
        "trustLevel": "estimated",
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
      "gpt-5.4": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.4.toml",
        "verifiedAt": "2026-03-05",
        "trustLevel": "estimated",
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
      "gpt-5.4-mini": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.4-mini.toml",
        "verifiedAt": "2026-03-17",
        "trustLevel": "estimated",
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
      "gpt-5.4-nano": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.4-nano.toml",
        "verifiedAt": "2026-03-17",
        "trustLevel": "estimated",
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
      "gpt-5.4-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.4-pro.toml",
        "verifiedAt": "2026-03-05",
        "trustLevel": "estimated",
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
      "gpt-5.5": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.5.toml",
        "verifiedAt": "2026-04-23",
        "trustLevel": "estimated",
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
      "gpt-5.5-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.5-pro.toml",
        "verifiedAt": "2026-04-23",
        "trustLevel": "estimated",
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
      "gpt-5.6": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.6.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "gpt-5.6-luna": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.6-luna.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "gpt-5.6-sol": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.6-sol.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "gpt-5.6-terra": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-5.6-terra.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "gpt-6-astra": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6-astra.toml",
        "verifiedAt": "2026-09-04",
        "trustLevel": "estimated",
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
      "gpt-6-astra-healthcare": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6-astra-healthcare.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "gpt-6-luna": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6-luna.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "gpt-6-sol": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6-sol.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "gpt-6.1-sol": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.1-sol.toml",
        "verifiedAt": "2026-09-29",
        "trustLevel": "estimated",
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
      "gpt-6.1-sol-healthcare": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.1-sol-healthcare.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "gpt-6.1-terra": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.1-terra.toml",
        "verifiedAt": "2026-10-26",
        "trustLevel": "estimated",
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
      "gpt-6.2-astra": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.2-astra.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "gpt-6.2-astra-healthcare": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.2-astra-healthcare.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "gpt-6.2-sol": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.2-sol.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "gpt-6.2-sol-healthcare": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.2-sol-healthcare.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "gpt-6.3-astra": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-6.3-astra.toml",
        "verifiedAt": "2026-12-11",
        "trustLevel": "estimated",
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
      "gpt-daybreak-blue-latest": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-daybreak-blue-latest.toml",
        "verifiedAt": "2026-08-07",
        "trustLevel": "estimated",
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
      "gpt-daybreak-red-latest": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-daybreak-red-latest.toml",
        "verifiedAt": "2026-08-07",
        "trustLevel": "estimated",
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
      "gpt-image-2": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/gpt-image-2.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "o3": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/o3.toml",
        "verifiedAt": "2025-04-16",
        "trustLevel": "estimated",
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
      "o3-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/o3-pro.toml",
        "verifiedAt": "2025-06-10",
        "trustLevel": "estimated",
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
      "text-embedding-3-large": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/text-embedding-3-large.toml",
        "verifiedAt": "2024-01-25",
        "trustLevel": "estimated",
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
      "text-embedding-3-small": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/text-embedding-3-small.toml",
        "verifiedAt": "2024-01-25",
        "trustLevel": "estimated",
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
      "text-embedding-ada-002": {
        "source": "models.dev",
        "sourceUrl": "https://platform.openai.com/docs/models",
        "sourceFile": "providers/openai/models/text-embedding-ada-002.toml",
        "verifiedAt": "2022-12-15",
        "trustLevel": "estimated",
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
      }
    },
    "anthropic": {
      "claude-fable-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-fable-5.toml",
        "verifiedAt": "2026-06-09",
        "trustLevel": "estimated",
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
      "claude-fable-5-1": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-fable-5-1.toml",
        "verifiedAt": "2026-09-01",
        "trustLevel": "estimated",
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
      "claude-fable-5-2": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-fable-5-2.toml",
        "verifiedAt": "2026-11-09",
        "trustLevel": "estimated",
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
      "claude-haiku-4-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-haiku-4-5.toml",
        "verifiedAt": "2025-10-15",
        "trustLevel": "estimated",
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
      "claude-haiku-4-5-20251001": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-haiku-4-5-20251001.toml",
        "verifiedAt": "2025-10-15",
        "trustLevel": "estimated",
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
      "claude-haiku-5-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-haiku-5-5.toml",
        "verifiedAt": "2026-10-07",
        "trustLevel": "estimated",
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
      "claude-opus-4-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-4-5.toml",
        "verifiedAt": "2025-11-24",
        "trustLevel": "estimated",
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
      "claude-opus-4-5-20251101": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-4-5-20251101.toml",
        "verifiedAt": "2025-11-24",
        "trustLevel": "estimated",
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
      "claude-opus-4-6": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-4-6.toml",
        "verifiedAt": "2026-03-13",
        "trustLevel": "estimated",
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
      "claude-opus-4-7": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-4-7.toml",
        "verifiedAt": "2026-04-16",
        "trustLevel": "estimated",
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
      "claude-opus-4-8": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-4-8.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "claude-opus-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-5.toml",
        "verifiedAt": "2026-07-24",
        "trustLevel": "estimated",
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
      "claude-opus-5-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-opus-5-5.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "claude-sonnet-4-6": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-sonnet-4-6.toml",
        "verifiedAt": "2026-03-13",
        "trustLevel": "estimated",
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
      "claude-sonnet-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-sonnet-5.toml",
        "verifiedAt": "2026-06-30",
        "trustLevel": "estimated",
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
      "claude-sonnet-5-5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.anthropic.com/en/docs/about-claude/models",
        "sourceFile": "providers/anthropic/models/claude-sonnet-5-5.toml",
        "verifiedAt": "2026-09-28",
        "trustLevel": "estimated",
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
      }
    },
    "gemini": {
      "deep-research-max-preview-04-2026": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/deep-research-max-preview-04-2026.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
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
      "deep-research-preview-04-2026": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/deep-research-preview-04-2026.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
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
      "gemini-2.5-flash": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-flash.toml",
        "verifiedAt": "2025-06-17",
        "trustLevel": "estimated",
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
      "gemini-2.5-flash-image": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-flash-image.toml",
        "verifiedAt": "2025-10-02",
        "trustLevel": "estimated",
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
      "gemini-2.5-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-flash-lite.toml",
        "verifiedAt": "2025-07-22",
        "trustLevel": "estimated",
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
      "gemini-2.5-flash-preview-tts": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-flash-preview-tts.toml",
        "verifiedAt": "2025-05-01",
        "trustLevel": "estimated",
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
      "gemini-2.5-pro": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-pro.toml",
        "verifiedAt": "2025-06-17",
        "trustLevel": "estimated",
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
      "gemini-2.5-pro-preview-tts": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-2.5-pro-preview-tts.toml",
        "verifiedAt": "2025-05-01",
        "trustLevel": "estimated",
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
      "gemini-3-flash-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3-flash-preview.toml",
        "verifiedAt": "2025-12-17",
        "trustLevel": "estimated",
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
      "gemini-3-pro-image": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3-pro-image.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "gemini-3.1-flash-image": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-flash-image.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "gemini-3.1-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-flash-lite.toml",
        "verifiedAt": "2026-05-07",
        "trustLevel": "estimated",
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
      "gemini-3.1-flash-lite-image": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-flash-lite-image.toml",
        "verifiedAt": "2026-06-30",
        "trustLevel": "estimated",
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
      "gemini-3.1-flash-live-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-flash-live-preview.toml",
        "verifiedAt": "2026-03-26",
        "trustLevel": "estimated",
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
      "gemini-3.1-flash-tts-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-flash-tts-preview.toml",
        "verifiedAt": "2026-04-15",
        "trustLevel": "estimated",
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
      "gemini-3.1-pro-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-pro-preview.toml",
        "verifiedAt": "2026-02-19",
        "trustLevel": "estimated",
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
      "gemini-3.1-pro-preview-customtools": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.1-pro-preview-customtools.toml",
        "verifiedAt": "2026-02-19",
        "trustLevel": "estimated",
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
      "gemini-3.5-flash": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.5-flash.toml",
        "verifiedAt": "2026-05-19",
        "trustLevel": "estimated",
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
      "gemini-3.5-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.5-flash-lite.toml",
        "verifiedAt": "2026-07-21",
        "trustLevel": "estimated",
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
      "gemini-3.5-live-translate-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.5-live-translate-preview.toml",
        "verifiedAt": "2026-06-09",
        "trustLevel": "estimated",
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
      "gemini-3.6-flash": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.6-flash.toml",
        "verifiedAt": "2026-07-21",
        "trustLevel": "estimated",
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
      "gemini-3.7-flash": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.7-flash.toml",
        "verifiedAt": "2026-08-13",
        "trustLevel": "estimated",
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
      "gemini-3.8-flash": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-3.8-flash.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "gemini-4-argon": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-4-argon.toml",
        "verifiedAt": "2026-10-13",
        "trustLevel": "estimated",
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
      "gemini-4-carbon": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-4-carbon.toml",
        "verifiedAt": "2026-11-10",
        "trustLevel": "estimated",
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
      "gemini-4-hydrogen": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-4-hydrogen.toml",
        "verifiedAt": "2026-11-12",
        "trustLevel": "estimated",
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
      "gemini-4-neon": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-4-neon.toml",
        "verifiedAt": "2026-11-18",
        "trustLevel": "estimated",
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
      "gemini-embedding-001": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-embedding-001.toml",
        "verifiedAt": "2025-07-14",
        "trustLevel": "estimated",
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
      "gemini-embedding-2": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-embedding-2.toml",
        "verifiedAt": "2026-04-22",
        "trustLevel": "estimated",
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
      "gemini-flash-latest": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-flash-latest.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "gemini-flash-lite-latest": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-flash-lite-latest.toml",
        "verifiedAt": "2026-07-21",
        "trustLevel": "estimated",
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
      "gemini-pro-latest": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemini-pro-latest.toml",
        "verifiedAt": "2026-02-19",
        "trustLevel": "estimated",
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
      "gemma-4-26b-a4b-it": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemma-4-26b-a4b-it.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "gemma-4-31b-it": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/gemma-4-31b-it.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "lyria-3-clip-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/lyria-3-clip-preview.toml",
        "verifiedAt": "2026-03-25",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "lyria-3-pro-preview": {
        "source": "models.dev",
        "sourceUrl": "https://ai.google.dev/gemini-api/docs/models",
        "sourceFile": "providers/google/models/lyria-3-pro-preview.toml",
        "verifiedAt": "2026-03-25",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      }
    },
    "moonshot": {
      "kimi-k2.6": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k2.6.toml",
        "verifiedAt": "2026-04-20",
        "trustLevel": "estimated",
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
      "kimi-k2.7-code": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k2.7-code.toml",
        "verifiedAt": "2026-06-12",
        "trustLevel": "estimated",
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
      "kimi-k2.7-code-highspeed": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k2.7-code-highspeed.toml",
        "verifiedAt": "2026-06-12",
        "trustLevel": "estimated",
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
      "kimi-k3": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k3.toml",
        "verifiedAt": "2026-07-16",
        "trustLevel": "estimated",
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
      "kimi-k3.1-pro": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro.toml",
        "verifiedAt": "2026-10-23",
        "trustLevel": "estimated",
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
      "kimi-k3.1-pro-highspeed": {
        "source": "models.dev",
        "sourceUrl": "https://platform.kimi.ai/docs/api/chat",
        "sourceFile": "providers/moonshotai/models/kimi-k3.1-pro-highspeed.toml",
        "verifiedAt": "2026-10-23",
        "trustLevel": "estimated",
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
      }
    },
    "grok": {
      "grok-4.20-0309-non-reasoning": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.20-0309-non-reasoning.toml",
        "verifiedAt": "2026-03-09",
        "trustLevel": "estimated",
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
      "grok-4.20-0309-reasoning": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.20-0309-reasoning.toml",
        "verifiedAt": "2026-03-09",
        "trustLevel": "estimated",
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
      "grok-4.20-multi-agent-0309": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.20-multi-agent-0309.toml",
        "verifiedAt": "2026-03-09",
        "trustLevel": "estimated",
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
      "grok-4.3": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.3.toml",
        "verifiedAt": "2026-04-17",
        "trustLevel": "estimated",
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
      "grok-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.5.toml",
        "verifiedAt": "2026-07-08",
        "trustLevel": "estimated",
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
      "grok-4.6": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.6.toml",
        "verifiedAt": "2026-08-12",
        "trustLevel": "estimated",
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
      "grok-4.7": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-4.7.toml",
        "verifiedAt": "2026-09-21",
        "trustLevel": "estimated",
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
      "grok-imagine-image": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-imagine-image.toml",
        "verifiedAt": "2026-01-28",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "grok-imagine-video": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-imagine-video.toml",
        "verifiedAt": "2026-01-28",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "grok-imagine-video-1.5": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-imagine-video-1.5.toml",
        "verifiedAt": "2026-05-30",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "grok-imagine-video-1.5-lite": {
        "source": "models.dev",
        "sourceUrl": "https://docs.x.ai/docs/models",
        "sourceFile": "providers/xai/models/grok-imagine-video-1.5-lite.toml",
        "verifiedAt": "2026-10-01",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      }
    },
    "groq": {
      "allam-2-7b": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/allam-2-7b.toml",
        "verifiedAt": "2025-01-23",
        "trustLevel": "estimated",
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
      "canopylabs/orpheus-arabic-saudi": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/canopylabs/orpheus-arabic-saudi.toml",
        "verifiedAt": "2025-12-16",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "canopylabs/orpheus-v1-english": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/canopylabs/orpheus-v1-english.toml",
        "verifiedAt": "2025-12-19",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "llama-3.1-8b-instant": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/llama-3.1-8b-instant.toml",
        "verifiedAt": "2024-07-23",
        "trustLevel": "estimated",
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
      "llama-3.3-70b-versatile": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/llama-3.3-70b-versatile.toml",
        "verifiedAt": "2024-12-06",
        "trustLevel": "estimated",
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
      "meta-llama/llama-prompt-guard-2-22m": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/meta-llama/llama-prompt-guard-2-22m.toml",
        "verifiedAt": "2025-04-29",
        "trustLevel": "estimated",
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
      "meta-llama/llama-prompt-guard-2-86m": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/meta-llama/llama-prompt-guard-2-86m.toml",
        "verifiedAt": "2025-04-29",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-120b": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/openai/gpt-oss-120b.toml",
        "verifiedAt": "2025-08-05",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-20b": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/openai/gpt-oss-20b.toml",
        "verifiedAt": "2025-08-05",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-safeguard-20b": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/openai/gpt-oss-safeguard-20b.toml",
        "verifiedAt": "2025-10-29",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-27b": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/qwen/qwen3.8-27b.toml",
        "verifiedAt": "2026-08-14",
        "trustLevel": "estimated",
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
      "whisper-large-v3": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/whisper-large-v3.toml",
        "verifiedAt": "2023-11-06",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "whisper-large-v3-turbo": {
        "source": "models.dev",
        "sourceUrl": "https://console.groq.com/docs/models",
        "sourceFile": "providers/groq/models/whisper-large-v3-turbo.toml",
        "verifiedAt": "2024-10-01",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      }
    },
    "mistral": {
      "codestral-2508": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/codestral-2508.toml",
        "verifiedAt": "2025-07-30",
        "trustLevel": "estimated",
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
      "codestral-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/codestral-latest.toml",
        "verifiedAt": "2025-01-04",
        "trustLevel": "estimated",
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
      "deepseek-v4-1-flash-1017": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/deepseek-v4-1-flash-1017.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "magistral-medium-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/magistral-medium-latest.toml",
        "verifiedAt": "2025-03-20",
        "trustLevel": "estimated",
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
      "ministral-14b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-14b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "ministral-14b-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-14b-latest.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "ministral-3b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-3b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "ministral-3b-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-3b-latest.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "ministral-8b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-8b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "ministral-8b-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/ministral-8b-latest.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistral-embed": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-embed.toml",
        "verifiedAt": "2023-12-11",
        "trustLevel": "estimated",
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
      "mistral-large-2512": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-large-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistral-large-4": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-large-4.toml",
        "verifiedAt": "2026-10-05",
        "trustLevel": "estimated",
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
      "mistral-large-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-large-latest.toml",
        "verifiedAt": "2026-10-05",
        "trustLevel": "estimated",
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
      "mistral-medium-2604": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-medium-2604.toml",
        "verifiedAt": "2026-04-28",
        "trustLevel": "estimated",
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
      "mistral-medium-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-medium-latest.toml",
        "verifiedAt": "2026-04-28",
        "trustLevel": "estimated",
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
      "mistral-small-2603": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-small-2603.toml",
        "verifiedAt": "2026-03-16",
        "trustLevel": "estimated",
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
      "mistral-small-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/mistral-small-latest.toml",
        "verifiedAt": "2026-03-16",
        "trustLevel": "estimated",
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
      "voxtral-mini-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/voxtral-mini-latest.toml",
        "verifiedAt": "2026-02-04",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "voxtral-mini-tts-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/voxtral-mini-tts-latest.toml",
        "verifiedAt": "2026-03-23",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "voxtral-small-2507": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/voxtral-small-2507.toml",
        "verifiedAt": "2025-07-15",
        "trustLevel": "estimated",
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
      "voxtral-small-latest": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/voxtral-small-latest.toml",
        "verifiedAt": "2025-07-15",
        "trustLevel": "estimated",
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
      "zai-glm-5-3": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/zai-glm-5-3.toml",
        "verifiedAt": "2026-08-14",
        "trustLevel": "estimated",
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
      "zai-glm-5-3-flash": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/zai-glm-5-3-flash.toml",
        "verifiedAt": "2026-08-26",
        "trustLevel": "estimated",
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
      "zai-glm-5-4": {
        "source": "models.dev",
        "sourceUrl": "https://docs.mistral.ai/getting-started/models/",
        "sourceFile": "providers/mistral/models/zai-glm-5-4.toml",
        "verifiedAt": "2026-11-23",
        "trustLevel": "estimated",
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
      }
    },
    "deepseek": {
      "deepseek-flash": {
        "source": "models.dev",
        "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
        "sourceFile": "providers/deepseek/models/deepseek-flash.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "deepseek-v4-flash": {
        "source": "models.dev",
        "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
        "sourceFile": "providers/deepseek/models/deepseek-v4-flash.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "deepseek-v4-flash-vision-exp": {
        "source": "models.dev",
        "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
        "sourceFile": "providers/deepseek/models/deepseek-v4-flash-vision-exp.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "deepseek-v4-pro": {
        "source": "models.dev",
        "sourceUrl": "https://api-docs.deepseek.com/quick_start/pricing",
        "sourceFile": "providers/deepseek/models/deepseek-v4-pro.toml",
        "verifiedAt": "2026-08-22",
        "trustLevel": "estimated",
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
      }
    },
    "perplexity": {
      "sonar": {
        "source": "models.dev",
        "sourceUrl": "https://docs.perplexity.ai",
        "sourceFile": "providers/perplexity/models/sonar.toml",
        "verifiedAt": "2025-09-01",
        "trustLevel": "estimated",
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
      "sonar-deep-research": {
        "source": "models.dev",
        "sourceUrl": "https://docs.perplexity.ai",
        "sourceFile": "providers/perplexity/models/sonar-deep-research.toml",
        "verifiedAt": "2025-09-01",
        "trustLevel": "estimated",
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
      "sonar-pro": {
        "source": "models.dev",
        "sourceUrl": "https://docs.perplexity.ai",
        "sourceFile": "providers/perplexity/models/sonar-pro.toml",
        "verifiedAt": "2025-09-01",
        "trustLevel": "estimated",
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
      "sonar-reasoning-pro": {
        "source": "models.dev",
        "sourceUrl": "https://docs.perplexity.ai",
        "sourceFile": "providers/perplexity/models/sonar-reasoning-pro.toml",
        "verifiedAt": "2025-09-01",
        "trustLevel": "estimated",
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
      }
    },
    "openrouter": {
      "~anthropic/claude-fable-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-fable-latest.toml",
        "verifiedAt": "2026-06-09",
        "trustLevel": "estimated",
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
      "~anthropic/claude-haiku-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-haiku-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~anthropic/claude-opus-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-opus-latest.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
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
      "~anthropic/claude-sonnet-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~anthropic/claude-sonnet-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~deepseek/deepseek-flash-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-flash-latest.toml",
        "verifiedAt": "2026-09-14",
        "trustLevel": "estimated",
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
      "~deepseek/deepseek-flash-latest:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-flash-latest:tee.toml",
        "verifiedAt": "2026-09-14",
        "trustLevel": "estimated",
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
      "~deepseek/deepseek-pro-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-pro-latest.toml",
        "verifiedAt": "2026-09-14",
        "trustLevel": "estimated",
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
      "~deepseek/deepseek-v4-flash-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~deepseek/deepseek-v4-flash-latest.toml",
        "verifiedAt": "2026-08-01",
        "trustLevel": "estimated",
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
      "~google/gemini-carbon-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~google/gemini-carbon-latest.toml",
        "verifiedAt": "2026-11-30",
        "trustLevel": "estimated",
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
      "~google/gemini-flash-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~google/gemini-flash-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~google/gemini-hydrogen-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~google/gemini-hydrogen-latest.toml",
        "verifiedAt": "2026-11-30",
        "trustLevel": "estimated",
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
      "~google/gemini-neon-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~google/gemini-neon-latest.toml",
        "verifiedAt": "2026-11-30",
        "trustLevel": "estimated",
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
      "~google/gemini-pro-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~google/gemini-pro-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~moonshotai/kimi-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~moonshotai/kimi-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~moonshotai/kimi-pro-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~moonshotai/kimi-pro-latest.toml",
        "verifiedAt": "2026-11-30",
        "trustLevel": "estimated",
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
      "~openai/gpt-astra-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~openai/gpt-astra-latest.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "~openai/gpt-luna-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~openai/gpt-luna-latest.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "~openai/gpt-mini-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~openai/gpt-mini-latest.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "~openai/gpt-sol-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~openai/gpt-sol-latest.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "~openai/gpt-terra-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~openai/gpt-terra-latest.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "~x-ai/grok-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~x-ai/grok-latest.toml",
        "verifiedAt": "2026-07-08",
        "trustLevel": "estimated",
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
      "~z-ai/glm-flash-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-flash-latest.toml",
        "verifiedAt": "2026-08-27",
        "trustLevel": "estimated",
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
      "~z-ai/glm-flash-latest:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-flash-latest:tee.toml",
        "verifiedAt": "2026-08-27",
        "trustLevel": "estimated",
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
      "~z-ai/glm-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/~z-ai/glm-latest.toml",
        "verifiedAt": "2026-08-19",
        "trustLevel": "estimated",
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
      "aion-labs/aion-2.0": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-2.0.toml",
        "verifiedAt": "2025-12-21",
        "trustLevel": "estimated",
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
      "aion-labs/aion-3.0": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.0.toml",
        "verifiedAt": "2026-05-05",
        "trustLevel": "estimated",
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
      "aion-labs/aion-3.0-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.0-mini.toml",
        "verifiedAt": "2026-05-14",
        "trustLevel": "estimated",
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
      "aion-labs/aion-3.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.5.toml",
        "verifiedAt": "2026-09-23",
        "trustLevel": "estimated",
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
      "aion-labs/aion-3.5-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-3.5-mini.toml",
        "verifiedAt": "2026-09-23",
        "trustLevel": "estimated",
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
      "aion-labs/aion-rp-llama-3.1-8b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/aion-labs/aion-rp-llama-3.1-8b.toml",
        "verifiedAt": "2025-02-04",
        "trustLevel": "estimated",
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
      "amazon/ergo-1.0": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/ergo-1.0.toml",
        "verifiedAt": "2026-12-01",
        "trustLevel": "estimated",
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
      "amazon/ergo-1.0:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/ergo-1.0:tee.toml",
        "verifiedAt": "2026-12-01",
        "trustLevel": "estimated",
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
      "amazon/nova-2-lite-v1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/nova-2-lite-v1.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "amazon/nova-lite-v1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/nova-lite-v1.toml",
        "verifiedAt": "2024-12-05",
        "trustLevel": "estimated",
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
      "amazon/nova-micro-v1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/nova-micro-v1.toml",
        "verifiedAt": "2024-12-05",
        "trustLevel": "estimated",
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
      "amazon/nova-pro-v1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/amazon/nova-pro-v1.toml",
        "verifiedAt": "2024-12-05",
        "trustLevel": "estimated",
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
      "anthropic/claude-fable-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.toml",
        "verifiedAt": "2026-06-09",
        "trustLevel": "estimated",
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
      "anthropic/claude-fable-5.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.1.toml",
        "verifiedAt": "2026-09-01",
        "trustLevel": "estimated",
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
      "anthropic/claude-fable-5.2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-fable-5.2.toml",
        "verifiedAt": "2026-11-09",
        "trustLevel": "estimated",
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
      "anthropic/claude-haiku-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-haiku-4.5.toml",
        "verifiedAt": "2025-10-15",
        "trustLevel": "estimated",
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
      "anthropic/claude-haiku-5.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-haiku-5.5.toml",
        "verifiedAt": "2026-10-07",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-4.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.1.toml",
        "verifiedAt": "2025-08-05",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.5.toml",
        "verifiedAt": "2025-11-24",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-4.6": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.6.toml",
        "verifiedAt": "2026-03-13",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-4.7": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.7.toml",
        "verifiedAt": "2026-04-16",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-4.8": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-4.8.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-5.toml",
        "verifiedAt": "2026-07-24",
        "trustLevel": "estimated",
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
      "anthropic/claude-opus-5.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-opus-5.5.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "anthropic/claude-sonnet-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-4.5.toml",
        "verifiedAt": "2025-09-29",
        "trustLevel": "estimated",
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
      "anthropic/claude-sonnet-4.6": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-4.6.toml",
        "verifiedAt": "2026-03-13",
        "trustLevel": "estimated",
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
      "anthropic/claude-sonnet-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-5.toml",
        "verifiedAt": "2026-06-30",
        "trustLevel": "estimated",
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
      "anthropic/claude-sonnet-5.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/anthropic/claude-sonnet-5.5.toml",
        "verifiedAt": "2026-09-28",
        "trustLevel": "estimated",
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
      "baidu/ernie-5.5-flash-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/baidu/ernie-5.5-flash-preview.toml",
        "verifiedAt": "2026-11-10",
        "trustLevel": "estimated",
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
      "baidu/ernie-light-dt-1.0-intl": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/baidu/ernie-light-dt-1.0-intl.toml",
        "verifiedAt": "2026-11-10",
        "trustLevel": "estimated",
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
      "bytedance-seed/seed-2-1-turbo": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2-1-turbo.toml",
        "verifiedAt": "2026-06-23",
        "trustLevel": "estimated",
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
      "bytedance-seed/seed-2.0-lite": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2.0-lite.toml",
        "verifiedAt": "2026-02-14",
        "trustLevel": "estimated",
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
      "bytedance-seed/seed-2.0-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/bytedance-seed/seed-2.0-mini.toml",
        "verifiedAt": "2026-02-14",
        "trustLevel": "estimated",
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
      "bytedance/ui-tars-1.5-7b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/bytedance/ui-tars-1.5-7b.toml",
        "verifiedAt": "2025-04-16",
        "trustLevel": "estimated",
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
      "cognitivecomputations/dolphin-mistral-24b-venice-edition": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cognitivecomputations/dolphin-mistral-24b-venice-edition.toml",
        "verifiedAt": "2025-07-09",
        "trustLevel": "estimated",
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
      "cohere/command-a": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cohere/command-a.toml",
        "verifiedAt": "2025-03-13",
        "trustLevel": "estimated",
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
      "cohere/command-a-plus": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cohere/command-a-plus.toml",
        "verifiedAt": "2026-06-09",
        "trustLevel": "estimated",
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
      "cohere/command-r-08-2024": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cohere/command-r-08-2024.toml",
        "verifiedAt": "2024-08-30",
        "trustLevel": "estimated",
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
      "cohere/command-r-plus-08-2024": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cohere/command-r-plus-08-2024.toml",
        "verifiedAt": "2024-08-30",
        "trustLevel": "estimated",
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
      "cohere/command-r7b-12-2024": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/cohere/command-r7b-12-2024.toml",
        "verifiedAt": "2024-12-13",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-chat": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat.toml",
        "verifiedAt": "2026-02-28",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-chat-v3-0324": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat-v3-0324.toml",
        "verifiedAt": "2025-03-24",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-chat-v3.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-chat-v3.1.toml",
        "verifiedAt": "2025-08-21",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-r1-0528": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-r1-0528.toml",
        "verifiedAt": "2025-05-28",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v3.1-terminus": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.1-terminus.toml",
        "verifiedAt": "2025-09-22",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v3.2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.2.toml",
        "verifiedAt": "2025-12-01",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v3.2-exp": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v3.2-exp.toml",
        "verifiedAt": "2025-09-29",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash.toml",
        "verifiedAt": "2026-04-24",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4-flash-0731": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash-0731.toml",
        "verifiedAt": "2026-07-31",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4-flash-vision-exp": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-flash-vision-exp.toml",
        "verifiedAt": "2026-09-01",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-pro.toml",
        "verifiedAt": "2026-04-24",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4-pro-0813": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4-pro-0813.toml",
        "verifiedAt": "2026-08-22",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4.1-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash.toml",
        "verifiedAt": "2026-09-10",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4.1-flash-1017": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash-1017.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "deepseek/deepseek-v4.1-flash-1017:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/deepseek/deepseek-v4.1-flash-1017:tee.toml",
        "verifiedAt": "2026-10-17",
        "trustLevel": "estimated",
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
      "elorian/glimpse": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/elorian/glimpse.toml",
        "verifiedAt": "2026-10-16",
        "trustLevel": "estimated",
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
      "fireworks/ember-1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/fireworks/ember-1.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "google/gemini-2.5-flash-image": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-flash-image.toml",
        "verifiedAt": "2025-10-02",
        "trustLevel": "estimated",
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
      "google/gemini-2.5-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-flash-lite.toml",
        "verifiedAt": "2025-07-22",
        "trustLevel": "estimated",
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
      "google/gemini-2.5-pro-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-2.5-pro-preview.toml",
        "verifiedAt": "2025-06-05",
        "trustLevel": "estimated",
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
      "google/gemini-3-flash-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3-flash-preview.toml",
        "verifiedAt": "2025-12-17",
        "trustLevel": "estimated",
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
      "google/gemini-3-pro-image": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3-pro-image.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "google/gemini-3-pro-image-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3-pro-image-preview.toml",
        "verifiedAt": "2025-11-20",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-flash-image": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-image.toml",
        "verifiedAt": "2026-05-28",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-flash-image-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-image-preview.toml",
        "verifiedAt": "2026-02-26",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite.toml",
        "verifiedAt": "2026-05-07",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-flash-lite-image": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite-image.toml",
        "verifiedAt": "2026-06-30",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-flash-lite-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-flash-lite-preview.toml",
        "verifiedAt": "2026-03-03",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-pro-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-pro-preview.toml",
        "verifiedAt": "2026-02-19",
        "trustLevel": "estimated",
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
      "google/gemini-3.1-pro-preview-customtools": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.1-pro-preview-customtools.toml",
        "verifiedAt": "2026-02-19",
        "trustLevel": "estimated",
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
      "google/gemini-3.5-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.5-flash.toml",
        "verifiedAt": "2026-05-19",
        "trustLevel": "estimated",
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
      "google/gemini-3.5-flash-lite": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.5-flash-lite.toml",
        "verifiedAt": "2026-07-21",
        "trustLevel": "estimated",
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
      "google/gemini-3.6-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.6-flash.toml",
        "verifiedAt": "2026-07-21",
        "trustLevel": "estimated",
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
      "google/gemini-3.7-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.7-flash.toml",
        "verifiedAt": "2026-08-13",
        "trustLevel": "estimated",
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
      "google/gemini-3.8-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-3.8-flash.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "google/gemini-4-argon": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-4-argon.toml",
        "verifiedAt": "2026-10-13",
        "trustLevel": "estimated",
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
      "google/gemini-4-carbon": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-4-carbon.toml",
        "verifiedAt": "2026-11-10",
        "trustLevel": "estimated",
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
      "google/gemini-4-hydrogen": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-4-hydrogen.toml",
        "verifiedAt": "2026-11-12",
        "trustLevel": "estimated",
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
      "google/gemini-4-neon": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-4-neon.toml",
        "verifiedAt": "2026-11-18",
        "trustLevel": "estimated",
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
      "google/gemini-nano-banana-2.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-nano-banana-2.1.toml",
        "verifiedAt": "2026-10-06",
        "trustLevel": "estimated",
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
      "google/gemini-nano-banana-3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-nano-banana-3.toml",
        "verifiedAt": "2026-12-08",
        "trustLevel": "estimated",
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
      "google/gemini-omni-1.1-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-omni-1.1-flash.toml",
        "verifiedAt": "2026-08-27",
        "trustLevel": "estimated",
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
      "google/gemini-omni-1.2-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemini-omni-1.2-flash.toml",
        "verifiedAt": "2026-11-05",
        "trustLevel": "estimated",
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
      "google/gemma-2-27b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-2-27b-it.toml",
        "verifiedAt": "2024-07-13",
        "trustLevel": "estimated",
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
      "google/gemma-3-12b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-3-12b-it.toml",
        "verifiedAt": "2025-03-12",
        "trustLevel": "estimated",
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
      "google/gemma-3-27b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-3-27b-it.toml",
        "verifiedAt": "2025-03-12",
        "trustLevel": "estimated",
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
      "google/gemma-3-4b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-3-4b-it.toml",
        "verifiedAt": "2025-03-12",
        "trustLevel": "estimated",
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
      "google/gemma-4-26b-a4b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/gemma-4-26b-a4b-it:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it:free.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/gemma-4-26b-a4b-it:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-26b-a4b-it:tee.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/gemma-4-31b-it": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/gemma-4-31b-it:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it:free.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/gemma-4-31b-it:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/gemma-4-31b-it:tee.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "google/lyria-3-clip-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/lyria-3-clip-preview.toml",
        "verifiedAt": "2026-03-25",
        "trustLevel": "estimated",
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
      "google/lyria-3-pro-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/google/lyria-3-pro-preview.toml",
        "verifiedAt": "2026-03-25",
        "trustLevel": "estimated",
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
      "gryphe/mythomax-l2-13b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/gryphe/mythomax-l2-13b.toml",
        "verifiedAt": "2023-08-10",
        "trustLevel": "estimated",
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
      "ibm-granite/granite-4.2-8b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/ibm-granite/granite-4.2-8b.toml",
        "verifiedAt": "2026-08-25",
        "trustLevel": "estimated",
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
      "inclusionai/ling-3.0-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.0-flash.toml",
        "verifiedAt": "2026-07-23",
        "trustLevel": "estimated",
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
      "inclusionai/ling-3.0-flash-vl": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.0-flash-vl.toml",
        "verifiedAt": "2026-09-10",
        "trustLevel": "estimated",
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
      "inclusionai/ling-3.1-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.1-flash.toml",
        "verifiedAt": "2026-09-29",
        "trustLevel": "estimated",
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
      "inclusionai/ling-3.2-air": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.2-air.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "inclusionai/ling-3.2-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/ling-3.2-flash.toml",
        "verifiedAt": "2026-11-05",
        "trustLevel": "estimated",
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
      "inclusionai/lingsante-3.1-air-vl": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inclusionai/lingsante-3.1-air-vl.toml",
        "verifiedAt": "2026-11-19",
        "trustLevel": "estimated",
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
      "inference-net/schematron-v2-small": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inference-net/schematron-v2-small.toml",
        "verifiedAt": "2026-04-16",
        "trustLevel": "estimated",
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
      "inference-net/schematron-v2-turbo": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/inference-net/schematron-v2-turbo.toml",
        "verifiedAt": "2026-04-16",
        "trustLevel": "estimated",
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
      "kt/midm-k-3.0-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/kt/midm-k-3.0-pro.toml",
        "verifiedAt": "2026-11-05",
        "trustLevel": "estimated",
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
      "liquid/lfm-2.5-24b-a2b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/liquid/lfm-2.5-24b-a2b.toml",
        "verifiedAt": "2026-10-13",
        "trustLevel": "estimated",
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
      "liquid/lfm-3-1.7b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/liquid/lfm-3-1.7b.toml",
        "verifiedAt": "2026-10-27",
        "trustLevel": "estimated",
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
      "liquid/lfm-3-1.7b:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/liquid/lfm-3-1.7b:free.toml",
        "verifiedAt": "2026-10-27",
        "trustLevel": "estimated",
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
      "meta-llama/llama-3.1-70b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.1-70b-instruct.toml",
        "verifiedAt": "2024-07-23",
        "trustLevel": "estimated",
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
      "meta-llama/llama-3.1-8b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.1-8b-instruct.toml",
        "verifiedAt": "2024-07-23",
        "trustLevel": "estimated",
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
      "meta-llama/llama-3.2-3b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.2-3b-instruct.toml",
        "verifiedAt": "2024-09-25",
        "trustLevel": "estimated",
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
      "meta-llama/llama-3.3-70b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-3.3-70b-instruct.toml",
        "verifiedAt": "2024-12-06",
        "trustLevel": "estimated",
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
      "meta-llama/llama-4-maverick": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-4-maverick.toml",
        "verifiedAt": "2025-04-05",
        "trustLevel": "estimated",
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
      "meta-llama/llama-4-scout": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-4-scout.toml",
        "verifiedAt": "2025-04-05",
        "trustLevel": "estimated",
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
      "meta-llama/llama-guard-4-12b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta-llama/llama-guard-4-12b.toml",
        "verifiedAt": "2025-04-29",
        "trustLevel": "estimated",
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
      "meta/muse-ember": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-ember.toml",
        "verifiedAt": "2026-11-09",
        "trustLevel": "estimated",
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
      "meta/muse-ember-1.1:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-ember-1.1:free.toml",
        "verifiedAt": "2026-12-08",
        "trustLevel": "estimated",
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
      "meta/muse-glimmer-30b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-glimmer-30b.toml",
        "verifiedAt": "2026-08-10",
        "trustLevel": "estimated",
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
      "meta/muse-spark-1.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.1.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "meta/muse-spark-1.2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.2.toml",
        "verifiedAt": "2026-08-05",
        "trustLevel": "estimated",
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
      "meta/muse-spark-1.2-contributor": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.2-contributor.toml",
        "verifiedAt": "2026-08-21",
        "trustLevel": "estimated",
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
      "meta/muse-spark-1.3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.3.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "meta/muse-spark-1.3-contributor": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-1.3-contributor.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "meta/muse-spark-open": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-spark-open.toml",
        "verifiedAt": "2026-10-15",
        "trustLevel": "estimated",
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
      "meta/muse-wonder": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/meta/muse-wonder.toml",
        "verifiedAt": "2026-10-12",
        "trustLevel": "estimated",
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
      "microsoft/phi-4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/microsoft/phi-4.toml",
        "verifiedAt": "2024-12-12",
        "trustLevel": "estimated",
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
      "minimax/minimax-m2.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m2.5.toml",
        "verifiedAt": "2026-02-12",
        "trustLevel": "estimated",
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
      "minimax/minimax-m2.7": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m2.7.toml",
        "verifiedAt": "2026-03-18",
        "trustLevel": "estimated",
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
      "minimax/minimax-m3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m3.toml",
        "verifiedAt": "2026-06-01",
        "trustLevel": "estimated",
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
      "minimax/minimax-m3.1-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m3.1-flash.toml",
        "verifiedAt": "2026-10-19",
        "trustLevel": "estimated",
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
      "minimax/minimax-m4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/minimax/minimax-m4.toml",
        "verifiedAt": "2026-12-03",
        "trustLevel": "estimated",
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
      "mistralai/codestral-2508": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/codestral-2508.toml",
        "verifiedAt": "2025-07-30",
        "trustLevel": "estimated",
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
      "mistralai/ministral-14b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-14b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistralai/ministral-3b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-3b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistralai/ministral-8b-2512": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/ministral-8b-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistralai/mistral-large-2512": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-large-2512.toml",
        "verifiedAt": "2025-12-02",
        "trustLevel": "estimated",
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
      "mistralai/mistral-large-4-0": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-large-4-0.toml",
        "verifiedAt": "2026-10-05",
        "trustLevel": "estimated",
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
      "mistralai/mistral-medium-3-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-medium-3-5.toml",
        "verifiedAt": "2026-04-28",
        "trustLevel": "estimated",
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
      "mistralai/mistral-nemo": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-nemo.toml",
        "verifiedAt": "2024-07-18",
        "trustLevel": "estimated",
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
      "mistralai/mistral-small-24b-instruct-2501": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-24b-instruct-2501.toml",
        "verifiedAt": "2025-01-30",
        "trustLevel": "estimated",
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
      "mistralai/mistral-small-2603": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-2603.toml",
        "verifiedAt": "2026-03-16",
        "trustLevel": "estimated",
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
      "mistralai/mistral-small-3.1-24b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-3.1-24b-instruct.toml",
        "verifiedAt": "2025-03-17",
        "trustLevel": "estimated",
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
      "mistralai/mistral-small-3.2-24b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/mistral-small-3.2-24b-instruct.toml",
        "verifiedAt": "2025-06-20",
        "trustLevel": "estimated",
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
      "mistralai/pixtral-large-2502": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/pixtral-large-2502.toml",
        "verifiedAt": "2025-04-08",
        "trustLevel": "estimated",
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
      "mistralai/voxtral-small-24b-2507": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/mistralai/voxtral-small-24b-2507.toml",
        "verifiedAt": "2025-07-15",
        "trustLevel": "estimated",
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
      "moonshotai/kimi-k2.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.5.toml",
        "verifiedAt": "2026-01-27",
        "trustLevel": "estimated",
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
      "moonshotai/kimi-k2.6": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.6.toml",
        "verifiedAt": "2026-04-20",
        "trustLevel": "estimated",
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
      "moonshotai/kimi-k2.7-code": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k2.7-code.toml",
        "verifiedAt": "2026-06-12",
        "trustLevel": "estimated",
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
      "moonshotai/kimi-k3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k3.toml",
        "verifiedAt": "2026-07-16",
        "trustLevel": "estimated",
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
      "moonshotai/kimi-k3.1-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/moonshotai/kimi-k3.1-pro.toml",
        "verifiedAt": "2026-10-23",
        "trustLevel": "estimated",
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
      "morph/morph-v3-fast": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/morph/morph-v3-fast.toml",
        "verifiedAt": "2025-07-07",
        "trustLevel": "estimated",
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
      "morph/morph-v3-large": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/morph/morph-v3-large.toml",
        "verifiedAt": "2025-07-07",
        "trustLevel": "estimated",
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
      "motif-technologies/motif-3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/motif-technologies/motif-3.toml",
        "verifiedAt": "2026-11-02",
        "trustLevel": "estimated",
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
      "nousresearch/hermes-4-405b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nousresearch/hermes-4-405b.toml",
        "verifiedAt": "2025-08-26",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3-nano-30b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-nano-30b-a3b.toml",
        "verifiedAt": "2025-12-15",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free.toml",
        "verifiedAt": "2026-04-28",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3-super-120b-a12b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-super-120b-a12b.toml",
        "verifiedAt": "2026-03-11",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3-ultra-550b-a55b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-ultra-550b-a55b.toml",
        "verifiedAt": "2026-06-04",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3-ultra-550b-a55b:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3-ultra-550b-a55b:free.toml",
        "verifiedAt": "2026-06-04",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3.5-lightning": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-lightning.toml",
        "verifiedAt": "2026-08-11",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3.5-lightning:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-lightning:free.toml",
        "verifiedAt": "2026-08-11",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3.5-super-vl": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-super-vl.toml",
        "verifiedAt": "2026-10-15",
        "trustLevel": "estimated",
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
      "nvidia/nemotron-3.5-super-vl:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/nvidia/nemotron-3.5-super-vl:free.toml",
        "verifiedAt": "2026-10-15",
        "trustLevel": "estimated",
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
      "openai/gpt-4.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1.toml",
        "verifiedAt": "2025-04-14",
        "trustLevel": "estimated",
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
      "openai/gpt-4.1-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1-mini.toml",
        "verifiedAt": "2025-04-14",
        "trustLevel": "estimated",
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
      "openai/gpt-4.1-nano": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4.1-nano.toml",
        "verifiedAt": "2025-04-14",
        "trustLevel": "estimated",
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
      "openai/gpt-4o": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o.toml",
        "verifiedAt": "2024-08-06",
        "trustLevel": "estimated",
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
      "openai/gpt-4o-2024-05-13": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-05-13.toml",
        "verifiedAt": "2024-05-13",
        "trustLevel": "estimated",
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
      "openai/gpt-4o-2024-08-06": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-08-06.toml",
        "verifiedAt": "2024-08-06",
        "trustLevel": "estimated",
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
      "openai/gpt-4o-2024-11-20": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-2024-11-20.toml",
        "verifiedAt": "2024-11-20",
        "trustLevel": "estimated",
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
      "openai/gpt-4o-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-mini.toml",
        "verifiedAt": "2024-07-18",
        "trustLevel": "estimated",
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
      "openai/gpt-4o-mini-2024-07-18": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-4o-mini-2024-07-18.toml",
        "verifiedAt": "2024-07-18",
        "trustLevel": "estimated",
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
      "openai/gpt-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "openai/gpt-5-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5-mini.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "openai/gpt-5-nano": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5-nano.toml",
        "verifiedAt": "2025-08-07",
        "trustLevel": "estimated",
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
      "openai/gpt-5.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1.toml",
        "verifiedAt": "2025-11-13",
        "trustLevel": "estimated",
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
      "openai/gpt-5.1-codex": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex.toml",
        "verifiedAt": "2025-11-13",
        "trustLevel": "estimated",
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
      "openai/gpt-5.1-codex-max": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-max.toml",
        "verifiedAt": "2025-11-13",
        "trustLevel": "estimated",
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
      "openai/gpt-5.1-codex-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.1-codex-mini.toml",
        "verifiedAt": "2025-11-13",
        "trustLevel": "estimated",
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
      "openai/gpt-5.2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2.toml",
        "verifiedAt": "2025-12-11",
        "trustLevel": "estimated",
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
      "openai/gpt-5.2-codex": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2-codex.toml",
        "verifiedAt": "2025-12-11",
        "trustLevel": "estimated",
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
      "openai/gpt-5.2-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.2-pro.toml",
        "verifiedAt": "2025-12-11",
        "trustLevel": "estimated",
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
      "openai/gpt-5.3-codex": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.3-codex.toml",
        "verifiedAt": "2026-02-05",
        "trustLevel": "estimated",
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
      "openai/gpt-5.4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4.toml",
        "verifiedAt": "2026-03-05",
        "trustLevel": "estimated",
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
      "openai/gpt-5.4-image-2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-image-2.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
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
      "openai/gpt-5.4-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-mini.toml",
        "verifiedAt": "2026-03-17",
        "trustLevel": "estimated",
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
      "openai/gpt-5.4-nano": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-nano.toml",
        "verifiedAt": "2026-03-17",
        "trustLevel": "estimated",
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
      "openai/gpt-5.4-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.4-pro.toml",
        "verifiedAt": "2026-03-05",
        "trustLevel": "estimated",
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
      "openai/gpt-5.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.5.toml",
        "verifiedAt": "2026-04-23",
        "trustLevel": "estimated",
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
      "openai/gpt-5.5-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.5-pro.toml",
        "verifiedAt": "2026-04-23",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-luna": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-luna.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-luna-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-luna-pro.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-sol": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-sol.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-sol-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-sol-pro.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-terra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-terra.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-5.6-terra-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-5.6-terra-pro.toml",
        "verifiedAt": "2026-07-09",
        "trustLevel": "estimated",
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
      "openai/gpt-6-astra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-astra.toml",
        "verifiedAt": "2026-09-04",
        "trustLevel": "estimated",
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
      "openai/gpt-6-astra-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-astra-pro.toml",
        "verifiedAt": "2026-09-04",
        "trustLevel": "estimated",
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
      "openai/gpt-6-luna": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-luna.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "openai/gpt-6-luna-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-luna-pro.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "openai/gpt-6-sol": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-sol.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "openai/gpt-6-sol-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6-sol-pro.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "openai/gpt-6.1-sol": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-sol.toml",
        "verifiedAt": "2026-09-29",
        "trustLevel": "estimated",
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
      "openai/gpt-6.1-sol-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-sol-pro.toml",
        "verifiedAt": "2026-09-29",
        "trustLevel": "estimated",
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
      "openai/gpt-6.1-terra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-terra.toml",
        "verifiedAt": "2026-10-26",
        "trustLevel": "estimated",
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
      "openai/gpt-6.1-terra-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.1-terra-pro.toml",
        "verifiedAt": "2026-10-26",
        "trustLevel": "estimated",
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
      "openai/gpt-6.2-astra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-astra.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "openai/gpt-6.2-astra-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-astra-pro.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "openai/gpt-6.2-sol": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-sol.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "openai/gpt-6.2-sol-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.2-sol-pro.toml",
        "verifiedAt": "2026-11-17",
        "trustLevel": "estimated",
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
      "openai/gpt-6.3-astra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-6.3-astra.toml",
        "verifiedAt": "2026-12-11",
        "trustLevel": "estimated",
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
      "openai/gpt-audio": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-audio.toml",
        "verifiedAt": "2025-08-28",
        "trustLevel": "estimated",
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
      "openai/gpt-audio-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-audio-mini.toml",
        "verifiedAt": "2025-10-06",
        "trustLevel": "estimated",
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
      "openai/gpt-chat-latest": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-chat-latest.toml",
        "verifiedAt": "2026-05-05",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-120b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-120b.toml",
        "verifiedAt": "2025-08-05",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-20b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-20b.toml",
        "verifiedAt": "2025-08-05",
        "trustLevel": "estimated",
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
      "openai/gpt-oss-safeguard-20b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openai/gpt-oss-safeguard-20b.toml",
        "verifiedAt": "2025-10-29",
        "trustLevel": "estimated",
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
      "openrouter/auto": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openrouter/auto.toml",
        "verifiedAt": "2023-11-08",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "openrouter/free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openrouter/free.toml",
        "verifiedAt": "2026-02-01",
        "trustLevel": "estimated",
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
      "openrouter/fusion": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openrouter/fusion.toml",
        "verifiedAt": "2026-06-13",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "openrouter/pareto-code": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/openrouter/pareto-code.toml",
        "verifiedAt": "2026-04-21",
        "trustLevel": "estimated",
        "fields": {
          "pricing": {
            "fieldPath": "model.pricing",
            "state": "missing",
            "trustLevel": "unknown",
            "requiresOverride": false,
            "reason": "missing_generated_value"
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
      "particle-ai/particle-1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/particle-ai/particle-1.toml",
        "verifiedAt": "2026-10-28",
        "trustLevel": "estimated",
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
      "perceptron/perceptron-mk1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perceptron/perceptron-mk1.toml",
        "verifiedAt": "2026-05-12",
        "trustLevel": "estimated",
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
      "perceptron/perceptron-mk1.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perceptron/perceptron-mk1.5.toml",
        "verifiedAt": "2026-09-25",
        "trustLevel": "estimated",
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
      "perplexity/sonar": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perplexity/sonar.toml",
        "verifiedAt": "2025-01-27",
        "trustLevel": "estimated",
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
      "perplexity/sonar-deep-research": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-deep-research.toml",
        "verifiedAt": "2025-03-07",
        "trustLevel": "estimated",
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
      "perplexity/sonar-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-pro.toml",
        "verifiedAt": "2025-03-07",
        "trustLevel": "estimated",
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
      "perplexity/sonar-pro-search": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-pro-search.toml",
        "verifiedAt": "2025-10-30",
        "trustLevel": "estimated",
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
      "perplexity/sonar-reasoning-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/perplexity/sonar-reasoning-pro.toml",
        "verifiedAt": "2025-03-07",
        "trustLevel": "estimated",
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
      "prism-ml/ternary-bonsai-2-27b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/prism-ml/ternary-bonsai-2-27b.toml",
        "verifiedAt": "2026-09-18",
        "trustLevel": "estimated",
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
      "prism-ml/ternary-bonsai-2-9b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/prism-ml/ternary-bonsai-2-9b.toml",
        "verifiedAt": "2026-10-16",
        "trustLevel": "estimated",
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
      "qwen/qwen-2.5-72b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen-2.5-72b-instruct.toml",
        "verifiedAt": "2024-09-19",
        "trustLevel": "estimated",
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
      "qwen/qwen-2.5-coder-32b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen-2.5-coder-32b-instruct.toml",
        "verifiedAt": "2024-11-12",
        "trustLevel": "estimated",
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
      "qwen/qwen-plus": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen-plus.toml",
        "verifiedAt": "2025-09-11",
        "trustLevel": "estimated",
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
      "qwen/qwen2.5-vl-72b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen2.5-vl-72b-instruct.toml",
        "verifiedAt": "2025-01-26",
        "trustLevel": "estimated",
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
      "qwen/qwen3-14b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-14b.toml",
        "verifiedAt": "2025-04-28",
        "trustLevel": "estimated",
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
      "qwen/qwen3-235b-a22b-2507": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-235b-a22b-2507.toml",
        "verifiedAt": "2025-07-21",
        "trustLevel": "estimated",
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
      "qwen/qwen3-30b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-30b-a3b.toml",
        "verifiedAt": "2025-04-28",
        "trustLevel": "estimated",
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
      "qwen/qwen3-30b-a3b-instruct-2507": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-30b-a3b-instruct-2507.toml",
        "verifiedAt": "2025-07-28",
        "trustLevel": "estimated",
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
      "qwen/qwen3-32b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-32b.toml",
        "verifiedAt": "2025-04-28",
        "trustLevel": "estimated",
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
      "qwen/qwen3-coder": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder.toml",
        "verifiedAt": "2025-07-22",
        "trustLevel": "estimated",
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
      "qwen/qwen3-coder-30b-a3b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-30b-a3b-instruct.toml",
        "verifiedAt": "2025-07-31",
        "trustLevel": "estimated",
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
      "qwen/qwen3-coder-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-flash.toml",
        "verifiedAt": "2025-07-28",
        "trustLevel": "estimated",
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
      "qwen/qwen3-coder-next": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-coder-next.toml",
        "verifiedAt": "2026-02-03",
        "trustLevel": "estimated",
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
      "qwen/qwen3-next-80b-a3b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-next-80b-a3b-instruct.toml",
        "verifiedAt": "2025-09",
        "trustLevel": "estimated",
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
      "qwen/qwen3-vl-235b-a22b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-235b-a22b-instruct.toml",
        "verifiedAt": "2025-09-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3-vl-30b-a3b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-30b-a3b-instruct.toml",
        "verifiedAt": "2025-10-04",
        "trustLevel": "estimated",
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
      "qwen/qwen3-vl-8b-instruct": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3-vl-8b-instruct.toml",
        "verifiedAt": "2025-10-15",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-122b-a10b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-122b-a10b.toml",
        "verifiedAt": "2026-02-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-27b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-27b.toml",
        "verifiedAt": "2026-02-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-27b:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-27b:tee.toml",
        "verifiedAt": "2026-02-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-35b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-35b-a3b.toml",
        "verifiedAt": "2026-02-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-397b-a17b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-397b-a17b.toml",
        "verifiedAt": "2026-02-15",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-9b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-9b.toml",
        "verifiedAt": "2026-02-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-flash-02-23": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-flash-02-23.toml",
        "verifiedAt": "2026-02-25",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-plus-02-15": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-plus-02-15.toml",
        "verifiedAt": "2026-02-16",
        "trustLevel": "estimated",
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
      "qwen/qwen3.5-plus-20260420": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.5-plus-20260420.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "qwen/qwen3.6-27b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-27b.toml",
        "verifiedAt": "2026-04-22",
        "trustLevel": "estimated",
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
      "qwen/qwen3.6-27b:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-27b:tee.toml",
        "verifiedAt": "2026-04-22",
        "trustLevel": "estimated",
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
      "qwen/qwen3.6-35b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-35b-a3b.toml",
        "verifiedAt": "2026-04-17",
        "trustLevel": "estimated",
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
      "qwen/qwen3.6-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-flash.toml",
        "verifiedAt": "2026-04-27",
        "trustLevel": "estimated",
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
      "qwen/qwen3.6-plus": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.6-plus.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      "qwen/qwen3.7-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-flash.toml",
        "verifiedAt": "2026-07-15",
        "trustLevel": "estimated",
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
      "qwen/qwen3.7-max": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-max.toml",
        "verifiedAt": "2026-05-21",
        "trustLevel": "estimated",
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
      "qwen/qwen3.7-plus": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.7-plus.toml",
        "verifiedAt": "2026-06-02",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-2.4t-a95b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-2.4t-a95b.toml",
        "verifiedAt": "2026-08-12",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-27b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-27b.toml",
        "verifiedAt": "2026-08-14",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-27b:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-27b:tee.toml",
        "verifiedAt": "2026-08-14",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-flash.toml",
        "verifiedAt": "2026-08-26",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-max-0902": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-max-0902.toml",
        "verifiedAt": "2026-09-02",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-max-prime": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-max-prime.toml",
        "verifiedAt": "2026-09-23",
        "trustLevel": "estimated",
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
      "qwen/qwen3.8-omni-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen3.8-omni-flash.toml",
        "verifiedAt": "2026-09-17",
        "trustLevel": "estimated",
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
      "qwen/qwen4-35b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-35b-a3b.toml",
        "verifiedAt": "2026-12-04",
        "trustLevel": "estimated",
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
      "qwen/qwen4-35b-a3b:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-35b-a3b:tee.toml",
        "verifiedAt": "2026-12-04",
        "trustLevel": "estimated",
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
      "qwen/qwen4-max": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/qwen/qwen4-max.toml",
        "verifiedAt": "2026-11-16",
        "trustLevel": "estimated",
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
      "radixark/daisyrose-27b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/radixark/daisyrose-27b.toml",
        "verifiedAt": "2026-11-18",
        "trustLevel": "estimated",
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
      "recursive/flint-v1.1:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/recursive/flint-v1.1:free.toml",
        "verifiedAt": "2026-12-02",
        "trustLevel": "estimated",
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
      "reflection/beam-1.0-501b-a23b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/reflection/beam-1.0-501b-a23b.toml",
        "verifiedAt": "2026-10-16",
        "trustLevel": "estimated",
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
      "rekaai/reka-edge": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/rekaai/reka-edge.toml",
        "verifiedAt": "2026-03-11",
        "trustLevel": "estimated",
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
      "rekaai/reka-flash-3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/rekaai/reka-flash-3.toml",
        "verifiedAt": "2025-03-10",
        "trustLevel": "estimated",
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
      "relace/relace-apply-3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/relace/relace-apply-3.toml",
        "verifiedAt": "2025-09-26",
        "trustLevel": "estimated",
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
      "relace/relace-search": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/relace/relace-search.toml",
        "verifiedAt": "2025-12-08",
        "trustLevel": "estimated",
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
      "ricursiveai/ripple-65b-preview": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/ricursiveai/ripple-65b-preview.toml",
        "verifiedAt": "2026-11-04",
        "trustLevel": "estimated",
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
      "sakana/fugu-max": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/sakana/fugu-max.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "sakana/fugu-ultra": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/sakana/fugu-ultra.toml",
        "verifiedAt": "2026-06-15",
        "trustLevel": "estimated",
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
      "sakana/fugu-ultra-v2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/sakana/fugu-ultra-v2.toml",
        "verifiedAt": "2026-09-11",
        "trustLevel": "estimated",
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
      "sakana/sakana-namazu": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/sakana/sakana-namazu.toml",
        "verifiedAt": "2026-08-03",
        "trustLevel": "estimated",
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
      "sao10k/l3-lunaris-8b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/sao10k/l3-lunaris-8b.toml",
        "verifiedAt": "2024-08-13",
        "trustLevel": "estimated",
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
      "scaledown/extract": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/scaledown/extract.toml",
        "verifiedAt": "2026-10-13",
        "trustLevel": "estimated",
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
      "scaledown/summarize": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/scaledown/summarize.toml",
        "verifiedAt": "2026-10-13",
        "trustLevel": "estimated",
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
      "scaledown/toolcall:free": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/scaledown/toolcall:free.toml",
        "verifiedAt": "2026-12-01",
        "trustLevel": "estimated",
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
      "stepfun/step-3.7-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/stepfun/step-3.7-flash.toml",
        "verifiedAt": "2026-05-29",
        "trustLevel": "estimated",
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
      "stepfun/step-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/stepfun/step-5.toml",
        "verifiedAt": "2026-12-01",
        "trustLevel": "estimated",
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
      "tencent/hy-mt2-1.8b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-1.8b.toml",
        "verifiedAt": "2026-05-21",
        "trustLevel": "estimated",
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
      "tencent/hy-mt2-30b-a3b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-30b-a3b.toml",
        "verifiedAt": "2026-05-21",
        "trustLevel": "estimated",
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
      "tencent/hy-mt2-7b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tencent/hy-mt2-7b.toml",
        "verifiedAt": "2026-05-21",
        "trustLevel": "estimated",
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
      "tencent/hy4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tencent/hy4.toml",
        "verifiedAt": "2026-11-04",
        "trustLevel": "estimated",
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
      "tencent/hy4-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tencent/hy4-flash.toml",
        "verifiedAt": "2026-11-16",
        "trustLevel": "estimated",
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
      "thedrummer/cydonia-24b-v4.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thedrummer/cydonia-24b-v4.1.toml",
        "verifiedAt": "2025-09-27",
        "trustLevel": "estimated",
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
      "thedrummer/skyfall-36b-v2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thedrummer/skyfall-36b-v2.toml",
        "verifiedAt": "2025-03-10",
        "trustLevel": "estimated",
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
      "thedrummer/unslopnemo-12b": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thedrummer/unslopnemo-12b.toml",
        "verifiedAt": "2024-11-08",
        "trustLevel": "estimated",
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
      "thinkingmachines/inkling": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling.toml",
        "verifiedAt": "2026-07-15",
        "trustLevel": "estimated",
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
      "thinkingmachines/inkling-2-mini": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-mini.toml",
        "verifiedAt": "2026-11-20",
        "trustLevel": "estimated",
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
      "thinkingmachines/inkling-2-mini:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-mini:tee.toml",
        "verifiedAt": "2026-11-20",
        "trustLevel": "estimated",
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
      "thinkingmachines/inkling-2-small": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-2-small.toml",
        "verifiedAt": "2026-11-12",
        "trustLevel": "estimated",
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
      "thinkingmachines/inkling-small": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/thinkingmachines/inkling-small.toml",
        "verifiedAt": "2026-07-30",
        "trustLevel": "estimated",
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
      "tngtech/deepseek-r1t2-chimera": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/tngtech/deepseek-r1t2-chimera.toml",
        "verifiedAt": "2025-07-02",
        "trustLevel": "estimated",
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
      "upstage/solar-mini-4-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/upstage/solar-mini-4-5.toml",
        "verifiedAt": "2026-12-03",
        "trustLevel": "estimated",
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
      "upstage/solar-pro-4-contributor": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/upstage/solar-pro-4-contributor.toml",
        "verifiedAt": "2026-11-24",
        "trustLevel": "estimated",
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
      "upstage/solar-pro4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/upstage/solar-pro4.toml",
        "verifiedAt": "2026-08-06",
        "trustLevel": "estimated",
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
      "writer/palmyra-x5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/writer/palmyra-x5.toml",
        "verifiedAt": "2025-04-28",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.20": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.20.toml",
        "verifiedAt": "2026-03-31",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.20-multi-agent": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.20-multi-agent.toml",
        "verifiedAt": "2026-03-09",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.3.toml",
        "verifiedAt": "2026-04-17",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.5.toml",
        "verifiedAt": "2026-07-08",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.6": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.6.toml",
        "verifiedAt": "2026-08-12",
        "trustLevel": "estimated",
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
      "x-ai/grok-4.7": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/x-ai/grok-4.7.toml",
        "verifiedAt": "2026-09-21",
        "trustLevel": "estimated",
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
      "xiaomi/mimo-v2.6-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-flash.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "xiaomi/mimo-v2.6-flash-mopd": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-flash-mopd.toml",
        "verifiedAt": "2026-09-27",
        "trustLevel": "estimated",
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
      "xiaomi/mimo-v2.6-pro": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-pro.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "xiaomi/mimo-v2.6-pro-ultraspeed": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/xiaomi/mimo-v2.6-pro-ultraspeed.toml",
        "verifiedAt": "2026-09-22",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5.toml",
        "verifiedAt": "2025-07-28",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.5-air": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5-air.toml",
        "verifiedAt": "2025-07-28",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.5v": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.5v.toml",
        "verifiedAt": "2025-08-11",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.6": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.6.toml",
        "verifiedAt": "2025-09-30",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.6v": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.6v.toml",
        "verifiedAt": "2025-12-08",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.7": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.7.toml",
        "verifiedAt": "2025-12-22",
        "trustLevel": "estimated",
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
      "z-ai/glm-4.7-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-4.7-flash.toml",
        "verifiedAt": "2026-01-19",
        "trustLevel": "estimated",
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
      "z-ai/glm-5": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.toml",
        "verifiedAt": "2026-02-12",
        "trustLevel": "estimated",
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
      "z-ai/glm-5-turbo": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5-turbo.toml",
        "verifiedAt": "2026-03-15",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.1": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.1.toml",
        "verifiedAt": "2026-04-07",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.1:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.1:tee.toml",
        "verifiedAt": "2026-04-07",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.2": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.2.toml",
        "verifiedAt": "2026-06-16",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3.toml",
        "verifiedAt": "2026-08-14",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3-flash": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flash.toml",
        "verifiedAt": "2026-08-26",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3-flash:tee": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flash:tee.toml",
        "verifiedAt": "2026-08-26",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3-flashx": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flashx.toml",
        "verifiedAt": "2026-09-18",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3-flashx-legal": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-flashx-legal.toml",
        "verifiedAt": "2026-11-02",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.3-prime": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.3-prime.toml",
        "verifiedAt": "2026-09-23",
        "trustLevel": "estimated",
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
      "z-ai/glm-5.4": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5.4.toml",
        "verifiedAt": "2026-11-23",
        "trustLevel": "estimated",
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
      "z-ai/glm-5v-turbo": {
        "source": "models.dev",
        "sourceUrl": "https://openrouter.ai/models",
        "sourceFile": "providers/openrouter/models/z-ai/glm-5v-turbo.toml",
        "verifiedAt": "2026-04-02",
        "trustLevel": "estimated",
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
      }
    }
  }
}
