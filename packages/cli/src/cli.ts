import { Command, CommanderError, Option } from 'commander';
import { ANDROID_ENGINES, IOS_ENGINES, isMobileError, MobileError, type Platform } from '@universal-mobile/core';
import { cleanGenerated } from '@universal-mobile/artifact-manager';
import { build } from './build.ts';
import { systemDeps, type AppDeps } from './context.ts';
import { devices, install, logs, run } from './device.ts';
import { doctor } from './doctor.ts';
import { init } from './init.ts';
import { prepare } from './prepare.ts';
import { watch } from './watch.ts';

declare const __VERSION__: string | undefined;
const VERSION = typeof __VERSION__ === 'string' ? __VERSION__ : '0.0.0-dev';

function platform(v: string | undefined): Platform | undefined {
  if (v === undefined || v === 'android' || v === 'ios') return v;
  throw new MobileError('PLATFORM', `Plataforma desconocida: "${v}". Usa android o ios.`);
}

export async function main(argv: string[], make: (verbose: boolean) => AppDeps = systemDeps): Promise<number> {
  const program = new Command();
  let code = 0;
  let deps: AppDeps | undefined;
  const act = (fn: (d: AppDeps) => Promise<number>) => { deps = make(!!program.opts<{ verbose?: boolean }>().verbose); return fn(deps).then((c) => { code = c; }); };
  const engine = (): Option => new Option('--engine <motor>', 'elige el motor').choices([...new Set([...ANDROID_ENGINES, ...IOS_ENGINES])]);
  const withBuild = (c: Command): Command => c.option('--release', 'versión de producción, firmada con tu clave').option('--skip-web', 'usa la web ya compilada').addOption(engine());
  const withDevice = (c: Command): Command => c.option('--device <id>', 'dispositivo exacto (ver "mobile devices")').option('-y, --yes', 'autoriza la instalación sin preguntar');

  program.name('mobile').description('Convierte tu proyecto web en una app de Android e iOS').version(VERSION).option('-v, --verbose', 'muestra la salida de las herramientas').exitOverride();

  program.command('init').description('prepara el proyecto actual')
    .option('--name <nombre>').option('--id <identificador>', 'por ejemplo com.miempresa.miapp').option('--url <url>', 'empaqueta un sitio remoto')
    .option('--ios', 'incluye iOS además de Android').option('--android-keystore <ruta>', 'crea tu clave de firma de producción').option('-y, --yes', 'acepta los valores sugeridos').option('--force', 'rehace la configuración')
    .action((o) => act((d) => init(d, o)));
  program.command('doctor').description('revisa qué hay instalado y qué falta').option('--fix', 'arregla lo que está dentro del proyecto').option('-y, --yes', 'autoriza los cambios sin preguntar')
    .action((o) => act((d) => doctor(d, o)));
  program.command('prepare').argument('[plataforma]', 'android o ios').description('crea y configura android/ e ios/ para abrirlas en Android Studio o Xcode').option('--skip-web', 'usa la web ya compilada')
    .action((p, o) => act((d) => prepare(d, platform(p), o)));
  withBuild(program.command('build').argument('[plataforma]', 'android o ios').description('compila la app').option('--all', 'Android e iOS').option('--aab', 'genera un AAB para Google Play'))
    .action((p, o) => act(async (d) => { await build(d, platform(p), o); return 0; }));
  withDevice(withBuild(program.command('run').argument('[plataforma]', 'android o ios').description('compila, instala y abre la app en un dispositivo').option('--usb', 'solo dispositivos por USB')))
    .action((p, o) => act((d) => run(d, platform(p), o)));
  program.command('devices').description('lista los dispositivos conectados').option('--json').action((o) => act((d) => devices(d, o)));
  withDevice(program.command('install').argument('<archivo>', '.apk o .ipa').description('instala un archivo ya compilado')).action((f, o) => act((d) => install(d, f, o)));
  program.command('logs').description('muestra los logs de la app').option('--device <id>').option('--all', 'todo el dispositivo, no solo la app').action((o) => act((d) => logs(d, o)));
  withDevice(withBuild(program.command('watch').argument('[plataforma]', 'android o ios').description('recompila cada vez que guardas').option('--usb', 'además reinstala en el teléfono conectado')))
    .action((p, o) => act((d) => watch(d, platform(p), o)));
  program.command('clean').description('borra mobile-dist y .mobile').action(() => act(async (d) => {
    const r = cleanGenerated(d.cwd);
    d.logger.info(r.length ? `Borré ${r.join(' y ')}.` : 'No había nada que borrar.');
    return 0;
  }));

  try {
    await program.parseAsync(argv);
    return code;
  } catch (e) {
    if (e instanceof CommanderError) return e.exitCode;
    const log = (deps ?? make(false)).logger;
    if (isMobileError(e)) {
      log.error(e.message);
      if (e.hint) log.info(e.hint);
      return 1;
    }
    log.error(e instanceof Error ? e.stack ?? e.message : String(e));
    return 70;
  }
}
