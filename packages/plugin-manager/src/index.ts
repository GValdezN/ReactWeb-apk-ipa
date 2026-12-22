import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, type Engine, type Platform } from '@universal-mobile/core';

export interface NativePlugin {
  name: string;
  version: string;
  kind: 'capacitor' | 'cordova';
  platforms: Platform[];
  /** En iOS: si trae Package.swift y por lo tanto sirve para SwiftPM/xtool. */
  swiftPackage: boolean;
}

interface PluginPkg {
  version?: string;
  capacitor?: { ios?: unknown; android?: unknown };
  cordova?: { platforms?: string[] };
}

/** Plugins nativos declarados directamente en el proyecto. */
export function listNativePlugins(projectDir: string): NativePlugin[] {
  const pkg = readJson<{ dependencies?: Record<string, string>; devDependencies?: Record<string, string> }>(join(projectDir, 'package.json'));
  const out: NativePlugin[] = [];
  for (const name of Object.keys({ ...pkg?.dependencies, ...pkg?.devDependencies }).sort()) {
    if (['@capacitor/core', '@capacitor/cli', '@capacitor/android', '@capacitor/ios'].includes(name)) continue;
    const dir = join(projectDir, 'node_modules', name);
    const p = readJson<PluginPkg>(join(dir, 'package.json'));
    if (!p) continue;
    if (p.capacitor && (p.capacitor.ios || p.capacitor.android)) {
      out.push({
        name, version: p.version ?? '?', kind: 'capacitor',
        platforms: [...(p.capacitor.android ? ['android' as const] : []), ...(p.capacitor.ios ? ['ios' as const] : [])],
        swiftPackage: existsSync(join(dir, 'Package.swift')),
      });
    } else if (p.cordova && existsSync(join(dir, 'plugin.xml'))) {
      const pl = p.cordova.platforms ?? [];
      out.push({
        name, version: p.version ?? '?', kind: 'cordova',
        platforms: (['android', 'ios'] as const).filter((x) => pl.includes(x)),
        swiftPackage: existsSync(join(dir, 'Package.swift')),
      });
    }
  }
  return out;
}

/** Motivos por los que un motor no puede llevar los plugins del proyecto. */
export function pluginConflicts(plugins: NativePlugin[], engine: Pick<Engine, 'supportsNativePlugins' | 'platform' | 'id'>): string[] {
  const relevant = plugins.filter((p) => p.platforms.includes(engine.platform));
  if (!relevant.length) return [];
  if (!engine.supportsNativePlugins) {
    return [`el proyecto usa plugins nativos (${relevant.map((p) => p.name).join(', ')}) y este motor no los incluye`];
  }
  if (engine.id === 'xtool-capacitor') {
    const bad = relevant.filter((p) => !p.swiftPackage).map((p) => p.name);
    if (bad.length) return [`estos plugins no traen Package.swift y xtool no usa CocoaPods: ${bad.join(', ')}`];
  }
  return [];
}
