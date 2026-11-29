import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { build, transform } from 'esbuild';
import { buildId, buildTime } from '../src/build-id.ts';
import { gitAnswer } from './git.mjs';
import { PAGE_ASSETS } from '../src/page-assets.ts';

const buildStamp = { id: buildId(gitAnswer), at: buildTime(new Date()) };

/**
 * A stylesheet with its comments and its indentation gone, as `minify` leaves
 * the JavaScript: esbuild's CSS minifier never sees a text-loaded one
 * (`loader: { '.css': 'text' }` hands it the source as an opaque string).
 */
async function minifiedCss(path) {
  const { code } = await transform(await readFile(path, 'utf8'), { loader: 'css', minify: true });
  return code;
}

const minifiedStylesheet = {
  name: 'minified-stylesheet',
  setup(bundle) {
    bundle.onLoad({ filter: /\.css$/ }, async (args) => ({
      contents: await minifiedCss(args.path),
      loader: 'text',
    }));
  },
};

await build({
  entryPoints: ['src/editor/main.ts'],
  outfile: 'dist/editor.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  logLevel: 'info',
});

/**
 * Rough.js's MIT notice is the banner below: `legalComments` has nothing to
 * keep, because the dependency's files carry no bang comment.
 */
await build({
  entryPoints: ['src/editor/embed.ts'],
  outfile: 'dist/embed.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  loader: { '.css': 'text' },
  plugins: [minifiedStylesheet],
  banner: { js: '/*! Rough.js, MIT License, Copyright (c) 2019 Preet Shihn */' },
  logLevel: 'info',
});

await mkdir('dist/fonts', { recursive: true });
await writeFile(
  'dist/editor.css',
  [await minifiedCss('src/editor/editor.css'), await minifiedCss('src/editor/page.css')].join('\n'),
);
await copyFile('src/editor/page.html', 'dist/editor.html');
await copyFile('fonts/Kalam-Regular.ttf', 'dist/fonts/Kalam-Regular.ttf');
await copyFile('fonts/OFL.txt', 'dist/fonts/OFL.txt');
await compressPageFiles();

execFileSync(process.execPath, ['scripts/build-core.mjs'], { stdio: 'inherit' });
execFileSync(process.execPath, ['scripts/version-stamp.mjs', 'dist/version'], { stdio: 'inherit' });
await writeFile('dist/build-id', `${buildStamp.id}\n`);
await writeFile('dist/built-at', `${buildStamp.at}\n`);

execFileSync('go', ['build', '-ldflags=-s -w', '-o', 'dist/ez', './cmd/ez'], {
  stdio: 'inherit',
  env: { ...process.env, GOTOOLCHAIN: 'local', CGO_ENABLED: '0' },
});

async function compressPageFiles() {
  const files = new Set(
    PAGE_ASSETS.filter((asset) => asset.mime.startsWith('text/')).map((asset) => asset.file),
  );
  for (const file of files) {
    const source = await readFile(`dist/${file}`);
    await writeFile(`dist/${file}.br`, brotliCompressSync(source));
    await writeFile(`dist/${file}.gz`, gzipSync(source));
  }
}
