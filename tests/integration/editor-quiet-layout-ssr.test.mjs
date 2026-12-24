import test, {before, after} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {ssrLoadRendererModule, closeViteSsrLoader} from '../helpers/vite-ssr-loader.mjs'
let View, Pane, store
before(async()=>{
  const [view,pane,editorStore]=await Promise.all([
    ssrLoadRendererModule('/components/editor/EditorPanelView.jsx'),
    ssrLoadRendererModule('/components/editor/EditorMonacoPane.jsx'),
    ssrLoadRendererModule('/store/useEditorStore.js'),
  ])
  View=view.default; Pane=pane.MonacoPane; store=editorStore.default
})
after(closeViteSsrLoader)
const tab={id:'quiet-editor',filePath:'notes.txt',content:'a note',language:'plaintext'}
const t=(_key,options)=>options?.defaultValue||_key
// One editor group showing the current tab; its problems come from problemsByTab.
function renderView(extra={}) {
  const current='currentTab' in extra ? extra.currentTab : tab
  const problems=extra.currentProblems||[]
  return renderToStaticMarkup(React.createElement(View,{
    t, projectFolder:'/fixture/project', currentTab:current,
    editorGroups:[{key:'main',tabs:current?[current]:[],activeTabId:current?.id??null,tab:current,focused:true}],
    problemsByTab:current?{[current.id]:problems}:{}, tree:[], currentSetupHints:[],
    currentOutline:{supported:false,available:false,items:[]}, ...extra,
  }))
}
function renderPane(scopes={},loading=false){
  const state={gitDiffByTab:{[tab.id]:scopes},gitDiffLoadingByTab:{[tab.id]:{unstaged:loading}},gitDiffScopeByTab:{}}
  Object.assign(store.getInitialState(),state); store.setState(state)
  return renderToStaticMarkup(React.createElement(Pane,{tab,initialValue:tab.content,projectFolder:'/fixture/project'}))
}
test('plain text does not reserve empty outline, problems or Git controls',()=>{
  const html=renderView()
  assert.doesNotMatch(html,/Symbols:|No symbols|No problems|Filter symbols/)
  assert.doesNotMatch(html,/aria-label="Git diff scope"|>Unstaged</)
  assert.doesNotMatch(html,/width:280px/)
})
test('real symbols and problems still render with their details',()=>{
  const html=renderView({
    currentOutline:{supported:true,available:true,items:[{id:'greet',name:'greet',kind:'function',startLine:1,endLine:3,children:[]}]},
    currentProblems:[{id:'problem-1',message:'Unexpected token',severity:8,startLineNumber:1,startColumn:1,endLineNumber:1,endColumn:2}],
  })
  assert.match(html,/greet/)
  assert.match(html,/Unexpected token/)
  assert.match(html,/Filter symbols/)
})
test('each outline row shows an icon for its kind, with a neutral one for the rest',()=>{
  const row=(id,kind)=>({id,name:id,kind,startLine:1,endLine:1,children:[]})
  const html=renderView({currentOutline:{supported:true,available:true,items:[row('greet','function'),row('Item','type'),row('size','getter'),row('lib','alias'),row('odd','label')]}})
  for(const icon of ['function','text-t','tag','arrow-square-in','dot-outline']) assert.match(html,new RegExp(`data-icon="${icon}"`))
})
test('setup guidance stays reachable even before there are symbols',()=>{
  assert.match(renderView({currentSetupHints:[{id:'format',capabilityKey:'format',message:'Install the formatter',reason:'missing_tool'}]}),/Install the formatter/)
})
test('empty, loading and dirty-blocked Git responses do not create a scope chip',()=>{
  for(const scopes of [{},{unstaged:{status:'no_diff',hasDiff:false,hunks:[]}},{unstaged:{dirtyBufferBlocked:true,status:'blocked_dirty',hunks:[]}}]){
    assert.doesNotMatch(renderPane(scopes,true),/>Unstaged</)
  }
})
test('both staged and unstaged changes keep the Git scope control',()=>{
  for(const scopes of [
    {unstaged:{status:'ok',hasDiff:true,hunks:[{id:'h1'}]}},
    {staged:{status:'ok',fileStatus:{hasStagedChanges:true}}},
    {unstaged:{status:'unsupported',fileStatus:{hasUnstagedChanges:true}}},
  ]) assert.match(renderPane(scopes),/>Unstaged</)
})
test('the folder path sits in the status bar, so the code starts right under the tabs',()=>{
  const nested={...tab,filePath:'src/lib/notes.txt'}
  const html=renderView({currentTab:nested,tabs:[nested],tabSnapshots:[nested]})
  const bar=html.indexOf('data-ui="editor-status-bar"')
  assert.ok(bar>=0)
  assert.ok(html.indexOf('data-ui="editor-breadcrumb"')>bar)
})
test('tabs without code hide the tool rail, even when only the reason is set',()=>{
  assert.match(renderView(),/aria-label="Format"/)
  for(const failed of [{errorReason:'file_not_text'},{error:'File is binary.',errorReason:'file_not_text'},{error:'Read failed.'}]){
    const noCode={...tab,filePath:'data.bin',...failed}
    assert.doesNotMatch(renderView({currentTab:noCode,tabs:[noCode],tabSnapshots:[noCode]}),/aria-label="Format"/)
  }
})
test('the breadcrumb shows only the folders, since the tab already names the file',()=>{
  assert.doesNotMatch(renderView(),/data-ui="editor-breadcrumb"/)
  const nested={...tab,filePath:'src/lib/notes.txt'}
  const html=renderView({currentTab:nested,tabs:[nested],tabSnapshots:[nested]})
  const crumb=html.match(/<nav[^>]*data-ui="editor-breadcrumb"[\s\S]*?<\/nav>/)?.[0]||''
  assert.match(crumb,/>src</)
  assert.match(crumb,/>lib</)
  assert.doesNotMatch(crumb,/notes\.txt/)
})
