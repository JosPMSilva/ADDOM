# Settings Reference

ADDOM Settings is organized into eight focused categories: General, Appearance, Terminal, Browser, Agents, Providers, Safety, and Data. Each page uses compact grouped rows without section accordions.

Project selection is not a setting. Open or switch projects and threads from the projects pane, then return to Settings for project-scoped options.

## Categories and sections

### General

- **Usage Guide:** Open the in-app instructions catalog.
- **Language:** Follow the operating system language or choose a shipped locale. This changes translation-backed renderer UI copy, not assistant language or backend behavior. Localization remains partial in `0.3.2-beta`, so some newer or less common surfaces may still fall back to English. Commands, paths, provider/model IDs, protocol names, and support-critical technical tokens remain canonical English.
- **Notifications:** Turn off the system notification for a turn that finishes or fails while ADDOM is in the background. It is on by default; questions and approvals always notify you.
- **Updates:** Check, download, and install ADDOM updates. Installation remains blocked until active work and unsaved editor tabs are clear.
- **About:** Review version, product, license, source-notice, and third-party information. **Share feedback or ideas** opens the discussions on GitHub. **Report a problem** opens a new GitHub issue with your ADDOM and Windows versions filled in; nothing is sent until you submit it there.

### Appearance

- **Color theme:** ADDOM starts in Dark mode with Slate and the Clay accent. Light mode defaults to Paper. Choose System to follow your device or Scheduled to switch at the times you set. Dark and Light remember their background tones separately.
- **Contrast:** Choose Soft, Standard, or High.
- **Accent and code colors:** Pick an accent preset or your own hue, and a code highlighting scheme.
- **Custom colors:** Edit individual colors for a tone, and export or import the theme.
- **Fonts:** Choose the interface and code fonts. The editor follows the code font.
- **Scaling:** Adjust zoom, density, and text size, or reset them.

### Terminal

- Configure font size, font family, default shell, start folder, copy-on-selection, scrollback, and large-paste confirmation.

### Browser

- **Search engine:** Choose where words typed in the address bar are searched.
- **Keep cookies and site data:** Keep them for each thread (the default), or only while its browser is open.
- **Blocked sites:** List sites that neither you nor the agent can open.
- **Browsing data:** Delete cookies, site data, cached files, and page history in every chat.

See the [Browser Guide](./browser-guide.md).

### Agents

- For standing instructions, open **Memory > Instructions**. The project's `ADDOM.md` takes precedence over its `AGENTS.md`, followed by your global `ADDOM.md`. Chat instructions take priority. Chat and helper models receive applicable file contents, including when you use a cloud provider.
- **Agent roles:** Open the role list in Settings > Agents. Delegation, concurrency and subagent
  controls are in Settings > Agents, while further limits remain behind **Advanced limits**.
  Saved roles are optional presets; the assistant can also create agents for a task and
  choose their ready provider, model, instructions, and reasoning level.
- **Advanced limits:** Edit agents per request, nesting depth, the cost limit per turn, when to
  confirm a large launch, and limits per provider. Advanced changes require an explicit save.
  There is no token-budget selector: reported usage is accounting, not a guaranteed hard cap.
- **Agents can set automations:** On by default; each one still needs your approval. Off pauses the ones
  agents set. The daily limit for all automations is on the **Automations** page. See the
  [Automations Guide](./automations-guide.md).
- **Roles:** Select a role row to edit or remove it. Use **Add agent role** or
  **Skill Catalog** to create one.

Roles remain configurable while delegation is disabled. Write isolation is always
required and is not presented as a user-editable policy.

The main process clamps every value to a hard ceiling. A child inherits and may narrow
the root turn's permission; it cannot widen it.

### Providers

Provider connections appear in this order: OpenAI, remote providers, then local providers.

- Add, replace, or remove remote-provider API keys.
- Choose **Continue with ChatGPT** to sign in through your browser and use your plan, or configure an OpenAI API key.
- Ollama is available for local models. LM Studio is paused by default. To show it again, set `lmstudio = true` under `[model_catalog.paused_providers]` in `advanced.toml`.
- Review local-provider availability and discovered model count.
- **Automatic compaction:** Set when each provider summarizes earlier conversation, or keep the default.
- For OpenRouter, select **Manage visibility** to open its focused catalog manager.

#### OpenRouter catalog manager

The manager keeps the large catalog out of the provider credential row.

- Search namespace names, model names, and route IDs. Search results show matching models directly.
- Browse namespaces, then open a namespace to manage individual routes.
- Use **Rules** for Reviewed only, Tools, Reasoning, and Vision visibility rules.
- Use the quick-actions menu to show all, hide all, or reset visibility.
- Namespace and model switches preserve the existing default, namespace-override, and model-override settings model.

#### Project Knowledge

Project Knowledge appears only when OpenAI hosted tools and `file_search` are enabled.

- Requirements and the active project scope are shown inline.
- Refresh state, upload files, prepare or refresh retrieval storage, and attach pending files.
- Review uploaded and attached counts, remove individual files, or reset Project Knowledge.
- Account authentication is not currently supported for this feature; use an OpenAI API key.
- Files added here are hosted for project retrieval. Normal chat attachments can be sent with a request without being added to Project Knowledge.

### Safety

- **Execution Mode:** Choose Ask, Autonomy, or Full access. The selection stays synchronized with the chat permission control.
- **Guardrails:** Review which risky actions require approval, the active project session scope, and how the selected execution mode changes interruptions. Hard-deny policy outcomes remain blocked in every mode.
- **Always allowed commands:** Review and remove the commands you remembered with **Always allow this command**.

Recommended baseline: keep **Ask** unless routine work inside the active project should proceed autonomously.

### Data

Data actions are ordered by scope and consequence.

- **Export current conversation:** Save the open conversation to a portable JSON file. Exports keep sources and attribution. Strict compliance mode requires explicit confirmation.
- **Import conversation…:** Import a conversation you exported before into the active project.
- **Delete saved API keys:** Remove stored provider credentials while retaining conversations, artifacts, and settings.
- **Reset local profile & restart:** Remove local history, cached models, attachments, credentials, and saved settings, then restart ADDOM.

Destructive actions require confirmation. Read the confirmation scope before continuing.

To remove one conversation, use its thread menu or **Delete Current Thread** in the
command palette. Read the confirmation for what is removed and retained. There is no
project-only transcript reset in the current interface.

## Keyboard and narrow layouts

- The active category is exposed to assistive technology and can be reached by keyboard.
- Focused role-management and OpenRouter views return focus to the control that opened them.
- Menus close on selection, Escape, or outside input.
- At narrow widths, the eight categories become a horizontally scrollable row and preference controls stack when necessary.

## Related references

- [Tool Catalog](./reference/tool-catalog.md)
- [Attachments Guide](./attachments-guide.md)
- [Agents Guide](./agents-guide.md)
