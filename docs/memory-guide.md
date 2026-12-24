# Memory Guide

## Who This Is For
- Users who want to see the standing instructions ADDOM sends with each request.
- Users who want to read back a thread's messages.

## Prerequisites
- Project opened.

## What This Feature Does
The `Memory` page has two tabs:

- `Instructions`: the instruction files ADDOM includes in chat and helper requests: the project's
  `ADDOM.md`, its `AGENTS.md`, and your global `ADDOM.md`. You can read, create and edit them here.
- `History`: the user and assistant messages of the active thread.

ADDOM keeps no separate memory store. Long threads stay within the model's context through
compaction; see [Chat Guide](./chat-guide.md).

## Step-by-Step Tasks

### 1. Review Instructions
1. Open the `Memory` page and choose `Instructions`.
2. Pick a file. The order list shows which file takes precedence.
3. Edit and save. ADDOM uses the saved text on the next request.

You can also state a lasting rule in the chat, such as "always use tabs in this project". ADDOM saves
it to the right file in your words. Outside Full access it asks you to approve the change first.

### 2. Read Thread History
1. Open the `Memory` page and choose `History`.
2. Select a message to read it in full.

## Related References
- [Settings Reference](./settings-reference.md)
- [Workspace and Threads Guide](./workspace-threads-guide.md)
