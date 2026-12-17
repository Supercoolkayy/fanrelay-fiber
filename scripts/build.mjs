import { mkdir, readdir, readFile, writeFile, copyFile } from 'node:fs/promises';

const files = {};
for (const dir of ['assets', 'web']) {
  for (const name of await readdir(dir)) {
    if (!/\.(webp|js|css|html|woff2|webm|json|txt|mp4)$/.test(name)) continue;
    if (Object.hasOwn(files, name)) throw new Error('Duplicate asset name: ' + name);
    const bytes = await readFile(dir + '/' + name);
    files[name] = /\.(webp|woff2|webm|mp4)$/.test(name)
      ? { base64: bytes.toString('base64') }
      : { text: bytes.toString() };
  }
}
files['receipts.json'] = { text: await readFile('demo/receipts.json', 'utf8') };
const captions = await readFile('demo/FanRelay.srt', 'utf8');
files['demo.vtt'] = { text: 'WEBVTT\n\n' + captions.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2') };
const worker = await Promise.all(
  ['rail', 'contest', 'wallet', 'api', 'index'].map((name) => readFile('worker/' + name + '.js', 'utf8'))
);
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
// Source downloads run locally without the hosted project's identity.
try {
  await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await writeFile('dist/.openai/hosting.json', JSON.stringify({ d1: 'DB' }));
}
const output = `const files=${JSON.stringify(files)};\n${worker.join('\n')}`;
await writeFile('dist/server/index.js', output);
console.log('FanRelay Fiber built', Object.keys(files).length, 'assets,', output.length, 'bytes');
