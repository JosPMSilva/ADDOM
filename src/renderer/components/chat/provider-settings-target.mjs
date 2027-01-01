/** Settings location for connecting providers (API keys, accounts, local runtimes). */
export const PROVIDER_SETTINGS_TARGET = Object.freeze({ categoryId: 'providers', sectionId: 'api-keys' })

/** The OpenAI row there, where a ChatGPT plan account is switched. */
export const OPENAI_ACCOUNT_SETTINGS_TARGET = Object.freeze({ ...PROVIDER_SETTINGS_TARGET, itemId: 'settings-provider-openai' })
