---
description: Audit an existing test suite against the requirements it claims to cover
argument-hint: <requirements-path> <test-suite-path>
allowed-tools: Read, Glob, Grep, Task, Skill
---

Audit test coverage.

- Requirements: **$1**
- Existing test suite: **$2**

Full arguments: $ARGUMENTS

## What to do

If either path is missing, ask — and check for the obvious locations first (`docs/`, `tests/`,
`qa/`, a spreadsheet exported from TestRail or Zephyr) so the question is "is it here?" rather than
"where is it?".

Delegate to the `qa-coverage-analyzer` subagent with both paths. Tell it to read the existing suite
in full, including automation code and older test plans if they are in scope — a gap that is already
covered by an automated test is not a gap, and reporting it as one costs trust.

## Before you report back

The finding that matters is what is *missing*, so sanity-check the audit:

- If the gap list is empty, that is a claim of full coverage. Verify it against two or three
  requirements picked at random before repeating it.
- If every requirement maps neatly to exactly one case, the matrix was probably drawn to fit the
  tests. Look again at negative, permission, and state axes specifically.
- Distinguish a genuinely uncovered requirement from one covered under a different name.

Report gaps ranked by risk, duplicates and obsolete tests with the case that supersedes them, and
the requirements that cannot be covered until someone answers a question. Lead with the ranked gaps —
that is the list the team will work from.
