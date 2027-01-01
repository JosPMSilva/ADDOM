// The runtime selector and model-facing capability catalog share this list.
// Provider, mode, permissions and runtime availability still gate these tools.
export const DEFAULT_EXECUTE_TOOL_NAMES = Object.freeze([
  'read_file', 'file_outline', 'read_tool_result', 'read_source', 'search_conversation', 'grep_file', 'search_code',
  'find_files', 'list_directory', 'write_file', 'save_attachment', 'edit_file', 'apply_patch',
  'delete_file', 'rename_file', 'create_directory', 'rollback_file', 'read_artifact_revision', 'apply_artifact_revision',
  'run_command', 'list_background_commands', 'stop_background_command',
  'fetch_page', 'browser_action', 'question_user', 'show_file', 'chart_guide', 'mockup_guide', 'generate_image', 'task_list_write',
  'update_instructions', 'automations',
  'git_status', 'git_diff', 'git_log', 'git_commit', 'git_checkout_file',
  'agent_catalog', 'delegate_tasks', 'wait_agents',
  // Managed helpers receive collaboration tools only through graph capabilities.
  'spawn_agent', 'send_message', 'followup_agent', 'wait_agent', 'list_agents', 'interrupt_agent',
  'terminal_session_list', 'terminal_session_open', 'terminal_session_read_snapshot',
  'terminal_session_wait_for_output', 'terminal_session_attach', 'terminal_session_write',
  'terminal_session_resize', 'terminal_session_signal', 'terminal_session_close',
])
