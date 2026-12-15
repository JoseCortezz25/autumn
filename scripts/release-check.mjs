import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const fixtures = new Map([
  ['package.json', '{\n  "version": "0.2.0"\n}\n'],
  ['mcp/package.json', '{\n  "version": "0.2.0"\n}\n'],
  ['src-tauri/tauri.conf.json', '{\n  "version": "0.2.0"\n}\n'],
  [
    'src-tauri/Cargo.toml',
    '[package]\nname = "autumn"\nversion = "0.2.0"\n\n[dependencies]\nother = "0.2.0"\n'
  ],
  [
    'src-tauri/Cargo.lock',
    'version = 4\n\n[[package]]\nname = "autumn"\nversion = "0.2.0"\n\n[[package]]\nname = "other"\nversion = "0.2.0"\n'
  ]
]);

function makeRepo(t) {
  const root = mkdtempSync(join(tmpdir(), 'autumn-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['src-tauri', 'scripts', 'mcp']) mkdirSync(join(root, dir));
  const path = join(root, 'scripts', 'release.mjs');
  copyFileSync(new URL('./release.mjs', import.meta.url), path);
  for (const [file, content] of fixtures)
    writeFileSync(join(root, file), content);
  const git = (...args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Release Fixture');
  git('config', 'user.email', 'release@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('add', '.');
  git('commit', '-qm', 'feat: old baseline');
  const run = (...args) =>
    spawnSync(process.execPath, [path, ...args], {
      cwd: root,
      encoding: 'utf8'
    });
  const read = file => readFileSync(join(root, file), 'utf8');
  return { root, git, run, read };
}

test('updates every version and leaves dependency versions intact', t => {
  const { run, read } = makeRepo(t);
  assert.equal(run('v0.4.0').status, 0);
  for (const path of [...fixtures.keys()].slice(0, 3))
    assert.equal(JSON.parse(read(path)).version, '0.4.0');
  assert.match(
    read('src-tauri/Cargo.toml'),
    /name = "autumn"\nversion = "0\.4\.0"/
  );
  assert.match(
    read('src-tauri/Cargo.lock'),
    /name = "autumn"\nversion = "0\.4\.0"/
  );
  assert.match(
    read('src-tauri/Cargo.lock'),
    /name = "other"\nversion = "0\.2\.0"/
  );
  assert.match(read('CHANGELOG.md'), /## v0\.4\.0[\s\S]+feat: old baseline/);
});

test('dry run uses the latest reachable stable tag and leaves the repo clean', t => {
  const { run, git, read } = makeRepo(t);
  git('tag', 'v0.2.0');
  git('commit', '--allow-empty', '-qm', 'fix: newer fix');
  git('tag', 'v0.3.0-rc.1');
  const r = run('v0.4.0', '--dry-run');
  assert.equal(r.status, 0);
  assert.match(r.stdout, /fix: newer fix/);
  assert.doesNotMatch(r.stdout, /old baseline/);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(JSON.parse(read('package.json')).version, '0.2.0');
});

test('an untagged release can use an explicit previous commit', t => {
  const { run, git, read } = makeRepo(t);
  const base = git('rev-parse', 'HEAD');
  git('commit', '--allow-empty', '-qm', 'feat: new feature');
  assert.equal(run('v0.4.0', '--since=' + base).status, 0);
  assert.match(read('CHANGELOG.md'), /new feature/);
  assert.doesNotMatch(read('CHANGELOG.md'), /old baseline/);
});

test('preserves the existing changelog and re-running a prepared release is safe', t => {
  const { run, git, read } = makeRepo(t);
  assert.equal(run('v0.4.0').status, 0);
  const original = read('CHANGELOG.md');
  assert.match(run('v0.4.0').stdout, /already prepared/);
  assert.equal(read('CHANGELOG.md'), original);
  git('add', '.');
  git('commit', '-qm', 'chore: prepare v0.4.0');
  git('tag', 'v0.4.0');
  git('commit', '--allow-empty', '-qm', 'fix: next update');
  assert.equal(run('v0.4.1').status, 0);
  const next = read('CHANGELOG.md');
  assert.match(
    next,
    /## v0\.4\.1[\s\S]+next update[\s\S]+## v0\.4\.0[\s\S]+old baseline/
  );
});

test('refuses invalid, decreasing and out-of-date versions without edits', t => {
  const { run, git, read } = makeRepo(t);
  for (const target of ['latest', 'v0.1.0', 'v0.4.0-rc.1'])
    assert.notEqual(run(target).status, 0);
  git('tag', 'v0.5.0');
  assert.notEqual(run('v0.4.0').status, 0);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(JSON.parse(read('package.json')).version, '0.2.0');
});

test('rejects conflicting version manifests, and never drafts unprepared versions', t => {
  const { root, run } = makeRepo(t);
  assert.match(run('v0.4.0', '--draft').stderr, /Prepare and merge/);
  writeFileSync(join(root, 'mcp/package.json'), '{\n  "version": "0.3.0"\n}\n');
  assert.match(run('v0.4.0').stderr, /Version manifests disagree/);
});

test('draft mode rejects an uncommitted release before running GitHub CLI', t => {
  const { run } = makeRepo(t);
  assert.equal(run('v0.4.0').status, 0);
  assert.match(run('v0.4.0', '--draft').stderr, /clean main branch/);
});

test(
  'after a synced merge, passes the committed notes to gh in draft mode only',
  { skip: process.platform === 'win32' },
  t => {
    const { root, git, run } = makeRepo(t);
    assert.equal(run('v0.4.0').status, 0);
    git('add', '.');
    git('commit', '-qm', 'chore: prepare release');
    const sha = git('rev-parse', 'HEAD');
    const tools = mkdtempSync(join(tmpdir(), 'autumn-release-gh-'));
    t.after(() => rmSync(tools, { recursive: true, force: true }));
    const capture = join(tools, 'capture.json');
    writeFileSync(
      join(tools, 'gh'),
      [
        '#!/usr/bin/env node',
        "const fs = require('node:fs');",
        'const args = process.argv.slice(2);',
        "if (args[0] === 'api') console.log(process.env.TEST_REMOTE);",
        "else fs.writeFileSync(process.env.TEST_CAPTURE, JSON.stringify({ args, notes: fs.readFileSync(0, 'utf8') }));",
        ''
      ].join('\n'),
      { mode: 0o755 }
    );
    const invoke = remote =>
      spawnSync(
        process.execPath,
        [join(root, 'scripts', 'release.mjs'), 'v0.4.0', '--draft'],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: tools + ':' + process.env.PATH,
            TEST_REMOTE: remote,
            TEST_CAPTURE: capture
          }
        }
      );
    assert.match(invoke('another-sha').stderr, /Update main/);
    assert.throws(() => readFileSync(capture), { code: 'ENOENT' });
    const result = invoke(sha);
    assert.equal(result.status, 0, result.stderr);
    const { args, notes } = JSON.parse(readFileSync(capture, 'utf8'));
    assert.deepEqual(args.slice(0, 3), ['release', 'create', 'v0.4.0']);
    assert.equal(args[args.indexOf('--target') + 1], sha);
    assert.ok(args.includes('--draft'));
    assert.match(notes, /## v0\.4\.0[\s\S]+old baseline/);
  }
);
