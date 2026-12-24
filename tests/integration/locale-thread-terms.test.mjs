import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

function flatten(data, prefix='') { return Object.entries(data).flatMap(([key,value])=>typeof value==='string'?[[prefix+key,value]]:flatten(value,prefix+key+'.')) }
test('localized conversation copy has no leftover English thread noun outside code and canonical names', () => {
  const failures=[]
  for(const locale of fs.readdirSync('src/renderer/i18n/locales').filter(value=>!['en','en-XA'].includes(value))) {
    for(const namespace of ['core','settings']) {
      const data=JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/${namespace}.json`,'utf8'))
      for(const [key,value] of flatten(data)) {
        if(key==='blocks.dataReset.importThread.placeholder') continue // The JSON format's field name is a contract.
        const prose=value.replace(/\{\{[^}]*\}\}|\{[\w]+\}|\[\[canon:[^\]]+\]\]|`[^`]*`/g,'')
        if(/\bthreads?\b/i.test(prose))failures.push(`${locale}:${namespace}:${key}`)
      }
    }
  }
  assert.deepEqual(failures,[],failures.slice(0,15).join('\n'))
})

test('new-conversation labels agree with their locale noun', () => {
  const expected={de:'Neues Gespräch',es:'Nueva conversación',fr:'Nouvelle conversation',it:'Nuova conversazione',nl:'Nieuw gesprek',pl:'Nowa rozmowa','zh-CN':'新对话'}
  for(const [locale,title]of Object.entries(expected)) {
    const data=JSON.parse(fs.readFileSync(`src/renderer/i18n/locales/${locale}/core.json`,'utf8'))
    assert.equal(data.threadDrawer.newThreadTitle,title,locale)
  }
})

test('Spanish conversation labels use feminine agreement', () => {
  const data=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/es/core.json','utf8'))
  for(const [key,value] of flatten(data)) {
    assert.doesNotMatch(value, /(?:otros|los|todos los) conversaciones|ningún otra conversación|conversación (?:propietario|registrado|oculto)|conversaciones ocultos|conversación activa seleccionado|proyectos e conversaciones/i, key)
  }
})
