import { mockupFileReferences } from '../../../../common/chat/mockup-spec.mjs'

/** The mockup with the project files and chat images it names put in. Without them it still runs. */
export async function withProjectFiles(html = '', projectFolder = '', threadId = '') {
  if (!projectFolder || !mockupFileReferences().test(html)) return html
  const answer = await window.addom?.file?.embedMockupFiles?.(projectFolder, html, threadId)?.catch?.(() => null)
  return answer?.ok ? answer.html : html
}
