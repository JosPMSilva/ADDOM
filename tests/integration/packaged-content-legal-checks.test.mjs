import test from 'node:test'
import assert from 'node:assert/strict'
import { findUninventoriedNatives, packagedFileOwner } from '../../scripts/lib/packaged-native-check.mjs'
import { evaluateSourceNotice } from '../../scripts/check-source-notice.mjs'

const shipped = [{ name: 'node-pty', shipped: true }, { name: '@img/sharp-win32-x64', shipped: true }, { name: 'pdfjs-dist', shipped: true }]

test('native files are owned by the innermost package, and renderer PDF.js assets by pdfjs-dist', () => {
  assert.equal(packagedFileOwner('\\node_modules\\node-pty\\build\\Release\\pty.node'), 'node-pty')
  assert.equal(packagedFileOwner('/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib/libvips-42.dll'), '@img/sharp-win32-x64')
  assert.equal(packagedFileOwner('/node_modules/a/node_modules/@scope/b/x.node'), '@scope/b')
  assert.equal(packagedFileOwner('/dist/pdfjs/wasm/openjpeg.wasm'), 'pdfjs-dist')
  assert.equal(packagedFileOwner('/dist/assets/stray.wasm'), '')
})

test('a native file from an unlisted package or with no owner fails; other files and listed packages pass', () => {
  const files = [
    '/node_modules/node-pty/build/Release/conpty.dll',
    '/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib/sharp-win32-x64-0.35.5.node',
    '/dist/pdfjs/wasm/jbig2.wasm',
    '/node_modules/unlisted-native/bin/helper.exe',
    '/dist/assets/stray.wasm',
    '/node_modules/unlisted-native/README.md',
    '/node_modules/other/lib/libfoo.so.1',
  ]
  assert.deepEqual(findUninventoriedNatives(files, shipped), [
    { file: '/node_modules/unlisted-native/bin/helper.exe', owner: 'unlisted-native' },
    { file: '/dist/assets/stray.wasm', owner: '' },
    { file: '/node_modules/other/lib/libfoo.so.1', owner: 'other' },
  ])
  assert.deepEqual(findUninventoriedNatives(['/node_modules/node-pty/pty.node'], [{ name: 'node-pty', shipped: false }]),
    [{ file: '/node_modules/node-pty/pty.node', owner: 'node-pty' }])
})

test('the source notice gate needs a clean commit, and a published one only when asked', () => {
  const clean = { revision: 'a'.repeat(40), dirty: false }
  assert.deepEqual(evaluateSourceNotice(clean), [])
  assert.match(evaluateSourceNotice({ revision: 'a'.repeat(40), dirty: true })[0], /Development build/)
  assert.match(evaluateSourceNotice({ revision: '', dirty: false })[0], /Development build/)
  assert.deepEqual(evaluateSourceNotice(clean, { requirePublished: true, publicStatus: 200 }), [])
  assert.match(evaluateSourceNotice(clean, { requirePublished: true, publicStatus: 404 })[0], /not reachable .*HTTP 404/)
  assert.match(evaluateSourceNotice(clean, { requirePublished: true, publicStatus: 0 })[0], /HTTP no response/)
})

test('packages kept out of the app come from build.files and the reviewed not-shipped list', async () => {
  const { packagesKeptOutOfPackage } = await import('../../scripts/lib/third-party-compliance.mjs')
  const names = packagesKeptOutOfPackage(
    { build: { files: ['dist', '!docs{,/**}', '!node_modules/onnxruntime-web{,/**}', '!node_modules/@scope/pkg/**', '!node_modules/pdfjs-dist/standard_fonts/{Liberation*,LICENSE_LIBERATION}'] } },
    { notShippedPackages: { elkjs: { absentSignature: 'org.eclipse.elk' } } },
  )
  // A file-level exclusion inside a package (PDF.js fonts) does not keep the whole package out.
  assert.deepEqual([...names].sort(), ['@scope/pkg', 'elkjs', 'onnxruntime-web'])
})

test('a kept-out package found in the package, or its code found in the bundle, is reported', async () => {
  const { findKeptOutPackageFiles, findSignaturesInBundle } = await import('../../scripts/lib/packaged-native-check.mjs')
  assert.deepEqual(findKeptOutPackageFiles([
    '\\node_modules\\onnxruntime-web\\dist\\ort.min.mjs',
    '/node_modules/protobufjs/index.js',
    '/dist/assets/elk-stub.js',
  ], ['onnxruntime-web', 'elkjs']), ['/node_modules/onnxruntime-web/dist/ort.min.mjs'])
  const reviewed = { elkjs: { absentSignature: 'org.eclipse.elk' } }
  assert.deepEqual(findSignaturesInBundle([{ file: '/dist/assets/elk-stub.js', text: 'export default class {}' }], reviewed), [])
  assert.deepEqual(findSignaturesInBundle([{ file: '/dist/assets/elk.js', text: 'x="org.eclipse.elk.algorithm"' }], reviewed),
    [{ name: 'elkjs', file: '/dist/assets/elk.js' }])
})
