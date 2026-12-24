import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// The skill installer ADDOM seeds into its local skills home, from the bundled template.
const TEMPLATE_ROOT_PATH = fileURLToPath(new URL('./skill-installer-template/', import.meta.url))
const SKILL_INSTALLER_RELATIVE_PATH = path.join('skills', '.system', 'skill-installer')

function copyDirectoryRecursive(sourcePath = '', targetPath = '') {
  fs.mkdirSync(targetPath, { recursive: true })
  for (const entry of fs.readdirSync(sourcePath, { withFileTypes: true })) {
    const nextSourcePath = path.join(sourcePath, entry.name)
    const nextTargetPath = path.join(targetPath, entry.name)
    if (entry.isDirectory()) {
      copyDirectoryRecursive(nextSourcePath, nextTargetPath)
      continue
    }
    fs.mkdirSync(path.dirname(nextTargetPath), { recursive: true })
    fs.copyFileSync(nextSourcePath, nextTargetPath)
  }
}

export function ensureSkillInstallerAssets(skillsHomePath = '') {
  const safeHomePath = String(skillsHomePath || '').trim()
  if (!safeHomePath) throw new Error('The local skills home path is required.')
  const sourcePath = path.join(TEMPLATE_ROOT_PATH, SKILL_INSTALLER_RELATIVE_PATH)
  const targetPath = path.join(path.resolve(safeHomePath), SKILL_INSTALLER_RELATIVE_PATH)
  if (!fs.existsSync(sourcePath)) throw new Error(`The skill installer template is missing at ${sourcePath}.`)
  fs.rmSync(targetPath, { recursive: true, force: true })
  copyDirectoryRecursive(sourcePath, targetPath)
  return { sourcePath, targetPath }
}
