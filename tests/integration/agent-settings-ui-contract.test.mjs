import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const readSource = (relativePath) => fs.readFileSync(path.join(repoRoot, relativePath), 'utf8')

test('Agents settings uses the canonical settings contract and removes dormant MoA policy dashboards', () => {
  const root = readSource('src/renderer/components/settings/SettingsPanelRoot.jsx')
  const sections = readSource('src/renderer/components/settings/SettingsPanelSections.jsx')
  const blocks = readSource('src/renderer/components/settings/SettingsBlocksGovernance.jsx')

  assert.match(root, /normalizeAgentSettings/)
  assert.match(root, /const \[agentSettings, setAgentSettings\]/)
  assert.doesNotMatch(root, /normalizeMoaPolicyForUi|normalizeMoaBudgetPolicyForUi|normalizeMoaUserTier/)
  assert.match(sections, /agentSettings=\{agentSettings\}/)
  assert.match(blocks, /<AgentPolicySettings agentSettings=\{agentSettings\}/)
  assert.equal(fs.existsSync(path.join(repoRoot, 'src/renderer/components/settings/MoaPolicySection.jsx')), false)
  assert.equal(fs.existsSync(path.join(repoRoot, 'src/renderer/components/settings/MoaBudgetPolicySection.jsx')), false)
  assert.equal(fs.existsSync(path.join(repoRoot, 'src/renderer/components/settings/MoaTierSelector.jsx')), false)
})

test('Agents policy UI persists only the canonical agentSettings object', () => {
  const source = readSource('src/renderer/components/settings/AgentPolicySettings.jsx')

  assert.match(source, /write: \(agentSettings\) => window\.addom\.settings\.set\(\{ agentSettings \}\)/)
  assert.match(source, /next: normalizeAgentSettings\(next\)/)
  // The isolation note shows only when the Agents can change files row, which says it, is absent.
  assert.match(source, /runLimitsAvailable \? null : \(\s+<p[^>]*>\s+\{t\('settings:blocks\.moaAgents\.runtime\.isolationDescription'/)
  assert.match(source, /maxLiveAgents/)
  assert.match(source, /maxDepth/)
  assert.match(source, /maxDescendants/)
  assert.match(source, /maxCostUsd/)
  assert.match(source, /fanoutConfirmationThreshold/)
  assert.doesNotMatch(source, /budgetSize|Budget per task/)
  // No unproven token allowance or round fields are shown.
  assert.doesNotMatch(source, /maxTotalTokens|maxAgentCalls|maxTokensPerAgent|maxTotalTokensPerDelegation/)
  // Only the write-access switch still goes through the delegation-policy channel.
  assert.match(source, /window\.addom\.settings\.setMoaAgentLimits\(\{ agentWriteAccessEnabled/)
  assert.doesNotMatch(source, /settings\.set\(\{[^}]*moaPolicy|runtimeRole/)
})

test('Agents policy UI keeps everyday controls compact and advanced limits disclosed', () => {
  const source = readSource('src/renderer/components/settings/AgentPolicySettings.jsx')

  const settingsSwitch = readSource('src/renderer/components/settings/SettingsSwitch.jsx')

  // Every Settings switch is the one shared 20 × 36 px control.
  assert.match(source, /<SettingsSwitch/)
  assert.match(settingsSwitch, /role="switch"/)
  assert.match(settingsSwitch, /inline-flex h-5 w-9 shrink-0 items-center/)
  assert.match(source, /data-ui="agent-policy-advanced"/)
  assert.match(source, /aria-expanded=\{advancedOpen\}/)
  assert.match(source, /persistAgentSettings/)
  assert.doesNotMatch(source, /pointer-events-none/)
  assert.doesNotMatch(source, /grid-cols-2 gap-x-3 gap-y-3/)
})

test('agent settings name the main agent the way the page header does', () => {
  const dir = path.join(repoRoot, 'src/renderer/i18n/locales')
  const legacy = /orchestr|orquestr|orkestr|оркестр|オーケストレーター|오케스트레이터|编排器|协调代理|coördinator|düzenleyici|điều phối/i
  for (const locale of fs.readdirSync(dir)) {
    const file = path.join(dir, locale, 'settings.json')
    if (!fs.existsSync(file)) continue
    const moa = JSON.parse(fs.readFileSync(file, 'utf8')).blocks.moaAgents
    const fanout = JSON.parse(fs.readFileSync(path.join(dir, locale, 'core.json'), 'utf8')).agents.fanoutConfirmation
    for (const text of [
      moa.roles.canWriteFilesDescription,
      moa.runtime.isolationDescription,
      moa.runtime.writeAccessDescription,
      fanout.description,
    ]) {
      assert.doesNotMatch(text, legacy, `${locale}: ${text}`)
    }
  }
  assert.match(readSource('src/renderer/components/agents/AgentFanoutConfirmOverlay.jsx'), /'The assistant asked for more agents/)
})

test('the Agents panel offers every subagent step, saves it with agentSettings and labels it in every locale', async () => {
  const source = readSource('src/renderer/components/settings/AgentPolicySettings.jsx')
  assert.match(source, /dataUi="agent-subagent-step"/)
  assert.match(source, /dataUi="agent-subagents-enabled"/)
  // The switch is Off; the slider covers every other step.
  assert.match(source, /SUBAGENT_STEPS\.filter\(\(step\) => step !== 'off'\)/)
  assert.match(source, /persistAgentSettings\(\{\s+\.\.\.settings,\s+subagentStep,/)
  const { SUBAGENT_STEPS } = await import('../../src/common/agents/agent-delegation-grant.mjs')
  const { normalizeAgentSettings } = await import('../../src/common/agents/agent-settings.mjs')
  assert.equal(normalizeAgentSettings({}).subagentStep, 'off')
  for (const step of SUBAGENT_STEPS) assert.equal(normalizeAgentSettings({ subagentStep: step }).subagentStep, step)
  const dir = path.join(repoRoot, 'src/renderer/i18n/locales')
  for (const locale of fs.readdirSync(dir)) {
    const runtime = JSON.parse(fs.readFileSync(path.join(dir, locale, 'settings.json'), 'utf8')).blocks.moaAgents.runtime
    assert.ok(runtime.subagentStep && runtime.subagentStepDescription, locale)
    for (const step of SUBAGENT_STEPS) assert.ok(runtime.subagentSteps?.[step], `${locale} ${step}`)
  }
})

test('each Agents row that depends on a switch sits indented right under that switch', () => {
  const source = readSource('src/renderer/components/settings/AgentPolicySettings.jsx')
  const at = (dataUi) => source.indexOf(`dataUi="${dataUi}"`)
  const nestedAfter = (dataUi) => /^\s+nested\b/m.test(source.slice(at(dataUi), source.indexOf('/>', at(dataUi))))
  for (const dataUi of ['agent-live-agents', 'agent-subagents-enabled', 'agent-subagent-step']) assert.ok(at(dataUi) > 0, dataUi)
  // Agents at once is general, so it comes before the subagents switch and is not nested.
  assert.ok(at('agent-live-agents') < at('agent-subagents-enabled'))
  assert.ok(at('agent-subagents-enabled') < at('agent-subagent-step'))
  assert.equal(nestedAfter('agent-live-agents'), false)
  assert.equal(nestedAfter('agent-subagent-step'), true)
  assert.equal(nestedAfter('agent-ask-before-delegating'), true)
  for (const file of ['AgentPolicySettings.jsx', 'AgentStepSlider.jsx']) {
    assert.match(readSource(`src/renderer/components/settings/${file}`), /data-nested=\{nested \? 'true' : undefined\}/, file)
  }
})
