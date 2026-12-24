import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let blocks = null

before(async () => {
  blocks = await ssrLoadRendererModule('/components/settings/SettingsBlocksGovernance.jsx')
})

after(async () => {
  await closeViteSsrLoader()
})

test('Agents and Agent roles are two blocks; the old summary strip is gone', () => {
  const policy = renderToStaticMarkup(React.createElement(blocks.AgentPolicyBlock, { agentSettings: {}, setAgentSettings: () => {} }))
  assert.match(policy, /Agent delegation/)
  assert.match(policy, /Agents at once/)
  assert.match(policy, /Advanced limits/)
  assert.doesNotMatch(policy, /Capacity|Nesting depth|Levels: |subagents they can create/)
  // No roster in the policy block, no controls in the roster.
  assert.doesNotMatch(policy, /agent-roles-list|Add role|Skills</)
  assert.doesNotMatch(policy, /settings-manage-subagents|At once: /)
  for (const file of ['SettingsSubagentsSummary.jsx', 'SettingsSubagentsManager.jsx']) {
    assert.equal(existsSync(new URL(`../../src/renderer/components/settings/${file}`, import.meta.url)), false, file)
  }
})

test('Agent roles leads with a header row and draws the roles in their own list box', () => {
  const html = renderToStaticMarkup(React.createElement(blocks.AgentRolesBlock, {
    moaRoles: [
      { id: 'reviewer', name: 'Reviewer', providerId: 'openai', model: 'gpt-5', canWriteFiles: false },
      { id: 'author', name: 'Test Author', providerId: 'openai', model: 'gpt-5', templateLabel: 'Test Author' },
    ],
    setMoaRoles: () => {},
    providers: [],
    modelCatalogVisibility: {},
    roleTemplates: [],
  }))
  assert.match(html, /data-ui="agent-roles-header"/)
  assert.match(html, /Roles: 2/)
  assert.match(html, />Skills</)
  assert.match(html, /Add role/)
  assert.doesNotMatch(html, /Skill Catalog|Add agent role/)
  // The list sits on the raised group panel like every other Settings group, without an outline.
  assert.match(html, /overflow-hidden rounded-lg bg-surface-panel\/55" data-ui="agent-roles-list"/)
  assert.match(html, /openai \/ gpt-5/)
  // A template line that only repeats the role name is left out.
  assert.equal((html.match(/>Test Author</g) || []).length, 1)
  assert.doesNotMatch(html, /Agent delegation|Agents at once/)
  assert.doesNotMatch(html, /Back to Agents|settings-detail-view|>Delete</)
  assert.doesNotMatch(html, /max-h-\[320px\]|rounded-xl|shadow-sm/)
})

test('a role whose provider is not set up says so in its route line', () => {
  const html = renderToStaticMarkup(React.createElement(blocks.AgentRolesBlock, {
    moaRoles: [
      { id: 'reviewer', name: 'Reviewer', providerId: 'deepseek', model: 'deepseek-v4.1-flash' },
      { id: 'local', name: 'Local Reader', providerId: 'ollama', model: 'gemma4:26b' },
    ],
    setMoaRoles: () => {},
    providers: [{ id: 'ollama', name: 'Ollama', noKeyRequired: true, models: [{ id: 'gemma4:26b', label: 'gemma4:26b' }] }],
    modelCatalogVisibility: {},
    roleTemplates: [],
  }))
  assert.equal((html.match(/Provider not set up/g) || []).length, 1)
  assert.match(html, /deepseek \/ deepseek-v4\.1-flash<span class="text-warning"> · Provider not set up<\/span>/)
  assert.match(html, /Ollama \/ gemma4:26b<\/p>/)
})

test('the policy keeps its own section and the roster gets a plain one', () => {
  const sections = readFileSync(new URL('../../src/renderer/components/settings/SettingsPanelSections.jsx', import.meta.url), 'utf8')
  assert.match(sections, /id: 'moa-agents',\s+title: translate\('settings:sections\.moa\.policy\.title'/)
  assert.match(sections, /id: 'agent-roles',[\s\S]*?plain: true,[\s\S]*?<AgentRolesBlock/)
  // "Set up agents" (no roles yet) opens the roster.
  const menu = readFileSync(new URL('../../src/renderer/components/chat/ComposerAgentQuickMenu.jsx', import.meta.url), 'utf8')
  assert.match(menu, /sectionId:'agent-roles'/)
})

test('Subagents collection sources avoid cards and nested scrolling', () => {
  const files = [
    'MoaTemplateGallery.jsx',
    'MoaRolesSection.jsx',
    'MoaRoleForm.jsx',
  ]
  for (const file of files) {
    const source = readFileSync(new URL(`../../src/renderer/components/settings/${file}`, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /rounded-xl|shadow-sm|shadow-inner|max-h-\[320px\]/)
  }
})

test('renderer source no longer owns an Agents enable flag', () => {
  const rendererRoot = fileURLToPath(new URL('../../src/renderer/', import.meta.url))
  const source = readdirSync(rendererRoot, { recursive: true })
    .filter((entry) => ['.js', '.jsx', '.mjs', '.json'].includes(extname(String(entry))))
    .map((entry) => readFileSync(join(rendererRoot, String(entry)), 'utf8'))
    .join('\n')

  assert.doesNotMatch(source, /\b(?:moaEnabled|setMoaEnabled)\b/)
})
