# Compaction storage goldens

These files pin the provider request bytes that compaction storage must not change. `tests/integration/compaction-storage-goldens.test.mjs` and `tests/integration/compaction-storage-long-chain-goldens.test.mjs` compare against them.

| File | Content | Routes |
|---|---|---|
| `provider-requests.json` | 5 scenarios | `openai_responses`, `openai_account`, `anthropic`, `deepseek_chat_completions`, `ollama` |
| `long-chain-requests.json` | 10 chain points | the same five |

## Correction of the `openai_account` baseline

The `openai_account` entries first committed in `f46114a32` and `dc423d810` were captured from a working tree holding unfinished account engine changes, not from the commit they were added in. They therefore failed on a clean checkout of `dc423d810` and of `7ddfb2d67`.

Only those 15 `wire` values were replaced. The other four routes, every other field, the scenarios and the assertions are byte-identical.

**Source of the corrected values:** an isolated clean checkout of `dc423d810d43aa0322643f7f1e05ce2469f56a2b`, using its own test files with `ADDOM_UPDATE_GOLDENS=1`. The wire values were then spliced into the original files, so nothing else could change.

| File | Original SHA-256 | Corrected SHA-256 | `wire` values changed |
|---|---|---|---|
| `provider-requests.json` | `a65a8b4f38c3ba075603d2e553f5889fcc4d1340dc63435978eb8a6d5afec08f` | `bd51d84cb3337e0a5de7126f954d68f3028eebbc3943a7d19629dbee87dd4792` | 5 |
| `long-chain-requests.json` | `b2f7dd4121e9e51de9be77e359fd0d44cef9b4ad40474c2ba4a431de5152ad5b` | `be6a0c5aa95ef967b7aaadafb1deef1922b0f9d5cbef3ca2c5af81f02df83ea4` | 10 |

The original bytes stay available from git at `7ddfb2d67`.

## Account engine update (approved)

The earlier bytes contained four payload changes from the unfinished account engine work. The correction above did not approve them:

1. The answering preamble is removed.
2. The transcript label becomes `Conversation transcript (background context, not a new request):`.
3. The current request moves into its own input item.
4. The end of the transcript is trimmed.

That work landed in the commit that carries this section ("feat(compaction): ADDOM engine on the OpenAI account route"), with the owner's explicit authorization for this golden update.

- **Validated:** all 15 changed `openai_account` `wire` values equal the corrected baseline after exactly these four changes, with nothing else different. The other four routes, every other field, the scenarios and the assertions are byte-identical.
- **Source:** an isolated clean checkout of that commit's code (before this fixture change was added), using its own test files with `ADDOM_UPDATE_GOLDENS=1`.
- **Result:** the files are again the first-committed bytes, since those were captured from the same work.

| File | Before (corrected baseline) | After |
|---|---|---|
| `provider-requests.json` | `bd51d84cb3337e0a5de7126f954d68f3028eebbc3943a7d19629dbee87dd4792` | `a65a8b4f38c3ba075603d2e553f5889fcc4d1340dc63435978eb8a6d5afec08f` |
| `long-chain-requests.json` | `be6a0c5aa95ef967b7aaadafb1deef1922b0f9d5cbef3ca2c5af81f02df83ea4` | `b2f7dd4121e9e51de9be77e359fd0d44cef9b4ad40474c2ba4a431de5152ad5b` |

## Checkpoint wording in ADDOM's own terms (2026-11-12)

The checkpoint message, its tags, the kept-message labels and the summary headings were rewritten in ADDOM's own words. Only that text changed in every route's bytes. Captured with `ADDOM_UPDATE_GOLDENS=1` in the commit that carries this section.

| File | After |
|---|---|
| `provider-requests.json` | `4b2cf1ef4bffc0e8423136f0bd52b18d79dbeb9f27cdd9b9decf64273b300bf4` |
| `long-chain-requests.json` | `36e1ac5e5134ff6ba6406df29c1e31d9e909f372b27399b3a954834cbca8da39` |

## Recall sentence and search query (2026-11-12)

The checkpoint preamble gained one sentence (the earlier messages are stored in full, and read_tool_result with a query alone searches them), and the read_tool_result description names the search. Only that text changed in every route. Captured with `ADDOM_UPDATE_GOLDENS=1` in the commit that carries this section.

| File | After |
|---|---|
| `provider-requests.json` | `6b3eeeb317381f7c5a060c28e243f0f8ba8dac4c17b18c86fa9d95daf4c5aedf` |
| `long-chain-requests.json` | `2d0f2286f9aaabbb7ce3fb6ca53866b7ea1a86618921b43b540bc32df199057d` |

## Archive catalog removed (2026-11-12)

The archived-sources row and its deltas left every request; a search of the summarized conversation names those ids instead. With the row gone, routes whose envelopes became equal are stored as "same as" another route. Every envelope equals the previous capture with the catalog rows taken out. Captured with `ADDOM_UPDATE_GOLDENS=1` in the commit that carries this section.

| File | After |
|---|---|
| `provider-requests.json` | `6173e489cb174f314f7b2e1cd2b7f2152594d597605446e50c1c071d01919325` |
| `long-chain-requests.json` | `a120bdaad58a517ab6c12934d3ab6c37f8956b9d600124607b9056ef4127b81c` |

## Search tool named in the preamble (2026-11-12)

The search moved from `read_tool_result` to its own `search_conversation` tool, and the preamble sentence now says to call it for a detail the summary left out. Only that sentence changed in every route. Captured with `ADDOM_UPDATE_GOLDENS=1` in the commit that carries this section.

| File | After |
|---|---|
| `provider-requests.json` | `1e7e45c9165b7fed7eb9a02b179612d020e68e4ddc8b7599c6dcaa80684a71ca` |
| `long-chain-requests.json` | `c0738032a4677dd26881d453c7fa4a160d6a2c9e27365163acf2ed1df01eb50d` |

## Merge condensation rule and kept-tail message cap (2026-12-07)

Two intentional compaction updates changed recorded request bytes:

1. `MERGE_LENGTH_RULE` in `src/main/chat/continuity/summary-call.mjs` tightened merge condensation guidance (dropping per-module implementation details of completed milestones and retaining active architectural choices, constraints, and invariants).
2. `keptTailStart` in `src/main/chat/continuity/kept-tail.mjs` bounded the kept tail with `KEPT_TAIL_MAX_MESSAGES` (24 replayed entries) and envelope-margin alignment (`keptTailRawAllowance`), trimming long clipped-output tails in `provider-requests.json`.

Captured with `ADDOM_UPDATE_GOLDENS=1`.

| File | After |
|---|---|
| `provider-requests.json` | `d2a8e7f9d75d34e9062af4a272f1d04a44dcff31bfd72bbe9663ec8a8da5128f` |
| `long-chain-requests.json` | `924235dfc6ca0741cd787165762a2d168ac115224f7f445542caea3a99506377` |

## Rules

- Never regenerate these files to make a test pass.
- Change a route's bytes only with a stated reason, in the commit that intentionally changes them, and leave the other routes untouched.
- Capture from a clean checkout of a commit, never from a working tree.
