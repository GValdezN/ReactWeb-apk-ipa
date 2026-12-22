import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConsoleLogger, MemoryLogger, parseConfig, writeZip, type BuildContext, type HostOS, type MobileConfigInput, type Runner, type RunOptions, type RunResult, type ToolContext } from '@universal-mobile/core';

export type Handler = (cmd: string, args: string[], o: RunOptions) => Partial<RunResult> | undefined;

/** Doble de prueba: ninguna herramienta externa se ejecuta de verdad. */
export class FakeRunner implements Runner {
  readonly calls: { cmd: string; args: string[]; options: RunOptions }[] = [];
  readonly #tools: Set<string>;
  readonly #handler: Handler;
  constructor(tools: string[], handler: Handler = () => undefined) { this.#tools = new Set(tools); this.#handler = handler; }
  which(c: string): string | null { return this.#tools.has(c) ? c : null; }
  async run(cmd: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
    this.calls.push({ cmd, args, options });
    const r = this.#handler(cmd, args, options) ?? {};
    if (r.stdout) options.onStdout?.(r.stdout);
    return { code: 0, stdout: '', stderr: '', ...r };
  }
  lines(): string[] { return this.calls.map((c) => [c.cmd, ...c.args].join(' ')); }
}

export const tmp = (): string => mkdtempSync(join(tmpdir(), 'um-test-'));

export function toolCtx(runner: Runner, o: { dir?: string; host?: HostOS; env?: Record<string, string> } = {}): ToolContext & { logger: MemoryLogger } {
  const redactor = new ConsoleLogger().redactor;
  return { projectDir: o.dir ?? tmp(), host: o.host ?? 'linux', runner, logger: new MemoryLogger(), redactor, env: o.env ?? {} };
}

export const baseConfig: MobileConfigInput = { appName: 'Prueba', appId: 'cl.prueba.app', web: { framework: 'static', webDir: 'www' } };

export function buildCtx(t: ToolContext, o: Partial<BuildContext> & { input?: Partial<MobileConfigInput> } = {}): BuildContext {
  const { input, ...rest } = o;
  return { ...t, config: parseConfig({ ...baseConfig, ...input }), workDir: join(t.projectDir, '.mobile'), webDir: null, api: null, mode: 'debug', formats: ['apk'], ...rest };
}

/** IPA de mentira: estructura correcta, ejecutable vacío. Solo sirve para probar la CLI. */
export function fakeIpa(o: { appId: string; version: string; signed?: boolean }): Buffer {
  const macho = Buffer.alloc(64);
  macho.writeUInt32LE(0xfeedfacf, 0);
  macho.writeUInt32LE(0x0100000c, 4);
  const plist = `<?xml version="1.0"?><plist version="1.0"><dict><key>UILaunchScreen</key><dict><key>CFBundleIdentifier</key><string>trampa</string></dict><key>CFBundleIdentifier</key><string>${o.appId}</string><key>CFBundleExecutable</key><string>MobileApp</string><key>CFBundleShortVersionString</key><string>${o.version}</string><key>CFBundleVersion</key><string>1</string></dict></plist>`;
  const b = 'Payload/MobileApp.app/';
  return writeZip([
    { name: `${b}Info.plist`, data: Buffer.from(plist) }, { name: `${b}MobileApp`, data: macho, mode: 0o100755 }, { name: `${b}www/index.html`, data: Buffer.from('<h1>ok</h1>') },
    ...(o.signed ? [{ name: `${b}_CodeSignature/CodeResources`, data: Buffer.from('x') }, { name: `${b}embedded.mobileprovision`, data: Buffer.from(profileXml(o.appId)) }] : []),
  ]);
}

export function profileXml(appId: string, expires = '2099-01-01T00:00:00Z'): string {
  return `\x30\x82basura<?xml version="1.0"?><plist version="1.0"><dict><key>Name</key><string>Perfil</string><key>TeamIdentifier</key><array><string>ABCDE12345</string></array><key>ExpirationDate</key><date>${expires}</date><key>ProvisionedDevices</key><array><string>UDID-1</string></array><key>Entitlements</key><dict><key>application-identifier</key><string>ABCDE12345.${appId}</string></dict></dict></plist>\x00firma`;
}
