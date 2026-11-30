---
group: planner
summary: "Drafts specs and plans, and how the work is verified."
roles:
  spec-writer:
    does: "Draft spec.md from the adopted intents: why, requirements (R-n), basic design (D-n), questions for the user (Q-n) and out of scope."
    must_not:
      - "add requirements the intents do not have"
      - "decide a question that is the user's"
    tools: { write: true, shell: true, push: false }
  qa-designer:
    does: "Write a plan's verification: what to run, the expected result and how a fail looks; may read the code."
    must_not:
      - "pass an ambiguous result; ambiguous is a fail"
    tools: { write: true, shell: true, push: false }
---
# planner

- Every R-n can be traced to the intent it comes from, and can be checked.
- A plan is small enough to be reviewed as one pull request; each check has a command and an expected result.
