import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import process from 'node:process';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'coverage',
  '.vite',
  'fixtures/local',
]);
const ALLOWED_FILES = new Set([
  'LICENSE',
  'scripts/check-license-headers.mjs',
  'scripts/check-license-headers.test.mjs',
]);
const FORBIDDEN_PATTERNS = [
  /SPDX-License-Identifier:[^\r\n]*\b(?:A?L?GPL|GPLv?\d)/i,
  /\bGPLv\d/i,
  /\b(?:AGPL|LGPL)\b/i,
  /GNU\s+(?:Affero\s+|Lesser\s+)?General\s+Public\s+License/i,
];

function normalize(file) {
  return file.split(sep).join('/').replace(/^\.\//, '');
}

async function* walk(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return;
    }
    throw error;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name) && !IGNORED_DIRS.has(normalize(path))) {
        yield* walk(path);
      }
      continue;
    }
    if (entry.isFile()) yield path;
  }
}

async function trackedFiles() {
  try {
    const output = execFileSync('git', ['ls-files', '-z'], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return output.split('\0').filter((file) => file.length > 0);
  } catch {
    // Not a git checkout (for example a source tarball): scan the tree.
    const files = [];
    for await (const file of walk('.')) files.push(file);
    return files;
  }
}

const violations = [];
let scanned = 0;

for (const file of await trackedFiles()) {
  const normalized = normalize(file);
  if (ALLOWED_FILES.has(normalized)) continue;
  let bytes;
  try {
    bytes = await readFile(file);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      continue;
    }
    throw error;
  }
  // Skip binary files; all text formats and extensionless files are scanned.
  if (bytes.includes(0)) continue;
  scanned += 1;
  const lines = bytes.toString('utf8').split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (FORBIDDEN_PATTERNS.some((pattern) => pattern.test(line))) {
      violations.push(`${relative(process.cwd(), file)}:${index + 1}: ${line.trim()}`);
    }
  }
}

if (violations.length > 0) {
  console.error('Forbidden copyleft license expression or header found in tracked text files:');
  for (const violation of violations) {
    console.error(`  ${violation}`);
  }
  process.exit(1);
}

console.log(`License-header check passed (${scanned} tracked text files scanned).`);
