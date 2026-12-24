import test from 'node:test'
import assert from 'node:assert/strict'

import { WEB_AND_COMMAND_TOOLS } from '../../src/main/tools/tool-definitions-web.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { readCapabilityCatalogVirtualFile } from '../../src/main/tools/capability-catalog-virtual-fs.mjs'

function browserToolDefinition() {
  return WEB_AND_COMMAND_TOOLS.find((definition) => definition.name === 'browser_action')
}

test('browser consent guidance prefers rejection and asks before accepting when no necessary-only option exists', async () => {
  // The rule rides with the tool and its skill; the brief no longer repeats it.
  const skill = await readCapabilityCatalogVirtualFile({ path: 'addom://skills/browser/SKILL.md' })
  for (const text of [browserToolDefinition().description, skill]) {
    assert.match(text, /cookie\/consent dialogs.*Reject or Necessary only/i)
    assert.match(text, /If neither option exists, ask the user before accepting/i)
    assert.match(text, /never choose Accept all on your own/i)
  }
  const brief = buildExecutionBriefPrompt({ mode: 'execute', permissionMode: 'ask',
    modelSupportsTools: true, activeTools: { browser_action: {} } })
  assert.doesNotMatch(brief, /Accept all/i)
})

test('browser_action schema exposes inspect, find_elements, list_options, and diagnostics actions', () => {
  const definition = browserToolDefinition()
  assert.ok(definition)

  const actionEnum = definition.parameters.properties.action.enum
  assert.equal(actionEnum.includes('inspect'), true)
  assert.equal(actionEnum.includes('find_elements'), true)
  assert.equal(actionEnum.includes('list_options'), true)
  assert.equal(actionEnum.includes('console_messages'), true)
  assert.equal(actionEnum.includes('network_errors'), true)
  assert.deepEqual(definition.parameters.required, ['action'])
})

test('browser_action schema describes discovery inputs without adding new required fields', () => {
  const definition = browserToolDefinition()
  const properties = definition.parameters.properties

  assert.match(definition.description, /inspect\/find_elements\/list_options/)
  assert.match(definition.description, /console_messages\/network_errors/)
  assert.match(properties.selector.description, /list_options/)
  assert.match(properties.query.description, /find_elements/)
  assert.deepEqual(properties.mode.enum, ['auto', 'text', 'role', 'label', 'name', 'placeholder', 'title', 'selector'])
  assert.equal(properties.include_hidden.type, 'boolean')
  assert.equal(properties.element_index.type, 'integer')
  assert.deepEqual(properties.level.enum, ['debug', 'info', 'log', 'warning', 'error', 'pageerror'])
  assert.equal(properties.status.type, 'integer')
  assert.equal(properties.type.type, 'string')
})

test('browser_action schema offers set_viewport with the shared presets and a bounded size', () => {
  const definition = browserToolDefinition()
  const properties = definition.parameters.properties
  assert.equal(properties.action.enum.includes('set_viewport'), true)
  assert.deepEqual(properties.preset.enum, ['fit', 'desktop', 'laptop', 'tablet', 'phone'])
  for (const side of ['width', 'height']) {
    assert.equal(properties[side].type, 'integer')
    assert.equal(properties[side].minimum, 240)
    assert.equal(properties[side].maximum, 3840)
  }
  assert.match(definition.description, /browser panel/)
  // A model once described the browser as "enabled for the current turn".
  assert.match(definition.description, /Offered in every mode; runtime enforces read-only modes/)
  assert.match(definition.description, /helpers do not get it/)
  assert.deepEqual(definition.parameters.required, ['action'])
})

test('browser_action offers tabs shared with the user, picked by number', () => {
  const definition = browserToolDefinition()
  const properties = definition.parameters.properties
  for (const action of ['list_tabs', 'new_tab', 'switch_tab', 'close_tab']) assert.equal(properties.action.enum.includes(action), true, action)
  assert.equal(properties.tab.type, 'integer')
  assert.equal(properties.tab.minimum, 1)
  assert.match(definition.description, /up to 10 tabs, shared with the user/)
  assert.deepEqual(definition.parameters.required, ['action'])
})

test('browser_action lists the inputs an action needs before its options, for providers that write every field in order', () => {
  const { properties } = browserToolDefinition().parameters
  const order = Object.keys(properties)
  const lastNeeded = Math.max(...['action', 'url', 'tab', 'selector', 'code', 'text', 'key', 'value', 'label', 'query', 'path', 'accept'].map((name) => order.indexOf(name)))
  for (const option of ['color_scheme', 'region', 'full_page', 'capture_after_ms', 'limit', 'headless', 'preset', 'timeout_ms']) {
    assert.ok(order.indexOf(option) > lastNeeded, `${option} comes after the needed inputs`)
  }
})
