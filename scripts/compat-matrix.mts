/**
 * Compila de verdad un APK por framework con la CLI empaquetada y lo revisa con apksigner, zipalign y aapt.
 * Descarga los frameworks desde npm. Uso: node scripts/compat-matrix.mts [vue svelte angular next pwa static url]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const cli = join(root, 'packages', 'cli', 'bin', 'mobile.js');
const wanted = process.argv.slice(2);
const all = ['vue', 'svelte', 'angular', 'next', 'pwa', 'static', 'url'];
const home = mkdtempSync(join(tmpdir(), 'um-compat-'));

function one(name: string): Record<string, string> {
  const dir = join(home, name);
  mkdirSync(dir);
  const env = { ...process.env, UNIVERSAL_MOBILE_HOME: join(home, 'key') };
  const go = (cmd: string, args: string[]): string => {
    const r = spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr + r.stdout).trim().split('\n').slice(-6).join(' | ')}`);
    return r.stdout;
  };
  try {
    if (name !== 'url') cpSync(join(root, 'tests', 'fixtures', name), dir, { recursive: true });
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) go('npm', ['install', '--no-audit', '--no-fund']);
    const init = go('node', [cli, 'init', '--yes', '--id', `cl.universalmobile.demo${name}`, ...(name === 'url' ? ['--url', 'https://example.com/'] : [])]);
    go('node', [cli, 'build', 'android']);
    const apk = join(dir, 'mobile-dist', 'android', 'app-debug.apk');
    go('apksigner', ['verify', apk]);
    go('zipalign', ['-c', '4', apk]);
    const badging = go('aapt', ['dump', 'badging', apk]);
    if (!badging.includes(`package: name='cl.universalmobile.demo${name}'`) || !badging.includes('launchable-activity')) throw new Error('aapt no reconoce el paquete');
    const cfg = JSON.parse(readFileSync(join(dir, 'mobile.config.json'), 'utf8'));
    const lib = { vue: 'vue', svelte: 'svelte', angular: '@angular/core', next: 'next', pwa: 'vite' }[name];
    const version = lib ? JSON.parse(readFileSync(join(dir, 'node_modules', lib, 'package.json'), 'utf8')).version : '';
    cpSync(apk, join(home, `${name}.apk`));
    return { caso: name, resultado: 'APK verificado', detectado: cfg.web.framework + (/PWA/.test(init) ? ' (PWA)' : ''), carpeta: cfg.web.webDir ?? cfg.web.url, version, bytes: String(readFileSync(apk).length) };
  } catch (e) { return { caso: name, resultado: 'FALLA', detalle: (e as Error).message }; }
}

const results = (wanted.length ? wanted : all).map(one);
console.table(results);
writeFileSync(join(home, 'resultado.json'), JSON.stringify(results, null, 2));
console.log(home, execFileSync('node', ['-v'], { encoding: 'utf8' }).trim());
process.exit(results.some((r) => r.resultado === 'FALLA') ? 1 : 0);
