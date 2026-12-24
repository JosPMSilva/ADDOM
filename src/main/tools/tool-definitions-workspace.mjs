import { MAX_RECOMMENDATION_RATIONALE_LENGTH } from '../chat/plan-authoring-profiles.mjs'
import { MAX_NOTE_CHARS, MAX_NOTES, MAX_TASK_CHARS, MAX_TASKS } from '../chat/task-list-state.mjs'
import { READ_SOURCE_TOOL, READ_TOOL_RESULT_TOOL, SEARCH_CONVERSATION_TOOL } from './tool-definitions-recall.mjs'
import { GIT_TOOLS } from './tool-definitions-git.mjs'

export const WORKSPACE_TOOLS = [
{
    name: 'read_file',
    description: 'Read text or a PDF whole, by range, symbol or anchor_line. For large files use file_outline or ranges. For images (PNG, JPEG, WebP, GIF), use path only. Send null for unused fields; if several are set, start_line/end_line wins, then symbol.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          minLength: 1,
          description: 'Project-relative file path.',
        },
        start_line: {
          type: 'integer',
          description: '1-indexed start line.',
          minimum: 1,
        },
        end_line: {
          type: 'integer',
          description: '1-indexed end line (max start_line+500).',
          minimum: 1,
        },
        symbol: {
          type: 'string',
          description: 'Symbol name or Markdown heading.',
        },
        anchor_line: {
          type: 'integer',
          description: '1-indexed line to read its enclosing block.',
          minimum: 1,
        },
        start_column: {
          type: 'integer',
          description: '1-indexed column for long lines.',
          minimum: 1,
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'file_outline',
    description: 'List symbols (functions, classes, types, headings) and line ranges without reading the full file.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          minLength: 1,
          description: 'Project-relative file path.',
        },
        exported_only: {
          type: 'boolean',
          description: 'Exported symbols only.',
          default: false,
        },
        symbol: {
          type: 'string',
          description: 'Name filter.',
        },
      },
      required: ['path'],
    },
  },
  READ_TOOL_RESULT_TOOL,
  READ_SOURCE_TOOL,
  SEARCH_CONVERSATION_TOOL,
  {
    name: 'write_file',
    description: 'Create a file or replace its complete contents. For a targeted change, prefer edit_file. Existing files require a full read_file of the current revision in this thread; your own successful writes keep it current.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root.',
        },
        content: {
          type: 'string',
          description: 'The complete new file content.',
        },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'save_attachment',
    description: 'Copy a thread attachment into the project only when the user wants it there; inspect one at its listed path. Save generated images with this, never from provider folders. Existing files need overwrite=true.',
    parameters: {
      type: 'object',
      properties: {
        attachment_id: { type: 'string', minLength: 1, description: 'Attachment ID or unique file name from this thread.' },
        overwrite: { type: 'boolean', description: 'Replace an existing file; default false.' },
        path: { type: 'string', minLength: 1, description: 'Project destination with the original extension.' },
      },
      required: ['attachment_id', 'path'],
    },
  },
  {
    name: 'list_directory',
    description: 'List files and subdirectories with optional depth and pagination. Respects common ignores and project .gitignore rules when possible. Use this to explore the project structure.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Directory path relative to the project root. Defaults to the root "." if omitted.',
          default: '.',
        },
        depth: {
          type: 'integer',
          description: 'Traversal depth starting at 1 (default: 1). Higher values include nested entries.',
          minimum: 1,
          maximum: 6,
          default: 1,
        },
        offset: {
          type: 'integer',
          description: 'Pagination offset for entries (default: 0). Use the continuation hint from prior output.',
          minimum: 0,
          default: 0,
        },
        limit: {
          type: 'integer',
          description: 'Maximum entries to return (default: 200, max: 500).',
          minimum: 1,
          maximum: 500,
          default: 200,
        },
      },
      required: [],
    },
  },
  {
    name: 'search_code',
    description: 'Search contents across files. Supports output_mode, context_lines (0-15) and glob. Use grep_file for one file and find_files for names.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Case-insensitive JS regex source (or literal with literal=true); no /.../ delimiters.',
        },
        literal: {
          type: 'boolean',
          description: 'Match query as literal text.',
          default: false,
        },
        path: {
          type: 'string',
          description: 'Subdirectory to search (default ".").',
          default: '.',
        },
        file_extensions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional extension filter, e.g. [".js",".ts"].',
        },
        glob: {
          type: 'string',
          description: 'Optional path/name glob, e.g. "*.ts".',
        },
        output_mode: {
          type: 'string',
          enum: ['content', 'files_with_matches', 'count'],
          description: '"content" (default), "files_with_matches", or "count".',
          default: 'content',
        },
        context_lines: {
          type: 'integer',
          description: 'Context lines around matches (0-15).',
          minimum: 0,
          maximum: 15,
          default: 0,
        },
        offset: {
          type: 'integer',
          description: 'Pagination offset (default 0).',
          minimum: 0,
          default: 0,
        },
        limit: {
          type: 'integer',
          description: 'Max matches (default 50, max 200).',
          minimum: 1,
          maximum: 200,
          default: 50,
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'edit_file',
    description: 'Replace one unique exact old_text match with new_text; empty new_text deletes it. Preserve indentation and omit displayed line-number prefixes. Read the current revision with read_file in this thread; your own successful edits keep it current.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root.',
        },
        old_text: {
          type: 'string',
          description: 'The exact existing text to find and replace. Must match the file content exactly. Include enough surrounding lines to ensure a unique match.',
        },
        new_text: {
          type: 'string',
          description: 'The replacement text to substitute in place of old_text.',
        },
      },
      required: ['path', 'old_text', 'new_text'],
    },
  },
  {
    name: 'apply_patch',
    description: 'Apply one or more add/update/move/delete blocks in one call (prefer over repeated edit_file calls for multi-hunk or multi-file edits). Use ADDOM patch syntax, not a unified diff. Example:\n*** Begin Patch\n*** Update File: src/a.js\n@@\n-old\n+new\n*** End Patch\nPrefix unchanged context lines with a space, removed lines with -, added lines with +. Read each existing source/destination with read_file in this thread; your own successful writes keep them current.',
    parameters: {
      type: 'object',
      properties: {
        patch: {
          type: 'string',
          description: 'Canonical patch text using ADDOM patch grammar. Supports add, update, move, and delete blocks inside one "*** Begin Patch" ... "*** End Patch" payload.',
        },
      },
      required: ['patch'],
      additionalProperties: false,
    },
  },
  {
    name: 'delete_file',
    description: 'Delete an existing file in the project folder.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'rename_file',
    description: 'Rename or move a file within the project folder.',
    parameters: {
      type: 'object',
      properties: {
        old_path: {
          type: 'string',
          description: 'Current file path relative to the project root.',
        },
        new_path: {
          type: 'string',
          description: 'Destination file path relative to the project root.',
        },
      },
      required: ['old_path', 'new_path'],
    },
  },
  {
    name: 'create_directory',
    description: 'Create a directory (and any necessary parent directories) inside the project folder. Succeeds silently if the directory already exists.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Directory path relative to the project root, e.g. "src/components/auth".',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'grep_file',
    description: 'Search a single file for a pattern with optional context lines.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          minLength: 1,
          description: 'Project-relative file path.',
        },
        pattern: {
          type: 'string',
          description: 'Case-insensitive JS regex source (or literal with literal=true); no /.../ delimiters.',
        },
        literal: {
          type: 'boolean',
          description: 'Match pattern as literal text.',
          default: false,
        },
        context_lines: {
          type: 'integer',
          description: 'Context lines above/below matches (0-15).',
          minimum: 0,
          maximum: 15,
          default: 0,
        },
      },
      required: ['path', 'pattern'],
    },
  },
  {
    name: 'rollback_file',
    description: 'List or restore artifact revisions for a file. Call without revision_id to inspect available revisions, or pass revision_id to restore that version.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root.',
        },
        revision_id: {
          type: 'string',
          description: 'Optional. The specific artifact revision ID to rollback to. If omitted, returns the list of available revisions for the file.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'find_files',
    description: 'Find files matching a glob pattern or name fragment. Use this to discover files when you do not know the exact path. Respects .gitignore and common ignores.',
    parameters: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description: 'Glob pattern or filename fragment to match, e.g. "*.test.js", "auth", "**/*.py".',
        },
        path: {
          type: 'string',
          description: 'Subdirectory to search within. Defaults to the project root.',
          default: '.',
        },
        type: {
          type: 'string',
          description: 'Filter by entry type: "file", "directory", or "any" (default: "file").',
          enum: ['file', 'directory', 'any'],
          default: 'file',
        },
        limit: {
          type: 'integer',
          description: 'Maximum results to return (default: 50, max: 200).',
          minimum: 1,
          maximum: 200,
          default: 50,
        },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'task_list_write',
    description: 'Your task list and notes for this thread, shown to you in Turn State on every request and never compacted. '
      + 'Use it for work of three or more steps, and always for the steps of an approved plan, however few. Otherwise, for one task, send tasks as null and keep progress in one note. '
      + 'Update statuses as steps finish; call it only when a task or a note changes. '
      + 'All tasks completed finishes the list; an empty list clears it; notes outlive both, and task changes never touch them. For an approved plan, write the list from the plan\'s implementation steps when you start, then update statuses with step_statuses (1-based step numbers) without retyping step wording, or send tasks to revise the list. Send tasks or step_statuses, never both: pass null for the one you do not use. '
      + `Max ${MAX_TASKS} tasks of ${MAX_TASK_CHARS} chars, ${MAX_NOTES} notes of ${MAX_NOTE_CHARS}.`,
    parameters: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: 'The whole list; it replaces the previous one. null (or left out) keeps the list, to change only notes or use step_statuses. Never with step_statuses: send null for that one.',
          items: {
            type: 'object',
            properties: {
              content: { type: 'string', description: 'The step, in a few words.' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
            required: ['content', 'status'],
          },
        },
        step_statuses: {
          type: 'array',
          description: 'Update statuses of the current list\'s steps by 1-based step number without retyping step text (e.g. [{"step":1,"status":"completed"},{"step":2,"status":"in_progress"}]). Never with tasks: when you send tasks, send null here.',
          items: {
            type: 'object',
            properties: {
              step: { type: 'integer', minimum: 1, description: '1-based step number in the current task list.' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            },
            required: ['step', 'status'],
          },
        },
        add_notes: { type: 'array', items: { type: 'string' }, description: 'Notes to add; existing notes stay as they are, and a note you already have is not added twice. null when you add none. '
          + 'One note per separate fact you will need later: a decision, constraint, source or checked value; progress goes in the task list, or in one current-state note when there is no list. '
          + 'When finishing a milestone or replacing tasks on multi-turn work, save durable layout, interfaces, and verified commands in notes so they survive compaction. '
          + 'A note that records a value quotes the sentence that states it and names its source, e.g. API port: 8443 ("The server listens on 8443.", docs/setup.md). '
          + 'Prefer path:line over quoting code.' },
        remove_notes: { type: 'array', items: { type: 'string' }, description: 'Notes to remove, each by its exact text as Turn State shows it; others stay. null when you remove none. '
          + 'To update a note (progress, a corrected value), remove the old text and add the new one in the same call, so the old claim never stays beside it. '
          + `${MAX_NOTES} notes is a budget, not a log: remove what no longer holds, or merge notes by removing them and adding one. An unknown text refuses the whole call.` },
      },
    },
  },
  {
    name: 'plan_read',
    description: 'Read the managed plan state and current Markdown document of this thread (lifecycle, revision, direction, content). Not in Execute, where the task list is in Turn State.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'plan_document_write',
    description: 'Write the active ADDOM-managed Markdown plan: content for a new plan, edits to change one. Never retype a plan to change part of it. Cannot write to the project worktree.',
    parameters: {
      type: 'object',
      properties: {
        content: {
          type: 'string',
          description: 'Complete Markdown plan, including its implementation steps.',
        },
        edits: {
          type: 'array',
          description: 'Exact replacements; all apply or none.',
          items: {
            type: 'object',
            properties: {
              old_text: { type: 'string', description: 'Exact current text that matches once.' },
              new_text: { type: 'string', description: 'Replacement; empty removes it.' },
            },
            required: ['old_text', 'new_text'],
          },
        },
        expected_revision: {
          type: 'integer',
          description: 'Current plan revision returned by plan_read.',
          minimum: 0,
        },
      },
      required: ['expected_revision'],
    },
  },
  {
    name: 'plan_direction_update',
    description: 'Persist the provisional Plan Direction Card after research. Ask no more than five focused questions; on an approved active plan this starts a linked replacement and preserves the approved history.',
    parameters: {
      type: 'object',
      properties: {
        summary: {
          type: 'string',
          description: 'Short proposed direction shown after all clarification questions are answered.',
        },
        draft_recommended_plan: {
          type: 'boolean',
          description: `Set true when no clarification is needed. Requires zero questions, recommended_plan_profile and a non-empty recommendation_rationale of at most ${MAX_RECOMMENDATION_RATIONALE_LENGTH} characters. Start writing the recommended plan directly in this turn; the result includes its immutable authoring instructions. Otherwise ask the focused questions first.`,
        },
        questions: {
          type: 'array',
          description: 'Zero to five focused clarification questions for the durable direction card.',
          maxItems: 5,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Stable question ID.' },
              header: { type: 'string', description: 'Optional compact question label.' },
              question: { type: 'string', description: 'Question text.' },
              options: {
                type: 'array',
                description: 'Two or three concise choices. Custom input remains available in the ADDOM card.',
                minItems: 2,
                maxItems: 3,
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string', description: 'Stable option ID.' },
                    label: { type: 'string', description: 'Short button label naming the choice only; leave any recommendation marker out.' },
                    description: { type: 'string', description: 'Optional one-sentence tradeoff.' },
                    recommended: { type: 'boolean', description: 'True for at most one choice. The card shows its own Recommended badge for it.' },
                  },
                  required: ['id', 'label'],
                },
              },
            },
            required: ['id', 'question'],
          },
        },
        recommended_plan_profile: {
          type: 'string',
          enum: ['implementation', 'technical_design', 'investigation', 'deep_implementation'],
          description: 'Required when draft_recommended_plan is true; otherwise an optional advisory plan-profile recommendation.',
        },
        recommendation_rationale: {
          type: 'string',
          maxLength: MAX_RECOMMENDATION_RATIONALE_LENGTH,
          description: `Required and non-empty when draft_recommended_plan is true; otherwise optional. Explain the recommendation in at most ${MAX_RECOMMENDATION_RATIONALE_LENGTH} characters.`,
        },
        expected_revision: {
          type: 'integer',
          minimum: 0,
          description: 'Current managed-plan revision from plan_read.',
        },
      },
      required: ['summary', 'expected_revision'],
    },
  },
  {
    name: 'plan_implement',
    description: 'Execute only. When the user tells you in chat to implement the plan under their review, call this first: it approves the plan as their Implement button does and returns its text; then start with task_list_write, as its note says.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'update_instructions',
    description: "Change one of the user's instruction files, which every later thread reads: global ADDOM.md (all projects), or this project's AGENTS.md (shared in git) or ADDOM.md (private, kept out of git). Use it when the user asks you to remember a rule, command or preference for later threads, or states one as lasting without asking (a dislike, “we always…”, “never… without asking me”); never for details of this task only. Personal taste goes in global; how code here is written, tested or structured (e.g. test-first, no fallbacks) in agents; a private rule for this project, such as when to commit, in project. Keep the user's meaning whole: never narrow or widen a rule as you write it, and when the user stated it in a sentence or two, put their words in quotes next to your wording. Give exactly one of: old_text with new_text (a targeted edit), append, or content (the whole file). Edit the text you were given; if the file changed since, the call is refused with its current text. Outside Full access the user approves each change.",
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['global', 'agents', 'project'], description: 'global: ADDOM.md for all projects. agents: AGENTS.md of this project. project: ADDOM.md of this project.' },
        reason: { type: 'string', description: 'One sentence for the user on why, shown with the change.' },
        old_text: { type: 'string', description: 'Exact text to replace; must appear once.' },
        new_text: { type: 'string', description: 'Replacement for old_text.' },
        append: { type: 'string', description: 'Text to add at the end of the file.' },
        content: { type: 'string', description: 'The whole new file.' },
      },
      required: ['target', 'reason'],
    },
  },
  {
    name: 'plan_drop',
    description: 'When the user asks to stop or drop the plan or take another path, call this first, in any mode, even mid-turn: it ends the plan and its steps and keeps its files. Then follow the user and ask whether to delete the plan; if so, call again with delete_plan_id (ADDOM asks the user to confirm).',
    parameters: { type: 'object', properties: { delete_plan_id: { type: 'string', description: 'dropped_plan_id to delete.' } }, required: [] },
  },
  {
    name: 'plan_direction_finalize',
    description: 'Finalize the pending Plan Direction synthesis after incorporating every durable user answer and requested change. Exact revisions are required.',
    parameters: {
      type: 'object',
      properties: {
        summary: { type: 'string', description: 'Revised direction summary for user review.' },
        incorporated_answer_ids: {
          type: 'array',
          description: 'Every answered direction question ID incorporated into the summary.',
          items: { type: 'string' },
        },
        recommended_plan_profile: {
          type: 'string',
          enum: ['implementation', 'technical_design', 'investigation', 'deep_implementation'],
          description: 'Optional updated profile recommendation.',
        },
        recommendation_rationale: { type: 'string', maxLength: MAX_RECOMMENDATION_RATIONALE_LENGTH, description: `Required rationale when recommending a profile; at most ${MAX_RECOMMENDATION_RATIONALE_LENGTH} characters.` },
        next_question: {
          type: 'object',
          description: 'Optional one genuinely new unresolved question when synthesis cannot safely reach review yet.',
          properties: {
            id: { type: 'string', description: 'Stable question ID not used by an earlier direction question.' },
            header: { type: 'string', description: 'Short UI label.' },
            question: { type: 'string', description: 'One concrete decision needed from the user.' },
            options: {
              type: 'array', minItems: 2, maxItems: 3,
              description: 'Optional mutually exclusive quick choices; the UI always provides a custom answer path.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' }, label: { type: 'string' }, description: { type: 'string' },
                  recommended: { type: 'boolean' },
                },
                required: ['id', 'label'],
              },
            },
          },
          required: ['id', 'question'],
        },
        expected_revision: { type: 'integer', minimum: 0, description: 'Current managed-plan revision.' },
        expected_direction_revision: { type: 'integer', minimum: 1, description: 'Current direction revision.' },
        expected_answer_revision: { type: 'integer', minimum: 0, description: 'Current answer revision.' },
      },
      required: [
        'summary',
        'incorporated_answer_ids',
        'expected_revision',
        'expected_direction_revision',
        'expected_answer_revision',
      ],
    },
  },
  {
    name: 'planning_skill_read',
    description: 'Read one bundled, immutable ADDOM planning profile by ID. Use this only when producing a plan; unknown profile IDs are rejected.',
    parameters: {
      type: 'object',
      properties: {
        profile_id: {
          type: 'string',
          description: 'Allowlisted profile ID: implementation, technical_design, investigation, or deep_implementation.',
          enum: ['implementation', 'technical_design', 'investigation', 'deep_implementation'],
        },
      },
      required: ['profile_id'],
    },
  },
  {
    name: 'chart_guide',
    description: 'Return the format for drawing charts, graphs, plots and headline KPIs in your reply. Call it before writing one.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'mockup_guide',
    description: 'Return the format for live HTML mockups of a component, feature or page in your reply. Call it before writing one.',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'question_user',
    description: 'Request structured clarification from the user during execution. Use this only when you need a concrete answer before proceeding. After calling it, stop implementation and wait for the user response.',
    parameters: {
      type: 'object',
      properties: {
        header: {
          type: 'string',
          description: 'Short UI label for the question.',
        },
        question: {
          type: 'string',
          description: 'The exact question for the user. Keep it under 2000 characters.',
        },
        options: {
          type: 'array',
          description: 'Optional short answer choices to guide the user. At most 4.',
          items: {
            type: 'object',
            properties: {
              label: {
                type: 'string',
                description: 'User-facing option label.',
              },
              description: {
                type: 'string',
                description: 'Short explanation of the option.',
              },
            },
            required: ['label'],
          },
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'show_file',
    description: 'Show the user an image, PDF or video (mp4, webm, ogv) from the project, or a browser screenshot or recording at the path browser_action returned. It appears under your final answer, with playback for videos. Show files you made or found in their final state: check a capture first; show it again after changing it. Never paste file contents or copy screenshots into the project.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'File path relative to the project root, or the absolute path of a browser screenshot or recording.',
        },
        caption: {
          type: 'string',
          description: 'Optional short caption shown with the file.',
        },
      },
      required: ['path'],
    },
  },
  {
    name: 'list_curated_skills',
    description: 'List locally supported OpenAI curated skills from the managed skill catalog. Use this for curated skill discovery instead of browsing the repo or web when the user asks to install an OpenAI skill. Do not use this to obtain browser automation, screenshots, or Playwright; ADDOM already provides browser_action for that.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional case-insensitive name filter, e.g. "frontend".',
        },
        channel: {
          type: 'string',
          description: 'Skill catalog channel. Defaults to "curated".',
          enum: ['curated', 'experimental'],
          default: 'curated',
        },
      },
      required: [],
    },
  },
  {
    name: 'install_curated_skill',
    description: 'Install one locally supported OpenAI curated skill into ADDOM\'s local skill home. Prefer calling list_curated_skills first, then install by exact skill_name instead of manually searching GitHub. Do not install browser, screenshot, or Playwright skills to obtain browser automation; ADDOM already provides browser_action for that.',
    parameters: {
      type: 'object',
      properties: {
        skill_name: {
          type: 'string',
          description: 'Exact skill directory name from list_curated_skills, e.g. "frontend-skill".',
        },
        github_tree_url: {
          type: 'string',
          description: 'Optional GitHub tree URL for an OpenAI skill when the user already provided the exact source URL.',
        },
        install_as: {
          type: 'string',
          description: 'Optional local directory name override. Defaults to the source skill directory name.',
        },
        channel: {
          type: 'string',
          description: 'Skill catalog channel when using skill_name. Defaults to "curated".',
          enum: ['curated', 'experimental'],
          default: 'curated',
        },
      },
      required: [],
    },
  },
  ...GIT_TOOLS,
]
