import fs from 'node:fs/promises'
import path from 'path'
import { resolveApplyPatchPreview } from '../tools/apply-patch-core.mjs'
import { previewArtifactRevisionApply } from '../tools/artifact-apply-tool.mjs'
import { describeBackgroundCommand } from '../tools/command-tools-background.mjs'
import { readPlanState } from './plan-runtime-state.mjs'
import { INSTRUCTION_TARGET_LABELS, previewInstructionUpdate } from '../tools/instruction-update-tool.mjs'

const MAX_PREVIEW_FILE_BYTES = 1_048_576

// The preview is shown before any access decision, so it may only read inside the project's real tree.
async function resolveContainedPreviewPath(projectFolder, absPath) {
  const [realRoot, realTarget] = await Promise.all([fs.realpath(projectFolder), fs.realpath(absPath)])
  const relative = path.relative(realRoot, realTarget)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null
  return realTarget
}

async function readFileIfSmall(absPath, projectFolder) {
  try {
    const containedPath = await resolveContainedPreviewPath(projectFolder, absPath)
    if (!containedPath) return null
    const stat = await fs.stat(containedPath)
    if (stat.isDirectory() || stat.size > MAX_PREVIEW_FILE_BYTES) return null
    return await fs.readFile(containedPath, 'utf8')
  } catch {
    return null
  }
}

export async function prepareToolApprovalInput({
  tc = {},
  toolInput = {},
  projectFolder = '',
  threadId = '',
  fileSystemHostFullAccess = false,
} = {}) {
  let previewPrevContent = null
  let approvalToolInput = toolInput
  let applyPreviewContent = ''
  let ownBackgroundJob = false

  const toolName = String(tc?.name || '')
  const previewPath = toolName === 'rename_file'
    ? String(toolInput?.old_path || '').trim()
    : String(toolInput?.path || '').trim()

  if (
    (toolName === 'write_file' || toolName === 'edit_file' || toolName === 'delete_file' || toolName === 'rename_file')
    && projectFolder
    && previewPath
  ) {
    try {
      const absPath = path.resolve(projectFolder, previewPath)
      previewPrevContent = await readFileIfSmall(absPath, projectFolder)
    } catch {
      // Non-fatal.
    }
  } else if (toolName === 'apply_artifact_revision' && projectFolder && toolInput?.revision_id) {
    try {
      const preview = await previewArtifactRevisionApply(projectFolder, toolInput)
      previewPrevContent = preview.prevContent
      applyPreviewContent = preview.content
      approvalToolInput = {
        revision_id: preview.revisionId,
        reason: String(toolInput.reason ?? '').trim(),
        path: preview.targetPath,
        ...(preview.operationType === 'move_file' ? { old_path: preview.sourcePath } : {}),
        operation_type: preview.operationType,
        content: applyPreviewContent,
      }
    } catch {
      // Non-fatal.
    }
  } else if (toolName === 'plan_drop' && projectFolder && toolInput?.delete_plan_id) {
    try {
      // The delete prompt names the plan from ADDOM's own record, never from the model's arguments.
      const plan = readPlanState(projectFolder, { threadId, planId: String(toolInput.delete_plan_id) }).plan
      if (plan?.planId) {
        approvalToolInput = {
          delete_plan_id: plan.planId,
          plan_title: String(plan.document?.title || '').slice(0, 200),
          path: String(plan.document?.projectCopyPath || ''),
        }
      }
    } catch {
      // Non-fatal: the prompt still shows the plan id.
    }
  } else if (toolName === 'update_instructions') {
    try {
      // The card's diff is built by ADDOM from the file as it is now, never from the model's arguments alone.
      const preview = await previewInstructionUpdate(projectFolder, toolInput)
      previewPrevContent = preview.current.text
      applyPreviewContent = preview.next
      approvalToolInput = { target: preview.key, target_label: INSTRUCTION_TARGET_LABELS[preview.key],
        path: preview.current.path, file_exists: preview.current.exists,
        reason: String(toolInput?.reason ?? '').trim().slice(0, 500), content: preview.next,
        ...(preview.current.git ? { git_state: preview.current.git.state } : {}) }
    } catch {
      // Non-fatal: the call itself reports what is wrong with its input.
    }
  } else if (toolName === 'stop_background_command' && projectFolder) {
    try {
      // The prompt names the job from ADDOM's own registry, never from the model's arguments.
      const job = await describeBackgroundCommand(toolInput?.job_id, { projectRoot: projectFolder })
      if (job) {
        ownBackgroundJob = !!threadId && job.threadId === threadId
        approvalToolInput = {
          job_id: job.id,
          cwd: job.cwd,
          job: {
            recovered: job.recovered,
            program: job.program,
            ports: job.ports,
            commandPreview: String(job.commandPreview || '').slice(0, 240),
          },
        }
      }
    } catch {
      // Non-fatal: the prompt still shows the job id.
    }
  } else if (
    toolName === 'apply_patch'
    && projectFolder
    && typeof toolInput?.patch === 'string'
    && toolInput.patch.trim()
  ) {
    try {
      const preview = resolveApplyPatchPreview({
        projectRoot: projectFolder,
        toolInput,
        fileSystemHostFullAccess,
      })
      previewPrevContent = preview.previousContent
      applyPreviewContent = preview.nextContent
      approvalToolInput = {
        path: preview.targetRelativePath || preview.relativePath,
        patch: toolInput.patch,
        content: preview.nextContent,
      }
    } catch {
      // Non-fatal.
    }
  }

  return {
    previewPrevContent,
    approvalToolInput,
    applyPreviewContent,
    ownBackgroundJob,
  }
}
