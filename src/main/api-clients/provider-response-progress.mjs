import { wrapLanguageModel } from 'ai'
import { localAgentProvider } from '../../common/api-clients/local-agent-provider.mjs'
import {
  createProgressTimeoutMonitor,
  createProviderStreamStaleError,
  resolveProviderFirstProgressTimeoutMs,
} from './provider-policy.mjs'

/**
 * The stall timer for one provider request. A cloud route's first window ends when the provider's
 * HTTP response arrives (the model's `doStream` resolves once the response headers are in), not at
 * the first token: a model may think for minutes without one. A local route's first window covers
 * loading the model, and a local server may send headers before the model has loaded, so only real
 * stream progress ends it.
 */
export function createProviderResponseProgress({ providerId = '', providerModel, idleTimeoutMs, timeoutMs, onProgress = () => {} } = {}) {
  const localRoute = localAgentProvider(String(providerId || '').trim())
  let responseStarted = localRoute
  const monitor = createProgressTimeoutMonitor({
    timeoutMs: idleTimeoutMs,
    initialTimeoutMs: resolveProviderFirstProgressTimeoutMs({ providerId, idleTimeoutMs, timeoutMs }),
    buildError: ({ timeoutMs: windowMs }) => responseStarted
      ? createProviderStreamStaleError({ providerId, timeoutMs: windowMs })
      : createProviderStreamStaleError({ providerId, timeoutMs: windowMs, code: 'provider_response_timeout',
        message: `The provider sent no response within ${Math.ceil(windowMs / 1000)} s.` }),
  })
  const noteProgress = () => {
    responseStarted = true
    monitor.markProgress()
    onProgress()
  }
  const model = wrapLanguageModel({ model: providerModel, middleware: {
    specificationVersion: 'v4',
    wrapStream: async ({ doStream }) => {
      const response = await doStream()
      if (!localRoute) noteProgress()
      return response
    },
  } })
  return { monitor, noteProgress, model }
}
