# Quickstart

This guide takes a fresh ADDOM installation or source checkout from launch to a first safe project task.

## Prerequisites

- A local project folder.
- One model provider: a ChatGPT plan, an API key, or Ollama for local models.
- Internet access when using a remote provider.

## 1. Start ADDOM

If you installed ADDOM from Microsoft Store, WinGet, or a release package, launch it from your applications menu and continue with step 2. See [Windows Store and WinGet](./windows-store-and-winget.md) for installation options.

To run from source instead, use the repository root:

```powershell
npm ci
npm run dev
```

If `npm ci` stops because it cannot find Visual Studio, use the
[install without a compiler](../README.md#run-from-source).

On first use, ADDOM shows two setup steps: connect a provider and open a project.

## 2. Configure A Provider

1. Open **Settings > Providers**.
2. Choose one:
   - **Continue with ChatGPT** signs in through your browser and uses your ChatGPT plan.
   - An API key works for OpenAI, Anthropic, Google Gemini, DeepSeek, xAI Grok, Mistral, Moonshot AI and OpenRouter.
   - Ollama runs models on your computer and needs no key.
3. For OpenRouter, use **Manage visibility** to choose which catalog routes appear in the model selector. The bundled catalog is used until OpenRouter is configured or its models are explicitly refreshed; startup does not fetch OpenRouter models for a keyless profile.

OpenAI Project Knowledge is a separate hosted feature. It currently requires OpenAI API-key authentication; normal local attachments do not become hosted knowledge unless you explicitly add them.

## 3. Open A Project And Thread

1. Select **New project** (the **+** button in the **Projects** sidebar).
2. Choose the folder ADDOM may inspect or modify.
3. Create or select a thread.
4. Choose a provider and model under the message box.

## 4. Choose Execution Boundaries

Select a chat mode in the composer. Each thread keeps its own:

- **Execute** allows tools within the selected permission policy.
- **Plan** researches and develops an approach; project changes are blocked.
- **Thinking** uses read and research tools to explore ideas and tradeoffs; project changes are blocked.

Select a permission mode with the **Permission** control in the chat header. It applies to Execute turns in the current thread; **Settings > Safety** sets the default for the others:

- **Ask** requests approval for guarded actions and is the recommended starting permission.
- **Autonomy** also runs other commands, renames and commits inside the project, and asks the first time in each app session before web access or dependency installs.
- **Full access** can run destructive commands, perform global installs, and request elevated host access without asking. Deleting or moving anything outside the project still asks every time, in every mode; the system temporary folder is exempt in Full access. Protected locations and prohibited operations stay blocked. ADDOM asks you to confirm when you switch to it.

Review the active controls under **Settings > Safety**. Child agents inherit the root task's permission ceiling and cannot widen it.

## 5. Send A Scoped Request

Start with a concrete task, for example:

> Read `src/main/index.mjs` and explain how startup errors are handled. Do not change files.

For an editing task, name the expected outcome and any important constraints. ADDOM shows tool activity in the timeline and surfaces approvals when the selected policy requires them.

## 6. Review The Result

1. Select the turn header to inspect its actions and tool results.
2. Open **Changes** in the side panel to read each file's diff, or undo the turn.
3. Open the integrated editor to inspect or refine files.
4. Open **Git** from the branch name in the chat header to stage and commit.
5. If agents helped, open **Agents** in the side panel to read their work.

## Common Problems

- **No model can run:** confirm the provider connection in **Settings > Providers**, then reselect the provider and model.
- **The assistant only plans:** switch the composer from **Plan** to **Execute**.
- **A guarded action is waiting:** approve it, deny it, or ask for a safer alternative.
- **Project tools are unavailable:** open a project and make sure a thread is selected.
- **A model is hidden:** review provider availability or the OpenRouter visibility manager.

## Related Guides

- [Chat Guide](./chat-guide.md)
- [Plans Guide](./plans-guide.md)
- [Git Guide](./git-guide.md)
- [Browser Guide](./browser-guide.md)
- [Tools and Approvals](./tools-and-approvals.md)
- [Workspace and Threads](./workspace-threads-guide.md)
- [Settings Reference](./settings-reference.md)
- [Agents Guide](./agents-guide.md)
