import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  discoverSkills,
  formatSkillListingLines,
  parseSkillFrontmatter,
  skillListingBudgetChars,
} from '../../src/main/tools/discovered-skills.mjs'
import { buildExecutionBriefPrompt } from '../../src/main/chat/execution-brief-prompt.mjs'
import { buildApprovalPolicyForTool } from '../../src/main/chat/run-command-approval-policy.mjs'
import { resolveToolApprovalPromptDecision } from '../../src/main/chat/tool-approval-rules.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'addom-discovered-skills-'))
const repo = path.join(root, 'repo')
const projectFolder = path.join(repo, 'packages', 'app')
const homeDir = path.join(root, 'home')
const profile = path.join(root, 'profile')
const installedSkillsDir = path.join(profile, 'openai-local', 'codex-home', 'skills')
process.env.ADDOM_USER_DATA_PATH = profile
after(() => fs.rmSync(root, { recursive: true, force: true }))

function writeSkill(dir, frontmatter, body = '# Steps\n') {
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), frontmatter === null ? body : `---\n${frontmatter}\n---\n${body}`)
  return path.join(dir, 'SKILL.md')
}

fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
fs.mkdirSync(projectFolder, { recursive: true })
writeSkill(path.join(projectFolder, '.agents', 'skills', 'release'), 'name: release\ndescription: Cut a release from the project folder.')
writeSkill(path.join(projectFolder, '.claude', 'skills', 'review'), 'name: review\ndescription: "Review a change: correctness first."')
writeSkill(path.join(repo, '.claude', 'skills', 'release'), 'name: release\ndescription: The repository root copy, shadowed.')
writeSkill(path.join(repo, '.agents', 'skills', 'folded'), 'description: >\n  Folded text\n  on two lines.')
writeSkill(path.join(repo, '.agents', 'skills', 'manual-only'), 'name: manual-only\ndescription: Manual.\ndisable-model-invocation: true')
writeSkill(path.join(repo, '.agents', 'skills', 'no-description'), 'name: no-description')
writeSkill(path.join(repo, '.agents', 'skills', 'no-frontmatter'), null)
writeSkill(path.join(repo, '.agents', 'skills', 'browser'), 'name: browser\ndescription: Would hide the ADDOM browser skill.')
writeSkill(path.join(root, '.claude', 'skills', 'above-repo'), 'name: above-repo\ndescription: Outside the repository.')
writeSkill(path.join(homeDir, '.agents', 'skills', 'notes'), 'name: notes\ndescription: Personal notes skill.')
writeSkill(path.join(installedSkillsDir, 'frontend-skill'), 'name: frontend-skill\ndescription: Installed curated skill.')
writeSkill(path.join(installedSkillsDir, '.system', 'skill-installer'), 'name: skill-installer\ndescription: Runtime system skill.')

const discover = (options = {}) => discoverSkills({ projectFolder, homeDir, installedSkillsDir, ...options })

test('skills are found from the project up to the repository root, then the user and installed folders', () => {
  const skills = discover()
  assert.deepEqual(skills.map(skill => `${skill.name}:${skill.source}`), [
    'release:project', 'review:project', 'folded:project', 'notes:user', 'frontend-skill:installed',
  ])
  const release = skills.find(skill => skill.name === 'release')
  assert.equal(release.path, path.join(projectFolder, '.agents', 'skills', 'release', 'SKILL.md'))
  assert.equal(release.dir, path.dirname(release.path))
  assert.equal(skills.find(skill => skill.name === 'review').description, 'Review a change: correctness first.')
  assert.equal(skills.find(skill => skill.name === 'folded').description, 'Folded text on two lines.')
})

test('a skill kept for the user is listed only once a message names it', () => {
  const names = (options) => discover(options).map(skill => skill.name)
  assert.ok(!names().includes('manual-only'))
  assert.ok(names({ includeUserOnly: true }).includes('manual-only'))
  for (const text of ['/manual-only', 'First\n/Manual-Only, then stop', 'Please run /manual-only']) assert.ok(names({ readUserText: () => text }).includes('manual-only'), text)
  for (const text of ['manual-only', 'see docs/manual-only', '/manual-only-extra', '/manual-only/SKILL.md']) assert.ok(!names({ readUserText: () => text }).includes('manual-only'), text)
})

test('a folder outside any repository searches only itself', () => {
  const loose = path.join(root, 'loose')
  writeSkill(path.join(loose, '.claude', 'skills', 'loose'), 'name: loose\ndescription: Loose folder skill.')
  assert.deepEqual(discoverSkills({ projectFolder: loose, homeDir: '', installedSkillsDir: '' }).map(skill => skill.name), ['loose'])
})

test('a changed SKILL.md is read again', () => {
  const file = path.join(installedSkillsDir, 'frontend-skill', 'SKILL.md')
  fs.writeFileSync(file, '---\nname: frontend-skill\ndescription: Updated description, longer than before.\n---\n')
  assert.equal(discover().find(skill => skill.name === 'frontend-skill').description, 'Updated description, longer than before.')
})

test('frontmatter parsing handles quotes, blocks and a byte order mark', () => {
  assert.deepEqual(parseSkillFrontmatter('\uFEFF---\nname: \'x\'\ndescription: |\n  one\n  two\n---\nbody'), { name: 'x', description: 'one\ntwo' })
  assert.equal(parseSkillFrontmatter('no frontmatter'), null)
  assert.equal(parseSkillFrontmatter('---\nname: x\n'), null)
})

test('the listing keeps every name and path within 1% of the window', () => {
  assert.equal(skillListingBudgetChars(200_000), 8_000)
  assert.equal(skillListingBudgetChars(0), skillListingBudgetChars(128_000))
  const builtinSkills = [{ name: 'browser', path: 'addom://skills/browser/SKILL.md', description: 'Built-in.' }]
  const discoveredSkills = Array.from({ length: 6 }, (_, index) => ({
    name: `skill-${index}`, source: 'project', path: `/p/skill-${index}/SKILL.md`, description: 'd'.repeat(400),
  }))
  assert.equal(formatSkillListingLines({ builtinSkills, discoveredSkills }).join('\n').length > 2_400, true)
  const shortened = formatSkillListingLines({ builtinSkills, discoveredSkills, budgetChars: 2_000 })
  assert.ok(shortened.every(line => line.length < 320), 'descriptions are cut before any is dropped')
  assert.ok(shortened.slice(1).every(line => line.endsWith('…')))
  const tight = formatSkillListingLines({ builtinSkills, discoveredSkills, budgetChars: 900 })
  assert.equal(tight[0], '- browser (addom://skills/browser/SKILL.md): Built-in.')
  assert.equal(tight.at(-1), '- skill-5 [project] (/p/skill-5/SKILL.md)')
  assert.match(tight[1], /^- skill-0 \[project\] \(\/p\/skill-0\/SKILL\.md\): d+…$/)
  assert.equal(tight.length, 7)
  const none = formatSkillListingLines({ builtinSkills, discoveredSkills, budgetChars: 0 })
  assert.equal(none[0], tight[0])
  assert.ok(none.slice(1).every(line => !line.includes(':')))
})

test('the brief lists discovered skills after the ADDOM skills, only with read_file', () => {
  const discoveredSkills = discover()
  const prompt = buildExecutionBriefPrompt({ activeTools: { read_file: {}, browser_action: {}, run_command: {} }, discoveredSkills })
  const lines = prompt.split('\n')
  const review = lines.findIndex(line => line.startsWith('- review [project] ('))
  const builtin = lines.findIndex(line => line.includes('addom://skills/'))
  assert.ok(builtin > 0 && review > builtin)
  assert.ok(lines.includes(`- frontend-skill [installed] (${path.join(installedSkillsDir, 'frontend-skill', 'SKILL.md')}): Updated description, longer than before.`))
  const parts = buildExecutionBriefPrompt({ activeTools: { read_file: {} }, discoveredSkills, asParts: true })
  assert.ok(parts.stable.includes('- review [project] ('), 'the listing sits in the cached part of the brief')
  assert.doesNotMatch(buildExecutionBriefPrompt({ activeTools: { run_command: {} }, discoveredSkills }), /review \[project\]/)
})

test('reads inside listed skill folders run without a prompt; the rest of the installed home stays refused', async () => {
  const roots = discover().map(skill => skill.dir)
  const decide = async (toolName, filePath, trustedSkillReadRoots = roots) => {
    const approvalPolicy = await buildApprovalPolicyForTool({ toolName, toolInput: { path: filePath }, projectFolder: path.join(root, 'elsewhere'), permissionMode: 'ask', trustedSkillReadRoots })
    return resolveToolApprovalPromptDecision({ toolName, approvalPolicy, permissionMode: 'ask' }).action
  }
  const installed = path.join(installedSkillsDir, 'frontend-skill', 'SKILL.md')
  const repoSkill = path.join(repo, '.agents', 'skills', 'folded', 'SKILL.md')
  assert.equal(await decide('read_file', installed), 'approve')
  assert.equal(await decide('read_file', repoSkill), 'approve')
  assert.equal(await decide('read_file', installed, []), 'prompt')
  assert.equal(await decide('read_file', path.join(repo, '.agents', 'skills', 'manual-only', 'SKILL.md')), 'prompt')
  assert.equal(await decide('write_file', repoSkill), 'prompt')
  assert.equal(await decide('read_file', path.join(profile, 'openai-local', 'codex-home', 'auth.json')), 'deny')
  assert.equal(await decide('write_file', installed), 'deny')
  // A skill placed in the wrong folder does not exist: the read fails and names the right path, so nothing is asked.
  const misplaced = path.join(repo, '.agents', 'skills', 'web-research', 'SKILL.md')
  assert.equal(await decide('read_file', misplaced), 'approve')
  assert.equal(await decide('write_file', misplaced), 'prompt')
  assert.equal(await decide('read_file', path.join(repo, '.agents', 'skills', 'web-research', 'notes.md')), 'prompt')
  assert.equal(await decide('read_file', path.join(root, 'other', 'web-research', 'SKILL.md')), 'prompt')
})
