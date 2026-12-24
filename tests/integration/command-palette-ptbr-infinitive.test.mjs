import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const ptBR = JSON.parse(fs.readFileSync(path.resolve('src/renderer/i18n/locales/pt-BR/core.json'), 'utf8'))

function titles(node, out = []) {
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'title' && typeof value === 'string') out.push(value)
      else titles(value, out)
    }
  }
  return out
}

test('pt-BR command palette titles use the infinitive like the rest of the list', () => {
  const list = titles(ptBR.commandPalette)
  assert.ok(list.length > 20)
  // Imperative forms ("Vá para", "Abra", "Injete") read inconsistently next to "Abrir", "Ir para", "Injetar".
  assert.deepEqual(list.filter((title) => /^(Vá|Abra|Injete|Mostre|Feche|Crie)\b/u.test(title)), [])
})
