// SPDX-License-Identifier: MPL-2.0
// Copyright (c) 2026 JosPMSilva
import { writeComplianceArtifacts } from './lib/third-party-compliance.mjs'
import { writeProjectLegalArtifacts } from './lib/project-legal.mjs'

const { shippedInventory, fullInventory } = writeComplianceArtifacts(process.cwd())
writeProjectLegalArtifacts(process.cwd())

console.log(`Generated compliance artifacts: ${fullInventory.length} full inventory item(s), ${shippedInventory.length} shipped item(s).`)
