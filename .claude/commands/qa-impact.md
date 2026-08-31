---
description: Work out the QA impact of a change and what needs retesting
argument-hint: <change-doc-path | ticket | branch>
allowed-tools: Read, Glob, Grep, Task, Skill, Bash(git log:*), Bash(git diff:*), Bash(git status:*)
---

Work out the QA impact of: **$ARGUMENTS**

## What to do

The argument may be a release-notes or change-request file, a ticket reference, a branch name, or
nothing at all. If nothing was given, check for uncommitted work and recent commits and ask whether
that is the change in question — do not assume.

Delegate to the `qa-impact-analyzer` subagent. Give it both sources of truth where they exist:

- the change description (what the team *intended*), and
- the actual diff (what *changed*)

Tell it explicitly when only one of the two is available, so it can scope its confidence accordingly.

## Before you report back

- If the description and the diff disagree, that is the most important thing in the answer. Say so
  first — it usually means either an undocumented change or a change that did not land.
- Push back on a "retest everything" answer. If the blast radius really is that wide, the reason
  should be nameable in one sentence.
- Push back on an empty one too. A change with genuinely no QA impact is possible, but it should be
  argued, not assumed.

Report: what changed in QA terms, the blast radius and why each item is on it, which existing tests
to retain / update / retire, the regression set ordered by risk, new coverage needed, and what could
not be determined.
