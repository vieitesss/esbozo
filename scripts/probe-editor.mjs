/**
 * A live-editor probe: `pnpm probe` boots the built editor in Chromium and runs a
 * probe module against it.
 *
 * Usage: `pnpm probe [probe.mjs]`, or `pnpm probe < probe.mjs` to read the probe
 * from stdin. `--folder <dir>` serves another build (default `dist`).
 *
 * The probe module's default export is called with `{ page, url, cdp }`:
 *
 * - `page` — the live Playwright page, opened on the editor;
 * - `url` — where it was opened;
 * - `cdp()` — a CDP session on that page, for the input only the browser
 *   protocol can send (`tests/cdp.ts` is where the editor's own suite uses one).
 *
 * What the probe returns is printed as JSON on stdout, and the page's URL goes to
 * stderr before the probe runs. It serves `dist/` as it finds it: `pnpm probe`
 * does not build.
 */
import { rmSync } from 'node:fs';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PAGE_ASSETS, answerPageAsset } from '../src/page-assets.ts';

/**
 * Playwright, as the e2e stack installed it. `playwright-core` arrives with
 * `@e2e-dev/web`, so it is resolved through that dependency's own folder instead
 * of naming a `.pnpm/playwright-core@<version>` path that moves on every upgrade.
 */
const fromRepo = createRequire(import.meta.url);
const fromWeb = createRequire(fromRepo.resolve('@e2e-dev/web'));
const { chromium } = fromWeb('playwright-core');
const EDITOR_PAGE = PAGE_ASSETS.find((entry) => entry.path === '/editor.html');

const VIEWPORT = { width: 1280, height: 800 };

const CONTEXT = '{ page, url, cdp }';

function options(argv) {
  const options = { probe: undefined, folder: 'dist' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--folder') {
      options.folder = argv[index + 1];
      index += 1;
    } else if (arg === '-') {
      options.probe = undefined;
    } else if (arg.startsWith('-')) {
      throw new Error(`unknown option "${arg}"`);
    } else {
      options.probe = arg;
    }
  }
  if (options.folder === undefined) throw new Error('--folder needs a folder');
  return options;
}

/**
 * The built page on an ephemeral port, answered from the one table `ez serve` and
 * `scripts/serve.mjs` share. Every connection is held so `closeAllConnections`
 * can end a run that left the page loading something.
 */
function serve(folder) {
  const server = createServer((request, response) => answerPageAsset(folder, request, response));
  return new Promise((started, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', () => started({ server, port: server.address().port }));
  });
}

async function probeFile(path) {
  if (path !== undefined) {
    return resolve(path);
  }
  if (process.stdin.isTTY) {
    throw new Error(`no probe: pass the path to one, or pipe its source in, as ${CONTEXT}`);
  }
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const folder = await own(
    mkdtemp(join(tmpdir(), 'esbozo-probe-')),
    (path) => rm(path, { recursive: true, force: true }),
    (path) => rmSync(path, { recursive: true, force: true }),
  );
  const file = join(folder, 'probe.mjs');
  await writeFile(file, Buffer.concat(chunks));
  return file;
}

const owned = [];

let stopping = false;
let closing;

const failures = [];

/**
 * Owns one acquisition. `dispose` gives back what `landing` resolves to, and
 * `disposeNow` is the same in the synchronous form a probe that calls
 * `process.exit` itself leaves room for.
 */
function own(landing, dispose, disposeNow) {
  const held = { landing, dispose, disposeNow, value: undefined, landed: false, closed: false };
  owned.push(held);
  void landing.then(
    (value) => {
      held.value = value;
      held.landed = true;
      if (stopping) void close(held);
    },
    () => {
      held.landed = true;
    },
  );
  return landing;
}

/** Gives one thing back once, whether it landed already or is still landing. */
async function close(held) {
  if (held.closed) return;
  held.closed = true;
  const value = held.landed ? held.value : await held.landing.catch(() => undefined);
  if (value === undefined) return;
  try {
    await held.dispose(value);
  } catch (error) {
    // One resource that will not close cannot keep the others open, and none of
    // them goes unreported: the run exits as the failure it is.
    failures.push(error);
  }
}

function stop() {
  closing ??= (async () => {
    stopping = true;
    for (;;) {
      const owed = owned.filter((held) => !held.closed);
      if (owed.length === 0) return;
      await Promise.all(owed.map((held) => close(held)));
    }
  })();
  return closing;
}

function reportFailures() {
  const unreported = failures.splice(0);
  if (unreported.length === 0) return;
  for (const error of unreported) {
    process.stderr.write(`cleanup failed: ${error?.message ?? String(error)}\n`);
  }
  process.exitCode = 1;
}

/**
 * A probe that calls `process.exit` itself skips `finally`: this hook is the one
 * last look the run gets, and only what can be given back synchronously is.
 */
process.on('exit', () => {
  for (const held of owned) {
    if (!held.closed && held.landed && held.value !== undefined) {
      try {
        held.disposeNow?.(held.value);
      } catch (error) {
        failures.push(error);
      }
    }
  }
  reportFailures();
});

let interrupted = false;

function interrupt(code) {
  interrupted = true;
  void stop().then(() => {
    reportFailures();
    process.exit(code);
  });
}
process.once('SIGINT', () => interrupt(130));
process.once('SIGTERM', () => interrupt(143));

async function main() {
  const chosen = options(process.argv.slice(2));
  const folder = resolve(chosen.folder);
  const file = await probeFile(chosen.probe);
  if (interrupted) return;
  let probe;
  try {
    ({ default: probe } = await import(pathToFileURL(file).href));
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && chosen.probe !== undefined) {
      throw new Error(`no probe at "${chosen.probe}": ${error.message}`);
    }
    throw error;
  }
  if (typeof probe !== 'function') {
    throw new Error(`a probe must export default an async function of ${CONTEXT}`);
  }

  const built = join(folder, EDITOR_PAGE.file);
  const found = await stat(built).catch(() => undefined);
  if (found?.isFile() !== true) {
    throw new Error(`no built page at ${built}: run pnpm build first`);
  }

  if (interrupted) return;
  const browser = await own(chromium.launch(), (launched) => launched.close());
  if (interrupted) return;
  const served = await own(
    serve(folder),
    ({ server }) => new Promise((closed) => {
      server.close(() => closed());
      server.closeAllConnections();
    }),
  );
  if (interrupted) return;
  const url = `http://127.0.0.1:${served.port}${EDITOR_PAGE.path}`;
  process.stderr.write(`probing ${url}\n`);
  const page = await browser.newPage({ viewport: VIEWPORT });
  await page.goto(url, { waitUntil: 'load' });
  const returned = await probe({ page, url, cdp: () => page.context().newCDPSession(page) });
  process.stdout.write(`${JSON.stringify(returned ?? null, null, 2)}\n`);
}

try {
  await main();
} catch (error) {
  if (!interrupted) {
    process.stderr.write(`probe failed: ${error?.message ?? String(error)}\n`);
    if (error?.stack !== undefined) process.stderr.write(`${error.stack}\n`);
  }
  process.exitCode = interrupted ? 130 : 1;
} finally {
  await stop();
  reportFailures();
}
