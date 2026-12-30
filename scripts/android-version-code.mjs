// Tauri ignores the prerelease part, so betas would share one versionCode.
// Stable releases end in 99 and therefore rank above their betas.
export function androidVersionCode(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[a-z]+\.(\d+))?$/.exec(version);
  const [major, minor, patch, pre = 99] = match?.slice(1).map((n) => (n === undefined ? n : Number(n))) ?? [];
  if (!match || major > 2000 || minor > 99 || patch > 99 || (match[4] !== undefined && pre > 98)) {
    throw new Error(`Aus Version ${version} lässt sich kein Android versionCode bilden (Minor und Patch 0-99, Beta 0-98).`);
  }
  return major * 1_000_000 + minor * 10_000 + patch * 100 + pre;
}
