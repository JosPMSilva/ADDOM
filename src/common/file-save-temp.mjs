// Reserved sibling staging names created by the editor's atomic save operation.
export function isFileSaveTempName(name = '') {
  return /^\.[\s\S]+\.addom-save-\d+-[a-z0-9]+$/i.test(String(name))
}
