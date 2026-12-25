import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const cli = fileURLToPath(new URL('../node_modules/@tauri-apps/cli/tauri.js', import.meta.url));
  const result = spawnSync(process.execPath, [cli, platform, command, ...args, '--config', config], {
    stdio: 'inherit',
  });
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(temp, { force: true, recursive: true });
}
