---
description: Generate a traceable test suite from requirement documents
argument-hint: <file-or-folder> [--xlsx]
allowed-tools: Read, Glob, Grep, Task, Skill, Bash(node src/index.js:*), Bash(npm run:*)
---

Generate test cases from the requirement documents at: **$1**

Extra arguments: $ARGUMENTS

## What to do

If no path was given, ask for one before doing anything else. Guessing which folder holds the
requirements wastes a full generation pass.

**If `--xlsx` was passed**, run the CLI, which writes a workbook with the test cases, the coverage
report, and the clarifications on separate sheets:

```bash
node src/index.js "$1"
```

Then report where the workbook landed and summarise what came back — case count, priority spread,
uncovered requirements, and any clarifications. Do not re-summarise the whole suite row by row.

**Otherwise**, delegate to the `qa-test-generator` subagent so the cases can be reviewed in the
conversation before anything is written to disk. Pass it the path, and tell it to read every
document in that path.

## Before you report back

Check the output for the failure modes that matter more than volume:

- Cases whose basis is `Explicit requirement` but which cite nothing in the documents.
- Everything marked P0.
- Expected results that restate the last step ("the record is saved" after "click Save").
- Near-identical cases that differ only in wording.

Fix or flag those rather than passing them along. Then give the user the count, the coverage picture,
and the open questions — the questions are the part they need to act on today.
