import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/camera.css': ['camera.css', 'text/css; charset=utf-8'],
  '/camera.js': ['camera.js', 'text/javascript; charset=utf-8'],
  '/signal-client.js': ['signal-client.js', 'text/javascript; charset=utf-8'],
};
const assets = {};
for (const [url, [name, type]] of Object.entries(files)) {
  assets[url] = { type, body: await readFile(new URL(`../${name}`, import.meta.url), 'utf8') };
}
const source = await readFile(new URL('./worker.mjs', import.meta.url), 'utf8');
const output = process.argv[2] ?? 'dist/server/index.js';
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${source}\nexport default createWorker(${JSON.stringify(assets)});\n`);
