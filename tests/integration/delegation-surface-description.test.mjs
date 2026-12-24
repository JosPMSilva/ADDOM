import test from 'node:test'
import assert from 'node:assert/strict'
import { readCapabilityCatalogVirtualFile } from '../../src/main/tools/capability-catalog-virtual-fs.mjs'
import { MOA_DELEGATION_TOOLS } from '../../src/main/tools/tool-definitions-moa.mjs'

test('root discovery and delegation schema describe the managed helper collaboration tools and limits', async () => {
  const page = await readCapabilityCatalogVirtualFile({ path: 'addom://capabilities/delegation.md' })
  const description = MOA_DELEGATION_TOOLS.find(tool => tool.name === 'delegate_tasks').description
  for (const raw of [page, description]) {
    const text = raw.replaceAll('\\_', '_')
    for (const name of ['spawn_agent', 'send_message', 'followup_agent', 'list_agents', 'wait_agent', 'interrupt_agent']) assert.ok(text.includes(name), name)
    assert.match(text, /depth/i)
    assert.match(text, /64/)
    assert.match(text, /permission/i)
  }
})
