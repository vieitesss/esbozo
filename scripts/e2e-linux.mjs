/**
 * `pnpm e2e:linux [e2e arguments]`: the browser suite in an Ubuntu image like the
 * one CI runs it on, so a failure that shows only in CI is fixed and proved where
 * it broke. The image is `docker/e2e.Dockerfile`, tagged with a hash of every
 * input it is built from.
 *
 * A Docker VM that does not share the worktree's host path mounts an empty
 * folder at `/src` instead. One short container asks the mount first, so a run
 * that cannot work says so before a copy, an install or a build starts.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { constants } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DOCKERFILE = join(ROOT, 'docker/e2e.Dockerfile');
const NODE_VERSION_FILE = join(ROOT, '.node-version');
const GO_MOD_FILE = join(ROOT, 'go.mod');

/** A `major.minor.patch` version, the only shape the image can install by name. */
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Every environment variable a run may want: the suite's own switches, and the agent key. */
const PASSED = /^(?:ESBOZO_|OPENCODE_API_KEY$)/;

const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
const pnpmVersion = pnpmOf(pkg.packageManager);
const nodeVersion = await nodeVersionCI();
const goVersion = await goVersionCI();
const image = await imageFor(nodeVersion, pnpmVersion, goVersion);

await dockerOrStop();
if (!(await imageExists())) {
  process.stdout.write(`building ${image} from docker/e2e.Dockerfile\n`);
  const built = await live('docker', [
    'build',
    '--file',
    DOCKERFILE,
    '--tag',
    image,
    '--build-arg',
    `NODE_VERSION=${nodeVersion}`,
    '--build-arg',
    `PNPM_VERSION=${pnpmVersion}`,
    '--build-arg',
    `GO_VERSION=${goVersion}`,
    ROOT,
  ]);
  if (built !== 0) {
    process.stderr.write(`the image build failed (${built}): pnpm e2e:linux cannot run\n`);
    process.exit(built);
  }
}

/** Whether the mount hands Docker a `node_modules` to mask. */
async function hostsNodeModules() {
  try {
    return (await stat(join(ROOT, 'node_modules'))).isDirectory();
  } catch {
    return false;
  }
}

const name = `esbozo-e2e-linux-${process.pid}`;
const maskNodeModules = await hostsNodeModules();
await mountOrStop();
const args = [
  'run',
  '--rm',
  '--init',
  '--shm-size',
  '1g',
  '--name',
  name,
  '--label',
  'esbozo-e2e-linux=1',
  '--volume',
  `${ROOT}:/src:ro`,
  // The mount is the host's worktree, `node_modules` included. Masking that one
  // path with an empty tmpfs hides the macOS binaries from every reader inside
  // the container; Docker refuses a tmpfs where the read-only `/src` has no such
  // directory, so a clean checkout leaves the flag out.
  ...(maskNodeModules ? ['--tmpfs', '/src/node_modules'] : []),
  ...Object.entries(process.env)
    .filter(([key]) => PASSED.test(key))
    .flatMap(([key, value]) => ['--env', `${key}=${value ?? ''}`]),
  ...(process.stdout.isTTY ? ['--tty'] : []),
  image,
  'sh',
  '/src/scripts/e2e-linux-container.sh',
  ...process.argv.slice(2),
];

const child = spawn('docker', args, { stdio: 'inherit' });

// A terminal's interrupt is already on its way to `docker`, which passes it into
// the container: a second copy would cut the suite's cleanup short, so this run
// only records it. A SIGTERM is never sent to the group by a terminal, so that
// one is passed on.
let interrupted;
process.on('SIGINT', () => {
  interrupted ??= 'SIGINT';
});
process.on('SIGTERM', () => {
  interrupted ??= 'SIGTERM';
  child.kill('SIGTERM');
});

const ended = await new Promise((resolve) => {
  let settled = false;
  const settle = (answer) => {
    if (settled) return;
    settled = true;
    resolve(answer);
  };
  child.once('error', (error) => {
    process.stderr.write(`docker: ${error.message}\n`);
    settle({ code: 1, signal: null });
  });
  child.once('close', (code, signal) => settle({ code, signal }));
});

// `--rm` removes the container the moment `docker` sees it end; a killed client
// may not have seen it, so the name is removed whatever happened. No such
// container is the usual answer, not a failure.
await removed(name);

process.exitCode =
  interrupted === undefined
    ? (ended.code ?? 128 + (constants.signals[ended.signal] ?? 0))
    : 128 + (constants.signals[interrupted] ?? 0);

/** The `pnpm` version `package.json`'s `packageManager` names, or a loud stop. */
function pnpmOf(packageManager) {
  const named = /^pnpm@(\S+)$/.exec(String(packageManager ?? '').trim());
  if (named === null) {
    fail(`package.json has no "packageManager": "pnpm@<version>", so the image cannot match CI`);
  }
  return named[1];
}

/**
 * The Node release CI installs, read from `.node-version`, the one file CI's
 * `actions/setup-node` reads too: `package.json`'s `engines` floor says what the
 * project needs, and this number pins what is proved.
 */
async function nodeVersionCI() {
  let said;
  try {
    said = (await readFile(NODE_VERSION_FILE, 'utf8')).trim();
  } catch (error) {
    fail(`cannot read .node-version, the Node version CI installs: ${error.message}`);
  }
  const version = VERSION.exec(said);
  if (version === null) {
    fail(`.node-version reads "${said}": it must hold one major.minor.patch version, as CI's setup-node reads it`);
  }
  return version.slice(1, 4).join('.');
}

async function goVersionCI() {
  let said;
  try {
    said = await readFile(GO_MOD_FILE, 'utf8');
  } catch (error) {
    fail(`cannot read go.mod, the Go version the image builds with: ${error.message}`);
  }
  const version = /^go\s+(\S+)$/m.exec(said);
  if (version === null) {
    fail('go.mod names no Go version: it must hold a "go <version>" line');
  }
  return version[1];
}

async function imageFor(node, pnpm, go) {
  const dockerfile = await readFile(DOCKERFILE);
  const fingerprint = createHash('sha256').update(dockerfile);
  for (const source of await copiedSources()) {
    fingerprint.update(`\ncopy ${source}\n`);
    try {
      fingerprint.update(await readFile(join(ROOT, source)));
    } catch (error) {
      fail(`docker/e2e.Dockerfile copies ${source}, which cannot be read: ${error.message}`);
    }
  }
  fingerprint.update(`\nnode ${node}\npnpm ${pnpm}\ngo ${go}\n`);
  return `esbozo:e2e-linux-${fingerprint.digest('hex').slice(0, 12)}`;
}

async function copiedSources() {
  const text = await readFile(DOCKERFILE, 'utf8');
  const sources = new Set();
  // A continuation line is the same instruction, so join before splitting.
  for (const line of text.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const copy = /^\s*COPY\s+(.*)$/i.exec(line);
    if (copy === null || copy[1].includes('--from=')) continue;
    const words = copy[1].trim().split(/\s+/).filter((word) => !word.startsWith('--'));
    for (const source of words.slice(0, -1)) {
      if (/[?*]/.test(source) || source.includes('[')) {
        fail(`docker/e2e.Dockerfile copies "${source}", which is not one file: the image fingerprint cannot cover it`);
      }
      sources.add(source);
    }
  }
  if (sources.size === 0) {
    fail('docker/e2e.Dockerfile copies no files in: the image fingerprint has no input to cover');
  }
  return [...sources].sort();
}

/** Whether the mount holds the worktree, asked in a container of its own: only a
 * container can answer it, because a Docker VM that does not share the host path
 * mounts an empty folder at `/src`. The check has to be its own container:
 * Docker cannot create the tmpfs over `/src/node_modules` in an empty mount, so
 * the real run would die on exit 125 about the container runtime instead of the
 * path.
 */
async function mountOrStop() {
  const check = `if [ -f "$1/package.json" ] && [ -e "$1/.git" ]; then
  exit 0
fi
printf '%s\\n' \\
  "pnpm e2e:linux: Docker cannot see $ESBOZO_HOST_WORKTREE" \\
  "It mounted that path at $1, and $1 holds no checkout." \\
  "A Docker VM that does not share a host path mounts an empty folder in its place;" \\
  "on macOS, Docker Desktop shares folders such as ones under your home folder, not /tmp." \\
  "Run this from a worktree under a shared path, such as one inside your home folder." >&2
exit 1`;
  const checked = await live('docker', [
    'run',
    '--rm',
    '--volume',
    `${ROOT}:/src:ro`,
    // Last, so a `ESBOZO_HOST_WORKTREE` of this shell cannot stand in for it.
    '--env',
    `ESBOZO_HOST_WORKTREE=${ROOT.replace(/\/$/, '')}`,
    image,
    'sh',
    '-c',
    check,
    'sh',
    '/src',
  ]);
  if (checked !== 0) process.exit(checked);
}

/** Stop with a message a person can act on. */
function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function dockerOrStop() {
  const answer = await quiet('docker', ['version', '--format', '{{.Server.Version}}']);
  if (answer.code === 0) return;
  const said = answer.stderr.trim().split('\n')[0];
  if (answer.code === 127 || /not found|ENOENT/.test(said)) {
    fail('the docker command is not on PATH: install Docker to run pnpm e2e:linux');
  }
  fail(`the Docker daemon does not answer${said === '' ? '' : `: ${said}`} (start Docker to run pnpm e2e:linux)`);
}

async function imageExists() {
  return (await quiet('docker', ['image', 'inspect', image])).code === 0;
}

async function removed(container) {
  await quiet('docker', ['rm', '--force', container]);
}

function quiet(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.once('error', (error) => resolve({ code: 127, stdout, stderr: error.message }));
    child.once('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
}

function live(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.once('error', (error) => {
      process.stderr.write(`${command}: ${error.message}\n`);
      resolve(1);
    });
    child.once('close', (code) => resolve(code ?? 1));
  });
}
