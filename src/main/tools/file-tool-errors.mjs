// Typed reasons for file-tool failures, so diagnostics, the UI summary and compaction facts name the
// cause instead of a generic executor failure. The message stays the model's guidance.
export const FILE_TOOL_ERROR_CODES = Object.freeze([
  'file_not_found',
  'directory_not_found',
  'path_is_directory',
  'path_not_directory',
  'file_too_large',
  'destination_exists',
  'symlink_refused',
  'invalid_path',
  'invalid_input',
  'symbol_not_found',
  'symbol_ambiguous',
])

export function fileToolError(code, message) {
  return Object.assign(new Error(message), { code })
}
