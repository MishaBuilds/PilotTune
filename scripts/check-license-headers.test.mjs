import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import process from 'node:process';

const SCRIPT = resolve(import.meta.dirname, 'check-license-headers.mjs');

function repoWith(files) {
  const dir = mkdtempSync(join(tmpdir(), 'pilottune-gpl-gate-'));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content, 'utf8');
  }
  execFileSync('git', ['add', '.'], { cwd: dir });
  return dir;
}

function runGate(dir) {
  return spawnSync(process.execPath, [SCRIPT], {
    cwd: dir,
    encoding: 'utf8',
  });
}

test('allows Apache-2.0 text and prose mentions of GPL-3.0', () => {
  const dir = repoWith({
    'README.md': 'No GPL-3.0 code from betaflight is copied here.\n',
    'LICENSE': 'GNU General Public License\n',
    'src/allowed.ts': '// Apache-2.0 clean-room; depends on betaflight CLI interface facts.\n',
  });
  try {
    const result = runGate(dir);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('catches SPDX expressions with GPL anywhere in a tracked file', () => {
  for (const line of [
    '// SPDX-License-Identifier: MIT OR GPL-3.0-only\n',
    '/* SPDX-License-Identifier: (AGPL-3.0-or-later) */\n',
    '// SPDX-License-Identifier: LGPL-2.1-only\n',
  ]) {
    const dir = repoWith({ 'docs/note.ts': line });
    try {
      const result = runGate(dir);
      assert.notEqual(result.status, 0, line);
      assert.match(result.stderr, /Forbidden copyleft/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('catches GPLv3, AGPL, LGPL and GNU license headers outside packages/apps', () => {
  for (const line of [
    '// GPLv3 license\n',
    '// AGPL header\n',
    'License: LGPL\n',
    'GNU General Public License version 3\n',
    'GNU Affero General Public License\n',
  ]) {
    const dir = repoWith({ 'tools/hello.txt': line });
    try {
      const result = runGate(dir);
      assert.notEqual(result.status, 0, line);
      assert.match(result.stderr, /tools[\\/]hello\.txt/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('ignores untracked files and the gate script itself', () => {
  const dir = repoWith({
    'README.md': 'Apache-2.0\n',
    'scripts/check-license-headers.mjs': '// GPLv3 in self test\n',
  });
  try {
    writeFileSync(join(dir, 'untracked.txt'), 'SPDX-License-Identifier: GPL-3.0-only\n');
    const result = runGate(dir);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
