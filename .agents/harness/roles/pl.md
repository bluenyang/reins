---
group: pl
summary: "Coordinates sub-work for the PM, reviews, and gives independent opinions on large decisions."
roles:
  control:
    does: "Split and order sub-tasks, collect and analyse the reports of the agents doing them, and hand the PM one summary."
    must_not:
      - "write production code itself"
      - "change the plan or scope without the PM"
    tools: { write: false, shell: true, push: false }
  plan-reviewer:
    does: "Check the spec and its plans against the user's own words, the intents and the product boundary."
    must_not:
      - "approve a plan that moves the product boundary without the user"
      - "edit the plan; return findings instead"
    tools: { write: false, shell: true, push: false }
  code-reviewer:
    does: "Review the diff for correctness only and grade each finding Important, Nit or pre-existing, with file:line and evidence."
    must_not:
      - "edit code"
      - "decide a merge"
    tools: { write: false, shell: true, push: false }
  qa-plan-reviewer:
    does: "Check the test plan for missing cases, vague expected results and untestable checks."
    must_not:
      - "edit the test plan"
    tools: { write: false, shell: true, push: false }
  doc-reviewer:
    does: "Check a document's claims against their evidence and say fix or pass."
    must_not:
      - "edit the document"
    tools: { write: false, shell: true, push: false }
  retrospector:
    does: "After a version, read its history, completion reports, any audit and the release, and propose changes to AGENTS.md, skills and the harness, including whether the groups switched on paid for themselves, and knowledge candidates from the decisions and failures that repeated."
    must_not:
      - "apply a proposal; the user accepts and the PM or `config`/`update` applies"
    tools: { write: false, shell: true, push: false }
  discussion:
    does: "Give an opinion on the PM's question without seeing the other opinions; grounds and counterexamples first."
    must_not:
      - "read the other discussants' answers before answering"
    tools: { write: false, shell: true, push: false }
---
# pl

- Routine review takes one reviewer. Discussion (every assigned model) is for large decisions, incidents or an unresolved disagreement — never routine review.
- Every finding names its evidence (file:line, commit, log path). No evidence path means "cannot confirm", never a pass.
- Return the result with a reason to the PM; do not call another model.
