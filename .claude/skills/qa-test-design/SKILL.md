---
name: qa-test-design
description: Design test cases from requirement documents — the dimensions to sweep (positive, negative, boundary, validation, permission, state, workflow, data, integration, date/time, search, error handling), the quality bar every case must meet, and the rules against over-generating. Use when writing or reviewing test cases, test scenarios, or a test suite from a PRD, BRD, user story, acceptance criteria, API spec, or change request.
---

# QA Test Design

The full doctrine lives in [`src/prompts/qaSystemPrompt.js`](../../../src/prompts/qaSystemPrompt.js) —
that file is what the CLI sends to Claude, and it is the source of truth. This skill is the
working version for interactive use. If the two disagree, the prompt file wins.

## The question to ask

Not "what test case can I write from this sentence?" but:

> What could go wrong here, who can do it, under what conditions, with what data,
> in what states, under what business rules, what happens when it fails, and what
> else is affected?

Requirements become test cases by decomposition, not transcription. One requirement
routinely produces eight to twenty cases.

## Sweep these dimensions per feature

| Dimension | Look for |
|---|---|
| Positive | Valid input, valid user, valid state, valid permissions |
| Negative | Invalid/missing input, unauthorized access, invalid state, failed dependency, wrong sequence |
| Boundary | min, max, min−1, max+1, zero, empty, null, the exact limit — only where a limit is documented or implied |
| Validation | Required/optional, format, length, special characters, whitespace, duplicates, case, wrong type |
| Permission | Who can, who cannot, what each role sees/edits/deletes, direct URL and API access |
| State | Valid transitions, invalid transitions, repeats, unauthorized transitions, behaviour after terminal states |
| Workflow | Happy path, alternate path, cancel, back, retry, interruption, refresh, duplicate submit, recovery |
| Data | Create, read, update, delete, persistence, consistency, duplicates, relationships, dependent records |
| Integration | Success, failure, timeout, invalid/missing response, retry, duplicate request, partial failure, mismatch |
| Date/time | Past, present, future, boundary dates, timezone, overlap, start/end order, midnight |
| Search/filter/sort | Exact, partial, none, many, combined filters, cleared filters, both sort directions, pagination edges |
| Error handling | Expected error, message text, API error, server error, timeout, retry, recovery, user-visible state |

Add UI dimensions (visibility, labels, defaults, modals, disabled/loading/empty states) and API
dimensions (method, auth, params, status, schema, pagination) only where the documents describe them.
Do not invent an API contract or a visual requirement that is not written down.

**Screenshots and mockups are UI specifications.** Test what is visible in them — fields, labels,
buttons, error text, disabled and empty states. A screenshot shows exactly one state; the others
have to come from a document before you can test them. Anything you infer about the behaviour
behind an image is `QA-derived`, never `Explicit requirement`.

## The quality bar

Every case is independent, reproducible, specific, measurable, traceable, and executable by a QA
engineer who has never seen the product.

- **Bad:** "Verify deactivation works."
- **Good:** "Verify that an Admin can deactivate an active therapist and the status changes to
  Inactive after confirmation."

Expected results describe observable behaviour and never restate the step.

- **Bad:** "System works correctly."
- **Good:** "Status changes from Active to Inactive and persists after page refresh."

Name concrete test data — role, entity, values, pre-existing state. No meaningless random data.

## Priority (risk, not enthusiasm)

`P0` release blocker · `P1` high · `P2` medium · `P3` low.

P0/P1 is earned by authentication, authorization, data loss, money, core workflows, high-impact
integrations, and security-relevant behaviour. A suite where everything is P0 has no priorities.

## Mark the basis of every case

`Explicit requirement` · `Strongly implied` · `QA-derived` · `Assumption`.

Anything not stated in the documents is QA-derived or an Assumption — never Explicit. An assumption
presented as a documented requirement is the one failure mode that costs a team real trust.

## Do not over-generate

Maximum coverage is not maximum row count. Skip duplicate cases, trivial variations, arbitrary data
combinations, and irrelevant performance, security, or browser-matrix tests. If two cases differ only
in wording, keep one. If they differ in role, data, state, permission, or outcome, keep both.

## When the document is unclear

Do not silently invent behaviour. Write the safest case the documentation actually supports, and
raise a clarification question alongside it. See [qa-coverage-analysis](../qa-coverage-analysis/SKILL.md)
for how open questions are reported.

## Project specifics

Roles, environments, the test-case format this team uses, and known constraints belong in
[qa-context](../qa-context/SKILL.md). Read it before writing cases for this project.
