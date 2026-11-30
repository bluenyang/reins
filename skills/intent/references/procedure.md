# intent — step by step

For a model with a small context: do one step at a time and write down what you found before the next.

## Steps
1. Name the idea in one line, in the person's words. Pick a slug: two or three lowercase words joined by
   hyphens (`offline-export`).
2. Search before you ask. Run, and keep only the lines that matter:
   - `ls .loctx/intent/` — is there a note on the same idea? If so, update that note instead of a new one.
   - `grep -n -i '<keyword>' docs/ROADMAP.md .loctx/ROADMAP.local.md`
   - `grep -l 'decisions:.*<keyword>' .loctx/history/* .agents/knowledge/*`
   - `grep -rl '<keyword>' .agents/spec/` and the code paths the idea touches.
3. Judge the idea against what you found. Write one of:
   - "holds up" — nothing contradicts it;
   - "already there" — name the file;
   - "conflicts with <decision file>" — quote the decision;
   - "cheaper way" — describe the other option and what it gives up.
   If it is not "holds up", tell the person and offer the other option before you ask anything else.
4. Draft the questions the files did not answer. At most one per heading, each with a proposed answer:
   why, what, how, the end (what done looks like, what is left out).
5. Ask them in one message. Wait for the answers.
6. Write the note (format below). Use today's date in the file name.
7. When the person settles it: set `status: adopted`, add one line under the version in
   `docs/ROADMAP.md` (and the other language edition, if there is one), and say which line you added.
   When they let it go: set `status: dropped`. Never delete a note.

## The note: `.loctx/intent/<YYYY-MM-DD>_<slug>.md`
```markdown
---
slug: offline-export
date: 2026-12-01
status: idea
---
## 아이디어
Export the month's report without a network. (the person, 2026-12-01)
## 왜
Field staff have no signal on site. (the person)
## 무엇을, 어떻게, 결국 어떻게 되어야 하나
- 무엇: a "save as file" button on the report screen.
- 어떻게: my reading — reuse the PDF renderer of the print view.
- 결국: the same report as online, opened from the phone's files.
## 조사한 것
- docs/ROADMAP.md: no export item yet.
- .agents/knowledge/2026-10-02_no-native-plugins.md: no native plugins — the renderer must stay in JS.
## 다른 안
- Cache the last report in the app instead: less work, but no file to share.
## 질문과 답
- Q: one month or a chosen range? — A: one month for now. (the person)
```

## Handing the research to another model
When the delegation table gives `executor/researcher` a model, send it a task like this and keep the task
and the answer under `.loctx/reports/<version>/`:
```markdown
# task: research for intent offline-export
goal: find what already exists about exporting reports without a network
read: docs/ROADMAP.md, .loctx/ROADMAP.local.md, .agents/knowledge/, src/report/
do not: write files, change code, fetch beyond the listed paths
return: a list of findings, each with file:line, and anything you guessed marked "guess"
```
