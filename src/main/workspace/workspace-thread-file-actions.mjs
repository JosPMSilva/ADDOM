import fs from 'node:fs/promises'

export async function saveThreadExportFile(payload, { showSaveDialog, title = '' } = {}) {
  const result = await showSaveDialog({
    ...(title ? { title } : {}),
    defaultPath: `addom-thread-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { ok: false, cancelled: true }
  await fs.writeFile(result.filePath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 })
  return { ok: true }
}

export async function readThreadImportFile({ showOpenDialog, title = '' } = {}) {
  const result = await showOpenDialog({
    ...(title ? { title } : {}),
    properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePaths?.[0]) return { ok: false, cancelled: true }
  const filePath = result.filePaths[0]
  const stat = await fs.stat(filePath)
  if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw new Error('Invalid thread export file size.')
  const content = await fs.readFile(filePath, 'utf8')
  JSON.parse(content)
  return { ok: true, content }
}
