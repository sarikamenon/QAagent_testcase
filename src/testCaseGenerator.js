/**
 * Talks to Claude and turns requirement documents into a QA test run.
 *
 * The response shape is pinned with output_config.format, so the model returns
 * JSON matching TEST_RUN_SCHEMA and never prose we have to parse out.
 *
 * By default every document goes into a single request, because the system
 * prompt requires cross-referencing sources (sections 1 and 8) — a per-file
 * loop cannot see contradictions or cross-feature workflows between documents.
 * Set "mode": "per-file" in config/default.json to trade that for lower cost.
 */

import Anthropic from '@anthropic-ai/sdk';
import { QA_SYSTEM_PROMPT, QA_CRITIC_PROMPT, TEST_RUN_CRITIC_SCHEMA, buildRunPrompt } from './prompts/qaSystemPrompt.js';

const TEST_CASE_SCHEMA = {
  type: 'object',
  properties: {
    testCaseId: { type: 'string', description: 'Stable within this run, e.g. TC-AUTH-001' },
    requirementId: { type: 'string', description: "The document's own ID, or a minted REQ-<DOC>-NNN" },
    requirementDescription: { type: 'string' },
    feature: { type: 'string' },
    module: { type: 'string' },
    scenario: { type: 'string' },
    testCase: { type: 'string', description: 'One verifiable outcome' },
    preconditions: { type: 'string' },
    testData: { type: 'string' },
    steps: { type: 'array', items: { type: 'string' } },
    expectedResult: { type: 'string' },
    priority: { type: 'string', enum: ['P0', 'P1', 'P2', 'P3'] },
    testType: {
      type: 'array',
      items: {
        type: 'string',
        enum: [
          'Functional', 'Negative', 'Boundary', 'Validation', 'Security',
          'Authorization', 'Integration', 'API', 'UI', 'Regression',
          'End-to-End', 'Data', 'Workflow', 'Error Handling', 'Usability', 'Accessibility',
        ],
      },
    },
    role: { type: 'string' },
    basis: {
      type: 'string',
      enum: ['Explicit requirement', 'Strongly implied', 'QA-derived', 'Assumption'],
    },
    automationCandidate: { type: 'string', enum: ['Yes', 'No', 'Partial'] },
    source: { type: 'string', description: 'Document name this case traces to' },
  },
  required: [
    'testCaseId', 'requirementId', 'requirementDescription', 'feature', 'module',
    'scenario', 'testCase', 'preconditions', 'testData', 'steps', 'expectedResult',
    'priority', 'testType', 'role', 'basis', 'automationCandidate', 'source',
  ],
  additionalProperties: false,
};

/** Everything one run returns: the cases, the open questions, and the coverage report. */
export const TEST_RUN_SCHEMA = {
  type: 'object',
  properties: {
    testCases: { type: 'array', items: TEST_CASE_SCHEMA },

    // Section 19 — ambiguities are surfaced, never silently resolved.
    clarifications: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          requirementId: { type: 'string' },
          ambiguity: { type: 'string' },
          question: { type: 'string' },
          safestAssumptionTested: { type: 'string' },
          source: { type: 'string' },
        },
        required: ['requirementId', 'ambiguity', 'question', 'safestAssumptionTested', 'source'],
        additionalProperties: false,
      },
    },

    // Section 23 — only the figures the tool cannot derive from the rows themselves.
    coverageReport: {
      type: 'object',
      properties: {
        requirementsIdentified: { type: 'integer' },
        businessRulesIdentified: { type: 'integer' },
        scenariosGenerated: { type: 'integer' },
        uncoveredRequirements: { type: 'array', items: { type: 'string' } },
        assumptions: { type: 'array', items: { type: 'string' } },
        recommendedAdditionalTesting: { type: 'array', items: { type: 'string' } },
        regressionImpact: { type: 'array', items: { type: 'string' } },
      },
      required: [
        'requirementsIdentified', 'businessRulesIdentified', 'scenariosGenerated',
        'uncoveredRequirements', 'assumptions', 'recommendedAdditionalTesting', 'regressionImpact',
      ],
      additionalProperties: false,
    },

    // Section 21 — populated only when existing test cases are among the inputs.
    existingTestCaseReview: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          existingTestCaseId: { type: 'string' },
          classification: {
            type: 'string',
            enum: ['RETAIN', 'UPDATE', 'DUPLICATE', 'OBSOLETE', 'NEW'],
          },
          reason: { type: 'string' },
          source: { type: 'string' },
        },
        required: ['existingTestCaseId', 'classification', 'reason', 'source'],
        additionalProperties: false,
      },
    },
  },
  required: ['testCases', 'clarifications', 'coverageReport', 'existingTestCaseReview'],
  additionalProperties: false,
};

// Resolves ANTHROPIC_API_KEY from the environment.
const client = new Anthropic();

/**
 * Helper to standardise Anthropic API error messages.
 */
function handleAnthropicError(error, label) {
  if (error instanceof Anthropic.AuthenticationError || /authentication|api.?key/i.test(error.message)) {
    throw new Error(
      'No usable Anthropic credentials. Copy .env.example to .env and set ANTHROPIC_API_KEY '
      + '(get one at https://console.anthropic.com/settings/keys). '
      + 'Run with --dry-run to test the rest of the pipeline without a key.',
    );
  }
  if (error instanceof Anthropic.RateLimitError) {
    throw new Error(`Rate limited while processing ${label}. Lower "concurrency" in config/default.json and retry.`);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    throw new Error(`Could not reach the Claude API while processing ${label}: ${error.message}`);
  }
  throw error;
}

/**
 * @param {Array<{fileName: string, content: string}>} requirements - one batch of documents
 * @param {object} config - parsed config/default.json
 * @returns {Promise<{testCases: Array, clarifications: Array, coverageReport: object, existingTestCaseReview: Array}>}
 */
export async function generateTestRun(requirements, config) {
  const label = requirements.length === 1
    ? requirements[0].fileName
    : `${requirements.length} documents`;

  console.log(`\n[Agent] Starting Test Case Generation Agent for: ${label}`);

  let draftRun;

  try {
    // 1. DRAFT GENERATION
    console.log(`[Agent] Calling Generator to draft initial test run...`);
    const stream = client.messages.stream({
      model: config.model,
      max_tokens: config.maxTokens,
      thinking: { type: 'adaptive' },
      system: [
        {
          type: 'text',
          text: QA_SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ],
      output_config: {
        effort: config.effort,
        format: { type: 'json_schema', schema: TEST_RUN_SCHEMA },
      },
      messages: [{ role: 'user', content: buildRunPrompt(requirements, config) }],
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === 'refusal') {
      throw new Error(`Claude declined to process ${label} (${message.stop_details?.category ?? 'unknown'}).`);
    }
    if (message.stop_reason === 'max_tokens') {
      throw new Error(
        `Output was cut off for ${label}. Raise "maxTokens" in config/default.json, or switch "mode" to "per-file" to split the run.`,
      );
    }

    const text = message.content.find((block) => block.type === 'text')?.text;
    if (!text) {
      throw new Error(`No test cases came back for ${label}.`);
    }
    draftRun = JSON.parse(text);
  } catch (error) {
    handleAnthropicError(error, label);
  }

  // 2. CRITIQUE
  console.log(`[Agent] Calling Critic to audit the draft test run...`);
  let criticResult;
  try {
    const criticStream = client.messages.stream({
      model: config.model,
      max_tokens: config.maxTokens,
      thinking: { type: 'adaptive' },
      system: [
        {
          type: 'text',
          text: QA_CRITIC_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ],
      output_config: {
        effort: config.effort,
        format: { type: 'json_schema', schema: TEST_RUN_CRITIC_SCHEMA },
      },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `Here are the original requirements:\n` },
            ...buildRunPrompt(requirements, config),
            { type: 'text', text: `\nHere is the draft test run generated from these requirements:\n${JSON.stringify(draftRun, null, 2)}` },
          ],
        },
      ],
    });

    const criticMessage = await criticStream.finalMessage();
    const text = criticMessage.content.find((block) => block.type === 'text')?.text;
    if (text) {
      criticResult = JSON.parse(text);
    }
  } catch (criticError) {
    console.warn(`[Agent] Critic audit failed or timed out: ${criticError.message}. Proceeding with draft.`);
  }

  // 3. REFINEMENT
  if (criticResult) {
    if (criticResult.approved) {
      console.log(`[Agent] Critic approved the test suite!`);
      return draftRun;
    } else {
      console.log(`[Agent] Critic rejected the test suite with ${criticResult.feedback.length} feedbacks:`);
      for (const item of criticResult.feedback) {
        console.log(`  - ${item}`);
      }

      console.log(`[Agent] Calling Generator to refine the test run based on feedback...`);
      try {
        const refineStream = client.messages.stream({
          model: config.model,
          max_tokens: config.maxTokens,
          thinking: { type: 'adaptive' },
          system: [
            {
              type: 'text',
              text: QA_SYSTEM_PROMPT,
              cache_control: { type: 'ephemeral' },
            },
          ],
          output_config: {
            effort: config.effort,
            format: { type: 'json_schema', schema: TEST_RUN_SCHEMA },
          },
          messages: [
            {
              role: 'user',
              content: [
                ...buildRunPrompt(requirements, config),
                { type: 'text', text: `\nHere is the initial draft test suite:\n${JSON.stringify(draftRun, null, 2)}` },
                { type: 'text', text: `\nHere is the critique feedback from the senior reviewer:\n${criticResult.feedback.map(f => `* ${f}`).join('\n')}\n\nPlease revise and refine the test suite to address all the reviewer's feedback.` },
              ],
            },
          ],
        });

        const refinedMessage = await refineStream.finalMessage();
        if (refinedMessage.stop_reason === 'refusal') {
          console.warn('[Agent] Generator refused to refine. Returning original draft.');
          return draftRun;
        }
        const text = refinedMessage.content.find((block) => block.type === 'text')?.text;
        if (text) {
          console.log(`[Agent] Refinement completed successfully.`);
          return JSON.parse(text);
        }
      } catch (refineError) {
        console.warn(`[Agent] Refinement failed: ${refineError.message}. Returning original draft.`);
        return draftRun;
      }
    }
  }

  return draftRun;
}

/**
 * A schema-shaped run with one placeholder case, for --dry-run.
 * Exercises the writer and the column mapping without calling the API.
 */
export function dryRunSample(requirements) {
  return {
    testCases: [{
      testCaseId: 'TC-DRYRUN-001',
      requirementId: 'REQ-DRYRUN-001',
      requirementDescription: 'DRY RUN — no API call was made, this row is a placeholder.',
      feature: 'Dry run',
      module: 'qa-agent',
      scenario: 'Verify the pipeline runs end to end without calling Claude',
      testCase: 'Verify that documents are read, the workbook is written, and every configured column is populated.',
      preconditions: `${requirements.length} document(s) were read successfully.`,
      testData: requirements.map((requirement) => requirement.fileName).join(', ') || 'N/A',
      steps: ['Run with --dry-run', 'Open the workbook', 'Check every column has a value'],
      expectedResult: 'The workbook opens with all four sheets and no empty columns on this row.',
      priority: 'P3',
      testType: ['Functional'],
      role: 'N/A',
      basis: 'QA-derived',
      automationCandidate: 'No',
      source: requirements[0]?.fileName ?? 'N/A',
    }],
    clarifications: [{
      requirementId: 'REQ-DRYRUN-001',
      ambiguity: 'DRY RUN — this sheet shows where real clarifications appear.',
      question: 'None. Re-run without --dry-run to generate real test cases.',
      safestAssumptionTested: 'N/A',
      source: 'N/A',
    }],
    coverageReport: {
      requirementsIdentified: 0,
      businessRulesIdentified: 0,
      scenariosGenerated: 0,
      uncoveredRequirements: ['DRY RUN — nothing was analysed.'],
      assumptions: [],
      recommendedAdditionalTesting: [],
      regressionImpact: [],
    },
    existingTestCaseReview: [],
  };
}

/** Merges the results of several runs into one, for per-file mode. */
export function mergeTestRuns(runs) {
  return {
    testCases: runs.flatMap((run) => run.testCases),
    clarifications: runs.flatMap((run) => run.clarifications),
    existingTestCaseReview: runs.flatMap((run) => run.existingTestCaseReview),
    coverageReport: {
      requirementsIdentified: sum(runs, 'requirementsIdentified'),
      businessRulesIdentified: sum(runs, 'businessRulesIdentified'),
      scenariosGenerated: sum(runs, 'scenariosGenerated'),
      uncoveredRequirements: runs.flatMap((run) => run.coverageReport.uncoveredRequirements),
      assumptions: runs.flatMap((run) => run.coverageReport.assumptions),
      recommendedAdditionalTesting: runs.flatMap((run) => run.coverageReport.recommendedAdditionalTesting),
      regressionImpact: runs.flatMap((run) => run.coverageReport.regressionImpact),
    },
  };
}

function sum(runs, key) {
  return runs.reduce((total, run) => total + (run.coverageReport[key] ?? 0), 0);
}
