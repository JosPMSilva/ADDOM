import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const textExtensions = new Set(['.mjs', '.js', '.jsx', '.cjs', '.ts', '.tsx', '.map', '.json', '.css', '.scss',
  '.html', '.svg', '.md', '.txt', '.yaml', '.yml', '.py', '.ps1', '.sh', '.xml', '.toml', '.proto', '.sql'])
const root = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('../src/', import.meta.url))
const decoder = new TextDecoder('utf-8', { fatal: true })
let checked = 0, invalid = 0
function visit(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) visit(file)
    else if (entry.isFile() && textExtensions.has(path.extname(entry.name).toLowerCase())) {
      checked++
      try { decoder.decode(fs.readFileSync(file)) }
      catch (error) {
        if (error.code !== 'ERR_ENCODING_INVALID_ENCODED_DATA') throw error
        invalid++
        console.error(`[invalid_utf8] ${path.relative(root, file).split(path.sep).join('/')}`)
      }
    }
  }
}
visit(root)
console.log(`Checked ${checked} source files; ${invalid} invalid UTF-8 file(s).`)
if (invalid) process.exitCode = 1
