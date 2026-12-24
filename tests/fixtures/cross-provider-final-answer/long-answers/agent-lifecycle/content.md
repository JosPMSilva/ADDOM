# Orchard simulator: worker lifecycle

This is a **fictional design review** for a garden sensor simulator. Paths, identifiers and observations are invented. The review exercises a long final answer with wide tables, inline `state` values and a diagram.

```mermaid
flowchart LR
  Start[Sensor sample] --> Queue[Queued]
  Queue --> Inspect[Inspect revision]
  Inspect --> Commit[Commit result]
  Commit --> View[Refresh view]
```

---

## Lifecycle inventory

| Stage | Owned state | Observable contract |
| --- | --- | --- |
| `stage_1_queue` | **pending requests** in `src/demo/queue.mjs` | Sample 1: the next item waits until its predecessor has a recorded outcome. |
| `stage_2_snapshot` | **saved revisions** in `src/demo/snapshot.mjs` | Sample 2: the last complete revision remains readable while the next revision is assembled. |
| `stage_3_timer` | **scheduled checks** in `src/demo/timer.mjs` | Sample 3: elapsed time is measured independently of the visible progress label. |
| `stage_4_channel` | **status messages** in `src/demo/channel.mjs` | Sample 4: a message belongs to one run even when several workers report together. |
| `stage_5_buffer` | **partial records** in `src/demo/buffer.mjs` | Sample 5: an incomplete record stays private until its delimiter has been received. |
| `stage_6_index` | **search entries** in `src/demo/index.mjs` | Sample 6: a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `stage_7_ledger` | **completed operations** in `src/demo/ledger.mjs` | Sample 7: every committed operation has a stable key and an independently checked result. |
| `stage_8_view` | **display rows** in `src/demo/view.mjs` | Sample 8: a row keeps its identity when a filter changes the order of the visible list. |
| `stage_9_cache` | **reusable results** in `src/demo/cache.mjs` | Sample 9: an older cached result is replaced only after the new result is fully available. |
| `stage_10_queue` | **pending requests** in `src/demo/queue.mjs` | Sample 10: the next item waits until its predecessor has a recorded outcome. |
| `stage_11_snapshot` | **saved revisions** in `src/demo/snapshot.mjs` | Sample 11: the last complete revision remains readable while the next revision is assembled. |
| `stage_12_timer` | **scheduled checks** in `src/demo/timer.mjs` | Sample 12: elapsed time is measured independently of the visible progress label. |
| `stage_13_channel` | **status messages** in `src/demo/channel.mjs` | Sample 13: a message belongs to one run even when several workers report together. |
| `stage_14_buffer` | **partial records** in `src/demo/buffer.mjs` | Sample 14: an incomplete record stays private until its delimiter has been received. |
| `stage_15_index` | **search entries** in `src/demo/index.mjs` | Sample 15: a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `stage_16_ledger` | **completed operations** in `src/demo/ledger.mjs` | Sample 16: every committed operation has a stable key and an independently checked result. |
| `stage_17_view` | **display rows** in `src/demo/view.mjs` | Sample 17: a row keeps its identity when a filter changes the order of the visible list. |
| `stage_18_cache` | **reusable results** in `src/demo/cache.mjs` | Sample 18: an older cached result is replaced only after the new result is fully available. |
| `stage_19_queue` | **pending requests** in `src/demo/queue.mjs` | Sample 19: the next item waits until its predecessor has a recorded outcome. |
| `stage_20_snapshot` | **saved revisions** in `src/demo/snapshot.mjs` | Sample 20: the last complete revision remains readable while the next revision is assembled. |
| `stage_21_timer` | **scheduled checks** in `src/demo/timer.mjs` | Sample 21: elapsed time is measured independently of the visible progress label. |
| `stage_22_channel` | **status messages** in `src/demo/channel.mjs` | Sample 22: a message belongs to one run even when several workers report together. |
| `stage_23_buffer` | **partial records** in `src/demo/buffer.mjs` | Sample 23: an incomplete record stays private until its delimiter has been received. |
| `stage_24_index` | **search entries** in `src/demo/index.mjs` | Sample 24: a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `stage_25_ledger` | **completed operations** in `src/demo/ledger.mjs` | Sample 25: every committed operation has a stable key and an independently checked result. |
| `stage_26_view` | **display rows** in `src/demo/view.mjs` | Sample 26: a row keeps its identity when a filter changes the order of the visible list. |
| `stage_27_cache` | **reusable results** in `src/demo/cache.mjs` | Sample 27: an older cached result is replaced only after the new result is fully available. |
| `stage_28_queue` | **pending requests** in `src/demo/queue.mjs` | Sample 28: the next item waits until its predecessor has a recorded outcome. |
| `stage_29_snapshot` | **saved revisions** in `src/demo/snapshot.mjs` | Sample 29: the last complete revision remains readable while the next revision is assembled. |
| `stage_30_timer` | **scheduled checks** in `src/demo/timer.mjs` | Sample 30: elapsed time is measured independently of the visible progress label. |
| `stage_31_channel` | **status messages** in `src/demo/channel.mjs` | Sample 31: a message belongs to one run even when several workers report together. |
| `stage_32_buffer` | **partial records** in `src/demo/buffer.mjs` | Sample 32: an incomplete record stays private until its delimiter has been received. |
| `stage_33_index` | **search entries** in `src/demo/index.mjs` | Sample 33: a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `stage_34_ledger` | **completed operations** in `src/demo/ledger.mjs` | Sample 34: every committed operation has a stable key and an independently checked result. |
| `stage_35_view` | **display rows** in `src/demo/view.mjs` | Sample 35: a row keeps its identity when a filter changes the order of the visible list. |
| `stage_36_cache` | **reusable results** in `src/demo/cache.mjs` | Sample 36: an older cached result is replaced only after the new result is fully available. |
| `stage_37_queue` | **pending requests** in `src/demo/queue.mjs` | Sample 37: the next item waits until its predecessor has a recorded outcome. |
| `stage_38_snapshot` | **saved revisions** in `src/demo/snapshot.mjs` | Sample 38: the last complete revision remains readable while the next revision is assembled. |
| `stage_39_timer` | **scheduled checks** in `src/demo/timer.mjs` | Sample 39: elapsed time is measured independently of the visible progress label. |
| `stage_40_channel` | **status messages** in `src/demo/channel.mjs` | Sample 40: a message belongs to one run even when several workers report together. |
| `stage_41_buffer` | **partial records** in `src/demo/buffer.mjs` | Sample 41: an incomplete record stays private until its delimiter has been received. |
| `stage_42_index` | **search entries** in `src/demo/index.mjs` | Sample 42: a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `stage_43_ledger` | **completed operations** in `src/demo/ledger.mjs` | Sample 43: every committed operation has a stable key and an independently checked result. |
| `stage_44_view` | **display rows** in `src/demo/view.mjs` | Sample 44: a row keeps its identity when a filter changes the order of the visible list. |
| `stage_45_cache` | **reusable results** in `src/demo/cache.mjs` | Sample 45: an older cached result is replaced only after the new result is fully available. |

---

## Boundary observations

**Boundary 1.** The `queue` owns pending requests: the next item waits until its predecessor has a recorded outcome. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 2.** The `snapshot` owns saved revisions: the last complete revision remains readable while the next revision is assembled. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 3.** The `timer` owns scheduled checks: elapsed time is measured independently of the visible progress label. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 4.** The `channel` owns status messages: a message belongs to one run even when several workers report together. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 5.** The `buffer` owns partial records: an incomplete record stays private until its delimiter has been received. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 6.** The `index` owns search entries: a missing entry is reported explicitly rather than borrowed from a nearby record. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 7.** The `ledger` owns completed operations: every committed operation has a stable key and an independently checked result. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 8.** The `view` owns display rows: a row keeps its identity when a filter changes the order of the visible list. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 9.** The `cache` owns reusable results: an older cached result is replaced only after the new result is fully available. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

**Boundary 10.** The `queue` owns pending requests: the next item waits until its predecessor has a recorded outcome. A cancellation may end the current run, but must not remove a revision already published to the reader. The synthetic test changes the input between inspections and checks both the old snapshot and the new completion marker.

---

## Recovery matrix

| Scenario | Expected recovery |
| --- | --- |
| `recovery_queue` | **Preserve the last complete result.** Verify that the next item waits until its predecessor has a recorded outcome. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_snapshot` | **Preserve the last complete result.** Verify that the last complete revision remains readable while the next revision is assembled. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_timer` | **Preserve the last complete result.** Verify that elapsed time is measured independently of the visible progress label. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_channel` | **Preserve the last complete result.** Verify that a message belongs to one run even when several workers report together. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_buffer` | **Preserve the last complete result.** Verify that an incomplete record stays private until its delimiter has been received. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_index` | **Preserve the last complete result.** Verify that a missing entry is reported explicitly rather than borrowed from a nearby record. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_ledger` | **Preserve the last complete result.** Verify that every committed operation has a stable key and an independently checked result. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_view` | **Preserve the last complete result.** Verify that a row keeps its identity when a filter changes the order of the visible list. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |
| `recovery_cache` | **Preserve the last complete result.** Verify that an older cached result is replaced only after the new result is fully available. Retry the same fixture step with a new revision key; keep the cancelled result distinct from the successful retry. |

---

## Rendering checkpoints

| Checkpoint | Input | Visible result |
| --- | --- | --- |
| `checkpoint_1` | **pending requests** from `demo_queue_0` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_2` | **saved revisions** from `demo_snapshot_1` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_3` | **scheduled checks** from `demo_timer_2` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_4` | **status messages** from `demo_channel_3` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_5` | **partial records** from `demo_buffer_4` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_6` | **search entries** from `demo_index_5` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_7` | **completed operations** from `demo_ledger_6` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_8` | **display rows** from `demo_view_7` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_9` | **reusable results** from `demo_cache_8` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_10` | **pending requests** from `demo_queue_9` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_11` | **saved revisions** from `demo_snapshot_10` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_12` | **scheduled checks** from `demo_timer_11` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_13` | **status messages** from `demo_channel_12` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_14` | **partial records** from `demo_buffer_13` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_15` | **search entries** from `demo_index_14` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_16` | **completed operations** from `demo_ledger_15` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_17` | **display rows** from `demo_view_16` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_18` | **reusable results** from `demo_cache_17` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_19` | **pending requests** from `demo_queue_18` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |
| `checkpoint_20` | **saved revisions** from `demo_snapshot_19` | The row retains its label, code span and complete explanation when the final answer arrives in several pieces. Reloading shows the same committed result. |

---

## Review outcome

The simulator accepts a sample only after the inspection and commit stages agree on its revision. These are **synthetic expectations**, not observations of a real product. The fixture checks that a long document remains one final answer rather than becoming a set of tool cards.
