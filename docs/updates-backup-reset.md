# Updates, Backup, and Reset

## Who This Is For
- Users managing app lifecycle operations.
- Users handling thread transfer, cleanup, and recovery.

## Prerequisites
- Settings access.
- Active project/thread for scoped actions.

## What This Feature Does
Provides update controls, thread export/import, and scoped data reset actions.

## Step-by-Step Tasks

### 1. Check and Install Updates
The available update controls depend on how ADDOM was installed:

- Windows builds downloaded from GitHub use ADDOM's official published GitHub
  releases. ADDOM checks shortly after launch and every 30 minutes in the
  background, but does not download an update until you choose to do so. Draft
  releases are not offered.
- Microsoft Store builds are signed, delivered, and updated by Microsoft Store.
  **Settings > General > Updates** identifies the managed channel and does not
  offer the GitHub download or install actions. Store updates normally install
  automatically; you can also use
  `winget upgrade --id 9N3MG7BJRSRB --exact --source msstore`.
- Official macOS and Linux downloads are paused starting with `0.3.0-beta`.
  Previously released packages remain available, but there is no macOS or Linux
  package for this update. Development builds remain possible from source; they
  have not received comparable native testing. See the
  [developer's explanation](../README.md#a-note-from-the-developer-about-macos-and-linux).

For a GitHub-distributed Windows build:

1. Open **Settings > General > Updates**.
2. Check manually, or use the update control that appears above Settings when a candidate is found.
3. Download the update when available. The icon shows circular progress without opening a separate progress panel.
4. Install after the download completes. ADDOM requires confirmation and waits until tasks, approvals, terminals, and unsaved editor tabs are clear before restarting.

### 2. Export Thread Backup
1. Open `Settings > Data`.
2. Select **Export current conversation**.
3. Save file in a secure location.

Agent Runs associated with the thread remain local runtime records. The thread export
format does not promise a portable provider-native child session.

### 3. Import Thread Backup
1. Select **Import conversation…** in the Data category.
2. Select valid exported payload.
3. Confirm import target project/thread behavior.

### 4. Use Reset Actions Carefully
- **Delete Current Thread** (command palette) or the thread menu’s delete action:
  - removes the selected conversation after confirmation. Project files and Artifacts
    remain; export the conversation first if you need a backup.
- A project-only transcript reset is not available in the current interface.
- **Reset local profile & restart** (Settings > Data):
  - broadest reset: removes local history, cached models, attachments, credentials, and saved
    settings, then restarts ADDOM. Use it only intentionally.

### 5. Uninstall
- The GitHub uninstaller keeps your local history and settings by default, and always deletes API keys.
  Clear **Keep local history and settings after uninstall** to delete everything.
- For Microsoft Store installations, Windows removes the app's data with the package.
- Your project files are not deleted. Export any conversation you want to keep first.

## Common Pitfalls
### What Can Go Wrong
- Running broad reset unintentionally.
  - Fix: verify scope label before confirming.
- Assuming export/import is provider-agnostic with no policy context.
  - Fix: review compliance/provenance notes during export/import flows.
- Installing updates mid-critical workflow.
  - Fix: finish or checkpoint active task before install.

## Related Settings
- Updates section controls.
- Data reset section controls.
- Compliance mode for warning/confirmation behavior.

## Related References
- [Workspace and Threads Guide](./workspace-threads-guide.md)
- [Microsoft Store and WinGet](./windows-store-and-winget.md)
- [Settings Catalog](./reference/settings-catalog.md)
- [window.addom API](./reference/window-addom-api.md)
