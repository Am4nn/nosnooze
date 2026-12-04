import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'nosnooze-commit-'));
process.env.DATA_DIR = join(root, 'data');
const { runningCommit } = await import('../server/main.js');

after(() => rmSync(root, { recursive: true, force: true }));

const MAIN = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const FEATURE = 'f0e1d2c3b4a5968778695a4b3c2d1e0f12345678';
const PACKED = '0123456789abcdef0123456789abcdef01234567';
const DETACHED = 'fedcba9876543210fedcba9876543210fedcba98';

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

// A checkout whose own git folder holds its branches, and a worktree beside it whose .git is a file pointing into it.
const repo = join(root, 'repo');
const common = join(repo, '.git');
write(join(common, 'HEAD'), 'ref: refs/heads/main\n');
write(join(common, 'refs', 'heads', 'main'), `${MAIN}\n`);
write(join(common, 'refs', 'heads', 'feature'), `${FEATURE}\n`);
write(join(common, 'packed-refs'), `# pack-refs with: peeled fully-peeled sorted\n${PACKED} refs/heads/packed\n^${DETACHED}\n`);
const worktree = join(root, 'worktree');
const own = join(common, 'worktrees', 'worktree');
write(join(worktree, '.git'), `gitdir: ${own}\n`);
write(join(own, 'commondir'), '../..\n');
const headIs = (text) => write(join(own, 'HEAD'), text);

test('a checkout names the commit its branch is on', () => {
  assert.equal(runningCommit(repo), MAIN.slice(0, 7));
});

test('a worktree follows its .git file and finds its branch in the folder the worktrees share', () => {
  headIs('ref: refs/heads/feature\n');
  assert.equal(runningCommit(worktree), FEATURE.slice(0, 7));
});

test('a branch git has packed away is read from packed-refs', () => {
  headIs('ref: refs/heads/packed\n');
  assert.equal(runningCommit(worktree), PACKED.slice(0, 7));
});

test('a worktree on a bare commit names it', () => {
  headIs(`${DETACHED}\n`);
  assert.equal(runningCommit(worktree), DETACHED.slice(0, 7));
});

test('a copy without git, or a branch that is nowhere, leaves the commit out', () => {
  assert.equal(runningCommit(join(root, 'nowhere')), undefined);
  headIs('ref: refs/heads/gone\n');
  assert.equal(runningCommit(worktree), undefined);
});
