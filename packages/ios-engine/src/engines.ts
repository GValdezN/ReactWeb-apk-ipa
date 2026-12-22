import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assetPath, assertInside, MobileError, replaceDir, runChecked, walkFiles, xmlEscape, type BuildContext, type BuiltArtifact, type Engine, type SigningState } from '@universal-mobile/core';
import { installedVersion, missingPackages, nodeProblem, syncPlatform } from '@universal-mobile/adapter-capacitor';
import { xtoolAdapter, xtoolBuild, xtoolLoggedIn } from '@universal-mobile/adapter-xtool';
import { listNativePlugins, pluginConflicts } from '@universal-mobile/plugin-manager';
import { resolveEntitlements } from '@universal-mobile/signing-manager';
import { configureIos, iosSigning, patchInfoPlist, type IosSigning } from './native.ts';
import { removeStoryboard, setProjectVersion, useLaunchScreenDictionary } from './patch.ts';

const verdict = (reasons: string[]) => ({ ok: reasons.length === 0, reasons });
const UNSIGNED: SigningState = { state: 'unsigned' };

function ipa(ctx: BuildContext, engine: string, path: string, signing: SigningState): BuiltArtifact {
  return { platform: 'ios', kind: 'ipa', path, engine, mode: ctx.mode, architectures: ['arm64'], signing };
}

function capacitorProblems(ctx: BuildContext): string[] {
  const missing = missingPackages(ctx.projectDir, ['ios']);
  const node = nodeProblem(installedVersion(ctx.projectDir, '@capacitor/cli'), process.versions.node);
  return [...(missing.length ? [`faltan paquetes en el proyecto: ${missing.join(', ')} ("mobile doctor --fix" los agrega)`] : []), ...(node ? [node] : [])];
}

/** Firma con la cuenta ya conectada en xtool; sin cuenta, el IPA queda sin firmar y así se informa. */
async function buildWithXtool(ctx: BuildContext, engine: string, dir: string): Promise<BuiltArtifact[]> {
  const sign = await xtoolLoggedIn(ctx);
  if (!sign) ctx.logger.warn('xtool no tiene una cuenta de Apple conectada: el IPA quedará SIN FIRMAR y no se podrá instalar así.');
  const path = await xtoolBuild(ctx, dir, { release: ctx.mode === 'release', sign });
  return [ipa(ctx, engine, path, sign ? { state: 'signed', identity: 'cuenta de xtool', scheme: 'apple' } : UNSIGNED)];
}

/** Escribe el paquete SwiftPM con la web adentro. No hay que tocar Swift. */
export function renderWebviewPackage(ctx: BuildContext): string {
  const { config: c } = ctx;
  const dir = join(ctx.workDir, 'ios-webview');
  assertInside(dir, ctx.workDir);
  mkdirSync(dir, { recursive: true });
  // Se conserva .build para que la siguiente compilación sea incremental.
  for (const f of readdirSync(dir)) if (!['.build', 'xtool', 'Package.resolved'].includes(f)) rmSync(join(dir, f), { recursive: true, force: true });
  const vars: Record<string, string> = {
    DEPLOYMENT_TARGET: c.ios.deploymentTarget, APP_ID: c.appId, APP_NAME: xmlEscape(c.appName), VERSION: c.version, BUILD: String(c.buildNumber),
  };
  const src = assetPath('ios-webview');
  for (const f of walkFiles(src)) {
    const to = join(dir, f.rel);
    mkdirSync(join(to, '..'), { recursive: true });
    writeFileSync(to, readFileSync(f.path, 'utf8').replace(/__([A-Z_]+)__/g, (m, k: string) => vars[k] ?? m));
  }
  const plist = join(dir, 'Info.plist');
  writeFileSync(plist, patchInfoPlist(readFileSync(plist, 'utf8'), c, ctx.api));
  const ent = resolveEntitlements(ctx.projectDir, c);
  if (ent) {
    cpSync(ent, join(dir, 'App.entitlements'));
    writeFileSync(join(dir, 'xtool.yml'), `${readFileSync(join(dir, 'xtool.yml'), 'utf8')}entitlementsPath: App.entitlements\n`);
  }
  cpSync(c.icon ? join(ctx.projectDir, c.icon) : assetPath('default-icon.png'), join(dir, 'AppIcon.png'));
  writeFileSync(join(dir, 'mobile.json'), JSON.stringify(c.web.framework === 'url' ? { url: c.web.url } : {}));
  if (ctx.webDir) replaceDir(ctx.webDir, join(dir, 'www'), dir);
  else mkdirSync(join(dir, 'www'), { recursive: true });
  return dir;
}

export const xtoolWebviewEngine: Engine = {
  id: 'xtool-webview',
  platform: 'ios',
  title: 'Motor B: plantilla SwiftPM con WKWebView, compilada con xtool',
  formats: ['ipa'],
  supportsNativePlugins: false,
  evidence: 'simulated',
  async suitable(ctx) {
    return verdict([...(await xtoolAdapter.check(ctx)).problems, ...pluginConflicts(listNativePlugins(ctx.projectDir), xtoolWebviewEngine)]);
  },
  build: (ctx) => buildWithXtool(ctx, 'xtool-webview', renderWebviewPackage(ctx)),
};

/** Crea ios/ si falta y la deja lista. La usan "mobile prepare" y los motores que parten de Capacitor. */
export async function prepareIos(ctx: BuildContext): Promise<{ created: boolean; touched: string[] }> {
  const created = await syncPlatform(ctx, ctx.config, 'ios');
  return { created, touched: configureIos(ctx) };
}

/**
 * Copia ios/App a .mobile/ios-xtool y le quita la pantalla de carga en storyboard.
 * La copia queda a la misma profundidad que el original, así que las rutas a node_modules siguen valiendo.
 */
export function prepareCapacitorForXtool(ctx: BuildContext): string {
  const src = join(ctx.projectDir, 'ios', 'App');
  const dir = join(ctx.workDir, 'ios-xtool');
  replaceDir(src, dir, ctx.workDir);
  const project = join(dir, 'App.xcodeproj', 'project.pbxproj');
  if (!existsSync(project)) throw new MobileError('IOS_PROJECT', 'No encontré ios/App/App.xcodeproj.');
  writeFileSync(project, setProjectVersion(removeStoryboard(readFileSync(project, 'utf8'), 'LaunchScreen.storyboard'), ctx.config.version, ctx.config.buildNumber));
  const plist = join(dir, 'App', 'Info.plist');
  writeFileSync(plist, useLaunchScreenDictionary(readFileSync(plist, 'utf8')));
  rmSync(join(dir, 'App', 'Base.lproj', 'LaunchScreen.storyboard'), { force: true });
  const left = [...readFileSync(project, 'utf8').matchAll(/\/\* ([^*/]+\.(?:storyboard|xib)) in Resources \*\//g)].map((m) => m[1]!);
  if (left.length) {
    throw new MobileError('IOS_STORYBOARD', `El proyecto de iOS usa ${[...new Set(left)].join(', ')} y xtool no compila storyboards en Linux.`, 'Actualiza a Capacitor 9 (npx cap migrate), que usa SwiftUI, o compila con el motor "xcode" en macOS.');
  }
  writeFileSync(join(dir, 'xtool.yml'), 'version: 1\nproject: App.xcodeproj\n');
  return dir;
}

export const xtoolCapacitorEngine: Engine = {
  id: 'xtool-capacitor',
  platform: 'ios',
  title: 'Motor A: proyecto de Capacitor compilado con xtool 2 (experimental)',
  formats: ['ipa'],
  supportsNativePlugins: true,
  evidence: 'simulated',
  async suitable(ctx) {
    const x = await xtoolAdapter.check(ctx);
    const reasons = [...x.problems, ...capacitorProblems(ctx), ...pluginConflicts(listNativePlugins(ctx.projectDir), xtoolCapacitorEngine)];
    if (x.version && Number.parseInt(x.version, 10) < 2) reasons.push(`xtool ${x.version} no abre proyectos .xcodeproj: se necesita la 2.0 (beta)`);
    if (existsSync(join(ctx.projectDir, 'ios', 'App', 'Podfile'))) reasons.push('el proyecto de iOS usa CocoaPods y xtool necesita Swift Package Manager');
    return verdict(reasons);
  },
  async build(ctx) {
    await prepareIos(ctx);
    return buildWithXtool(ctx, 'xtool-capacitor', prepareCapacitorForXtool(ctx));
  },
};

export function exportOptions(c: BuildContext['config'], s: IosSigning): string {
  const manual = !!s.profile;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>${s.exportMethod}</string>
	<key>destination</key>
	<string>export</string>
	<key>teamID</key>
	<string>${s.teamId ?? ''}</string>
	<key>signingStyle</key>
	<string>${manual ? 'manual' : 'automatic'}</string>
${manual ? `	<key>provisioningProfiles</key>
	<dict>
		<key>${xmlEscape(c.appId)}</key>
		<string>${xmlEscape(s.profile!)}</string>
	</dict>
${s.certificate ? `	<key>signingCertificate</key>\n	<string>${xmlEscape(s.certificate)}</string>\n` : ''}` : ''}</dict>
</plist>
`;
}

export const xcodeEngine: Engine = {
  id: 'xcode',
  platform: 'ios',
  title: 'Motor C: Xcode en macOS (local o en GitHub Actions)',
  formats: ['ipa'],
  supportsNativePlugins: true,
  evidence: 'simulated',
  async suitable(ctx) {
    if (ctx.host !== 'macos') return verdict(['Xcode solo existe en macOS: usa el flujo de GitHub Actions de docs/ios.md']);
    const r = await ctx.runner.run('xcodebuild', ['-version'], { timeout: 60_000 }).catch(() => ({ code: 1 }));
    return verdict([...(r.code === 0 ? [] : ['Xcode no está instalado o no está elegido con xcode-select']), ...capacitorProblems(ctx)]);
  },
  async build(ctx) {
    const { config: c } = ctx;
    await prepareIos(ctx);
    const sign = iosSigning(ctx.projectDir, c);
    const dir = join(ctx.projectDir, 'ios', 'App');
    const target = existsSync(join(dir, 'App.xcworkspace')) && existsSync(join(dir, 'Podfile')) ? ['-workspace', 'App.xcworkspace'] : ['-project', 'App.xcodeproj'];
    const work = join(ctx.workDir, 'xcode');
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    const configuration = ctx.mode === 'release' ? 'Release' : 'Debug';
    const ent = resolveEntitlements(ctx.projectDir, c);
    const settings = [`MARKETING_VERSION=${c.version}`, `CURRENT_PROJECT_VERSION=${c.buildNumber}`, ...(ent ? [`CODE_SIGN_ENTITLEMENTS=${ent}`] : [])];
    const common = [...target, '-scheme', 'App', '-configuration', configuration, '-destination', 'generic/platform=iOS'];
    const xcode = (args: string[], what: string) => runChecked(ctx.runner, 'xcodebuild', args, { cwd: dir, what });
    if (!sign.teamId) {
      ctx.logger.warn('No hay ios.teamId en mobile.config.json ni un perfil en signing/ios: el IPA quedará SIN FIRMAR y no se podrá instalar así.');
      await xcode([...common, '-derivedDataPath', join(work, 'dd'), 'build', 'CODE_SIGNING_ALLOWED=NO', ...settings], 'La compilación con Xcode');
      const app = join(work, 'dd', 'Build', 'Products', `${configuration}-iphoneos`, 'App.app');
      if (!existsSync(app)) throw new MobileError('XCODE_OUTPUT', 'Xcode terminó, pero no dejó App.app.');
      const payload = join(work, 'Payload');
      mkdirSync(payload);
      await runChecked(ctx.runner, 'ditto', [app, join(payload, 'App.app')], { what: 'Copiar App.app' });
      const out = join(work, 'app.ipa');
      await runChecked(ctx.runner, 'ditto', ['-c', '-k', '--norsrc', '--keepParent', payload, out], { what: 'Empaquetar el IPA' });
      return [ipa(ctx, 'xcode', out, UNSIGNED)];
    }
    const archive = join(work, 'App.xcarchive');
    const signing = sign.profile
      ? ['CODE_SIGN_STYLE=Manual', `PROVISIONING_PROFILE_SPECIFIER=${sign.profile}`, ...(sign.certificate ? [`CODE_SIGN_IDENTITY=${sign.certificate}`] : [])]
      : ['-allowProvisioningUpdates'];
    await xcode([...common, '-archivePath', archive, 'archive', `DEVELOPMENT_TEAM=${sign.teamId}`, ...signing, ...settings], 'El archivado con Xcode');
    const plist = join(work, 'export.plist');
    writeFileSync(plist, exportOptions(c, sign));
    await xcode(['-exportArchive', '-archivePath', archive, '-exportOptionsPlist', plist, '-exportPath', join(work, 'export'), ...(sign.profile ? [] : ['-allowProvisioningUpdates'])], 'La exportación del IPA');
    const file = readdirSync(join(work, 'export')).find((f) => f.endsWith('.ipa'));
    if (!file) throw new MobileError('XCODE_OUTPUT', 'Xcode terminó, pero no dejó un IPA.');
    return [ipa(ctx, 'xcode', join(work, 'export', file), { state: 'signed', identity: sign.teamId, scheme: 'apple' })];
  },
};
