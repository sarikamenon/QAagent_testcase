---
name: qa-context
description: Project-specific QA context — the roles, environments, test-case format, ID conventions, terminology, and known constraints for this product. Read before generating or reviewing test cases for this project so output matches the team's existing suite instead of a generic template.
---

# QA Context

**This file is a template. Fill it in for your project before the first real run.**

Everything here is the tribal knowledge a new QA engineer would need in week one and that no
requirement document states. The other QA skills describe *how* to test; this one describes *this
product*. Delete the guidance in italics as you replace each section.

---

## Product

*One paragraph: what the product does and who uses it. Enough that a test case author knows whether
"user cancels mid-workflow" is a realistic scenario or a made-up one.*

## Roles and permissions

*Every role, what it can do, and — more usefully — what it must never be able to do. Permission
tests are only as good as this table.*

| Role | Can | Cannot |
|---|---|---|
| | | |

## Environments

*Where tests run, what data each environment holds, and anything that behaves differently there.*

| Environment | URL | Test data | Notes |
|---|---|---|---|
| | | | |

## Test data conventions

*Named accounts, seeded records, reserved values, and anything that must never be used (real
customer data, production payment details, addresses that trigger real emails).*

## Test case format

*The columns your test-management tool expects, in order. If this differs from
[`config/default.json`](../../../config/default.json), update the config so generated workbooks
import cleanly — do not hand-edit every export.*

- ID convention: *e.g. `TC-<MODULE>-NNN`*
- Requirement ID convention: *e.g. `REQ-<MODULE>-NNN`, or the Jira key*
- Where cases live: *TestRail / Zephyr / Xray / a spreadsheet in `docs/`*

## Terminology

*Words this team uses that mean something specific, and the words to avoid. A test case that calls
a "session" an "appointment" reads as written by an outsider and gets rewritten.*

| Term | Means |
|---|---|
| | |

## Known constraints and quirks

*Things that will otherwise produce wrong test cases: features behind flags, a third-party sandbox
that cannot simulate failures, a job that runs nightly so same-day tests cannot assert on it, a
known-broken area with an open ticket.*

## Out of scope for generated tests

*Areas the team deliberately does not cover this way — performance, penetration testing, anything
requiring physical hardware. Saying so here stops each run from re-proposing them.*

## Regression-critical paths

*The flows that must be verified before every release, regardless of what changed. These are the
default `P0` set.*

1.
2.
3.
