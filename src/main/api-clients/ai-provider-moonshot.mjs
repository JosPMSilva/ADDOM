import { resolveMoonshotBaseUrl } from '../../common/api-clients/moonshot-runtime-settings.mjs'
import { createOpenAICompatibleProviderAdapter } from './ai-provider-openai-compatible-core.mjs'

const moonshotProviderAdapter = createOpenAICompatibleProviderAdapter({
  providerId: 'moonshot',
  providerName: 'moonshot',
  resolveBaseUrl: () => resolveMoonshotBaseUrl(),
  includeUsage: true,
})

export default moonshotProviderAdapter
