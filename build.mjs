import {mkdir, readFile, readdir, writeFile, copyFile} from 'node:fs/promises';

const types = {html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', jpg: 'image/jpeg'};
const assets = {};
for (const file of await readdir('public')) {
  const type = types[file.split('.').at(-1)];
  if (!type) throw new Error('Unknown asset type: ' + file);
  assets['/' + file] = {type, bytes: (await readFile('public/' + file)).toString('base64')};
}
await mkdir('dist/server', {recursive: true});
await mkdir('dist/.openai', {recursive: true});
await writeFile('dist/server/index.js', 'globalThis.delmaAssets = ' + JSON.stringify(assets) + ';\n' + await readFile('worker.mjs', 'utf8'));
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');

