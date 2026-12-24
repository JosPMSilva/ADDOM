import test from 'node:test'
import assert from 'node:assert/strict'

import {
  compareCommandPaletteItems,
  findFirstEnabledIndex,
  scoreCommand,
} from '../../src/renderer/components/command-palette-ordering.mjs'

function rank(commands, query = '', recentIds = []) {
  const recentIndexMap = new Map(recentIds.map((id, index) => [id, index]))
  return commands
    .map((command) => ({
      ...command,
      _score: scoreCommand(command, query, recentIndexMap),
      _recent: recentIndexMap.has(command.id),
      _recentIndex: recentIndexMap.get(command.id) ?? Number.POSITIVE_INFINITY,
    }))
    .filter((item) => item._score >= 0)
    .sort(compareCommandPaletteItems)
}

const COMMANDS = [
  { id: 'take-over', title: 'Take Over Terminal', enabled: false },
  { id: 'toggle-outline', title: 'Toggle Outline Panel', enabled: false },
  { id: 'new-thread', title: 'New Thread', enabled: true },
  { id: 'go-settings', title: 'Go to Settings', enabled: true },
  { id: 'open-terminal', title: 'Open Terminal', enabled: true },
]

test('empty query lists runnable commands first, alphabetically, before unavailable ones', () => {
  const titles = rank(COMMANDS).map((item) => item.title)
  assert.deepEqual(titles, [
    'Go to Settings',
    'New Thread',
    'Open Terminal',
    'Take Over Terminal',
    'Toggle Outline Panel',
  ])
})

test('recent commands still lead an empty query', () => {
  const titles = rank(COMMANDS, '', ['open-terminal']).map((item) => item.title)
  assert.equal(titles[0], 'Open Terminal')
})

test('match quality outranks availability, availability breaks ties', () => {
  const titles = rank(COMMANDS, 'terminal').map((item) => item.title)
  assert.deepEqual(titles, ['Open Terminal', 'Take Over Terminal'])

  const exact = rank(COMMANDS, 'take over terminal').map((item) => item.title)
  assert.deepEqual(exact, ['Take Over Terminal'])
})

test('selection starts on the first runnable command', () => {
  assert.equal(findFirstEnabledIndex([{ enabled: false }, { enabled: false }, { enabled: true }]), 2)
  assert.equal(findFirstEnabledIndex([{ enabled: false }]), 0)
  assert.equal(findFirstEnabledIndex([]), 0)
})

test('destructive commands follow ordinary commands in the default list even when recent', () => {
  const deletion = { id: 'delete', title: 'Delete Current Thread', enabled: true, destructive: true }
  const commands = [...COMMANDS, deletion]
  assert.equal(rank(commands, '', ['delete']).at(-1).id, 'delete')
  assert.equal(rank(commands, 'delete', ['delete'])[0].id, 'delete')
})
