/** Schemas of the structured Git tools. */

export const GIT_TOOLS = [
  {
    name: 'git_status',
    description: 'Show repository status for the current project using structured Git output (short status by default).',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Optional subpath inside the repository to scope status output.',
          default: '.',
        },
        short: {
          type: 'boolean',
          description: 'Use concise porcelain status output (default: true).',
          default: true,
        },
        show_untracked: {
          type: 'boolean',
          description: 'Include untracked files (default: true).',
          default: true,
        },
      },
      required: [],
    },
  },
  {
    name: 'git_diff',
    description: 'Show Git diff for working tree or staged changes using safe, structured arguments.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Optional subpath inside the repository to scope diff output.',
          default: '.',
        },
        staged: {
          type: 'boolean',
          description: 'When true, diff staged changes (`--staged`) instead of working tree.',
          default: false,
        },
        context_lines: {
          type: 'integer',
          description: 'Unified diff context lines (default: 3, min: 0, max: 10).',
          minimum: 0,
          maximum: 10,
          default: 3,
        },
      },
      required: [],
    },
  },
  {
    name: 'git_log',
    description: 'Show recent commit history with a concise one-line format.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Optional subpath inside the repository to scope log output.',
          default: '.',
        },
        max_count: {
          type: 'integer',
          description: 'Maximum commits to show (default: 20, min: 1, max: 50).',
          minimum: 1,
          maximum: 50,
          default: 20,
        },
      },
      required: [],
    },
  },
  {
    name: 'git_commit',
    description: 'Stage and commit in one step: pass the files in paths (or add_all) and the message. Commit with this, not git add or git commit via run_command; to only stage, run git add. paths adds to the index; it does not limit which already-staged files enter the commit. Inspect git_status and git_diff with staged=true first. This changes repository history.',
    parameters: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'Commit subject, optionally followed by a blank line and body. Maximum 16384 characters.',
          maxLength: 16384,
        },
        add_all: {
          type: 'boolean',
          description: 'Stage all tracked/untracked changes before commit.',
          default: false,
        },
        paths: {
          type: 'array',
          description: 'Repository-relative paths to stage when add_all is false. Already-staged changes are also committed.',
          items: { type: 'string' },
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'git_checkout_file',
    description: 'Restore a file from a Git ref (defaults to HEAD). This changes working tree content.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Repository-relative file path to restore.',
        },
        ref: {
          type: 'string',
          description: 'Source ref/commit/tag/branch to restore from (default: HEAD).',
          default: 'HEAD',
        },
      },
      required: ['path'],
    },
  },
]
