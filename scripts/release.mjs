import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const manifestPaths = [
  'package.json',
  'mcp/package.json',
  'src-tauri/tauri.conf.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock'
];
const changelogPath = 'CHANGELOG.md';
const groups = [
  'Breaking changes',
  'Features',
  'Fixes and performance',
  'Tests, build and tooling',
  'Other changes'
];

function versionNumber(input = '') {
  const number = input.replace(/^v/, '');
  if (!versionPattern.test(number)) {
    throw new Error('Use a stable version such as v0.4.0.');
  }
  return number;
}

function compareVersions(a, b) {
  const left = versionNumber(a).split('.').map(BigInt);
  const right = versionNumber(b).split('.').map(BigInt);
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] > right[index] ? 1 : -1;
    }
  }
  return 0;
}

export function renderReleaseEntry(version, commits, summary = '') {
  const tag = 'v' + versionNumber(version);
  const sections = new Map(groups.map(name => [name, []]));
  for (const { sha, subject } of commits) {
    if (!/^[\da-f]{7,64}$/i.test(sha) || /[\r\n]/.test(subject)) {
      throw new Error('Invalid commit history record.');
    }
    const kind = subject.match(/^([a-z]+)(?:\([^)]+\))?(!)?: /);
    const section = kind?.[2]
      ? 'Breaking changes'
      : kind?.[1] === 'feat'
        ? 'Features'
        : ['fix', 'perf', 'revert'].includes(kind?.[1])
          ? 'Fixes and performance'
          : ['test', 'ci', 'build', 'chore'].includes(kind?.[1])
            ? 'Tests, build and tooling'
            : 'Other changes';
    const safe = subject
      .replace(/[&<>@]/g, character => '&#' + character.codePointAt(0) + ';')
      .replace(/[\\[\]()*_~\x60]/g, '\\$&');
    sections.get(section).push('- ' + sha.slice(0, 12) + ' ' + safe);
  }
  const lines = ['## ' + tag];
  if (summary.trim()) lines.push('', summary.trim());
  for (const [section, entries] of sections) {
    if (entries.length) lines.push('', '### ' + section, '', ...entries);
  }
  return lines.join('\n');
}

function versionField(path, raw) {
  if (path.endsWith('.json')) {
    const declared = JSON.parse(raw).version;
    const match = /^(  "version"\s*:\s*")([^"\r\n]+)(")/m.exec(raw);
    if (match && match[2] === declared) {
      return { start: match.index + match[1].length, value: declared };
    }
  } else {
    const sections = raw.split(/(?=^\[{1,2}[^\r\n]+\]\s*$)/m);
    let start = 0;
    for (const section of sections) {
      const isAppPackage =
        (path.endsWith('.toml') && section.startsWith('[package]')) ||
        (path.endsWith('.lock') &&
          section.startsWith('[[package]]') &&
          /^name\s*=\s*"autumn"\s*$/m.test(section));
      if (isAppPackage) {
        const match = /^(version\s*=\s*")([^"\r\n]+)(")/m.exec(section);
        if (match) {
          return {
            start: start + match.index + match[1].length,
            value: match[2]
          };
        }
      }
      start += section.length;
    }
  }
  throw new Error('Could not find the application version in ' + path);
}

export function updatedManifests(files, requestedVersion) {
  const version = versionNumber(requestedVersion);
  const found = manifestPaths.map(path => {
    const raw = files.get(path);
    return { path, raw, ...versionField(path, raw) };
  });
  const current = found[0].value;
  if (
    !versionPattern.test(current) ||
    found.some(file => file.value !== current)
  ) {
    throw new Error(
      'Version manifests disagree. Reconcile them before releasing.'
    );
  }
  if (compareVersions(version, current) < 0) {
    throw new Error('Release version must not go backwards.');
  }
  return new Map(
    found.map(({ path, raw, start, value }) => [
      path,
      raw.slice(0, start) + version + raw.slice(start + value.length)
    ])
  );
}

function command(executable, args, cwd, input) {
  return execFileSync(executable, args, {
    cwd,
    encoding: 'utf8',
    input,
    maxBuffer: 16 * 1024 * 1024
  }).trimEnd();
}

function existingEntry(changelog, version) {
  return changelog
    .split(/(?=^## v\d+\.\d+\.\d+$)/m)
    .find(entry => entry.split('\n')[0] === '## v' + version)
    ?.trim();
}

function prepare({
  cwd,
  version,
  current,
  changelog,
  manifests,
  git,
  dryRun,
  since
}) {
  if (existingEntry(changelog, version)) {
    if (current !== version) {
      throw new Error('This version already exists in the changelog.');
    }
    console.log('v' + version + ' is already prepared.');
    return;
  }
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') {
    throw new Error('Fetch the full Git history and tags first.');
  }
  const tags = git(['tag', '--merged', 'HEAD'])
    .split('\n')
    .filter(tag => tag.startsWith('v') && versionPattern.test(tag.slice(1)))
    .sort((a, b) => compareVersions(b, a));
  const previous = tags[0];
  if (previous && compareVersions(version, previous) <= 0) {
    throw new Error('New version must be higher than ' + previous + '.');
  }
  if (git(['tag', '--list', 'v' + version])) {
    throw new Error('Tag v' + version + ' already exists.');
  }
  let base = previous;
  if (since) {
    base = git([
      'rev-parse',
      '--verify',
      '--end-of-options',
      since + '^{commit}'
    ]);
    try {
      git(['merge-base', '--is-ancestor', base, 'HEAD']);
    } catch {
      throw new Error('--since must point to a commit reachable from HEAD.');
    }
  }
  const range = base ? base + '..HEAD' : 'HEAD';
  const commits = git(['log', '--no-merges', '--format=%H%x09%s', range, '--'])
    .split('\n')
    .filter(Boolean)
    .map(line => {
      const divider = line.indexOf('\t');
      return { sha: line.slice(0, divider), subject: line.slice(divider + 1) };
    });
  if (!commits.length) throw new Error('No new commits in ' + range + '.');
  const entry = renderReleaseEntry(version, commits);
  if (dryRun) {
    console.log(entry);
    return;
  }
  const prior = changelog.replace(/^# Changelog(?:\r?\n|$)/, '').trim();
  for (const [path, content] of manifests) {
    const absolute = resolve(cwd, path);
    if (readFileSync(absolute, 'utf8') !== content)
      writeFileSync(absolute, content);
  }
  writeFileSync(
    resolve(cwd, changelogPath),
    '# Changelog\n\n' + entry + (prior ? '\n\n' + prior : '') + '\n'
  );
  console.log(
    'Prepared v' +
      version +
      ' from ' +
      range +
      ' (' +
      commits.length +
      ' commits).'
  );
}

function createDraft(cwd, version, changelog, git) {
  const entry = existingEntry(changelog, version);
  if (!entry) throw new Error('No changelog entry for v' + version + '.');
  if (
    git(['status', '--porcelain']) ||
    git(['branch', '--show-current']) !== 'main'
  ) {
    throw new Error('Create the release draft from a clean main branch.');
  }
  const repository = 'JoseCortezz25/autumn';
  const sha = git(['rev-parse', 'HEAD']);
  const remote = command(
    'gh',
    ['api', 'repos/' + repository + '/commits/main', '--jq', '.sha'],
    cwd
  );
  if (remote !== sha)
    throw new Error('Update main to match GitHub before creating the draft.');
  const url = command(
    'gh',
    [
      'release',
      'create',
      'v' + version,
      '--repo',
      repository,
      '--target',
      sha,
      '--title',
      'Autumn v' + version,
      '--draft',
      '--notes-file',
      '-'
    ],
    cwd,
    entry + '\n'
  );
  console.log(url);
}

function main(args) {
  const options = args[0] === '--' ? args.slice(1) : args;
  const [target, ...flags] = options;
  const usage =
    'Usage: pnpm release <version> [--dry-run] [--since=<ref>] | pnpm release <version> --draft';
  if (!target || target === '--help') {
    console.log(usage);
    return;
  }
  const dryRun = flags.includes('--dry-run');
  const draft = flags.includes('--draft');
  const sinceFlags = flags.filter(flag => flag.startsWith('--since='));
  const since = sinceFlags[0]?.slice('--since='.length);
  if (
    new Set(flags).size !== flags.length ||
    sinceFlags.length > 1 ||
    (sinceFlags.length > 0 && !since) ||
    (draft && flags.length > 1) ||
    flags.some(
      flag =>
        !['--dry-run', '--draft'].includes(flag) && !flag.startsWith('--since=')
    )
  ) {
    throw new Error(usage);
  }
  const version = versionNumber(target);
  const cwd = fileURLToPath(new URL('../', import.meta.url));
  const git = args => command('git', args, cwd);
  const files = new Map(
    manifestPaths.map(path => [path, readFileSync(resolve(cwd, path), 'utf8')])
  );
  const manifests = updatedManifests(files, version);
  const current = JSON.parse(files.get('package.json')).version;
  const path = resolve(cwd, changelogPath);
  const changelog = existsSync(path)
    ? readFileSync(path, 'utf8')
    : '# Changelog\n';
  if (draft) {
    if (current !== version) {
      throw new Error(
        'Prepare and merge the release version before creating its draft.'
      );
    }
    createDraft(cwd, version, changelog, git);
  } else {
    prepare({
      cwd,
      version,
      current,
      changelog,
      manifests,
      git,
      dryRun,
      since
    });
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
