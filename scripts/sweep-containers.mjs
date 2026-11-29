/**
 * The test containers a killed run left behind, removed before the next one
 * starts: every container `test/docker.ts` starts carries the test mark and the
 * owner, and this sweep removes only the ones whose owner is gone.
 *
 * A pid means one process only inside one boot and one pid namespace, and other
 * worktrees run the docker suite at the same time, on machines that may share a
 * daemon. So a pid answers for a process only when every owner label is there,
 * parses, and is this client's own; anything less is kept — no pid, a label that
 * will not parse, another host, another boot, another pid namespace. A pid the
 * system has recycled keeps a leak alive rather than end someone's run.
 */
import { execFile } from 'node:child_process';
import { readFile, readlink } from 'node:fs/promises';
import { hostname } from 'node:os';
import { promisify } from 'node:util';

const run = promisify(execFile);

const TEST = 'esbozo-test=1';
const PID = 'esbozo-test-pid';
const HOST = 'esbozo-test-host';
const MACHINE = 'esbozo-test-identity';

const FORMAT = `{{.ID}}\t{{.Label "${PID}"}}\t{{.Label "${HOST}"}}\t{{.Label "${MACHINE}"}}`;

const SHORT = 12;

const here = hostname();

if (process.argv.includes('--identity')) {
  process.stdout.write(`${await machineIdentity()}\n`);
} else {
  const listed = await testContainers();
  if (listed !== undefined) {
    const mine = await machineIdentity();
    const removed = [];
    let failed = 0;
    for (const container of listed.filter((each) => unowned(each, mine))) {
      const name = container.id.slice(0, SHORT);
      try {
        await run('docker', ['rm', '--force', container.id]);
        removed.push(name);
      } catch (error) {
        if (alreadyGone(error)) continue;
        process.stderr.write(`could not remove test container ${name}: ${reason(error)}\n`);
        failed += 1;
      }
    }
    if (removed.length > 0) {
      const count = `${removed.length} stale test container${removed.length === 1 ? '' : 's'}`;
      process.stdout.write(`removed ${count}: ${removed.join(' ')}\n`);
    }
    if (failed > 0) process.exitCode = 1;
  }
}

/**
 * What a pid means on this client: the boot and pid namespace on Linux, the
 * machine and boot time where pids are machine-wide. A container's owner is
 * compared only when its label carries this exact value, so a pid from another
 * boot, or from another pid namespace on this one, is never mistaken for a dead
 * process here. A platform with nothing to pin says so with the empty string,
 * which nothing matches: when unsure, keep.
 */
async function machineIdentity() {
  try {
    if (process.platform === 'linux') {
      const boot = (await readFile('/proc/sys/kernel/random/boot_id', 'utf8')).trim();
      return `${boot}/${await readlink('/proc/self/ns/pid')}`;
    }
    if (process.platform === 'darwin' || process.platform.endsWith('bsd')) {
      const { stdout } = await run('sysctl', ['-n', 'kern.boottime']);
      return `${here}/${stdout.trim().replace(/\s+/g, ' ')}`;
    }
  } catch (error) {
    process.stderr.write(
      `the test container sweep could not read this machine's identity: ${reason(error)}\n`,
    );
    process.exit(1);
  }
  return '';
}

async function testContainers() {
  let stdout;
  try {
    ({ stdout } = await run('docker', [
      'ps',
      '--all',
      '--filter',
      `label=${TEST}`,
      '--format',
      FORMAT,
    ]));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    process.stderr.write(`the test container sweep could not list containers: ${reason(error)}\n`);
    process.exit(1);
  }

  const containers = [];
  for (const line of stdout.split('\n')) {
    if (line.trim() === '') continue;
    const [id, pid, host, machine] = line.split('\t');
    if (id === undefined) continue;
    containers.push({
      id,
      pid: owner(pid),
      host: (host ?? '').trim(),
      identity: (machine ?? '').trim(),
    });
  }
  return containers;
}

function owner(pid) {
  const written = (pid ?? '').trim();
  return /^[1-9]\d*$/.test(written) ? Number(written) : undefined;
}

function unowned(container, mine) {
  if (container.pid === undefined) return false;
  if (container.host !== here) return false;
  if (mine === '' || container.identity !== mine) return false;
  return !answers(container.pid);
}

function answers(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // A process this user may not signal is still alive; only a missing one is gone.
    return error.code !== 'ESRCH';
  }
}

function alreadyGone(error) {
  return /No such (?:container|object)/i.test(reason(error));
}

function reason(error) {
  const failure = error ?? {};
  const said = `${failure.stderr ?? ''}${failure.message ?? ''}`.trim();
  return said.split('\n')[0] || 'docker said nothing';
}
