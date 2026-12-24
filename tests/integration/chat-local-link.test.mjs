import test from 'node:test'
import assert from 'node:assert/strict'
import { isPageOnThisComputer } from '../../src/renderer/components/chat/file-open-actions.mjs'

test('only pages served by this computer count as local', () => {
  for (const url of ['http://127.0.0.1:5173/', 'https://localhost/', 'http://app.localhost:3000/', 'http://[::1]:80/']) assert.equal(isPageOnThisComputer(url), true, url)
  for (const url of ['https://example.com/localhost', 'http://localhost.example.com/', 'file:///C:/a.html', 'nonsense']) assert.equal(isPageOnThisComputer(url), false, url)
})
