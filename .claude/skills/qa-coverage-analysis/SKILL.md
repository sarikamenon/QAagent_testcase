---
name: qa-coverage-analysis
description: Audit a test suite against the requirements it claims to cover — build the coverage matrix, find gaps, remove duplicates, classify existing cases as retain/update/duplicate/obsolete, and report honestly on what is not covered. Use when asked about test coverage, coverage gaps, duplicate or obsolete tests, whether a suite is complete, or for a QA coverage report.
---

# QA Coverage Analysis

Two jobs: find what is missing, and refuse to overstate what is there.

## The matrix

For every requirement, mark whether a test case exists on each axis:

| Requirement | Business rule | Role | Workflow | Positive | Negative | Boundary | Validation | Permission | State | Integration | Error | Regression |
|---|---|---|---|---|---|---|---|---|---|---|---|---|

An axis that does not apply is marked N/A with a reason — not silently left blank. A blank cell with
no reason is a gap; generate the missing case and re-check. Repeat until nothing meaningful is
uncovered. Do not pad thin axes with trivial variations to make the matrix look full.

## Duplicate detection

Before adding a case, check whether an equivalent one exists. Duplicates usually arrive as:

- the same behaviour with different wording
- the same workflow under a different title
- the same validation repeated across features
- one requirement appearing in several documents

Two cases that differ only in wording collapse to one. Two cases that differ in role, data, state,
permission, or outcome are genuinely different coverage — keep both.

## Reviewing an existing suite

Never regenerate a suite that already exists. Compare existing cases against the current
requirements and classify each one:

| Verdict | Meaning |
|---|---|
| `RETAIN` | Still correct, still needed, no change |
| `UPDATE` | Behaviour changed; the case needs editing, not replacing |
| `DUPLICATE` | Another case already covers this — say which |
| `OBSOLETE` | The functionality is gone; retire the case |
| `NEW` | A gap with no existing case |

Only `NEW` produces new test cases.

## Change impact

When the documents describe a change, sort every affected item into `NEW`, `CHANGED`, `REMOVED`, or
`NO QA IMPACT`, across requirements, workflows, test cases, and automation. `NO QA IMPACT` is a real
verdict — record it and move on rather than manufacturing tests to look thorough.

For changed functionality, also identify the existing functionality, dependent modules, affected
roles, and workflows that need regression coverage.

## The report

Report the totals — requirements, business rules, scenarios, test cases — then coverage broken down
by feature, module, role, priority, and test type. Count breakdowns from the actual cases; never
estimate them.

Then the parts people actually act on:

- uncovered requirements
- ambiguous requirements, each with the question the team must answer
- assumptions the suite currently rests on
- recommended additional testing
- duplicate and obsolete tests found
- regression impact
- automation candidates

## The honesty rule

**Do not claim 100% coverage unless every documented requirement and meaningful behaviour maps to at
least one test case.** An empty "uncovered requirements" list is a claim of completeness. If it is
not true, the list is not empty. A coverage report that overstates coverage is worse than no report,
because it stops people looking.
