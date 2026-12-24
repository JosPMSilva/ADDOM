import { getRoleTemplateInstallState } from './moa-role-editor.mjs'

// Starters stay after the first role; one goes once its template is added, as in the Skill catalog.
export function availableStarterRoles(templates=[],existingRoles=[]) {
  return STARTERS.map(([id,key,fallback])=>({template:templates.find(row=>row.id===id),key,fallback}))
    .filter(({template})=>template&&getRoleTemplateInstallState(template,existingRoles).state==='available')
}

const STARTERS=[['correctness-reviewer','reviewer','Reviewer'],['test-author','tester','Tester'],['architecture-reviewer','architect','Architect']]
