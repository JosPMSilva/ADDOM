import { resolveProviderCredentialReadiness } from '../moa/provider-credential-readiness.mjs'
import { guardUnpricedChildRoutes } from '../chat/delegation-approval.mjs'

function clean(value) {
  return String(value || '').trim()
}

function unavailable(reason, message) {
  return {
    supported: false,
    reason: clean(reason) || 'conversation_followup_unavailable',
    message: clean(message),
  }
}

export function createAgentConversationContinuationRouteResolver({
  db,
  getSettings,
  getKey,
  resolveCredentialReadiness = resolveProviderCredentialReadiness,
} = {}) {
  if (!db?.prepare) throw new TypeError('db is required')
  if (typeof getSettings !== 'function') throw new TypeError('getSettings is required')
  if (typeof getKey !== 'function') throw new TypeError('getKey is required')

  // move: another route for this turn ({ providerId, model, reasoningEffort, agentDefinition }), for a
  // helper whose provider ran out or that the user moves. It keeps its instructions and earlier turns.
  return function resolveAgentConversationContinuationRoute(conversation = {}, { move = null } = {}) {
    const settings = getSettings()
    const roles = Array.isArray(settings?.moaRoles) ? settings.moaRoles : []
    const savedNodeRow = conversation.id ? db.prepare(`
      SELECT nodes.contract_json FROM agent_nodes nodes
      JOIN agent_node_conversation_bindings bindings ON bindings.node_id = nodes.id
      WHERE bindings.conversation_id = ? ORDER BY nodes.created_at DESC, nodes.rowid DESC LIMIT 1
    `).get(conversation.id) : null
    const savedNode = savedNodeRow?.contract_json ? JSON.parse(savedNodeRow.contract_json) : null
    const definition = savedNode?.metadata?.agentDefinition
    // Older semantic presets stored no effort despite inheriting the provider setting.
    // New definitions use null to explicitly preserve the model default.
    const reasoningEffort = definition?.reasoningEffort === null ? null
      : clean(definition?.reasoningEffort) || (definition?.kind === 'preset' ? undefined : null)
    const isPreset = definition?.kind === 'preset'
    const savedRole = definition ? {
      id: savedNode.roleId, name: definition.label || savedNode.roleLabel,
      providerId: savedNode.providerId, model: savedNode.modelId, systemPrompt: definition.instructions,
      reasoningEffort, agentDefinition: definition,
      // Ad-hoc agents follow the workspace write setting on continuation; explicit read-only presets stay read-only.
      canWriteFiles: settings.moaPolicy?.agentWriteAccessEnabled !== false
        && (isPreset ? savedNode.metadata?.canWriteFiles === true : true),
    } : roles.find((candidate) => clean(candidate?.id) === clean(conversation?.roleId))
    const role = savedRole && move ? { ...savedRole, providerId: move.providerId, model: move.model, reasoningEffort: move.reasoningEffort,
      agentDefinition: { ...(savedRole.agentDefinition || { kind: 'preset', label: savedRole.name, instructions: savedRole.systemPrompt || '' }),
        ...(move.agentDefinition || {}) } } : savedRole
    if (!role) {
      return unavailable(
        'agent_role_unavailable',
        'The agent role used by this conversation is no longer configured.',
      )
    }

    const expectedProviderId = clean(conversation?.providerRoute?.providerId).toLowerCase()
    const expectedModelId = clean(conversation?.providerRoute?.modelId)
    // A saved helper runs on its latest node's route, which a move may have changed. A role read
    // from Settings must still match the route the conversation started on.
    if (!definition && !move && (
      clean(role.providerId).toLowerCase() !== expectedProviderId
      || clean(role.model) !== expectedModelId
    )) {
      return unavailable(
        'agent_route_changed',
        'The configured agent role no longer matches this conversation provider route.',
      )
    }

    const project = db.prepare('SELECT path FROM workspace_projects WHERE id = ?')
      .get(clean(conversation?.projectId))
    const projectFolder = clean(project?.path)
    if (!projectFolder) {
      return unavailable(
        'project_unavailable',
        'The project used by this conversation is no longer available.',
      )
    }

    const readiness = resolveCredentialReadiness(role.providerId, {
      model: role.model,
      requireConfiguredApiKey: settings?.moaPolicy?.requireConfiguredApiKey,
      getApiKey: getKey,
    })
    if (readiness?.ready !== true) {
      return unavailable(
        readiness?.code || 'provider_access_unavailable',
        readiness?.message || 'The provider used by this conversation is not currently available.',
      )
    }

    const openAIExecutionAuthSnapshot = clean(role.providerId).toLowerCase() === 'openai'
      ? {
          ok: true,
          authMethod: clean(readiness.authMethod),
          apiKey: clean(readiness.apiKey),
          blockedReason: '',
          blockedMessage: '',
        }
      : null

    return {
      supported: true,
      role,
      // The ChatGPT plan never falls back to a stored API key.
      apiKey: readiness.authMethod === 'chatgpt_plan' ? clean(readiness.apiKey) : clean(readiness.apiKey || getKey(role.providerId)),
      projectFolder,
      policyProfileId: clean(settings?.agentSettings?.defaultProfile) || 'balanced',
      agentRuntime: {
        policy: settings?.moaPolicy,
        policySettings: settings?.agentSettings,
        providerRuntimeSettings: settings?.providerRuntimeSettings,
        getApiKey: getKey,
        // Follow-ups have no turn to ask in, so a child on a route the cost limit cannot measure is refused.
        childRouteResolver: guardUnpricedChildRoutes(async (request) => {
          const [{ getAgentProviderManifest }, { buildAgentRouteCatalog }, { createAgentChildRouteResolver }] = await Promise.all([
            import('../moa/agent-provider-manifest.mjs'),
            import('../moa/agent-route-catalog.mjs'),
            import('../moa/agent-child-route-resolver.mjs'),
          ])
          const routes = buildAgentRouteCatalog({
            providerManifest: await getAgentProviderManifest({ getApiKey: provider => {
              const access = resolveCredentialReadiness(provider, { getApiKey: getKey })
              // The ChatGPT plan never falls back to a stored API key, even when signed out.
              if (access.authMethod === 'chatgpt_plan') return access.apiKey || ''
              return access.apiKey || getKey(provider)
            } }),
            moaRoles: roles, getApiKey: getKey,
            currentProviderId: role.providerId, currentModel: role.model,
            providerRuntimeSettings: settings.providerRuntimeSettings,
            requireConfiguredApiKey: settings.moaPolicy?.requireConfiguredApiKey,
          })
          return createAgentChildRouteResolver({ moaRoles: roles, routes, policy: settings.moaPolicy,
            projectFolder, getApiKey: getKey, agentRuntime: {
              policy: settings.moaPolicy, providerRuntimeSettings: settings.providerRuntimeSettings,
              getApiKey: getKey, ...(openAIExecutionAuthSnapshot ? { openAIExecutionAuthSnapshot } : {}),
            } })(request)
        }, { agentSettings: settings?.agentSettings }),
        ...(openAIExecutionAuthSnapshot ? { openAIExecutionAuthSnapshot } : {}),
      },
    }
  }
}
