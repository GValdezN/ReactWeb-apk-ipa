import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ToolContext } from '@universal-mobile/core';

export interface AndroidToolchain { sdk: string | null; java: string | null; javaMajor: number | null; javaHome: string | null; problems: string[] }

export function findAndroidSdk(ctx: ToolContext, home = homedir()): string | null {
  const props = join(ctx.projectDir, 'android', 'local.properties');
  const fromProps = existsSync(props) ? readFileSync(props, 'utf8').match(/^sdk\.dir=(.+)$/m)?.[1]?.trim().replace(/\\([:\\])/g, '$1') : undefined;
  const local = ctx.env.LOCALAPPDATA;
  const guesses = [
    ctx.env.ANDROID_HOME, ctx.env.ANDROID_SDK_ROOT, fromProps,
    ctx.host === 'macos' ? join(home, 'Library', 'Android', 'sdk') : undefined,
    ctx.host === 'windows' && local ? join(local, 'Android', 'Sdk') : undefined,
    ctx.host === 'linux' || ctx.host === 'wsl' ? join(home, 'Android', 'Sdk') : undefined,
  ];
  return guesses.find((g): g is string => !!g && existsSync(g)) ?? null;
}

export async function findJava(ctx: ToolContext): Promise<{ path: string; major: number; home: string | null } | null> {
  const exe = ctx.host === 'windows' ? 'java.exe' : 'java';
  const studio = ctx.host === 'macos' ? '/Applications/Android Studio.app/Contents/jbr/Contents/Home'
    : ctx.host === 'windows' ? join(ctx.env.ProgramFiles ?? 'C:\\Program Files', 'Android', 'Android Studio', 'jbr') : '/opt/android-studio/jbr';
  const options: { path: string; home: string | null }[] = [];
  for (const home of [ctx.env.JAVA_HOME, studio]) if (home && existsSync(join(home, 'bin', exe))) options.push({ path: join(home, 'bin', exe), home });
  const p = ctx.runner.which('java');
  if (p) options.splice(ctx.env.JAVA_HOME ? 1 : 0, 0, { path: p, home: null });
  let best: { path: string; major: number; home: string | null } | null = null;
  for (const o of options) {
    const r = await ctx.runner.run(o.path, ['-version'], { timeout: 20_000 });
    const v = (r.stderr + r.stdout).match(/version "(\d+)(?:\.(\d+))?/);
    const major = v ? (v[1] === '1' ? Number(v[2]) : Number(v[1])) : 0;
    if (major >= 21) return { ...o, major };
    if (!best || major > best.major) best = { ...o, major };
  }
  return best;
}

export async function androidToolchain(ctx: ToolContext): Promise<AndroidToolchain> {
  const problems: string[] = [];
  const sdk = findAndroidSdk(ctx);
  if (!sdk) problems.push('no se encontró el Android SDK (instala Android Studio o define ANDROID_HOME)');
  else {
    if (!existsSync(join(sdk, 'licenses', 'android-sdk-license'))) problems.push('el Android SDK no tiene su licencia aceptada: te toca a ti con "sdkmanager --licenses"');
    if (!dirHas(join(sdk, 'platforms'))) problems.push('el Android SDK no tiene ninguna plataforma instalada');
  }
  const java = await findJava(ctx);
  if (!java) problems.push('no se encontró Java (se necesita JDK 21)');
  else if (java.major < 21) problems.push(`se encontró Java ${java.major} y se necesita JDK 21 o superior`);
  return { sdk, java: java?.path ?? null, javaMajor: java?.major ?? null, javaHome: java?.home ?? null, problems };
}

export function toolchainEnv(t: AndroidToolchain): Record<string, string> {
  return { ...(t.sdk ? { ANDROID_HOME: t.sdk, ANDROID_SDK_ROOT: t.sdk } : {}), ...(t.javaHome ? { JAVA_HOME: t.javaHome } : {}) };
}

function dirHas(d: string): boolean {
  try { return readdirSync(d).length > 0; } catch { return false; }
}
