---
name: qa-requirement-analysis
description: Read requirement documents like a QA architect before writing any tests — extract features, actors, entities, business rules, workflows, states, and dependencies, then decompose each requirement into independently testable behaviours with traceable IDs. Use when analysing a PRD, BRD, user story, acceptance criteria, spec, or change request, or when asked what is testable in a document.
---

# QA Requirement Analysis

Runs before test design. Its output is an inventory another QA engineer can check, not prose.

## 1. Read everything first

The input may be a PRD, BRD, user stories, acceptance criteria, specs, API docs, UI specs, workflow
docs, architecture docs, existing test plans, existing test cases, release notes, change requests,
tickets, or code. All of it is project context.

Never assume the first document holds all the requirements. A rule stated in one document is
routinely constrained, changed, or contradicted by another — cross-reference before concluding.

## 2. Inventory what is there

**Features** — new, existing, modified, removed.

**Actors and roles** — only those the documents name or clearly imply.

**Entities** — the nouns the system stores and relates: users, accounts, schedules, invoices, reports.

**Business rules** — every rule involving conditions, calculations, permissions, limits, statuses,
eligibility, dependencies, mandatory vs optional fields, date rules, and state changes. This is the
highest-value section; most missed test coverage traces back to a business rule nobody extracted.

**Workflows** — entry points, steps, decisions, alternate paths, failure paths, completion states.

**Dependencies** — between modules, APIs, roles, data, external systems, notifications, background
jobs, and configuration.

## 3. Decompose each requirement

For every requirement, answer:

- What is the expected behaviour?
- Who can perform it, and who cannot?
- Under what conditions?
- What data is required, and what is optional?
- What validations apply?
- What happens when a condition is not satisfied?
- What happens on success? On failure?
- What state changes?
- What downstream behaviour is affected?

Worked example — "Admin can deactivate a therapist" is not one test. It is: active therapist,
already-inactive therapist, unauthorized user, therapist with future schedules, therapist with
assigned students, therapist with pending work, confirmation, cancel, persistence, login after
deactivation, downstream impact, audit trail if documented, error handling, duplicate request,
and UI state afterwards — minus any of those the documents do not support.

## 4. Give everything an ID

Every requirement gets an ID so every test case can trace to it. Use the document's own ID when it
has one. When it does not, mint a temporary reference from the file name — `REQ-LOGIN-001` — and
reuse it consistently. Never invent an ID that looks like a real business requirement ID from
another system.

## 5. Flag what you could not resolve

Three buckets, kept separate:

- **Ambiguous** — the document supports more than one reading. Write the question the team needs
  to answer, not a guess.
- **Contradictory** — two documents disagree. Name both sources and both readings.
- **Silent** — a tester will need a value the document never gives (a max length, a timeout).
  State the assumption you would test under.

## Output shape

An inventory with: features, roles, entities, business rules (each with an ID), workflows with
their states, dependencies, and the open questions. Feed it to [qa-test-design](../qa-test-design/SKILL.md).
Project-specific naming and format live in [qa-context](../qa-context/SKILL.md).
