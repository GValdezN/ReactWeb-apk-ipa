import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { MobileError } from './errors.ts';

export const CONFIG_FILE = 'mobile.config.json';
export const SCHEMA_FILE = 'mobile.config.schema.json';

export const FRAMEWORKS = ['vite-react', 'vite-vue', 'vite-svelte', 'vite', 'angular', 'next', 'static', 'url'] as const;
export const ANDROID_ENGINES = ['auto', 'standard', 'lightweight', 'goapk', 'cordova', 'deploid'] as const;
/** Funciones del teléfono que la web puede usar sin plugins. */
export const PERMISSIONS = ['camera', 'microphone', 'location'] as const;
export const IOS_ENGINES = ['auto', 'xtool-capacitor', 'xtool-webview', 'xcode'] as const;

const JAVA_KEYWORDS = new Set('abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null'.split(' '));

/** Válido a la vez como applicationId de Android y como bundle identifier de Apple. */
export function isValidAppId(id: string): boolean {
  if (!/^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9]*)+$/.test(id)) return false;
  return id.split('.').every((p) => !JAVA_KEYWORDS.has(p));
}

const envName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Debe ser el NOMBRE de una variable de entorno, nunca la contraseña');

export const ConfigSchema = z.strictObject({
  $schema: z.string().optional(),
  appName: z.string().min(1).max(50),
  appId: z.string().refine(isValidAppId, 'Usa un identificador como "com.miempresa.miapp": letras y números, sin guiones ni palabras reservadas de Java'),
  version: z.string().regex(/^\d+(\.\d+){0,2}$/, 'Usa una versión como 1.0.0').default('1.0.0'),
  buildNumber: z.int().min(1).max(2_100_000_000).default(1),
  platforms: z.array(z.enum(['android', 'ios'])).min(1).default(['android']),
  icon: z.string().optional().describe('PNG cuadrado, idealmente de 1024x1024'),
  permissions: z.partialRecord(z.enum(PERMISSIONS), z.string().min(1)).default({})
    .describe('Funciones del teléfono que usa la app, cada una con el motivo que verá la persona en el iPhone. Quita las que no uses'),
  web: z.strictObject({
    framework: z.enum(FRAMEWORKS),
    buildCommand: z.string().nullable().default(null).describe('Comando que genera la web. null si no hay que compilar'),
    webDir: z.string().default('dist').describe('Carpeta con index.html ya compilado'),
    url: z.url({ protocol: /^https?$/ }).optional().describe('Solo para framework "url": sitio remoto'),
    apiEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).optional().describe('Variable del .env con la dirección de tu API. Por defecto VITE_API_URL, NEXT_PUBLIC_API_URL o API_URL, según el framework'),
  }),
  android: z.strictObject({
    engine: z.enum(ANDROID_ENGINES).default('auto'),
    minSdk: z.int().min(24).default(26).describe('Lo usan lightweight y goapk. En el motor estándar manda android/variables.gradle'),
    targetSdk: z.int().min(24).default(35).describe('Lo usan lightweight y goapk. En el motor estándar manda android/variables.gradle'),
    permissions: z.array(z.string().regex(/^[A-Za-z0-9_.]+$/)).default(['android.permission.INTERNET']).describe('Permisos de Android adicionales, con su nombre completo'),
    signing: z.strictObject({
      keystore: z.string().describe('Ruta a un almacén PKCS#12 (.p12, .keystore o .jks moderno)'),
      alias: z.string().optional(),
      storePasswordEnv: envName.default('MOBILE_ANDROID_STORE_PASSWORD'),
      keyPasswordEnv: envName.optional(),
    }).optional(),
  }).prefault({}),
  ios: z.strictObject({
    engine: z.enum(IOS_ENGINES).default('auto'),
    deploymentTarget: z.string().regex(/^\d+(\.\d+)?$/).default('17.0'),
    teamId: z.string().regex(/^[A-Z0-9]{10}$/).optional(),
    entitlements: z.string().optional().describe('Ruta a un archivo .entitlements'),
    provisioningProfile: z.string().optional().describe('Nombre del perfil. Solo hace falta si hay más de uno en signing/ios/'),
    signingCertificate: z.string().optional().describe('Nombre del certificado para firma manual con Xcode'),
    exportMethod: z.enum(['debugging', 'release-testing', 'enterprise', 'app-store-connect']).optional().describe('Si falta, se deduce del perfil'),
  }).prefault({}),
}).superRefine((c, ctx) => {
  if (c.web.framework === 'url' && !c.web.url) {
    ctx.addIssue({ code: 'custom', path: ['web', 'url'], message: 'Falta la URL del sitio remoto' });
  }
  if (c.android.targetSdk < c.android.minSdk) {
    ctx.addIssue({ code: 'custom', path: ['android', 'targetSdk'], message: 'targetSdk no puede ser menor que minSdk' });
  }
});

export type MobileConfig = z.output<typeof ConfigSchema>;
export type MobileConfigInput = z.input<typeof ConfigSchema>;

export function parseConfig(raw: unknown, source = CONFIG_FILE): MobileConfig {
  const r = ConfigSchema.safeParse(raw);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  - ${i.path.join('.') || '(raíz)'}: ${i.message}`).join('\n');
    throw new MobileError('CONFIG_INVALID', `${source} tiene errores:\n${lines}`);
  }
  return r.data;
}

export function loadConfig(projectDir: string): MobileConfig {
  const file = join(projectDir, CONFIG_FILE);
  if (!existsSync(file)) {
    throw new MobileError('CONFIG_MISSING', `No hay ${CONFIG_FILE} en esta carpeta.`, 'Ejecuta primero "mobile init".');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new MobileError('CONFIG_INVALID', `${CONFIG_FILE} no es JSON válido: ${(e as Error).message}`);
  }
  return parseConfig(raw);
}

export function saveConfig(projectDir: string, config: MobileConfigInput): void {
  parseConfig(config);
  writeFileSync(join(projectDir, CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`);
}

export function configJsonSchema(): object {
  return { title: 'Universal Mobile CLI', ...z.toJSONSchema(ConfigSchema, { io: 'input', unrepresentable: 'any' }) };
}
