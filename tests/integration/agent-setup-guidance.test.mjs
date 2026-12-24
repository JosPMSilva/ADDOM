import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import fs from 'node:fs'
import path from 'node:path'
import {ssrLoadRendererModule,closeViteSsrLoader} from '../helpers/vite-ssr-loader.mjs'
import {listRoleTemplates} from '../../src/main/moa/role-templates.mjs'
after(closeViteSsrLoader)

test('empty agent selection offers a neutral setup action',async()=>{
  const Menu=(await ssrLoadRendererModule('/components/chat/ComposerAgentQuickMenu.jsx')).default
  const html=renderToStaticMarkup(React.createElement(Menu,{open:true,roles:[]}))
  assert.match(html,/<button[^>]*data-ui="agent-setup-action"/)
  assert.match(html,/Set up roles/)
  // With no roles, the popover says helpers still work, and shows no route tabs to choose from.
  assert.match(html,/The assistant can still start helpers on its own/)
  assert.match(html,/class="flex shrink-0 items-center gap-1 px-1 hidden"/)
  assert.doesNotMatch(html,/agent-quick-menu-route-hint/)
  assert.doesNotMatch(html,/text-warning-soft/)
})
test('empty role settings expose existing starter templates and a neutral role total',async()=>{
  const Section=(await ssrLoadRendererModule('/components/settings/MoaAgentsSection.jsx')).default
  const html=renderToStaticMarkup(React.createElement(Section,{moaRoles:[],providers:[],roleTemplates:listRoleTemplates()}))
  // With no roles yet, Add role starts open on a blank role and the starters.
  assert.match(html,/aria-expanded="true"[^>]*data-ui="agent-add-role"/)
  // The button shows it is open with the shared Settings chevron; Skills has the same weight and an
  // icon.
  assert.match(html,/data-ui="agent-add-role">(?:(?!<\/button>)[^])*class="settings-chevron" data-dir="up"/)
  assert.match(html,/data-ui="agent-skill-catalog"><svg [^>]*data-icon="books"/)
  assert.match(html,/Start from a template/)
  assert.match(html,/>Blank role</)
  for(const role of ['Reviewer','Tester','Architect'])assert.match(html,new RegExp(`>${role}<`))
  // The empty list box already says there are none.
  assert.doesNotMatch(html,/Roles: 0/)
})
test('starter templates stay after the first role and drop only the ones already added',async()=>{
  const Section=(await ssrLoadRendererModule('/components/settings/MoaAgentsSection.jsx')).default
  const templates=listRoleTemplates()
  const reviewer=templates.find(row=>row.id==='correctness-reviewer')
  const one=[{id:'r1',name:'Reviewer',templateId:'correctness-reviewer',templateVersion:reviewer.version}]
  const html=renderToStaticMarkup(React.createElement(Section,{moaRoles:one,providers:[],roleTemplates:templates}))
  // With roles, Add role starts closed and the list leads.
  assert.match(html,/aria-expanded="false"[^>]*data-ui="agent-add-role"/)
  assert.match(html,/data-ui="agent-add-role">(?:(?!<\/button>)[^])*class="settings-chevron" data-dir="down"/)
  assert.doesNotMatch(html,/data-ui="agent-starter-roles"/)
  const {default:Starters}=await ssrLoadRendererModule('/components/settings/AgentStarterRoles.jsx')
  const {availableStarterRoles}=await ssrLoadRendererModule('/components/settings/agent-starter-roles.mjs')
  const panel=renderToStaticMarkup(React.createElement(Starters,{starters:availableStarterRoles(templates,one)}))
  assert.match(panel,/>Blank role</)
  // Two settings rows: a blank role, then the templates as a group named by their label.
  assert.match(panel,/data-ui="agent-starter-roles"/)
  assert.equal((panel.match(/data-ui="settings-row"/g)||[]).length,2)
  const labelId=panel.match(/role="group" aria-labelledby="([^"]+)"/)?.[1]
  assert.ok(labelId)
  assert.match(panel,new RegExp(`id="${labelId}"[^>]*>Start from a template<`))
  assert.match(panel,/>Tester</)
  assert.match(panel,/>Architect</)
  assert.doesNotMatch(panel,/>Reviewer</)
  const all=['correctness-reviewer','test-author','architecture-reviewer'].map((id,i)=>({id:`r${i}`,name:id,templateId:id,templateVersion:templates.find(row=>row.id===id).version}))
  assert.deepEqual(availableStarterRoles(templates,all),[])
  const onlyBlank=renderToStaticMarkup(React.createElement(Starters,{starters:[]}))
  assert.match(onlyBlank,/>Blank role</)
  assert.equal((onlyBlank.match(/data-ui="settings-row"/g)||[]).length,1)
  assert.doesNotMatch(onlyBlank,/Start from a template/)
})
test('role form controls have persistent visible labels and model groups',async()=>{
  const Form=(await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')).default
  const html=renderToStaticMarkup(React.createElement(Form,{form:{name:'',providerId:'openai',model:''},configuredProviders:[{id:'openai',name:'OpenAI',hasKey:true}],activeFormProvider:{id:'openai'},activeFormModels:[{id:'model',label:'Model',group:'Featured'}],setForm:()=>{}}))
  assert.match(html,/<label[^>]*for="agent-role-name"[^>]*>Role name/)
  // Provider, model and effort share the Model row; the provider list names itself.
  assert.match(html,/<label[^>]*for="agent-role-model"[^>]*>Model/)
  assert.match(html,/<select id="agent-role-provider" aria-label="Provider"/)
  assert.match(html,/<optgroup label="Featured"/)
})
test('editing a saved role shows no internal role ID, and the model label is capitalized like the provider label',async()=>{
  const Form=(await ssrLoadRendererModule('/components/settings/MoaRoleForm.jsx')).default
  const html=renderToStaticMarkup(React.createElement(Form,{form:{name:'Reviewer',providerId:'openai',model:''},editingId:'role_1790941289966_33f3cf5c',configuredProviders:[{id:'openai',name:'OpenAI',hasKey:true}],activeFormProvider:{id:'openai'},activeFormModels:[],setForm:()=>{}}))
  assert.doesNotMatch(html,/Role ID|role_1790941289966_33f3cf5c/)
  const dir=path.resolve('src/renderer/i18n/locales')
  for(const locale of fs.readdirSync(dir)){
    const labels=JSON.parse(fs.readFileSync(path.join(dir,locale,'core.json'),'utf8')).chat.roleConfirmation
    const first=(value)=>String(value||'').trim().charAt(0)
    const cased=(ch)=>ch.toLocaleUpperCase(locale)!==ch.toLocaleLowerCase(locale)
    if(!cased(first(labels.model))||!cased(first(labels.provider))) continue
    assert.equal(first(labels.model)===first(labels.model).toLocaleUpperCase(locale),first(labels.provider)===first(labels.provider).toLocaleUpperCase(locale),`${locale}: "${labels.provider}" / "${labels.model}"`)
  }
})
test('a role from a built-in template shows the catalog name, translated where the catalog is',async()=>{
  const {templateLabelFor}=await import('../../src/renderer/components/settings/moa-role-editor.mjs')
  const seen=[]
  const t=(key,{defaultValue})=>{seen.push(key);return key.endsWith('correctness-reviewer.label')?'Revisor de correção':defaultValue}
  assert.equal(templateLabelFor({templateId:'correctness-reviewer',templateLabel:'Correctness Reviewer'},t),'Revisor de correção')
  assert.deepEqual(seen,['settings:blocks.moaAgents.templateGallery.skills.correctness-reviewer.label'])
  assert.equal(templateLabelFor({templateLabel:'My template'},t),'My template')
})
test('with Agent delegation off the agent menu says agents will not start instead of offering roles',async()=>{
  const Menu=(await ssrLoadRendererModule('/components/chat/ComposerAgentQuickMenu.jsx')).default
  const store=(await ssrLoadRendererModule('/store/useSettingsStore.js')).default
  const roles=[{id:'r1',name:'Codebase Explorer',providerId:'ollama',model:'gemma4:26b'}]
  // Server rendering reads the store's initial state object, so the test sets the setting there and restores it.
  const initial=store.getInitialState()
  const saved=initial.coreSettings
  const withDelegation=(enabled)=>{initial.coreSettings={agentSettings:{enabled}}}
  try {
    withDelegation(false)
    const off=renderToStaticMarkup(React.createElement(Menu,{open:true,roles}))
    assert.match(off,/data-ui="agent-quick-menu-delegation-off"/)
    assert.match(off,/Agent delegation is off, so agents will not start\./)
    assert.match(off,/<button[^>]*data-ui="agent-quick-menu-open-settings"/)
    assert.doesNotMatch(off,/Codebase Explorer/)
    withDelegation(true)
    const on=renderToStaticMarkup(React.createElement(Menu,{open:true,roles}))
    assert.match(on,/Codebase Explorer/)
    assert.match(on,/data-ui="agent-quick-menu-route-hint"[^>]*>Pick a role to mention it in your message\.</)
    assert.doesNotMatch(on,/agent-quick-menu-delegation-off/)
  } finally {
    initial.coreSettings=saved
  }
})
