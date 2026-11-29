/**
 * A static file server for the built editor page, because ES modules do not load
 * from `file://`: the e2e suite needs one, the page table is the one `ez serve`
 * answers from.
 */
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { answerPageAsset } from '../src/page-assets.ts';

const folder = resolve(process.argv[2] ?? 'dist');
const port = Number(process.argv[3] ?? 4319);

const server = createServer((request, response) => answerPageAsset(folder, request, response));

server.listen(port, '127.0.0.1', () => {
  const address = server.address();
  const bound = typeof address === 'object' && address !== null ? address.port : port;
  process.stdout.write(`serving ${folder} on http://127.0.0.1:${bound}/\n`);
});
