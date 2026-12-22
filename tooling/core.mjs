#!/usr/bin/env node
// Switches this workspace between the core's packages from npm and a local checkout of the core.
//
//   pnpm core:link            link to the local core (../core, or BGS_CORE_DIR)
//   pnpm core:unlink          back to the versions from npm
//   pnpm core:bump [version]  move the catalog to a published version (default: the `next` tag)
//   node tooling/core.mjs guard   fail when a link to the core would be committed
//
// While linked, `.pnpmfile.cjs` points every @boardgame-studio package at the checkout, and the
// install writes no lockfile, so nothing linked can be committed.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKER = path.join(ROOT, 'node_modules', '.bgs-core-link');
const SCOPE = '@boardgame-studio/';

function pnpm(args, env = {}) {
  execFileSync('pnpm', args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } });
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Every package.json of the workspace, outside node_modules. */
function manifests(folder = ROOT, found = []) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const child = path.join(folder, entry.name);
    if (entry.isDirectory()) manifests(child, found);
    else if (entry.name === 'package.json') found.push(child);
  }
  return found;
}

function link() {
  const core = path.resolve(ROOT, process.env.BGS_CORE_DIR ?? '../core');
  if (!existsSync(path.join(core, 'packages', 'sdk', 'package.json'))) {
    fail(`There is no checkout of the core at ${core}. Set BGS_CORE_DIR to its folder.`);
  }
  if (!existsSync(path.join(core, 'packages', 'sdk', 'dist', 'index.js'))) {
    fail(
      `The core at ${core} is not built. Run "pnpm build" there, or keep "pnpm build:watch" running.`,
    );
  }
  pnpm(['install', '--config.lockfile=false', '--config.optimistic-repeat-install=false'], {
    BGS_CORE_LINK: core,
  });
  writeFileSync(MARKER, `${core}\n`);
  console.log(`\nLinked to the core at ${core}. "pnpm core:unlink" goes back to npm.`);
}

function unlink() {
  rmSync(MARKER, { force: true });
  pnpm(['install', '--frozen-lockfile', '--config.optimistic-repeat-install=false']);
  console.log('\nThe core comes from npm again.');
}

function latestNext() {
  return execFileSync('npm', ['view', `${SCOPE}sdk`, 'dist-tags.next'], {
    encoding: 'utf8',
  }).trim();
}

function bump(version = latestNext()) {
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail(`"${version}" is not a version.`);
  const workspace = path.join(ROOT, 'pnpm-workspace.yaml');
  const before = readFileSync(workspace, 'utf8');
  const after = before.replace(
    /^(\s+'@boardgame-studio\/[^']+':\s*)\S+$/gm,
    (_line, start) => `${start}${version}`,
  );
  writeFileSync(workspace, after);
  bumpProject(version);
  rmSync(MARKER, { force: true });
  pnpm(['install', '--config.optimistic-repeat-install=false']);
  console.log(`\nThe core is now ${version}, from npm.`);
}

/** What else names the core's version in this repository: `platform` in each game.json. */
function bumpProject(version) {
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    const file = path.join(ROOT, entry.name, 'game.json');
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    writeFileSync(file, text.replace(/("platform":\s*")[^"]*(")/, `$1^${version}$2`));
  }
}

function guard() {
  const problems = [];
  const lockfile = path.join(ROOT, 'pnpm-lock.yaml');
  const lock = existsSync(lockfile) ? readFileSync(lockfile, 'utf8') : '';
  const linked = /'(@boardgame-studio\/[^']+)':\n\s+specifier: [^\n]+\n\s+version: (?:link|file):/g;
  for (const [, name] of lock.matchAll(linked)) problems.push(`pnpm-lock.yaml links ${name}.`);
  for (const file of manifests()) {
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    for (const field of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
        if (name.startsWith(SCOPE) && /^(link|file):/.test(spec)) {
          problems.push(`${path.relative(ROOT, file)} links ${name}.`);
        }
      }
    }
  }
  if (problems.length > 0) {
    fail(`The core must come from npm in what is committed:\n- ${problems.join('\n- ')}`);
  }
  if (existsSync(MARKER)) {
    console.warn(
      `Note: this install is linked to the core at ${readFileSync(MARKER, 'utf8').trim()}. ` +
        'The checks run against it. Run "pnpm core:unlink" for the real check against npm.',
    );
  }
}

const [command, argument] = process.argv.slice(2);
const commands = { link, unlink, bump: () => bump(argument), guard };
const run = commands[command];
if (run === undefined) fail('Usage: node tooling/core.mjs link | unlink | bump [version] | guard');
run();
