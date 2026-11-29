import { spawn } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { constants, tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The names `test/temp.ts` makes. Only `esbozo*` names are ours: Chromium and
 * the e2e runner write their own entries in the folder, and those are theirs to
 * leave.
 */
const OURS = 'esbozo';

/**
 * This run's own folder, handed to the command as `TMPDIR`. Short, because a
 * Unix socket under it has 104 bytes of path on macOS to fit in.
 */
const GUARD = 'esbozo-g-';

const USAGE = 'Usage: node scripts/fresh-tmp.mjs <command> [arguments...]';

const command = process.argv.slice(2);
if (command.length === 0) {
  process.stderr.write(`${USAGE}\n`);
  process.exit(2);
}

const folder = await mkdtemp(join(tmpdir(), GUARD));

let interrupted;

const child = spawn(command[0], command.slice(1), {
  stdio: 'inherit',
  env: { ...process.env, TMPDIR: folder },
});

/**
 * A terminal interrupt is already on its way to the command: the terminal sends
 * SIGINT to every process in the foreground group, and the command is one of
 * them. A second copy would be a second signal — e2e reads the second as "force
 * the cleanup" — so this run only records it, and lets the command's own
 * cleanup finish before the folder is read.
 */
process.on('SIGINT', () => {
  interrupted ??= 'SIGINT';
});

/**
 * A SIGTERM is never sent to the group by a terminal: it is aimed at this run, so
 * the command only hears it if this run passes it on.
 */
process.on('SIGTERM', () => {
  interrupted ??= 'SIGTERM';
  child.kill('SIGTERM');
});

let unstarted = false;
const ended = await new Promise((resolve) => {
  child.once('error', (error) => {
    process.stderr.write(`${command[0]}: ${error.message}\n`);
    unstarted = true;
    resolve({ code: null, signal: null });
  });
  child.once('close', (code, signal) => resolve({ code, signal }));
});

const left = await readdir(folder)
  .then((names) => names.filter((name) => name.startsWith(OURS)).sort())
  .catch(() => []);
await rm(folder, { recursive: true, force: true });

if (left.length > 0) {
  process.stderr.write(
    [
      `${left.length} temporary folder${left.length === 1 ? '' : 's'} left behind in ${folder}:`,
      ...left.map((name) => `  ${name}`),
      '',
      'A test that makes a folder removes it in its runner\'s teardown: `after` in',
      '`test/temp.ts`, `afterAll` in `tests/`. A name here means one of them stopped.',
      '',
    ].join('\n'),
  );
  process.exitCode = 1;
} else if (interrupted !== undefined) {
  process.exitCode = 128 + (constants.signals[interrupted] ?? 0);
} else if (ended.code !== null) {
  process.exitCode = ended.code;
} else if (!unstarted) {
  // The command was killed by a signal this run never saw: report it as a shell does.
  process.exitCode = 128 + (constants.signals[ended.signal] ?? 0);
} else {
  process.exitCode = 1;
}
