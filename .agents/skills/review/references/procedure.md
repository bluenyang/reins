# review — step by step

For a model with a small context: the reviewer reads the diff only; the author handles the findings.

## Steps

### Preparing the request (the author)
1. `git diff --stat <default>...HEAD > .loctx/reports/<version>/review-<n>.stat`
2. `git diff <default>...HEAD > .loctx/reports/<version>/review-<n>.diff`
3. Write the request (format below) with the paths of those two files and the `R-n` the work serves. Do
   not add the conversation or your own opinion of the code.
4. Send it to the reviewer in the delegation table (single mode: a fresh subagent of your own model). Keep
   the request and the answer under `.loctx/reports/<version>/`.

```markdown
# review request: spec 031 plan 1
diff: .loctx/reports/1.4.0/review-1.diff
stat: .loctx/reports/1.4.0/review-1.stat
serves: R-1 a month's report saves as one PDF without a network; R-2 same figures as online
look at: correctness only
return: one line per finding — grade (Important | Nit | Pre-existing), file:line, what is wrong, evidence
```

### Reviewing (the reviewer)
1. Check that the files in the diff match the stat list. If one is missing, return that and stop.
2. Read the diff file by file. For each problem, ask: does this change make the code behave wrongly?
   - yes, and the diff caused it: **Important**;
   - yes, but it was there before the diff: **Pre-existing**;
   - no, it is style, naming or a better way: **Nit**.
3. Give evidence for each finding: file:line and, where you can, a command and its output. Without
   evidence write "cannot confirm".
4. Return the list. Do not fix anything.

### Handling the findings (the author)
1. Each Nit and Pre-existing finding: write a note in `.loctx/intent/`; do not fix it here.
2. Each Important finding: fix it, then pick its proof —
   - a reproduction test that fails before the fix and passes after;
   - the error no longer appears (the command and its output);
   - a grep that shows the pattern is gone;
   - the edit stays within the flagged lines.
3. No proof fits (behaviour outside the fix changed, a design was chosen, it cannot be reproduced, or it is
   in authentication, permissions, secrets, migrations, money and figures, or anything irreversible):
   send only the changed part for one more review.
4. An Important finding still there after that: report to the person and stop.
5. Add the table to the pull request body:

| finding | fix | proof or re-review |
|---|---|---|
| Important: month 0 accepted (`export.ts:12`) | range check | test "rejects month 0" passes |
| Important: renderer state shared between calls (`print.ts:40`) | new instance per call | re-review: no finding |
