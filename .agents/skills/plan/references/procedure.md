# plan — step by step

For a model with a small context: do one step at a time and write down what you found before the next.

## Steps
1. Read the spec. List its `R-n` and `D-n`.
2. Decide how many plans. One plan is one pull request: it can be reviewed on its own and merged without
   the others breaking the build. A small spec has one plan (`plan.md`); otherwise `plan-1.md`,
   `plan-2.md`, … in the order they are built.
3. For each plan, write `from:` — the `R-n` and `D-n` it serves. Every `R-n` must be in some plan; say so
   if one is not.
4. List the files to change, in order, each with one line on what changes. Read each file first; do not
   list a file you have not opened.
5. Write the risks: what could break, and how you would notice (a test, a log, a command).
6. Write the threats: how the change could be misused or bypassed, and what limits it.
7. Write the verification: the exact commands, what passing looks like, and where the raw output goes
   (`.loctx/reports/<version>/`). A check without a command is not a check.
8. Write what the person should watch: the two or three places where your judgement could be wrong.
9. Show the person a summary of each plan (three to five lines) and ask: "Is this plan right?"
10. When they confirm, add `agreed: { at: <today>, words: "<their words, exactly>" }` to the front matter,
    set the spec's `status: in-progress`, and commit. If they ask for changes, change the plan and ask
    again. Never write `agreed` from your own words.

## The plan: `.agents/spec/<NNN>_<slug>/plan.md`
```markdown
---
spec: "031"
plan: 1
title: PDF export from the print renderer
from: R-1, R-2, D-1
agreed: { at: 2026-12-02, words: "좋아요, 진행" }
---
# plan 1 — PDF export from the print renderer

## 바꿀 파일과 순서
1. `src/report/print.ts`: split rendering from the print call so it can return bytes.
2. `src/report/export.ts` (new): save the bytes as `<month>.pdf` through the file API.
3. `test/report/export.test.ts` (new): the figures of a fixture month match the online report.
## 위험
- The print view changes too: the existing print test must still pass.
## 위협
- A crafted month name writes outside the download folder: the name is built from digits only.
## 검증
- `pnpm test report` passes; raw output to `.loctx/reports/1.4.0/plan-1/test.log`.
## 사람이 볼 점
- Whether the file name format is what the office expects.
```

## Handing a review of the plan to another model
When `pl/plan-reviewer` has a model, send it the spec and the plan, and ask: "Does every R-n have a plan?
Does each verification have a command? List gaps with the line they concern." Keep the task and the
answer under `.loctx/reports/<version>/`.
