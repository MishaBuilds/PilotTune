import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import process from 'node:process';

const ROOTS = ['packages', 'apps'];
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'coverage', '.vite']);
const FORBIDDEN_PATTERNS = [
  /SPDX-License-Identifier:\s*\(?\s*(?:A?L?GPL)/i,
  /GNU\s+(?:Affero\s+|Lesser\s+)?General\s+Public\s+License/i,
];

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
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        yield* walk(join(directory, entry.name));
      }
      continue;
    }
    if (entry.isFile()) {
      yield join(directory, entry.name);
    }
  }
}

const violations = [];
let scanned = 0;

for (const root of ROOTS) {
  for await (const file of walk(root)) {
    const bytes = await readFile(file);
    // Skip binary files; all text formats and extensionless files are scanned.
    if (bytes.includes(0)) {
      continue;
    }
    scanned += 1;
    const lines = bytes.toString('utf8').split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (FORBIDDEN_PATTERNS.some((pattern) => pattern.test(line))) {
        violations.push(`${relative(process.cwd(), file)}:${index + 1}: ${line.trim()}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error('Forbidden copyleft license header found in packages/ or apps/:');
  for (const violation of violations) {
    console.error(`  ${violation}`);
  }
  process.exit(1);
}

console.log(`License-header check passed (${scanned} files scanned in ${ROOTS.join(', ')}).`);
