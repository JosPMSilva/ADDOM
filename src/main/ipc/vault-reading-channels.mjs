// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
// IPC channel families whose handlers read API keys or account secrets from the key store,
// directly or through a provider client. Until the startup unlock ends a key read returns
// nothing, which looks like "no key", so these calls wait for it.
export const VAULT_READING_CHANNELS = Object.freeze([
  'vault:',
  'chat:stream', // also /compact and plan Implement, which send through it
  'chat:sendTurnMessage', // can wake a helper turn that calls its provider
  'artifacts:',
  'agents:',
  'agent-runs:',
  'editor:request-inline-completion',
  'local-data:',
  'openai-plan:',
  'openai-assets:',
  'openai-mcp:',
  'workspace:remove-project', // deletes the project's remote OpenAI files
])
