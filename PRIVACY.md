# ADDOM Privacy Policy

Last updated: December 24, 2026

ADDOM is a local-first desktop coding workspace. This policy explains what
information ADDOM stores, when information may leave the device, and which
services operate independently of the ADDOM developer.

## Information Stored On The Device

ADDOM stores application data in the local operating-system profile. Depending
on the features you use, that data can include:

- selected project locations and project metadata;
- conversation and tool-execution history;
- application settings and provider configuration;
- API keys, account tokens, and other saved credentials;
- attachments, instruction files, saved file revisions, and closed terminal
  sessions;
- cookies and site data of pages opened in ADDOM's browser;
- cached provider or model metadata, logs, and temporary tool output.

ADDOM may read or modify files in folders you select and may run local commands
when permitted by the active permission mode or an approval you provide.

The ADDOM developer does not operate application analytics or telemetry and
does not receive this local application data merely because you install or use
ADDOM.

## Credentials

Saved credentials remain in the local application profile. ADDOM uses
operating-system protection where the platform and runtime make it available.
You are responsible for protecting your device, operating-system account, and
provider credentials.

## When Information Leaves The Device

ADDOM connects to network services only through features you configure or use.
For example:

- A remote AI provider may receive prompts, selected project context,
  attachments, tool results, and conversation history needed to answer a
  request.
- ADDOM automatically includes the contents of applicable instruction files
  in chat and helper requests. These include the global `ADDOM.md` in the
  app's data folder and the project's `AGENTS.md` and `ADDOM.md`. A helper
  can use a different provider from the chat. Git exclusions do not prevent
  this sharing. Review these files in **Memory > Instructions**.
- Hosted provider tools, MCP servers, account-authentication services, and
  other configured integrations may receive the information required for the
  requested operation.
- Local providers such as Ollama may receive information over the local
  network interface or another address you configure.
- Update checks in a GitHub-distributed build contact ADDOM's official GitHub
  release source. Microsoft Store builds rely on Microsoft Store for delivery
  and updates.
- **Continue with ChatGPT** opens a browser to sign in with OpenAI. ADDOM
  stores the resulting account tokens in the local credential vault and
  uses them to make requests directly to OpenAI.
- The browser tool uses ADDOM's own built-in browser. The first time a page is
  recorded as a video, Playwright's installer downloads a small video component
  (ffmpeg) from Playwright's download servers into the app's data folder. If
  ADDOM ever needs a separate browser and neither Chrome nor Edge is installed,
  it downloads Chromium the same way.
- When the agent browses, fetches a page, or searches the web, the websites
  it opens and the search engine it uses receive those requests, including
  the search terms and the usual browser information such as your IP
  address. A provider's own hosted web search runs on the provider's side
  under its terms.

These providers and services process information under their own terms and
privacy policies. The ADDOM developer does not control their retention,
training, logging, security, or disclosure practices. Review the selected
provider and the material included in a request before using sensitive data.

## Microsoft Store Distribution

If you acquire ADDOM through Microsoft Store, Microsoft may process Store
account, transaction, installation, update, diagnostic, and usage information
under Microsoft's own terms and privacy statement. That information is
processed by Microsoft as the Store operator; it is not ADDOM application
telemetry operated by the ADDOM developer.

Microsoft Store signing applies only to the package delivered through
Microsoft Store. It does not sign or endorse separately distributed installers
or release assets.

## Data Sharing And Sale

The ADDOM developer does not sell personal information and does not share local
application data with advertisers or data brokers. Information may be sent to
the providers or integrations you choose as described above.

## Retention, Export, And Deletion

Local application data remains on the device until you remove it. ADDOM
provides scoped deletion and export controls in **Settings > Data**, including
thread export, API-key deletion, project-history deletion, and a full local
profile reset. A full reset removes ADDOM data from the active local profile;
it does not delete your project files or data retained by an external provider.

Uninstalling ADDOM deletes its local data, including conversations, saved file
revisions, settings, and API keys. The GitHub uninstaller has an option to keep
local history and settings, but still deletes API keys. For Microsoft Store
installations, Windows removes the app's data with the package. Your project
files are not deleted. To keep a conversation, open it and export it in
**Settings > Data** before uninstalling.

Use the in-app reset if you want to delete ADDOM's local data without
uninstalling. Files you exported or saved elsewhere are not removed.

## Changes To This Policy

This policy may change when ADDOM's features, distribution methods, or legal
requirements change. Material changes will be recorded in the public
repository, and the date at the top of this file will be updated.

## Contact And Security Reports

For privacy questions, open an issue in the
[ADDOM repository](https://github.com/JosPMSilva/ADDOM/issues) without including
secrets or private project content. Report security vulnerabilities through the
private process described in [SECURITY.md](./SECURITY.md).
