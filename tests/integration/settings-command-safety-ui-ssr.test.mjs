import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { closeViteSsrLoader, ssrLoadRendererModule } from '../helpers/vite-ssr-loader.mjs'

let CommandSafetyBlock = null
let ExecutionModeBlock = null

before(async () => {
  const mod = await ssrLoadRendererModule('/components/settings/SettingsBlocks.jsx')
  CommandSafetyBlock = mod?.CommandSafetyBlock || null
  ExecutionModeBlock = mod?.ExecutionModeBlock || null
})

after(async () => {
  await closeViteSsrLoader()
})

function renderCommandSafety(props = {}) {
  assert.equal(typeof CommandSafetyBlock, 'function')
  return renderToStaticMarkup(React.createElement(CommandSafetyBlock, {
    projectFolder: 'C:\\Users\\example\\Documents\\ADDOM',
    commandSafety: {
      showDeveloperOptions: true,
      installSandboxEnabled: true,
      preferredBackend: 'docker',
      sandboxNetworkEnforcementMode: 'strict',
    },
    ...props,
  }))
}

test('CommandSafetyBlock SSR renders production guardrails without sandbox controls', () => {
  const html = renderCommandSafety()
  assert.match(html, /Guardrails/)
  assert.match(html, /Risky-action approvals/i)
  assert.doesNotMatch(html, /Mode effect/i)
  // One line per mode, then the rules that hold in every mode.
  assert.match(html, /<dt[^>]*>Ask<\/dt>/)
  assert.match(html, /<dt[^>]*>Every mode<\/dt>/)
  assert.equal(html.match(/Deleting or moving anything outside the project/g)?.length, 1)
  // The scope folder sits in a soft pill after its label, in the body font.
  assert.match(html, /Active project session scope <span data-ui="settings-active-project-scope" class="(?![^"]*font-mono)[^"]*rounded-md bg-text-primary\/\[0\.06\][^"]*">C:\\Users\\example\\Documents\\ADDOM<\/span>/)
  assert.doesNotMatch(html, /Advanced diagnostics/i)
  assert.doesNotMatch(html, /Developer diagnostics/i)
  assert.doesNotMatch(html, /Allow private network targets/i)
  assert.doesNotMatch(html, /Install sandbox backend/i)
  assert.doesNotMatch(html, /Prompt suppressions/i)
  assert.doesNotMatch(html, /text-warning|bg-warning|rounded-xl|shadow-sm/)
})

test('ExecutionModeBlock sets the default mode new threads start in; each thread keeps its own', () => {
  const html = renderToStaticMarkup(React.createElement(ExecutionModeBlock, { permissionMode: 'autonomy' }))
  assert.match(html, /Execution mode/)
  assert.match(html, /Each thread keeps its own mode; change it with the mode picker in the chat header/)
  // The select beside the label shows and changes the default.
  assert.match(html, /<label for="settings-execution-mode-default"[^>]*>Default for new threads<\/label>/)
  assert.match(html, /<select id="settings-execution-mode-default"[^>]*>/)
  assert.match(html, /<option value="autonomy" selected="">Autonomy<\/option>/)
  assert.deepEqual([...html.matchAll(/<option value="([a-z_]+)"/g)].map((m) => m[1]), ['ask', 'autonomy', 'full_access'])
})

test('CommandSafetyBlock SSR keeps advanced internals hidden', () => {
  const html = renderCommandSafety({
    commandSafety: {
      showDeveloperOptions: false,
      installSandboxEnabled: false,
      preferredBackend: 'auto',
      sandboxNetworkEnforcementMode: 'strict',
    },
  })

  assert.match(html, /Risky-action approvals/i)
  assert.doesNotMatch(html, /Advanced diagnostics/i)
  assert.doesNotMatch(html, /Allow private network targets/i)
  assert.doesNotMatch(html, /Install sandbox backend/i)
})
