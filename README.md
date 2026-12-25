[![ADDOM, a coding workspace for local and cloud models](./docs/media/addom-banner.png)](https://www.addom.app)

ADDOM is an open-source Windows app. Work in your own project folders, switch models in a thread, and
give helper agents their own models and permissions. The developer collects no data through the app.

[Website](https://www.addom.app) · [Microsoft Store](https://apps.microsoft.com/detail/9N3MG7BJRSRB) · [Releases](https://github.com/JosPMSilva/ADDOM/releases) · [Documentation](./docs/README.md)

![The ADDOM workspace: the project's threads, a conversation that fixes a valve wheel and a pressure gauge in a game, the game open in the side panel browser, and the changed lines below it](./docs/media/addom-chat.png)

<sub>Fixing the pump house in Mining Tycoon, a Godot game, with OpenAI GPT-6 Luna. [Watch the 45-second demo](https://www.addom.app). Click a screenshot to see it at full size.</sub>

## Install

Get ADDOM from the [Microsoft Store](https://apps.microsoft.com/detail/9N3MG7BJRSRB), or with WinGet:

```powershell
winget install --id 9N3MG7BJRSRB --exact --source msstore
```

The Store package is signed and updates itself. An unsigned installer with in-app updates is on the
[Releases](https://github.com/JosPMSilva/ADDOM/releases) page. See
[Windows Store and WinGet](./docs/windows-store-and-winget.md) for the differences.

Official downloads are Windows-only for now;
[here is why](#a-note-from-the-developer-about-macos-and-linux).

## Start

1. Connect a model. **Continue with ChatGPT** uses your ChatGPT plan, an API key works for the other
   cloud providers, and Ollama needs no key.
2. Open the folder you want to work in.
3. Ask for something small, such as "explain how this project is organized".

The [Quickstart](./docs/quickstart.md) covers the rest.

## Feedback wanted

ADDOM is a beta, and I build it on my own. If something is broken, confusing or missing, please tell me.
One sentence is enough.

- [Discussions](https://github.com/JosPMSilva/ADDOM/discussions) for questions, ideas and first impressions
- [Issues](https://github.com/JosPMSilva/ADDOM/issues/new/choose) for bugs and requests
- [@SilvaJpms](https://x.com/SilvaJpms) on X

## What It Does

**Plan before changing anything.** Plan mode researches the project and writes a plan you can comment on.
**Implement** runs it with your current permissions. [Plans](./docs/plans-guide.md)

![A plan for a journal entry in the game, open beside the conversation that refined it, with the Implement button above it](./docs/media/addom-plan.png)

**Hand work to helpers.** Helper agents work in parallel, each with its own model. Their file changes are
kept apart until the main assistant reviews and applies them. [Agents](./docs/agents-guide.md)

![A conversation that started two helper reviews and sums up their verdicts, with the review by Gemini 4 Hydrogen open in the side panel](./docs/media/addom-agents.png)

**Edit beside the conversation.** Open two files side by side, with diagnostics, formatting, previews and
Git changes marked line by line. [Editor](./docs/editor-guide.md)

![The editor with the project's files, a script whose new lines are marked in green, and its symbol outline](./docs/media/addom-editor.png)

**Review and commit.** See what each turn changed and undo it. Stage, commit, switch branches and resolve
merge conflicts in the Git panel. [Git](./docs/git-guide.md)

![The Git panel beside the conversation, with the changed file open as a full-height diff](./docs/media/addom-git.png)

**Share a browser and a terminal.** You and the assistant use the same pages, so it can test what it built.
[Browser](./docs/browser-guide.md)

**Keep long conversations going.** Before the context fills, ADDOM summarizes earlier work and rereads your
instructions. The full conversation stays, and the model can search it.
[Chat](./docs/chat-guide.md#long-conversations)

**Choose when it asks.** Ask, Autonomy and Full access decide which actions need your approval.
[Tools and approvals](./docs/tools-and-approvals.md)

## Models

| Provider | Connect with |
|---|---|
| OpenAI | ChatGPT plan or API key |
| Anthropic, Google Gemini, DeepSeek, xAI Grok, Mistral, Moonshot AI, OpenRouter | API key |
| Ollama | A local or configured Ollama server, no key |

Making images needs an OpenAI API key.

## Before You Install

- ADDOM is beta software, built and tested mainly on Windows by one developer. Not every provider and
  model has been tested with a paid account.
- Commands do not run in a sandbox. They run with your own permissions, so review them before allowing them.
  See [command permissions and private data](./SECURITY.md#command-permissions-and-private-data).
- The interface supports 15 languages. Some screens still use English.

## Privacy

Conversations, settings, credentials and file history stay on your computer. A remote model receives your
prompts and the project context it needs, including your `ADDOM.md` and `AGENTS.md` instructions, even when
Git ignores those files. See the [Privacy Policy](./PRIVACY.md).

## Run From Source

You need Node.js 24, npm and Git.

```powershell
git clone https://github.com/JosPMSilva/ADDOM.git
cd ADDOM
npm ci
npm run dev
```

On Windows, `npm ci` compiles a native dependency. That needs Python and Visual Studio Build Tools with
**Desktop development with C++**. Without them, replace it with the two commands below; the Windows
binaries already come with the packages.

```powershell
npm ci --ignore-scripts
npm run postinstall
```

[CONTRIBUTING.md](./CONTRIBUTING.md) covers checks, tests and packaging. The
[documentation index](./docs/README.md) links the architecture and API references.

## A note from the developer about macOS and Linux

ADDOM is a project I'm building from scratch as a solo developer. From the beginning, I wanted to make it available on Windows, macOS and Linux.

I released packages for all three before I could give them the same level of testing. Most development and hands-on testing have happened on Windows. Publishing macOS and Linux builds alongside it created an expectation of comparable reliability that I couldn't substantiate. That was my decision, and I should have made the limitations clearer.

Starting with **0.3.0-beta, official downloads will be Windows-only**. Previously released macOS and Linux packages will remain available, but they won't receive this update.

This is a temporary pause in distribution. The cross-platform code, build configurations and [source-build instructions](#run-from-source) will remain. I intend to resume official macOS and Linux releases when I can give them comparable testing, either directly or with help from [community contributors](./CONTRIBUTING.md).

I can't promise a date yet. I would rather be honest about what I can validate than ask you to trust packages I haven't properly tested.

## Project Links

- [Changelog](./CHANGELOG.md)
- [Report a vulnerability](./SECURITY.md)
- [Code signing policy](./docs/code-signing-policy.md)

## Support ADDOM

ADDOM is free, open source and built by one developer. Developing and testing it
across providers comes at a cost: API keys, model accounts and tooling. If ADDOM
is useful to you, a sponsorship or a one-off tip helps keep it moving forward.

[Sponsor on GitHub](https://github.com/sponsors/JosPMSilva) · [Tip on Ko-fi](https://ko-fi.com/jospmsilva)

## License

ADDOM's original material in 0.3.0-beta and subsequent covered releases is
licensed under the Mozilla Public License 2.0 (`MPL-2.0`).
Copyright (c) 2026 JosPMSilva. See [LICENSE](./LICENSE) for the full terms and
[NOTICE](./NOTICE) for coverage and third-party exceptions. Files and copies
previously distributed under MIT remain under their original terms.

Packaged builds include the license and third-party notices. In
**Settings > General > About**, **Project license** opens the full terms and **Corresponding source**
opens the exact source revision and archive links for that build. Distributors
must make that matching source available when distributing a binary.
