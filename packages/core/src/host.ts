import { readFileSync } from 'node:fs';
import type { HostOS } from './types.ts';

export function detectHost(platform: NodeJS.Platform = process.platform, procVersion?: string): HostOS {
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'macos';
  let v = procVersion;
  if (v === undefined) {
    try { v = readFileSync('/proc/version', 'utf8'); } catch { v = ''; }
  }
  return /microsoft/i.test(v) ? 'wsl' : 'linux';
}
