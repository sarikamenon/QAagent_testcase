/**
 * Writes a generated test run to an .xlsx workbook.
 *
 * Sheet 1 "Test Cases"        — one row per case. Columns come from config.columns,
 *                               so a team can match their own test-management template.
 * Sheet 2 "Coverage Report"   — section 23. Breakdowns are counted from the rows here,
 *                               not taken from the model, so they cannot be overstated.
 * Sheet 3 "Clarifications"    — section 19. Open questions blocking full coverage.
 * Sheet 4 "Existing Tests"    — section 21. Only written when existing cases were reviewed.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import ExcelJS from 'exceljs';

const HEADER_FILL = 'FF1F3864';
const SECTION_FILL = 'FFD9E1F2';
const PRIORITY_COLOURS = {
  P0: 'FFFF9999',
  P1: 'FFFFC7CE',
  P2: 'FFFFEB9C',
  P3: 'FFE2EFDA',
};

/**
 * @param {{testCases: Array, clarifications: Array, coverageReport: object, existingTestCaseReview: Array}} run
 * @param {object} config - parsed config/default.json
 * @param {string} [outputPath] - overrides config.outputDir/outputFileName
 * @returns {Promise<string>} absolute path of the written file
 */
export async function writeTestRun(run, config, outputPath) {
  const target = path.resolve(outputPath ?? path.join(config.outputDir, config.outputFileName));
  await fs.mkdir(path.dirname(target), { recursive: true });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'qa-agent';
  workbook.created = new Date();

  writeTestCaseSheet(workbook, run.testCases, config);
  writeCoverageSheet(workbook, run, config);
  writeClarificationsSheet(workbook, run.clarifications);
  if (run.existingTestCaseReview.length > 0) {
    writeExistingTestsSheet(workbook, run.existingTestCaseReview);
  }

  await workbook.xlsx.writeFile(target);
  return target;
}

function writeTestCaseSheet(workbook, testCases, config) {
  const sheet = workbook.addWorksheet(config.sheetName, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = config.columns.map((column) => ({
    key: column.key,
    header: column.header,
    width: column.width,
  }));

  for (const testCase of testCases) {
    sheet.addRow({
      ...testCase,
      // Steps arrive as an array; one numbered line each reads better in a cell.
      steps: testCase.steps.map((step, i) => `${i + 1}. ${step}`).join('\n'),
      testType: testCase.testType.join(', '),
    });
  }

  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  header.alignment = { vertical: 'middle', horizontal: 'left' };
  header.height = 22;

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: config.columns.length },
  };

  const hasPriority = config.columns.some((column) => column.key === 'priority');
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    row.alignment = { vertical: 'top', wrapText: true };
    if (!hasPriority) return;

    const colour = PRIORITY_COLOURS[row.getCell('priority').value];
    if (colour) {
      row.getCell('priority').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colour } };
    }
  });
}

function writeCoverageSheet(workbook, run, config) {
  const { testCases, coverageReport, clarifications } = run;
  const sheet = workbook.addWorksheet('Coverage Report');
  sheet.columns = [{ width: 46 }, { width: 14 }, { width: 60 }];

  section(sheet, 'Totals');
  // Counted from the generated rows — the model reports only what it alone knows.
  row(sheet, 'Requirements identified', coverageReport.requirementsIdentified);
  row(sheet, 'Business rules identified', coverageReport.businessRulesIdentified);
  row(sheet, 'Scenarios generated', coverageReport.scenariosGenerated);
  row(sheet, 'Test cases generated', testCases.length);
  row(sheet, 'Requirements covered by at least one case', unique(testCases, (t) => t.requirementId).size);
  row(sheet, 'Documents covered', unique(testCases, (t) => t.source).size);
  row(sheet, 'Open clarifications', clarifications.length);

  breakdown(sheet, 'Coverage by priority', testCases, (t) => [t.priority]);
  breakdown(sheet, 'Coverage by test type', testCases, (t) => t.testType);
  breakdown(sheet, 'Coverage by feature', testCases, (t) => [t.feature]);
  breakdown(sheet, 'Coverage by module', testCases, (t) => [t.module]);
  breakdown(sheet, 'Coverage by role', testCases, (t) => [t.role]);
  breakdown(sheet, 'Coverage by basis', testCases, (t) => [t.basis]);
  breakdown(sheet, 'Automation candidates', testCases, (t) => [t.automationCandidate]);

  list(sheet, 'Uncovered requirements', coverageReport.uncoveredRequirements, 'None reported');
  list(sheet, 'Assumptions', coverageReport.assumptions, 'None reported');
  list(sheet, 'Regression impact', coverageReport.regressionImpact, 'None reported');
  list(sheet, 'Recommended additional testing', coverageReport.recommendedAdditionalTesting, 'None reported');

  section(sheet, 'Run settings');
  row(sheet, 'Model', config.model);
  row(sheet, 'Effort', config.effort);
  row(sheet, 'Mode', config.mode);
  row(sheet, 'Generated', new Date().toISOString());
}

function writeClarificationsSheet(workbook, clarifications) {
  const sheet = workbook.addWorksheet('Clarifications', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { key: 'requirementId', header: 'Requirement ID', width: 20 },
    { key: 'ambiguity', header: 'Ambiguity', width: 50 },
    { key: 'question', header: 'Question for the team', width: 56 },
    { key: 'safestAssumptionTested', header: 'What was tested instead', width: 50 },
    { key: 'source', header: 'Source', width: 26 },
  ];

  for (const clarification of clarifications) {
    sheet.addRow(clarification);
  }

  headerRow(sheet, 5);
  sheet.eachRow({ includeEmpty: false }, (r, n) => {
    if (n > 1) r.alignment = { vertical: 'top', wrapText: true };
  });
}

function writeExistingTestsSheet(workbook, review) {
  const sheet = workbook.addWorksheet('Existing Tests', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { key: 'existingTestCaseId', header: 'Existing Test Case ID', width: 24 },
    { key: 'classification', header: 'Classification', width: 16 },
    { key: 'reason', header: 'Reason', width: 70 },
    { key: 'source', header: 'Source', width: 26 },
  ];

  for (const entry of review) {
    sheet.addRow(entry);
  }

  headerRow(sheet, 4);
  sheet.eachRow({ includeEmpty: false }, (r, n) => {
    if (n > 1) r.alignment = { vertical: 'top', wrapText: true };
  });
}

// --- small sheet helpers -----------------------------------------------------

function headerRow(sheet, columnCount) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
  header.height = 22;
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnCount } };
}

function section(sheet, title) {
  sheet.addRow([]);
  const added = sheet.addRow([title]);
  added.font = { bold: true };
  added.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: SECTION_FILL } };
}

function row(sheet, label, value, note) {
  const added = sheet.addRow([label, value, note ?? '']);
  added.alignment = { vertical: 'top', wrapText: true };
  return added;
}

function breakdown(sheet, title, testCases, pick) {
  section(sheet, title);
  const counts = new Map();

  for (const testCase of testCases) {
    for (const key of pick(testCase)) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }

  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (sorted.length === 0) {
    row(sheet, '(none)', '');
    return;
  }
  for (const [key, count] of sorted) {
    row(sheet, key, count);
  }
}

function list(sheet, title, values, emptyText) {
  section(sheet, title);
  if (values.length === 0) {
    row(sheet, emptyText, '');
    return;
  }
  for (const value of values) {
    row(sheet, value, '');
  }
}

function unique(items, pick) {
  return new Set(items.map(pick));
}
