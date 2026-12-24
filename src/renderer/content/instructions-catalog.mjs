// The English text comes through the i18n index, the one module that takes locale edits in place.
import { EN_RENDERER_I18N_RESOURCES } from '../i18n/index.mjs'

const settingsEn = EN_RENDERER_I18N_RESOURCES.settings

const sectionIds = [
  'workspace-basics', 'chat-composer', 'plans-and-tasks', 'execution-and-terminal', 'editor-and-reviews',
  'memory-and-continuity', 'providers-and-agents', 'settings-and-data',
]

export const INSTRUCTIONS_CATALOG = {
  version: '2026.12.15.1',
  lastUpdated: '2026-12-15',
  title: settingsEn.usageGuide.title,
  description: settingsEn.usageGuide.description,
  sections: sectionIds.map((id) => ({ id, ...settingsEn.usageGuide.sections[id] })),
}
