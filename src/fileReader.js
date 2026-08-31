/**
 * Reads requirement documents from any folder.
 *
 * Accepts a single file or a directory; directories are walked recursively,
 * skipping node_modules, .git and the output folder.
 *
 * Four kinds of input, each handled the way it survives best:
 *
 *   .md .txt   read as text
 *   .docx      converted to markdown — headings and tables carry requirement
 *              structure, so raw text extraction loses too much
 *   .pdf       sent to Claude natively by default, which preserves layout,
 *              tables and diagrams. config.pdfMode: "text" extracts instead,
 *              which is cheaper but drops anything that is not a character
 *   images     sent as vision blocks. Screenshots and mockups are UI specs
 *
 * Every document comes back tagged with a `kind` the prompt builder switches on.
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', 'output', 'dist', 'build']);

const TEXT_EXTENSIONS = new Set(['.md', '.txt']);
const IMAGE_MEDIA_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

// API limits. Exceeding either fails the request with an unhelpful error,
// so we catch it here where we can say which file is at fault.
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 30 * 1024 * 1024;

/**
 * @param {string} inputPath - file or folder to read
 * @param {object} config - parsed config/default.json
 * @returns {Promise<Array<object>>} documents tagged with kind: text | pdf | image
 */
export async function readRequirements(inputPath, config) {
  const extensions = config.inputExtensions;
  const resolved = path.resolve(inputPath);
  const stats = await fs.stat(resolved).catch(() => null);

  if (!stats) {
    throw new Error(`Input path not found: ${resolved}`);
  }

  const files = stats.isDirectory() ? await walk(resolved, extensions) : [resolved];
  const documents = [];

  for (const filePath of files) {
    const document = await readOne(filePath, config);
    if (document) documents.push(document);
  }

  const totalBytes = documents.reduce((total, document) => total + (document.bytes ?? 0), 0);
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new Error(
      `Documents total ${mb(totalBytes)} MB, over the ${mb(MAX_TOTAL_BYTES)} MB request limit. `
      + 'Split them across runs, use --mode per-file, or set "pdfMode": "text" in config/default.json.',
    );
  }

  return documents.sort((a, b) => a.filePath.localeCompare(b.filePath));
}

async function readOne(filePath, config) {
  const extension = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  if (TEXT_EXTENSIONS.has(extension)) {
    const content = (await fs.readFile(filePath, 'utf8')).trim();
    return content ? { kind: 'text', fileName, filePath, content } : null;
  }

  if (extension === '.docx') {
    return { kind: 'text', fileName, filePath, content: await readDocx(filePath, fileName) };
  }

  if (extension === '.pdf') {
    return config.pdfMode === 'text'
      ? { kind: 'text', fileName, filePath, content: await readPdfText(filePath, fileName) }
      : await readPdfNative(filePath, fileName);
  }

  if (IMAGE_MEDIA_TYPES[extension]) {
    return readImage(filePath, fileName, IMAGE_MEDIA_TYPES[extension]);
  }

  return null;
}

/**
 * Word documents become markdown rather than raw text: a requirement doc's
 * headings are its requirement IDs, and its tables are usually the rules.
 *
 * Via HTML, not mammoth's markdown writer — that one flattens table cells into
 * loose paragraphs, so "Manager | 25,000 | No" loses which limit belongs to
 * which role, which is exactly the content worth keeping.
 */
async function readDocx(filePath, fileName) {
  const [{ default: mammoth }, { default: TurndownService }, { gfm }] = await Promise.all([
    import('mammoth'),
    import('turndown'),
    import('turndown-plugin-gfm'),
  ]);

  const buffer = await fs.readFile(filePath);
  const { value: html } = await mammoth.convertToHtml({ buffer });

  const turndown = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });
  turndown.use(gfm);

  const content = turndown.turndown(normalizeTables(html)).trim();
  if (!content) {
    throw new Error(
      `${fileName} contains no readable text. If it is a scanned document, export it as a PDF instead.`,
    );
  }
  return content;
}

/**
 * Two fixes so Word tables come out as markdown pipe tables rather than raw HTML.
 *
 * Mammoth wraps each cell's text in <p>, which makes turndown's GFM rule treat
 * the table as complex and pass it through as HTML. And Word tables arrive with
 * every row in <tbody>, but the GFM rule only emits a pipe table when there is a
 * header row — so the first row is promoted, the usual reading of a data table.
 */
function normalizeTables(html) {
  const unwrapped = html.replace(/<(t[dh])([^>]*)>([\s\S]*?)<\/\1>/g, (match, tag, attrs, inner) => {
    const flattened = inner
      .replace(/<\/p>\s*<p[^>]*>/g, '<br>') // multi-paragraph cells keep their breaks
      .replace(/<\/?p[^>]*>/g, '');
    return `<${tag}${attrs}>${flattened}</${tag}>`;
  });

  return unwrapped.replace(/<table([^>]*)>([\s\S]*?)<\/table>/g, (match, attrs, inner) => {
    const rows = inner.replace(/<\/?(thead|tbody)[^>]*>/g, '');
    const firstRow = rows.match(/<tr[^>]*>[\s\S]*?<\/tr>/);
    if (!firstRow) return match;

    const header = firstRow[0].replace(/<td([^>]*)>/g, '<th$1>').replace(/<\/td>/g, '</th>');
    const body = rows.replace(firstRow[0], '');
    return `<table${attrs}><thead>${header}</thead><tbody>${body}</tbody></table>`;
  });
}

/** Cheaper PDF path: characters only, no layout, no diagrams. */
async function readPdfText(filePath, fileName) {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const buffer = await fs.readFile(filePath);
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });

  const content = text.trim();
  if (!content) {
    throw new Error(
      `${fileName} has no extractable text — it is probably scanned or image-only. `
      + 'Remove "pdfMode": "text" from config/default.json so Claude reads the pages directly.',
    );
  }
  return content;
}

/** Default PDF path: Claude reads the pages, so tables and diagrams survive. */
async function readPdfNative(filePath, fileName) {
  const buffer = await fs.readFile(filePath);
  return {
    kind: 'pdf',
    fileName,
    filePath,
    bytes: buffer.length,
    data: buffer.toString('base64'),
  };
}

async function readImage(filePath, fileName, mediaType) {
  const buffer = await fs.readFile(filePath);

  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(
      `${fileName} is ${mb(buffer.length)} MB, over the ${mb(MAX_IMAGE_BYTES)} MB per-image limit. `
      + 'Resize it, or crop it to the part that specifies behaviour.',
    );
  }

  return {
    kind: 'image',
    fileName,
    filePath,
    mediaType,
    bytes: buffer.length,
    data: buffer.toString('base64'),
  };
}

async function walk(dir, extensions) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const found = [];

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
      found.push(...(await walk(full, extensions)));
    } else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
      // Word writes ~$lock files alongside open documents; they are not readable.
      if (entry.name.startsWith('~$')) continue;
      found.push(full);
    }
  }

  return found;
}

function mb(bytes) {
  return (bytes / 1024 / 1024).toFixed(1);
}
