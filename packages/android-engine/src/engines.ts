import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { assetPath, MobileError, readJson, runChecked, ZipReader, type ArtifactKind, type BuildContext, type BuiltArtifact, type Engine, type SigningState } from '@universal-mobile/core';
import { missingPackages, nodeProblem, installedVersion, syncPlatform } from '@universal-mobile/adapter-capacitor';
import { cordovaAdapter, cordovaBuildAndroid } from '@universal-mobile/adapter-cordova';
import { deploidAdapter, deploidBuild, hasDeploidConfig } from '@universal-mobile/adapter-deploid';
import { goapkAdapter, goapkBuild } from '@universal-mobile/adapter-goapk';
import { listNativePlugins, pluginConflicts } from '@universal-mobile/plugin-manager';
import { resolveAndroidKey, signApkV2, verifyApk, type SigningKey } from '@universal-mobile/signing-manager';
import { readIcon } from './lightweight/engine.ts';
import { configureAndroid, gradleProblems } from './native.ts';
import { androidToolchain, toolchainEnv } from './toolchain.ts';

const yes = (reasons: string[]) => ({ ok: reasons.length === 0, reasons });

function applyIcon(androidDir: string, icon: Buffer): void {
  const res = join(androidDir, 'app', 'src', 'main', 'res');
  if (!existsSync(res)) return;
  for (const d of readdirSync(res).filter((x) => x.startsWith('mipmap-'))) {
    for (const f of readdirSync(join(res, d))) {
      if (d.startsWith('mipmap-anydpi')) { if (/^ic_launcher.*\.xml$/.test(f)) rmSync(join(res, d, f)); }
      else if (/^ic_launcher(_round)?\.png$/.test(f)) writeFileSync(join(res, d, f), icon);
    }
  }
}

function signingOf(k: SigningKey, scheme: string): SigningState {
  return { state: k.debug ? 'debug' : 'signed', identity: k.sha256, scheme };
}

/**
 * Gradle ya firma con mobile.gradle cuando tiene la clave. Si el archivo viene firmado con ella se deja igual; si no,
 * se firma aquí: el APK con el firmador propio (v2) y el AAB con jarsigner, sin contraseñas en la línea de comandos.
 */
export async function signGradleOutput(ctx: BuildContext, kind: 'apk' | 'aab', input: string, key: SigningKey, jdkBin: string | null): Promise<string> {
  const bytes = readFileSync(input);
  const zip = new ZipReader(bytes);
  if (kind === 'apk') {
    const s = verifyApk(bytes, zip.names());
    if (s.verified && s.certificateSha256 === key.sha256) return input;
  } else {
    const sig = zip.names().find((n) => /^META-INF\/[^/]+\.(RSA|EC|DSA)$/.test(n));
    if (sig && zip.read(sig).includes(key.certificates[0]!)) return input;
    if (sig) throw new MobileError('AAB_SIGNER', 'El AAB salió firmado con otra clave, distinta de android.signing.', 'Revisa signingConfigs en android/app/build.gradle.');
  }
  const out = join(ctx.workDir, 'signed', `app-${ctx.mode}.${kind}`);
  mkdirSync(dirname(out), { recursive: true });
  if (kind === 'apk') { writeFileSync(out, signApkV2(bytes, key)); return out; }
  const envName = key.storePasswordEnv;
  if (!envName) throw new MobileError('AAB_DEBUG', 'Un AAB solo tiene sentido en modo release.');
  copyFileSync(input, out);
  const exe = jdkBin ? join(jdkBin, ctx.host === 'windows' ? 'jarsigner.exe' : 'jarsigner') : 'jarsigner';
  await runChecked(ctx.runner, exe, ['-keystore', key.file, '-storetype', 'PKCS12', '-storepass:env', envName, '-keypass:env', envName, '-sigalg', 'SHA256withRSA', '-digestalg', 'SHA-256', out, key.alias], { env: { [envName]: ctx.env[envName] }, what: 'La firma del AAB' });
  return out;
}

/** El APK release se llama distinto según si Gradle lo firmó. Manda el índice que deja Gradle, para no tomar uno viejo. */
function gradleApk(outputs: string, mode: 'debug' | 'release'): string {
  const dir = join(outputs, 'apk', mode);
  const listed = readJson<{ elements?: { outputFile?: string }[] }>(join(dir, 'output-metadata.json'))?.elements?.[0]?.outputFile;
  const names = [...(listed ? [listed] : []), ...(mode === 'debug' ? ['app-debug.apk'] : ['app-release.apk', 'app-release-unsigned.apk'])];
  return join(dir, names.find((n) => existsSync(join(dir, n))) ?? names[0]!);
}

/** Crea android/ si falta y la deja lista. La usan "mobile prepare" y el motor estándar. */
export async function prepareAndroid(ctx: BuildContext, keyAlias?: string): Promise<{ created: boolean; touched: string[]; problems: string[] }> {
  if (ctx.config.web.framework === 'url') writeRemotePlaceholder(ctx);
  const created = await syncPlatform(ctx, ctx.config, 'android');
  const android = join(ctx.projectDir, 'android');
  if (created && ctx.config.icon) applyIcon(android, readIcon(ctx.projectDir, ctx.config.icon));
  const touched = configureAndroid(ctx, keyAlias);
  return { created, touched, problems: gradleProblems(android) };
}

const gradleKinds = (ctx: BuildContext): ('apk' | 'aab')[] => ctx.formats.filter((f): f is 'apk' | 'aab' => f !== 'ipa');

export const standardEngine: Engine = {
  id: 'standard',
  platform: 'android',
  title: 'Motor estándar (Capacitor y Gradle)',
  formats: ['apk', 'aab'],
  supportsNativePlugins: true,
  evidence: 'simulated',
  async suitable(ctx) {
    const reasons = (await androidToolchain(ctx)).problems.slice();
    const missing = missingPackages(ctx.projectDir, ['android']);
    if (missing.length) reasons.push(`faltan paquetes en el proyecto: ${missing.join(', ')} ("mobile doctor --fix" los agrega)`);
    const node = nodeProblem(installedVersion(ctx.projectDir, '@capacitor/cli'), process.versions.node);
    if (node) reasons.push(node);
    if (ctx.formats.includes('aab') && ctx.mode === 'debug') reasons.push('el AAB se genera con --release');
    return yes([...reasons, ...pluginConflicts(listNativePlugins(ctx.projectDir), standardEngine)]);
  },
  async build(ctx) {
    const tools = await androidToolchain(ctx);
    const env = toolchainEnv(tools);
    const key = ctx.mode === 'release' ? await resolveAndroidKey(ctx, ctx.config, 'release') : null;
    const { problems } = await prepareAndroid(ctx, key?.alias);
    if (problems.length) throw new MobileError('GRADLE_PROJECT', `El proyecto android/ no está bien armado:\n${problems.map((x) => `  - ${x}`).join('\n')}`);
    const android = join(ctx.projectDir, 'android');
    const kinds = gradleKinds(ctx);
    const tasks = kinds.map((k) => (k === 'aab' ? ':app:bundleRelease' : ctx.mode === 'release' ? ':app:assembleRelease' : ':app:assembleDebug'));
    ctx.logger.step(`Compilando con Gradle: ${tasks.join(' ')}`);
    const wrapper = ctx.host === 'windows' ? join(android, 'gradlew.bat') : 'sh';
    await runChecked(ctx.runner, wrapper, [...(ctx.host === 'windows' ? [] : ['./gradlew']), ...tasks, '--console=plain'], { cwd: android, env: { ...env, ...(key?.storePasswordEnv ? { [key.storePasswordEnv]: ctx.env[key.storePasswordEnv] } : {}) }, what: 'La compilación con Gradle' });
    const outputs = join(android, 'app', 'build', 'outputs');
    const out: BuiltArtifact[] = [];
    for (const kind of kinds) {
      const raw = kind === 'aab' ? join(outputs, 'bundle', 'release', 'app-release.aab')
        : gradleApk(outputs, ctx.mode);
      if (!existsSync(raw)) throw new MobileError('GRADLE_OUTPUT', `Gradle terminó, pero no dejó ${raw}.`);
      const path = key ? await signGradleOutput(ctx, kind, raw, key, jdkBinOf(tools.javaHome)) : raw;
      out.push(artifact(ctx, 'standard', kind, path, key ? signingOf(key, kind === 'aab' ? 'jar' : 'v2') : { state: 'debug', identity: 'Android Debug', scheme: 'v2' }));
    }
    return out;
  },
};

function jdkBinOf(home: string | null): string | null { return home ? join(home, 'bin') : null; }

/** Capacitor exige una carpeta web aunque la app cargue una URL remota. */
function writeRemotePlaceholder(ctx: BuildContext): void {
  const dir = resolve(ctx.projectDir, 'www');
  if (existsSync(join(dir, 'index.html'))) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Cargando</title>\n');
}

function artifact(ctx: BuildContext, engine: string, kind: ArtifactKind, path: string, signing: SigningState): BuiltArtifact {
  return { platform: 'android', kind, path, engine, mode: ctx.mode, architectures: ['universal'], signing };
}

export const goapkEngine: Engine = {
  id: 'goapk',
  platform: 'android',
  title: 'goapk instalado por ti (no viene incluido: no tiene licencia)',
  formats: ['apk'],
  supportsNativePlugins: false,
  evidence: 'simulated',
  async suitable(ctx) {
    return yes([...(await goapkAdapter.check(ctx)).problems, ...pluginConflicts(listNativePlugins(ctx.projectDir), goapkEngine)]);
  },
  async build(ctx) {
    const key = await resolveAndroidKey(ctx, ctx.config, ctx.mode);
    readIcon(ctx.projectDir, ctx.config.icon);
    const icon = ctx.config.icon ? resolve(ctx.projectDir, ctx.config.icon) : assetPath('default-icon.png');
    const password = key.storePasswordEnv ? ctx.env[key.storePasswordEnv] ?? '' : 'android';
    return [artifact(ctx, 'goapk', 'apk', await goapkBuild(ctx, { file: key.file, password }, icon), signingOf(key, 'v2'))];
  },
};

export const cordovaEngine: Engine = {
  id: 'cordova',
  platform: 'android',
  title: 'Cordova (respaldo)',
  formats: ['apk', 'aab'],
  supportsNativePlugins: false,
  evidence: 'simulated',
  async suitable(ctx) {
    const reasons = [...(await cordovaAdapter.check(ctx)).problems, ...(await androidToolchain(ctx)).problems];
    if (!ctx.runner.which('gradle')) reasons.push('Cordova necesita Gradle instalado en el sistema');
    if (ctx.formats.includes('aab') && ctx.mode === 'debug') reasons.push('el AAB se genera con --release');
    return yes([...reasons, ...pluginConflicts(listNativePlugins(ctx.projectDir), cordovaEngine)]);
  },
  async build(ctx) {
    const tools = await androidToolchain(ctx);
    const key = ctx.mode === 'release' ? await resolveAndroidKey(ctx, ctx.config, 'release') : null;
    const out: BuiltArtifact[] = [];
    for (const kind of gradleKinds(ctx)) {
      const raw = await cordovaBuildAndroid(ctx, kind, toolchainEnv(tools));
      const path = key ? await signGradleOutput(ctx, kind, raw, key, jdkBinOf(tools.javaHome)) : raw;
      out.push(artifact(ctx, 'cordova', kind, path, key ? signingOf(key, kind === 'aab' ? 'jar' : 'v2') : { state: 'debug', identity: 'Android Debug', scheme: 'v2' }));
    }
    return out;
  },
};

export const deploidEngine: Engine = {
  id: 'deploid',
  platform: 'android',
  title: 'Deploid instalado por ti',
  formats: ['apk'],
  supportsNativePlugins: true,
  evidence: 'simulated',
  async suitable(ctx) {
    const reasons = [...(await deploidAdapter.check(ctx)).problems, ...(await androidToolchain(ctx)).problems];
    if (!hasDeploidConfig(ctx.projectDir)) reasons.push('falta deploid.config.ts: ejecuta "deploid init"');
    if (ctx.mode === 'release') reasons.push('aquí Deploid solo se usa para APK de depuración');
    return yes(reasons);
  },
  async build(ctx) {
    const path = await deploidBuild(ctx, toolchainEnv(await androidToolchain(ctx)));
    return [artifact(ctx, 'deploid', 'apk', path, { state: 'debug', identity: 'Android Debug', scheme: 'v2' })];
  },
};
