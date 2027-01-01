# Tool Catalog

These are the tools ADDOM gives the model. You do not call them yourself; their names appear in step
details and approval cards. For what asks first, see [Tools and Approvals](../tools-and-approvals.md).

Which tools a model sees depends on the mode, the provider and your settings. Rarely used tools load
only when the model looks for them. Plan and Thinking refuse anything that changes the project.

## Read And Search

| Tool | Purpose |
|---|---|
| `read_file` | Read a file whole, by line range or by symbol. Also reads project images. |
| `file_outline` | List a file's symbols and their lines without reading it all. |
| `list_directory` | List files and folders. |
| `find_files` | Find files by name or pattern. |
| `search_code` | Search text across the project. |
| `grep_file` | Search one file. |

## Change Files

| Tool | Purpose |
|---|---|
| `edit_file` | Replace one exact piece of text. |
| `apply_patch` | Add, update, move or delete several files in one step. |
| `write_file` | Create a file or replace its whole content. |
| `rename_file` | Move or rename a file. |
| `delete_file` | Delete a file. |
| `create_directory` | Create a folder. |
| `rollback_file` | List or restore earlier revisions of a file. |
| `save_attachment` | Save a file from the thread into the project. |

## Git

| Tool | Purpose |
|---|---|
| `git_status` | Show the repository status. |
| `git_diff` | Show changes. |
| `git_log` | Show recent commits. |
| `git_commit` | Stage named files and commit them. |
| `git_checkout_file` | Restore a file from a commit. |

## Commands And Terminal

| Tool | Purpose |
|---|---|
| `run_command` | Run a shell command, in the foreground or background. |
| `list_background_commands` | List background commands and read their output. |
| `stop_background_command` | Stop a background command. |
| `terminal_session_open`, `terminal_session_close` | Open or close a visible terminal. |
| `terminal_session_list`, `terminal_session_attach` | Find and reuse an open terminal. |
| `terminal_session_write`, `terminal_session_signal` | Type into a terminal, or interrupt it. |
| `terminal_session_read_snapshot`, `terminal_session_wait_for_output` | Read a terminal, or wait for text to appear. |
| `terminal_session_resize` | Resize a terminal. |

## Web And Media

| Tool | Purpose |
|---|---|
| `fetch_page` | Read a public web page as text. |
| `browser_action` | Use the [browser](../browser-guide.md) in the side panel. |
| `show_file` | Show an image, PDF or video under the reply. |
| `generate_image` | Make or edit an image with an OpenAI API key, whichever provider the chat uses. Asks first in Ask mode. |
| `chart_guide` | Get the format for drawing a chart in a reply. |
| `mockup_guide` | Get the format for a live HTML mockup in a reply. |

## Conversation, Tasks And Plans

| Tool | Purpose |
|---|---|
| `search_conversation` | Find text in the thread, including parts already summarized. |
| `read_tool_result`, `read_source` | Reopen an earlier result, file, page or image. |
| `question_user` | Ask you a question and wait. |
| `task_list_write` | Keep the task list and notes. |
| `update_instructions` | Change `ADDOM.md` or `AGENTS.md`. |
| `automations` | List, create and change the project's [automations](../automations-guide.md). |
| `plan_direction_update`, `plan_direction_finalize` | Prepare a plan's direction from your answers. |
| `plan_document_write`, `plan_read` | Write or read the plan. |
| `planning_skill_read` | Read the guidance for a type of plan. |
| `plan_implement`, `plan_drop` | Start a plan you approved in chat, or leave it. |

## Agents And Skills

| Tool | Purpose |
|---|---|
| `agent_catalog` | List ready models and saved roles. |
| `delegate_tasks` | Start helper agents. |
| `wait_agents`, `send_message`, `interrupt_agent` | Wait for, message or stop helpers. |
| `read_artifact_revision`, `apply_artifact_revision` | Review and apply a helper's staged change. |
| `list_curated_skills`, `install_curated_skill` | Find and install a skill. |

On OpenAI models, the main chat can also search the web with OpenAI's own search, on by default. With an API
key OpenAI bills each search; to turn it off, set `enabled = false` under `[providers.openai.hosted_tools]` in
`advanced.toml`. On an API key, other hosted tools and MCP servers you configured can be offered too.
They run outside ADDOM; see [Tools and Approvals](../tools-and-approvals.md#command-safety-notes).

## Related References

- [Agents Guide](../agents-guide.md)
- [Settings Catalog](./settings-catalog.md)
- [window.addom API](./window-addom-api.md)
