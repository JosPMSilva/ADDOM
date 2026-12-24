// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import { validateComplianceArtifacts } from './lib/third-party-compliance.mjs'
import { validateProjectLegalArtifacts } from './lib/project-legal.mjs'

const { failures, artifacts } = validateComplianceArtifacts(process.cwd())
failures.push(...validateProjectLegalArtifacts(process.cwd()))

if (failures.length > 0) {
  console.error('Third-party compliance check failed:')
  for (const failure of failures) {
    console.error(`- ${failure}`)
  }
  process.exit(1)
}

console.log(
  `Third-party compliance check passed for ${artifacts.fullInventory.length} full inventory item(s) and ${artifacts.shippedInventory.length} shipped item(s).`,
)
