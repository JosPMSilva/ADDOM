## Orchard simulator: sample browser

This **synthetic interface review** describes a fictional sample browser. Its long labels, tables and lists test final-document rendering. The imagined `sample_id` identifies a garden reading; none of the rows comes from a saved conversation.

---

## Navigation summary

| Control | Behavior |
| --- | --- |
| `browse_queue` | **pending requests** are shown in stable order. Confirm that the next item waits until its predecessor has a recorded outcome. The reader can move away and return without changing the selected sample. |
| `browse_snapshot` | **saved revisions** are shown in stable order. Confirm that the last complete revision remains readable while the next revision is assembled. The reader can move away and return without changing the selected sample. |
| `browse_timer` | **scheduled checks** are shown in stable order. Confirm that elapsed time is measured independently of the visible progress label. The reader can move away and return without changing the selected sample. |
| `browse_channel` | **status messages** are shown in stable order. Confirm that a message belongs to one run even when several workers report together. The reader can move away and return without changing the selected sample. |

---

## Visible row contracts

| Row | State | Display expectation |
| --- | --- | --- |
| `sample_1` | **pending requests** / `queue` | The browser checks that the next item waits until its predecessor has a recorded outcome. |
| `sample_2` | **saved revisions** / `snapshot` | The browser checks that the last complete revision remains readable while the next revision is assembled. |
| `sample_3` | **scheduled checks** / `timer` | The browser checks that elapsed time is measured independently of the visible progress label. |
| `sample_4` | **status messages** / `channel` | The browser checks that a message belongs to one run even when several workers report together. |
| `sample_5` | **partial records** / `buffer` | The browser checks that an incomplete record stays private until its delimiter has been received. |
| `sample_6` | **search entries** / `index` | The browser checks that a missing entry is reported explicitly rather than borrowed from a nearby record. |
| `sample_7` | **completed operations** / `ledger` | The browser checks that every committed operation has a stable key and an independently checked result. |
| `sample_8` | **display rows** / `view` | The browser checks that a row keeps its identity when a filter changes the order of the visible list. |
| `sample_9` | **reusable results** / `cache` | The browser checks that an older cached result is replaced only after the new result is fully available. |
| `sample_10` | **pending requests** / `queue` | The browser checks that the next item waits until its predecessor has a recorded outcome. |
| `sample_11` | **saved revisions** / `snapshot` | The browser checks that the last complete revision remains readable while the next revision is assembled. |
| `sample_12` | **scheduled checks** / `timer` | The browser checks that elapsed time is measured independently of the visible progress label. |
| `sample_13` | **status messages** / `channel` | The browser checks that a message belongs to one run even when several workers report together. |
| `sample_14` | **partial records** / `buffer` | The browser checks that an incomplete record stays private until its delimiter has been received. |
| `sample_15` | **search entries** / `index` | The browser checks that a missing entry is reported explicitly rather than borrowed from a nearby record. |

---

## Keyboard checks

- **Check 1:** Focus the `sample_1` row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.
- **Check 2:** Focus the `sample_2` row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.
- **Check 3:** Focus the `sample_3` row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.
- **Check 4:** Focus the `sample_4` row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.
- **Check 5:** Focus the `sample_5` row and move to its next control. Keep the selected label readable; dismissing a menu returns focus to the control that opened it, without selecting another sample.

## Empty and loading states

- **State 1:** The `queue` view explains what is waiting. An empty result remains distinct from an unfinished query. The browser keeps the query text and selected scope while a new synthetic response is prepared.
- **State 2:** The `snapshot` view explains what is waiting. An empty result remains distinct from an unfinished query. The browser keeps the query text and selected scope while a new synthetic response is prepared.
- **State 3:** The `timer` view explains what is waiting. An empty result remains distinct from an unfinished query. The browser keeps the query text and selected scope while a new synthetic response is prepared.
- **State 4:** The `channel` view explains what is waiting. An empty result remains distinct from an unfinished query. The browser keeps the query text and selected scope while a new synthetic response is prepared.

---

## Review checklist

| Case | Acceptance observation |
| --- | --- |
| `case_1_channel` | **status messages** retain their identity. Verify that a message belongs to one run even when several workers report together. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_2_buffer` | **partial records** retain their identity. Verify that an incomplete record stays private until its delimiter has been received. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_3_index` | **search entries** retain their identity. Verify that a missing entry is reported explicitly rather than borrowed from a nearby record. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_4_ledger` | **completed operations** retain their identity. Verify that every committed operation has a stable key and an independently checked result. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_5_view` | **display rows** retain their identity. Verify that a row keeps its identity when a filter changes the order of the visible list. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_6_cache` | **reusable results** retain their identity. Verify that an older cached result is replaced only after the new result is fully available. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_7_queue` | **pending requests** retain their identity. Verify that the next item waits until its predecessor has a recorded outcome. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_8_snapshot` | **saved revisions** retain their identity. Verify that the last complete revision remains readable while the next revision is assembled. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_9_timer` | **scheduled checks** retain their identity. Verify that elapsed time is measured independently of the visible progress label. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_10_channel` | **status messages** retain their identity. Verify that a message belongs to one run even when several workers report together. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_11_buffer` | **partial records** retain their identity. Verify that an incomplete record stays private until its delimiter has been received. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |
| `case_12_index` | **search entries** retain their identity. Verify that a missing entry is reported explicitly rather than borrowed from a nearby record. Reopening the browser preserves the last chosen row, and the final answer keeps this entire explanation in one table cell. |

The browser review is an **invented fixture**, with no claims about a shipped application. The lists and tables deliberately span many lines so partial streaming, completion and reload all exercise the same Markdown document.
