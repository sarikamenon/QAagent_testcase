#!/usr/bin/env node
/**
 * qa-agent — read requirement docs from any folder, generate a traceable test
 * suite with Claude, and write it to an Excel workbook.
 *
 *   node src/index.js <file-or-folder> [--out output/my-suite.xlsx] [--mode per-file]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

import { readRequirements } from './fileReader.js';
import { generateTestRun, mergeTestRuns, dryRunSample } from './testCaseGenerator.js';
import { QA_SYSTEM_PROMPT, buildRunPrompt } from './prompts/qaSystemPrompt.js';
import { writeTestRun } from './excelWriter.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(HERE, '..', 'config', 'default.json');

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    usage();
    process.exit(0);
  }

  const config = await loadConfig(args);
  const input = args.input ?? (await defaultInput(config));

  if (!input) {
    usage();
    process.exit(1);
  }

  const requirements = await readRequirements(input, config);

  if (requirements.length === 0) {
    console.error(`No ${config.inputExtensions.join('/')} files found in ${path.resolve(input)}`);
    console.error('Put your requirement docs there, or pass a path: node src/index.js <file-or-folder>');
    process.exit(1);
  }

  console.log(`Read ${requirements.length} document(s) from ${path.resolve(input)}`);
  for (const requirement of requirements) {
    // Name the kind: a PDF read natively and one extracted to text cost and
    // cover very different things, and that is worth seeing before it runs.
    const detail = requirement.kind === 'text'
      ? `${(requirement.content.length / 1024).toFixed(1)} KB text`
      : `${requirement.kind}, ${(requirement.bytes / 1024 / 1024).toFixed(1)} MB`;
    console.log(`  · ${requirement.fileName.padEnd(40)} ${detail}`);
  }

  if (args.dryRun) {
    await dryRun(requirements, config, args.out);
    return;
  }

  const { run, failures } = config.mode === 'per-file'
    ? await generatePerFile(requirements, config)
    : await generateCombined(requirements, config);

  if (!run || run.testCases.length === 0) {
    console.error('\nNothing was generated:');
    for (const failure of failures) console.error(`  ✗ ${failure.label}: ${failure.error.message}`);
    process.exit(1);
  }

  const outputPath = await writeTestRun(run, config, args.out);
  summarise(run, outputPath);

  if (failures.length > 0) {
    console.log(`\n${failures.length} document(s) failed and are not in the workbook:`);
    for (const failure of failures) console.log(`  ✗ ${failure.label}: ${failure.error.message}`);
    process.exit(1);
  }
}

/**
 * Everything a real run does except the API call: reads the documents, builds the
 * exact prompt that would be sent, and writes a workbook with a placeholder row.
 * Proves the plumbing — file discovery, config, column mapping, Excel output —
 * without a key and without spending anything.
 */
async function dryRun(requirements, config, out) {
  const blocks = buildRunPrompt(requirements, config);
  // Rough: English averages ~4 characters per token. Indicative, not a quote.
  const approxTokens = (text) => Math.round(text.length / 4);
  const textTokens = blocks
    .filter((block) => block.type === 'text')
    .reduce((total, block) => total + approxTokens(block.text), 0);

  const count = (kind) => requirements.filter((requirement) => requirement.kind === kind).length;
  const pdfs = count('pdf');
  const images = count('image');

  console.log('\nDRY RUN — no API call will be made\n');
  console.log(`  model            ${config.model}   effort: ${config.effort}   mode: ${config.mode}`);
  console.log(`  requests         ${config.mode === 'per-file' ? requirements.length : 1}`);
  console.log(`  system prompt    ~${approxTokens(QA_SYSTEM_PROMPT).toLocaleString()} tokens (cached after the first run)`);
  console.log(`  text             ~${textTokens.toLocaleString()} tokens`);
  if (pdfs > 0) {
    console.log(`  pdf              ${pdfs} sent natively — billed per page, not counted here`);
  }
  if (images > 0) {
    console.log(`  screenshots      ${images} — roughly 1,000–1,600 tokens each, by pixel size`);
  }
  console.log(`  max output       ${config.maxTokens.toLocaleString()} tokens`);
  console.log(`  columns          ${config.columns.length}`);

  const outputPath = await writeTestRun(dryRunSample(requirements), config, out);
  console.log(`\nPlaceholder workbook → ${outputPath}`);
  console.log('Open it: Test Cases, Coverage Report and Clarifications, with every column populated.');
  console.log('Then re-run without --dry-run to generate real test cases.');
}

/**
 * One request for every document at once. The default: the system prompt
 * requires cross-referencing sources, which a per-file loop cannot do.
 */
async function generateCombined(requirements, config) {
  console.log(`\nGenerating with ${config.model} (effort: ${config.effort}, all documents in one pass) ...`);
  try {
    return { run: await generateTestRun(requirements, config), failures: [] };
  } catch (error) {
    return { run: null, failures: [{ label: 'run', error }] };
  }
}

/**
 * One request per document, N at a time. Cheaper and parallel, but each
 * document is analysed in isolation — no cross-document coverage.
 */
async function generatePerFile(requirements, config) {
  console.log(`\nGenerating with ${config.model} (effort: ${config.effort}, ${config.concurrency} at a time) ...`);

  const results = await runWithConcurrency(requirements, config.concurrency, async (requirement) => {
    const result = await generateTestRun([requirement], config);
    console.log(`  ✓ ${requirement.fileName} — ${result.testCases.length} test cases`);
    return result;
  });

  const runs = [];
  const failures = [];
  for (const [i, result] of results.entries()) {
    if (result.ok) runs.push(result.value);
    else failures.push({ label: requirements[i].fileName, error: result.error });
  }

  return { run: runs.length > 0 ? mergeTestRuns(runs) : null, failures };
}

function summarise(run, outputPath) {
  const { testCases, clarifications, coverageReport } = run;
  const requirementsCovered = new Set(testCases.map((testCase) => testCase.requirementId)).size;
  const byPriority = ['P0', 'P1', 'P2', 'P3']
    .map((priority) => `${priority}: ${testCases.filter((t) => t.priority === priority).length}`)
    .join('  ');

  console.log(`\n${testCases.length} test cases across ${requirementsCovered} requirements`);
  console.log(`  ${byPriority}`);
  if (coverageReport.uncoveredRequirements.length > 0) {
    console.log(`  ${coverageReport.uncoveredRequirements.length} requirement(s) reported as not fully covered`);
  }
  if (clarifications.length > 0) {
    console.log(`  ${clarifications.length} clarification(s) need an answer from the team`);
  }
  console.log(`\n→ ${outputPath}`);
}

/**
 * With no path argument, fall back to the project's own documents/ folder —
 * the common case is dropping specs in there and running the tool bare.
 * Returns null if it does not exist, so the caller can show usage instead.
 */
async function defaultInput(config) {
  const fallback = path.join(HERE, '..', config.defaultInput);
  const stats = await fs.stat(fallback).catch(() => null);
  return stats ? fallback : null;
}

async function loadConfig({ model, outDir, mode }) {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  return {
    ...config,
    model: model ?? process.env.QA_AGENT_MODEL ?? config.model,
    outputDir: outDir ?? process.env.QA_AGENT_OUTPUT_DIR ?? config.outputDir,
    mode: mode ?? process.env.QA_AGENT_MODE ?? config.mode,
  };
}

function parseArgs(argv) {
  const args = { input: null, out: null, model: null, outDir: null, mode: null, dryRun: false, help: false };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--out' || arg === '-o') args.out = argv[++i];
    else if (arg === '--model' || arg === '-m') args.model = argv[++i];
    else if (arg === '--mode') args.mode = argv[++i];
    else if (arg === '--output-dir') args.outDir = argv[++i];
    else if (!args.input) args.input = arg;
  }

  return args;
}

/** Runs tasks n-at-a-time; one failure never stops the rest. */
async function runWithConcurrency(items, limit, task) {
  const results = new Array(items.length);
  let cursor = 0;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = { ok: true, value: await task(items[index]) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  });

  await Promise.all(workers);
  return results;
}

function usage() {
  console.log(`qa-agent — generate a traceable QA test suite from requirement docs

Usage:
  node src/index.js [file-or-folder] [options]

With no path, reads the project's documents/ folder.

Options:
  -o, --out <path>       Workbook to write (default: output/test-cases.xlsx)
  -m, --model <id>       Claude model (default: from config/default.json)
      --mode <mode>      combined (default) sends all docs in one pass so they can be
                         cross-referenced; per-file analyses each doc on its own
      --output-dir <dir> Folder for the workbook when --out is not given
      --dry-run          Read the docs and write a placeholder workbook without
                         calling the API. No key needed, nothing billed.
  -h, --help             Show this message

Example:
  node src/index.js ../my-project/docs/requirements --out output/release-42.xlsx`);
}

main().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
