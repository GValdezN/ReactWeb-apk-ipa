import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { assetPath, httpHosts, MobileError, walkFiles, writeZip, type BuildContext, type BuiltArtifact, type Engine, type Suitability, type ZipInput } from '@universal-mobile/core';
import { listNativePlugins, pluginConflicts } from '@universal-mobile/plugin-manager';
import { resolveAndroidKey, signApkV2 } from '@universal-mobile/signing-manager';
import { androidAccess } from '../native.ts';
import { encodeResources, encodeXml, ICON_ID, ICON_PATH, type Element } from './res.ts';

const THEME_NO_ACTION_BAR = 0x0103012c; // @android:style/Theme.DeviceDefault.Light.NoActionBar
const ACTIVITY = 'dev.universalmobile.runtime.MainActivity';

export interface LightweightInput {
  appId: string; appName: string; version: string; buildNumber: number;
  minSdk: number; targetSdk: number; permissions: string[]; features?: string[]; debuggable: boolean;
  /** La API o el sitio van por HTTP sin cifrar. */
  allowHttp?: boolean;
  url?: string; webDir: string | null; icon: Buffer; dex: Buffer;
}

export function manifestFor(i: Omit<LightweightInput, 'webDir' | 'icon' | 'dex'>): Element {
  return {
    tag: 'manifest',
    attrs: { versionCode: i.buildNumber, versionName: i.version },
    plain: { package: i.appId },
    children: [
      { tag: 'uses-sdk', attrs: { minSdkVersion: i.minSdk, targetSdkVersion: i.targetSdk } },
      ...[...new Set(i.permissions)].map((p) => ({ tag: 'uses-permission', attrs: { name: p } })),
      ...(i.features ?? []).map((f) => ({ tag: 'uses-feature', attrs: { name: f, required: false } })),
      {
        tag: 'application',
        attrs: {
          theme: { ref: THEME_NO_ACTION_BAR }, label: i.appName, icon: { ref: ICON_ID },
          ...(i.debuggable ? { debuggable: true } : {}),
          allowBackup: true, hardwareAccelerated: true, supportsRtl: true,
          ...(i.allowHttp ? { usesCleartextTraffic: true } : {}),
        },
        children: [{
          tag: 'activity',
          attrs: {
            name: ACTIVITY, exported: true, launchMode: 1,
            // keyboard|keyboardHidden|navigation|orientation|screenLayout|uiMode|screenSize|smallestScreenSize
            configChanges: { flags: 0x0010 | 0x0020 | 0x0040 | 0x0080 | 0x0100 | 0x0200 | 0x0400 | 0x0800 },
            windowSoftInputMode: { flags: 0x10 }, // adjustResize
          },
          children: [{
            tag: 'intent-filter',
            children: [
              { tag: 'action', attrs: { name: 'android.intent.action.MAIN' } },
              { tag: 'category', attrs: { name: 'android.intent.category.LAUNCHER' } },
            ],
          }],
        }],
      },
    ],
  };
}

/** Arma el APK sin firmar y ya alineado. Función pura: misma entrada, mismos bytes. */
export function assembleApk(i: LightweightInput): Buffer {
  const entries: ZipInput[] = [
    { name: 'AndroidManifest.xml', data: encodeXml(manifestFor(i)) },
    { name: 'classes.dex', data: i.dex },
    { name: 'resources.arsc', data: encodeResources(i.appId), store: true },
    { name: ICON_PATH, data: i.icon, store: true },
    { name: 'assets/mobile.json', data: Buffer.from(JSON.stringify({ ...(i.url ? { url: i.url } : {}), ...(i.allowHttp ? { allowHttp: true } : {}) }), 'utf8') },
  ];
  if (i.webDir) for (const f of walkFiles(i.webDir)) entries.push({ name: `assets/www/${f.rel}`, data: readFileSync(f.path) });
  return writeZip(entries);
}

export function readIcon(projectDir: string, icon: string | undefined): Buffer {
  const file = icon ? (isAbsolute(icon) ? icon : resolve(projectDir, icon)) : assetPath('default-icon.png');
  let png: Buffer;
  try { png = readFileSync(file); } catch { throw new MobileError('ICON_MISSING', `No existe el icono ${icon}.`); }
  if (png.length < 24 || png.toString('latin1', 1, 4) !== 'PNG') throw new MobileError('ICON_FORMAT', `El icono ${icon} debe ser PNG.`);
  if (png.readUInt32BE(16) !== png.readUInt32BE(20)) throw new MobileError('ICON_SHAPE', `El icono ${icon} debe ser cuadrado (mide ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}).`);
  return png;
}

export const lightweightEngine: Engine = {
  id: 'lightweight',
  platform: 'android',
  title: 'Motor ligero propio (sin Android SDK, Java ni Gradle)',
  formats: ['apk'],
  supportsNativePlugins: false,
  evidence: 'verified',
  async suitable(ctx: BuildContext): Promise<Suitability> {
    const reasons = pluginConflicts(listNativePlugins(ctx.projectDir), lightweightEngine);
    if (ctx.config.android.targetSdk > 35) reasons.push('el contenedor ligero está preparado hasta targetSdk 35');
    return { ok: reasons.length === 0, reasons };
  },
  async build(ctx: BuildContext): Promise<BuiltArtifact[]> {
    const { config: c } = ctx;
    const key = await resolveAndroidKey(ctx, c, ctx.mode);
    ctx.logger.step('Armando el APK con el motor ligero');
    const unsigned = assembleApk({
      appId: c.appId, appName: c.appName, version: c.version, buildNumber: c.buildNumber,
      minSdk: c.android.minSdk, targetSdk: c.android.targetSdk, ...androidAccess(c), allowHttp: httpHosts(c, ctx.api).length > 0,
      debuggable: ctx.mode === 'debug', webDir: ctx.webDir, icon: readIcon(ctx.projectDir, c.icon),
      dex: readFileSync(assetPath('android-lightweight', 'classes.dex')),
      ...(c.web.framework === 'url' && c.web.url ? { url: c.web.url } : {}),
    });
    const dir = join(ctx.workDir, 'lightweight');
    mkdirSync(dir, { recursive: true });
    const path = join(dir, `app-${ctx.mode}.apk`);
    writeFileSync(path, signApkV2(unsigned, key));
    return [{
      platform: 'android', kind: 'apk', path, engine: 'lightweight', mode: ctx.mode, architectures: ['universal'],
      signing: { state: key.debug ? 'debug' : 'signed', identity: key.sha256, scheme: 'v2' },
    }];
  },
};
