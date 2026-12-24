// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva

// Release gate for the MPL-2.0 source notice packaged as ADDOM-SOURCE.txt.
// - Always: the checkout is unmodified, so the notice names an exact commit instead of
//   the "Development build" text.
// - With --published (the last step before publishing installers): that commit is
//   reachable on the public source repository the notice points to.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSourceState, SOURCE_REPOSITORY } from './lib/project-legal.mjs'

/** Problems that keep the notice from naming published source, as plain sentences. */
export function evaluateSourceNotice(state, { requirePublished = false, publicStatus = 0 } = {}) {
  const problems = []
  if (state.dirty || !state.revision) {
    problems.push('The checkout has changes or no commit, so packaged builds carry the "Development build" source notice. Commit or discard every change first.')
    return problems
  }
  if (requirePublished && publicStatus !== 200) {
    problems.push(`Commit ${state.revision} is not reachable at ${SOURCE_REPOSITORY}/commit/${state.revision} `
      + `(HTTP ${publicStatus || 'no response'}). Publish the matching source before distributing installers.`)
  }
  return problems
}

async function publicCommitStatus(revision) {
  try {
    const response = await fetch(`${SOURCE_REPOSITORY}/commit/${revision}`, { method: 'HEAD', redirect: 'follow' })
    return response.status
  } catch {
    return 0
  }
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const requirePublished = process.argv.includes('--published')
  const state = readSourceState(root)
  const publicStatus = requirePublished && state.revision && !state.dirty ? await publicCommitStatus(state.revision) : 0
  const problems = evaluateSourceNotice(state, { requirePublished, publicStatus })
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exitCode = 1
    return
  }
  console.log(requirePublished
    ? `Source notice names ${state.revision}, published at ${SOURCE_REPOSITORY}.`
    : `Source notice names ${state.revision} (publication not checked; run with --published before publishing).`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
