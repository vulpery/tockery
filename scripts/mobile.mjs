import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { androidVersionCode } from './android-version-code.mjs';

const [platform, command, ...args] = process.argv.slice(2);
if (!['android', 'ios'].includes(platform) || !['init', 'dev', 'build'].includes(command)) {
  console.error('Aufruf: pnpm mobile <android|ios> <init|dev|build> [Optionen]');
  process.exit(1);
}
if (platform === 'ios' && process.platform !== 'darwin') {
  console.error('Für iOS wird macOS mit Xcode benötigt.');
  process.exit(1);
}

// The hostname is part of the signed app. The runtime OAuth redirect URI is
// derived from the exact same configuration in Rust.
const host = process.env.TOCKERY_MOBILE_LOGIN_HOST?.trim();
if (!host || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(host)) {
  console.error('TOCKERY_MOBILE_LOGIN_HOST muss der für Tockery eingerichtete HTTPS-Hostname sein, ohne Schema, Port oder Pfad.');
  process.exit(1);
}

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
let versionCode;
try {
  versionCode = androidVersionCode(version);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const cli = fileURLToPath(new URL('../node_modules/@tauri-apps/cli/tauri.js', import.meta.url));
// `tauri <platform> init` creates the project with Tauri's default icons.
const icons = {
  android: ['android', 'gen/android/app/src/main/res'],
  ios: ['ios', 'gen/apple/Assets.xcassets/AppIcon.appiconset'],
}[platform];
const run = (...params) => {
  const result = spawnSync(process.execPath, [cli, ...params], { stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
};
function applyIcons() {
  const target = fileURLToPath(new URL(`../src-tauri/${icons[1]}`, import.meta.url));
  if (!existsSync(target)) {
    console.error(`Icon-Verzeichnis fehlt: ${target}. Bitte zuerst "pnpm mobile ${platform} init" ausführen.`);
    return 1;
  }
  const output = join(temp, 'icons');
  const status = run('icon', fileURLToPath(new URL('../src-tauri/icons/source/mobile-icons.json', import.meta.url)), '--output', output);
  if (status === 0) cpSync(join(output, icons[0]), target, { recursive: true });
  return status;
}

const temp = mkdtempSync(join(tmpdir(), 'tockery-mobile-'));
try {
  const config = join(temp, 'mobile.json');
  writeFileSync(config, JSON.stringify({
    bundle: { android: { versionCode } },
    plugins: {
      'deep-link': {
        mobile: [{ scheme: ['https'], host, path: ['/oauth/callback'], appLink: true }],
      },
    },
  }));
  const steps = [() => run(platform, command, ...args, '--config', config)];
  if (command === 'init') steps.push(applyIcons);
  else steps.unshift(applyIcons);
  process.exitCode = 0;
  for (const step of steps) {
    process.exitCode = step();
    if (process.exitCode) break;
  }
} finally {
  rmSync(temp, { force: true, recursive: true });
}
