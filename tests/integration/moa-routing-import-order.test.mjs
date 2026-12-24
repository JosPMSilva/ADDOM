import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

for (const entrypoint of ['moa-policy.mjs', 'pipeline-executor.mjs', 'delegation-request-resolver.mjs']) {
  test(`MoA policy initializes when ${entrypoint} is imported before settings`, () => {
    const first = new URL(`../../src/main/moa/${entrypoint}`, import.meta.url).href
    const policy = new URL('../../src/main/moa/moa-policy.mjs', import.meta.url).href
    const settings = new URL('../../src/main/settings.mjs', import.meta.url).href
    const script = `
      import assert from 'node:assert/strict';
      await import(${JSON.stringify(first)});
      const { DEFAULT_MOA_POLICY, normalizeMoaPolicy } = await import(${JSON.stringify(policy)});
      await import(${JSON.stringify(settings)});
      assert.equal(normalizeMoaPolicy().maxTasksPerDelegation, DEFAULT_MOA_POLICY.maxTasksPerDelegation);
    `
    // A fresh module graph is essential: previously imported settings masks this cycle.
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8', timeout: 10_000, windowsHide: true,
    })
    assert.equal(result.status, 0, result.stderr || result.error?.message)
  })
}
