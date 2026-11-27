import {mkdir, readFile, readdir, writeFile, copyFile} from 'node:fs/promises';

const types = {html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', jpg: 'image/jpeg', mp4: 'video/mp4'};
const assets = {};
const files = await readdir('public');
for (const file of files) {
  const type = types[file.split('.').at(-1)];
  if (!type) throw new Error('Unknown asset type: ' + file);
  let contents = await readFile('public/' + file);
  if (file === 'index.html' && files.includes('factory-floor.mp4')) {
    contents = Buffer.from(contents.toString().replace('id="factory-background"', 'id="factory-background" data-src="/factory-floor.mp4"'));
  }
  assets['/' + file] = {type, bytes: contents.toString('base64')};
}
await mkdir('dist/server', {recursive: true});
await mkdir('dist/.openai', {recursive: true});
await writeFile('dist/server/index.js', 'globalThis.delmaAssets = ' + JSON.stringify(assets) + ';\n' + await readFile('worker.mjs', 'utf8'));
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
