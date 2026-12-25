import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  console.error('Aufruf: node scripts/bump-version.mjs <version>');
  process.exit(1);
}

const targets = [
  ['package.json', /^(  "version": ")[^"]+/m],
  ['src-tauri/tauri.conf.json', /^(  "version": ")[^"]+/m],
  ['src-tauri/Cargo.toml', /^(\[package\]\r?\nname = "tockery"\r?\nversion = ")[^"]+/m],
  ['src-tauri/Cargo.lock', /^(name = "tockery"\r?\nversion = ")[^"]+/m],
];

const updates = targets.map(([file, pattern]) => {
  const contents = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  if (!pattern.test(contents)) {
    console.error(`Version in ${file} nicht gefunden.`);
    process.exit(1);
  }
  return [file, contents.replace(pattern, (_, prefix) => prefix + version)];
});

for (const [file, contents] of updates) {
  writeFileSync(new URL(`../${file}`, import.meta.url), contents);
  console.log(`${file}: ${version}`);
}
