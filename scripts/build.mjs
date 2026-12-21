import { cp, mkdir, rm } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist/', root);
const entries = [
  'index.html', 'style.css', 'app.js', 'model.js', 'presets.js', 'i18n.js',
  'LICENSE', 'THIRD_PARTY_NOTICES.md',
  'favicon.ico', 'assets', 'locales', 'renderers',
];

await rm(output, { recursive: true, force: true });
await mkdir(output);
for (const entry of entries) {
  await cp(new URL(entry, root), new URL(entry, output), { recursive: true });
}
console.log('公開用ファイルを dist/ に出力しました。');
