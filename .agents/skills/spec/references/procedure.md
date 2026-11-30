# spec — step by step

For a model with a small context: do one step at a time and write down what you found before the next.

## Steps
1. List the intents the work comes from: `grep -l 'status: adopted' .loctx/intent/*.md`. Read each. Write
   down which ones belong to this work and which do not, with one reason each.
2. Pick the number: the next free `NNN` in `ls .agents/spec/`. Pick a slug.
3. Read what the work touches, one file at a time: the code paths, the specs and plans before it, the
   knowledge entries found with `grep -l 'decisions:.*<keyword>' .loctx/history/* .agents/knowledge/*`.
   Note every decision the work would reverse.
4. Write the head: why (the problem in the person's words, quoted), and the rejected alternatives, each
   with why it was left.
5. Write the requirements `R-1`, `R-2`, …: each is one thing that must hold when the work is done, and can
   be checked by a command, a test or a reading of one file. Not "fast", but "the export finishes within
   5 seconds for a month of data".
6. Write the basic design `D-1`, `D-2`, …: the decisions the plans build on — data shapes, file paths,
   names, boundaries. Each says which `R-n` it serves.
7. Write the questions `Q-1`, `Q-2`, … for what only the person can decide: the options, and your proposal
   with its reason.
8. Write what is out of scope.
9. Show the person: five lines of summary, then the questions. Write each answer under its `Q-n` with the
   person's words and the date.
10. Commit `.agents/spec/<NNN>_<slug>/spec.md` with `status: draft`.

## The spec: `.agents/spec/<NNN>_<slug>/spec.md`
```markdown
---
id: "031"
slug: offline-export
version: 1.4.0
status: draft
intents: [2026-12-01_offline-export]
---
# Offline export of the monthly report

## 왜
Field staff have no signal on site and cannot open the report. ("현장에서는 신호가 없어요" — the person)

**버린 대안.**
- Cache the last report in the app: nothing to share with the office.

## 요구
### R-1 A month's report saves as one PDF file without a network
### R-2 The file has the same figures as the online report

## 기초 설계
**D-1 Renderer.** Reuse the print view's PDF renderer (`src/report/print.ts`); R-1, R-2.

## 사용자에게 물을 것
- **Q-1 Range** — one month (proposed) or a chosen range? Answer: "한 달이면 돼요" (2026-12-02).

## 범위 밖
- Export of other screens.
```

## Handing the draft to another model
When `planner/spec-writer` has a model, send it a task like this (keep it and the answer under
`.loctx/reports/<version>/`), then check its draft against steps 4–8 yourself:
```markdown
# task: draft spec 031 offline-export
goal: write the spec draft in the format of .agents/harness/templates/spec.md
read: .loctx/intent/2026-12-01_offline-export.md, src/report/, .agents/knowledge/2026-10-02_no-native-plugins.md
decisions: one month only (the person, 2026-12-02)
do not: add requirements the intent does not have, change code
return: the full text of spec.md; mark every guess "guess"
```
