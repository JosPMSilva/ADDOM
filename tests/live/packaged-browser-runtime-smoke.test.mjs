import test from 'node:test'
import assert from 'node:assert/strict'

import {
  cleanupPackagedBrowserSmokeRun,
  isPackagedBrowserSmokeEnabled,
  runPackagedBrowserRuntimeSmoke,
} from './packaged-browser-runtime-smoke-helpers.mjs'

test('opt-in packaged browser runtime smoke suite', async (t) => {
  if (!isPackagedBrowserSmokeEnabled(process.env)) {
    await t.test('packaged browser runtime smoke disabled', { skip: true }, () => {})
    return
  }

  let run = null
  try {
    run = await runPackagedBrowserRuntimeSmoke({ env: process.env })
    t.diagnostic(`packaged_browser_smoke_executable: ${run.executablePath}`)
    if (run.stdout) t.diagnostic(`packaged_browser_smoke_stdout:\n${run.stdout}`)
    if (run.stderr) t.diagnostic(`packaged_browser_smoke_stderr:\n${run.stderr}`)

    // The smoke writes its own error into the result, which says more than the process output.
    assert.equal(run.exitCode, 0, JSON.stringify(run.result, null, 2) || run.stderr || run.stdout)
    assert.equal(run.result?.ok, true, JSON.stringify(run.result, null, 2))
    assert.equal(run.result?.preload?.hasAddom, true)
    assert.equal(run.result?.preload?.hasLocalData, true)
    assert.match(String(run.result?.renderer?.locationHref || ''), /^addom-app:\/\/renderer\//)
    assert.equal(
      Array.isArray(run.result?.renderer?.stylesheets)
      && run.result.renderer.stylesheets.some((entry) => Number(entry?.cssRuleCount || 0) > 0),
      true,
      JSON.stringify(run.result, null, 2),
    )
    assert.deepEqual(run.result?.chromiumFoldersAfter, run.result?.chromiumFoldersBefore, JSON.stringify(run.result, null, 2))
    assert.equal(run.result?.recording?.bytes > 0, true, JSON.stringify(run.result, null, 2))
    assert.equal(run.result?.ffmpegFolders?.length > 0, true, JSON.stringify(run.result, null, 2))
  } finally {
    await cleanupPackagedBrowserSmokeRun(run)
  }
})
