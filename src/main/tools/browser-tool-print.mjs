import fs from 'node:fs/promises'
import path from 'node:path'
import { pdfPageWithCount } from '../attachments/pdf-text.mjs'
import { formatBrowserPageIdentity } from './browser-action-result-facts.mjs'
import { browserInputError } from './browser-element-approval.mjs'
import { assertApprovedBrowserDocument, withApprovedBrowserDocument } from './browser-tool-origin-binding.mjs'
import { pageTargetId } from './browser-tool-requests.mjs'

/** The page as it would leave the printer: its print styles, on that paper, as a PDF and a picture of one sheet. */
export async function capturePrintedPage({ session, target, options = {}, dir, renderPage = pdfPageWithCount }) {
  const { page } = session
  const targetId = pageTargetId(page)
  if (!session.native?.printPage || !targetId) throw new Error('The printed page can only be shown in the browser panel.')
  const pdf = await withApprovedBrowserDocument(page, options.browserActionApproval, 'screenshot', async (root) => {
    const printed = await session.native.printPage(targetId, { paper: target.paper })
    await assertApprovedBrowserDocument(root)
    return printed
  })
  const { image, pages } = await renderPage({ data: Buffer.from(pdf).toString('base64') }, target.page, options.signal)
  if (!image) throw browserInputError(`print_page ${target.page} does not exist: the page prints on ${pages} sheet(s) of ${target.paper}`)
  const stem = path.join(dir, `print-${Date.now()}`)
  const filepath = `${stem}.jpg`
  await Promise.all([fs.writeFile(filepath, Buffer.from(image, 'base64')), fs.writeFile(`${stem}.pdf`, pdf)])
  const identity = { url: page.url(), title: await page.title().catch(() => '') }
  return {
    __browserScreenshot: true,
    result: `Printed page captured (sheet ${target.page} of ${pages}, ${target.paper}, background graphics off as in the browser's print dialog). Nothing was sent to a printer.
Picture: ${filepath}
PDF: ${stem}.pdf
${formatBrowserPageIdentity(identity, 'Page in capture')}${pages > 1 ? '\nprint_page shows another sheet.' : ''}
To show it to the user, call show_file with either path; do not copy it into the project.`,
    page: identity,
    toolResultMedia: { type: 'image', data: image, mediaType: 'image/jpeg' },
    filepath,
  }
}
