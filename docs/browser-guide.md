# Browser Guide

ADDOM has a browser in the side panel. You and the agent see and use the same pages, so you can watch
it test a page, or sign in yourself and let it continue.

## Open A Page

1. Open the side panel and choose **Browser**, or ask the agent to open a page.
2. Enter an address such as `localhost:5173`. Words that are not an address are searched.

Each thread has its own tabs, up to 10, and they come back after a restart. Project HTML files open
too, from **Open HTML file…** in the page menu. The same menu sets the page size (Desktop, Laptop,
Tablet, Phone or Fit pane), adds a screenshot to your message or saves it, and opens the page in your own browser.

Keys go to the page while it has focus. Press `F6` to move to the address bar.

## Write Notes On A Page

Show the agent what to change instead of describing where it is:

1. Choose **Annotate the page** in the browser's toolbar, then click an element. The click does not reach the page.
2. Write what should change and press `Enter`. `Shift+Enter` starts a new line, and `Esc` drops the note.
3. Add more notes if you like, then send your message, with or without other text.

The notes wait in the message box, where you can open, change or remove each one. The agent gets your words with
the page address and details of the element. Elements inside a frame from another website cannot be chosen.

## What The Agent Can Do

- Open pages, read them, click, double-click, right-click, drag, type, press keys, scroll and choose
  options. It can also click a point on a map or drawing.
- Answer a question a page asks, and save a file a page offers.
- Read console messages and failed network requests.
- Test a page in dark or light mode, or offline. Both end with the agent's turn.
- Take a screenshot of the page, an element, a region or the full length, or a moment after an
  action, to see an animation partway.
- Show the page as it prints on A4 or Letter, with the number of sheets, and save it as a PDF. A page's
  own print button opens the print dialog for you, never while the agent is acting.
- Record the page as a video, which plays under the reply.
- Upload a project file or run JavaScript in the page, each with its own approval.

Helper agents do not use the browser.

## While The Agent Uses A Page

From the agent's first click, typing or scroll, the page glows and says **ADDOM is controlling this
page**, beside a narrow page or over the top of a wide one. Your clicks, scrolling and keys do not reach the page, so neither of you undoes the other's
work. The chat, the tabs and the rest of ADDOM work as usual.

The page is yours again when the turn ends. Choose **Stop** in that message to end the turn sooner.

## Questions And Downloads

When a page asks something, such as "Delete this item?" or whether to leave with unsaved changes, the
question appears over the page. The page waits until you answer. If you reload it meanwhile, the
answer is Cancel.

When a page offers a file, choose **Save** or **Don't save** above the page. Nothing reaches your
Downloads folder before that, and a file already there is never replaced. Saved files are listed
under **Downloads** in the browser's toolbar, which shows them in their folder.

A PDF opens in the browser's own viewer. You and the agent can both fill in its form, and the viewer's
download button saves the filled copy. The agent can open a PDF of your project, one on a website, or a
copy it just saved. It fills in a form by its own boxes, looks at a picture of the page with each box numbered,
and reads the values back from the PDF. Check the copy before you use it. A scan or a plain document has no
boxes to fill in, and a PDF locked by its owner stays locked.

The agent fills in many fields of a form in one step, on a web page or in a PDF. The approval card lists
every field and its text.

The agent can answer both, following your permission mode. You can answer first in the panel.

Pages cannot use your location, camera, microphone or notifications in this browser.

## Approvals

In **Ask**, page actions ask for approval. **Allow for this turn** covers ordinary actions on that
site until the turn ends; another site asks again. Allowing one field of a form also covers its
other fields; sending it, passwords and payment cards ask again. Uploads, downloads, JavaScript
and recording ask separately; scripts on a page served from your own computer can be allowed for the turn. A file of your own project, such as an HTML page or a PDF form, is used
without asking; saving a copy still asks.
See [Tools and Approvals](./tools-and-approvals.md#5-use-browser-automation-safely).

The agent works with the sessions you are signed in to on those pages. Review what it is about to do
on a site that holds your data.

## Settings

Under **Settings > Browser** you can:

- choose the search engine;
- keep cookies and site data for each thread (the default), or only while its browser is open;
- block sites for both you and the agent;
- delete cookies, site data, cached files and page history in every chat.

## Browser Or Fetch

For public documentation the agent usually uses `fetch_page`, which reads the text without opening a
page. It cannot reach `localhost` or private addresses; the browser can.

## Related Guides

- [Tools and Approvals](./tools-and-approvals.md)
- [Chat Guide](./chat-guide.md)
