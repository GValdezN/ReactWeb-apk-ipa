import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectFramework } from '@universal-mobile/framework-detector';
import { checkIndex, stage } from '@universal-mobile/web-builder';
import { tmp } from '../helpers/fake.ts';

function project(files: Record<string, string | object>): string {
  const dir = tmp();
  for (const [f, c] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), typeof c === 'string' ? c : JSON.stringify(c));
  }
  return dir;
}
const pkg = (deps: string[], extra: object = {}): object => ({ name: 'x', scripts: { build: 'b' }, dependencies: Object.fromEntries(deps.map((d) => [d, '1'])), ...extra });

describe('detección de frameworks', () => {
  it.each([
    ['vite-react', ['react', 'vite'], 'dist'], ['vite-vue', ['vue', 'vite'], 'dist'], ['vite-svelte', ['svelte', 'vite'], 'dist'], ['vite', ['vite'], 'dist'],
  ])('%s', (fw, deps, webDir) => {
    expect(detectFramework(project({ 'package.json': pkg(deps) }))).toMatchObject({ framework: fw, webDir, buildCommand: 'npm run build', blockers: [] });
  });
  it('lee outDir, ignora comentarios y avisa de base', () => {
    const d = detectFramework(project({ 'package.json': pkg(['vite', 'react']), 'vite.config.ts': "export default {\n// outDir: 'mal'\nbase: '/repo/', build: { outDir: 'salida' } }" }))!;
    expect(d.webDir).toBe('salida');
    expect(d.warnings.join()).toContain('/repo/');
  });
  it('Next.js exige exportación estática', () => {
    expect(detectFramework(project({ 'package.json': pkg(['next', 'react']) }))!.blockers).toHaveLength(1);
    expect(detectFramework(project({ 'package.json': pkg(['next', 'react']), 'next.config.mjs': "export default { output: 'export' }" }))).toMatchObject({ framework: 'next', webDir: 'out', blockers: [] });
  });
  it('Angular usa la carpeta browser solo con el compilador nuevo', () => {
    const ng = (builder: string, outputPath?: unknown): object => ({ projects: { app: { projectType: 'application', architect: { build: { builder, options: outputPath ? { outputPath } : {} } } } } });
    const at = (a: object): string => detectFramework(project({ 'package.json': pkg(['@angular/core']), 'angular.json': a }))!.webDir;
    expect(at(ng('@angular/build:application'))).toBe('dist/app/browser');
    expect(at(ng('@angular-devkit/build-angular:browser', 'dist/x'))).toBe('dist/x');
    expect(at(ng('@angular/build:application', { base: 'web', browser: '' }))).toBe('web');
  });
  it('SvelteKit sin adaptador estático queda bloqueado', () => {
    expect(detectFramework(project({ 'package.json': pkg(['@sveltejs/kit', 'vite']) }))!.blockers).toHaveLength(1);
  });
  it('gestor de paquetes por archivo de bloqueo', () => {
    expect(detectFramework(project({ 'package.json': pkg(['vite']), 'pnpm-lock.yaml': '' }))!.buildCommand).toBe('pnpm run build');
  });
  it('HTML suelto y PWA', () => {
    expect(detectFramework(project({ 'index.html': '' }))).toMatchObject({ framework: 'static', webDir: '.', buildCommand: null });
    expect(detectFramework(project({ 'www/index.html': '', 'www/manifest.json': { short_name: 'P', display: 'standalone' } }))!.pwa?.name).toBe('P');
  });
  it('no adivina', () => expect(detectFramework(project({ 'package.json': pkg(['express']) }))).toBeNull());
});

describe('preparación de la web', () => {
  it('nunca copia claves, .env ni node_modules, pero respeta carpetas llamadas android', () => {
    const src = project({ 'index.html': '', '.env.local': 'S=1', 'k.p12': 'x', 'node_modules/a/i.js': '', 'android/clase.html': '', 'ios/x': '' });
    const work = tmp();
    const dir = join(work, 'www');
    expect(stage(src, dir, work).files).toBe(3);
    expect(stage(src, dir, work, true).files).toBe(1);
  });
  it('detecta archivos que faltan', () => {
    const d = project({ 'index.html': '<script src="/a.js?v=1"></script><link href="https://x.com/b.css"><img src="./c.png">', 'c.png': '' });
    expect(checkIndex(d)).toEqual(['index.html pide "/a.js", que no está en la carpeta compilada.']);
  });
});
