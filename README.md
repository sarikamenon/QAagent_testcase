# qa-agent

Point it at a folder of requirement docs (`.md` / `.txt`), get back an Excel workbook containing a
traceable test suite, a coverage report, and the questions the suite is blocked on.

It ships two ways to use the same QA doctrine:

- **A CLI** (`src/`) — batch generation into a workbook. Run it from anywhere against any project.
- **A Claude Code layer** (`.claude/`) — subagents, skills, and slash commands for working
  interactively in a repo.

---

## Setup (once)

```bash
npm install
```

```bash
cp .env.example .env
```

Then set `ANTHROPIC_API_KEY` in `.env` — get one from
https://console.anthropic.com/settings/keys. `.env` is gitignored; never commit a real key.

Requires Node 18 or newer.

---

## Give it your documents

Drop your requirement docs into [`documents/`](documents/) and run it with no arguments:

```bash
node src/index.js
```

That folder is the default input and is **gitignored** — client and internal specs stay off the
remote. If your team wants them version-controlled, delete the `documents/*` lines from
`.gitignore`.

Everything in there gets read, including subfolders, so keep notes and READMEs out — a stray `.md`
is treated as a requirement document. The tool lists every file it read before generating, so
check that list on the first run.

### Supported formats

| Format | How it is read |
|---|---|
| `.md` `.txt` | As text |
| `.docx` | Converted to markdown. Headings and **tables survive as tables** — in a requirements doc the table usually *is* the business rules |
| `.pdf` | Sent to Claude natively, so layout, tables and diagrams are all read. Set `"pdfMode": "text"` in the config to extract characters instead — cheaper, but drops anything that isn't a character |
| `.png` `.jpg` `.jpeg` `.gif` `.webp` | Sent as images. Screenshots and mockups are treated as UI specifications |

Screenshots are useful and worth knowing the limits of. Claude tests what is **visible** — fields,
labels, buttons, error text, disabled and empty states — and anything inferred about behaviour
behind them is marked `QA-derived`, not `Explicit requirement`. One screenshot is one state; the
other states have to come from a document or they don't get tested. A screenshot of an error dialog
is worth more than a screenshot of a happy-path form.

Two limits worth knowing before a big run, both checked up front so you get a useful message rather
than an opaque API error: **5 MB per image** (resize or crop), and **30 MB per request** (split the
run, use `--mode per-file`, or switch PDFs to text mode).

Scanned PDFs work in the default `native` mode, since Claude reads the pages. They produce nothing
in `text` mode. A scanned `.docx` — images pasted into Word — has no extractable text either way;
export it as a PDF.

You can also point it anywhere else on your machine:

```bash
node src/index.js "C:\Users\you\project\docs\requirements"
```

Or at a single file, writing to a named workbook:

```bash
node src/index.js ./docs/login-spec.md --out output/login-suite.xlsx
```

Or at the bundled example:

```bash
npm run example
```

### Options

| Flag | What it does | Default |
|---|---|---|
| `-o`, `--out <path>` | Workbook to write | `output/test-cases.xlsx` |
| `-m`, `--model <id>` | Claude model | `claude-opus-5` |
| `--mode <mode>` | `combined` or `per-file` — see below | `combined` |
| `--output-dir <dir>` | Folder for the workbook when `--out` is not given | `output` |
| `--dry-run` | Run everything except the API call — no key needed, nothing billed | off |
| `-h`, `--help` | Usage | — |

### Testing that it works

Work up the ladder — each rung needs more than the last.

**1. Pipeline, no key, nothing billed.**

```bash
node src/index.js examples --dry-run
```

Reads the docs, builds the exact prompt that would be sent, prints the token estimate, and writes a
workbook with one placeholder row. If that opens with every column populated, the plumbing is fine
and anything that goes wrong next is the API call or the model output.

**2. One real document.**

```bash
npm run example
```

Costs a few cents. You should get roughly 25–60 test cases from
[`examples/sample-requirement.md`](examples/sample-requirement.md), across all four password-reset
requirements.

**3. Judge the output.** Volume is the least interesting signal. Check:

- **`Basis` column** — anything marked `Explicit requirement` should be quotable from the document.
  If inferred cases are labelled Explicit, the traceability is not trustworthy.
- **Priority spread** — the sample doc should produce a mix. All-P0 means priority is decorative.
- **Expected results** — must not restate the step. "Click Save" → "the record is saved" is a case
  that cannot fail.
- **Clarifications sheet** — the sample doc has real ambiguities (does the 128-character password
  limit count trailing whitespace? is the rate-limit window rolling or fixed?). An empty
  Clarifications sheet on a doc that has ambiguities means they were silently resolved.
- **Coverage sheet** — `uncoveredRequirements` empty is a claim of full coverage. Spot-check it.

**4. Your own docs.** Start with one file, then a folder. Compare against a suite your team wrote by
hand for the same feature — what it misses tells you what to add to
[`qa-context`](.claude/skills/qa-context/SKILL.md).

**Testing the `.claude/` layer** needs no key and no CLI run. Open Claude Code in this repo and type
`/qa-generate-tests examples`. If the command autocompletes, the layer loaded; if Claude routes to
the `qa-test-generator` subagent, the agent definitions parsed.

### combined vs per-file

**`combined`** (default) sends every document in one request. The QA doctrine requires
cross-referencing sources — a limit stated in one doc may constrain a requirement in another, and
cross-feature workflows span several — and a per-file loop structurally cannot see that.

**`per-file`** analyses each document in isolation, `concurrency` at a time. Cheaper, parallel, and
one bad document does not sink the run — but no cross-document coverage, and each file mints its own
requirement IDs. Use it for large unrelated doc sets, or when a combined run hits `maxTokens`.

---

## What you get

**Sheet 1 — Test Cases.** One row per case:

`Test Case ID` · `Requirement ID` · `Requirement` · `Feature` · `Module` · `Scenario` · `Test Case` ·
`Preconditions` · `Test Data` · `Steps` · `Expected Result` · `Priority` · `Test Type` · `Role` ·
`Basis` · `Automation Candidate` · `Source`

`Basis` is the column to read first: `Explicit requirement`, `Strongly implied`, `QA-derived`, or
`Assumption`. It is how you tell what the documents actually said from what QA inferred.

**Sheet 2 — Coverage Report.** Totals, then coverage by priority, test type, feature, module, role,
basis, and automation candidacy. Those breakdowns are **counted from the generated rows**, not
reported by the model, so they cannot be overstated. Then uncovered requirements, assumptions,
regression impact, and recommended additional testing.

**Sheet 3 — Clarifications.** Every ambiguity found, the question the team needs to answer, and what
was tested in the meantime. Ambiguities are never silently resolved inside a test case.

**Sheet 4 — Existing Tests.** Only written when existing test cases were among the inputs: each one
classified `RETAIN` / `UPDATE` / `DUPLICATE` / `OBSOLETE` / `NEW`.

---

## The Claude Code layer

Drop this repo's `.claude/` into a project (or work inside this repo) and you get:

**Commands**

| Command | Does |
|---|---|
| `/qa-generate-tests <path> [--xlsx]` | Generates a suite; `--xlsx` runs the CLI and writes a workbook |
| `/qa-analyze-coverage <reqs> <suite>` | Audits an existing suite against its requirements |
| `/qa-impact <change-doc \| branch>` | Works out what a change breaks and what to retest |

**Subagents** — `qa-test-generator`, `qa-requirement-analyzer`, `qa-impact-analyzer`,
`qa-coverage-analyzer`. Claude picks these up automatically when a request matches.

**Skills** — `qa-test-design` (the dimensions and quality bar), `qa-requirement-analysis`
(decomposition and traceability), `qa-coverage-analysis` (matrix, dedup, honest reporting), and
`qa-context`.

**Fill in [`qa-context/SKILL.md`](.claude/skills/qa-context/SKILL.md) before your first real run.**
It is a template for the things no requirement doc states — your roles, environments, test-case
format, terminology, and known constraints. Without it you get generically correct test cases that
read as written by an outsider.

---

## Tuning it

**How Claude thinks about testing** lives in
[`src/prompts/qaSystemPrompt.js`](src/prompts/qaSystemPrompt.js) — the full QA doctrine, and the
source of truth. The skills in `.claude/skills/` carry the same doctrine in condensed form for
interactive use; if you change one, change the other, or they will drift.

**Everything mechanical** lives in [`config/default.json`](config/default.json):

| Key | Meaning |
|---|---|
| `model`, `maxTokens`, `effort` | Which model, how much room, how hard it thinks |
| `mode` | `combined` or `per-file` |
| `defaultInput` | Folder used when no path is passed (`documents`) |
| `inputExtensions` | Which file types count as requirements — drop `.pdf` or the image types here to exclude them |
| `pdfMode` | `native` (Claude reads the pages) or `text` (extract characters only, cheaper) |
| `concurrency` | Documents in flight at once in per-file mode — lower it if you hit rate limits |
| `outputDir`, `outputFileName`, `sheetName` | Where the workbook goes, what the first tab is called |
| `coverage.minCasesPerRequirement` | Target depth per requirement (still subject to the no-padding rule) |
| `coverage.includeAccessibility` | Generate accessibility cases the docs never asked for |
| `coverage.focus` | Free text to weight coverage, e.g. `"payments and refunds"` |
| `columns` | Column order, headers, widths — trim or reorder to match your test-management template |

`columns` selects from the fields the model returns; dropping one keeps it out of the sheet without
changing what gets generated.

---

## How it fits together

```
documents/                drop your requirement docs here (gitignored, default input)
output/                   generated workbooks land here (gitignored)

src/index.js              orchestrates: read → generate → write
├── fileReader.js         walks a folder; text, docx, pdf and images each read their own way
├── testCaseGenerator.js  documents → test run, shape pinned by a JSON schema
├── excelWriter.js        test run → four-sheet .xlsx, breakdowns counted here
└── prompts/
    └── qaSystemPrompt.js the QA doctrine and the per-run user prompt

.claude/
├── agents/               four QA subagents
├── skills/               the doctrine, split by job, plus your project context
└── commands/             /qa-generate-tests, /qa-analyze-coverage, /qa-impact
```

In `per-file` mode a document that fails (rate limit, refusal, truncated output) is reported by name
at the end; the rest still make it into the workbook and the process exits non-zero so CI notices.

---

## Costs

Every run calls the Claude API and is billed to the key in your `.env`. `combined` mode on a large
doc set is a single expensive request; the long system prompt is cached between runs, which takes
most of the repeat cost out. Start with one file before pointing it at a folder of fifty.
