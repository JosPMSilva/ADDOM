import test from 'node:test'
import assert from 'node:assert/strict'
import { offerFilesToComposer, takeFilesOfferedToComposer } from '../../src/renderer/components/chat/composer-file-offers.mjs'

test('files reach the message box of their own thread only', () => {
  const taken = { a: [], b: [] }
  const releaseA = takeFilesOfferedToComposer('a', (files) => taken.a.push(...files))
  const releaseB = takeFilesOfferedToComposer('b', (files) => taken.b.push(...files))
  offerFilesToComposer('a', ['shot.png'])
  offerFilesToComposer('', ['lost.png'])
  assert.deepEqual(taken, { a: ['shot.png'], b: [] })
  releaseA()
  releaseB()
})

test('files offered while the message box is away wait for it, once', () => {
  offerFilesToComposer('c', ['one.png'])
  offerFilesToComposer('c', ['two.png'])
  const taken = []
  takeFilesOfferedToComposer('c', (files) => taken.push(...files))()
  takeFilesOfferedToComposer('c', (files) => taken.push(...files))()
  assert.deepEqual(taken, ['one.png', 'two.png'])
})

test('a message box that was replaced does not release its successor', () => {
  const taken = []
  const releaseOld = takeFilesOfferedToComposer('d', () => taken.push('old'))
  const releaseNew = takeFilesOfferedToComposer('d', () => taken.push('new'))
  releaseOld()
  offerFilesToComposer('d', ['x'])
  assert.deepEqual(taken, ['new'])
  releaseNew()
})
