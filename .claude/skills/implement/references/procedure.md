# implement — step by step

For a model with a small context: one step at a time; keep a short running note of what you did.

## Steps
1. `git switch <default> && git pull`, then `git switch -c <type>/<topic>` (`feat/offline-export`).
2. Read the agreed plan. Take its files in order. For each file: read it, change it, run the narrowest
   check that covers it (one test file, the type check).
3. Before each commit, ask: can this commit be reverted without breaking other work that already works?
   If not, keep going until it can. Commit with `type(scope): title` and name the plan and `R-n`:
   `feat(report): PDF export from the print renderer (spec 031 plan 1, R-1)`.
4. Let the hooks run the gates. If a gate fails, read the output, fix the cause, commit again. Never pass
   `--no-verify`, never pipe a check so its exit code is lost.
5. If you have to do something the plan does not say, edit the plan file (`## 바꿀 파일과 순서`), and write
   one line to the person: "Departing from plan 1: <what> because <why>."
6. If the same thing fails twice for the same cause, stop and write down what you tried; ask for help.
7. Run the plan's verification commands. Save each raw output to the path the plan names.
8. `git push -u origin <type>/<topic>`, then open the pull request (for example `gh pr create`).
9. Get the first review (the `review` skill). Fix what it says is Important.
10. Write the completion report (format below) to the person and into the pull request body. Stop: the
    person checks the report, merges and releases.

## The completion report
```markdown
## What changed
- PDF export of a month's report (R-1, R-2).
## Structure
- `src/report/print.ts` renders to bytes; `src/report/export.ts` saves them.
## Departures from the plan
- Added `src/report/name.ts` for the file name (threat in plan 1), not in the file list.
## Verification
- `pnpm test report`: 14 passed — `.loctx/reports/1.4.0/plan-1/test.log`
## Review
| finding | fix | proof or re-review |
|---|---|---|
| Important: month 0 accepted (`export.ts:12`) | range check | `test/report/export.test.ts` "rejects month 0" passes |
```
For a fast-lane change, put "fast lane" as the first line and skip "Departures from the plan".

## Handing a unit to another model
When `implementer/code` (or `qa`, `doc`) has a model, send it one unit at a time:
```markdown
# task: plan 1, steps 1-2
goal: <the plan's step, copied>
read: the agreed plan .agents/spec/031_offline-export/plan.md, src/report/print.ts
decisions: one month only; file names from digits only
do not: touch files outside the list, push, merge, change the gates
return: the commits made (hash, title), the commands run and their raw output paths, every guess marked "guess"
```
Keep the task and the answer under `.loctx/reports/<version>/`. Check its commits yourself before the
next unit.
