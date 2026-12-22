import type { ApiEndpoint } from './api.ts';
import type { MobileConfig } from './config.ts';
import type { Logger, Redactor } from './logger.ts';
import type { Runner } from './runner.ts';

export type Platform = 'android' | 'ios';
export type HostOS = 'windows' | 'wsl' | 'linux' | 'macos';
export type ArtifactKind = 'apk' | 'aab' | 'ipa';

/**
 * Cuánto se ha comprobado de verdad. No es una promesa, es un registro:
 *  - verified: se ejecutó y se validó el resultado
 *  - simulated: probado solo con dobles de prueba
 *  - untested: escrito según el código o la documentación de la herramienta
 */
export type Evidence = 'verified' | 'simulated' | 'untested';

export type Capability =
  | 'detect-framework' | 'build-apk' | 'build-aab' | 'build-ipa' | 'native-plugins'
  | 'sign-android' | 'sign-ios' | 'list-devices' | 'pair' | 'install' | 'launch' | 'logs';

export interface Requirement {
  name: string;
  how: string;
  optional?: boolean;
}

/** Ficha que todo adaptador debe declarar. */
export interface AdapterInfo {
  id: string;
  name: string;
  upstream: { repo: string; version: string; commit: string; license: string };
  /** Cómo se consume la herramienta original. */
  integration: 'npm-dependency' | 'project-dependency' | 'external-binary' | 'reimplemented';
  capabilities: Capability[];
  targets: Platform[];
  hosts: HostOS[];
  requirements: Requirement[];
  limitations: string[];
  evidence: Evidence;
}

export interface Availability {
  available: boolean;
  version?: string;
  path?: string;
  problems: string[];
}

export interface Adapter {
  info: AdapterInfo;
  check(ctx: ToolContext): Promise<Availability>;
}

export interface ToolContext {
  projectDir: string;
  host: HostOS;
  runner: Runner;
  logger: Logger;
  redactor: Redactor;
  env: Record<string, string | undefined>;
}

export interface BuildContext extends ToolContext {
  config: MobileConfig;
  /** Carpeta de trabajo generada; se puede borrar con "mobile clean". */
  workDir: string;
  /** Ruta absoluta a la web compilada; null cuando se empaqueta una URL remota. */
  webDir: string | null;
  /** Dirección de la API según el .env de la web; null si no hay. */
  api: ApiEndpoint | null;
  mode: 'debug' | 'release';
  /** Formatos pedidos. */
  formats: ArtifactKind[];
}

export type SigningState =
  | { state: 'signed'; identity: string; scheme: string }
  | { state: 'debug'; identity: string; scheme: string }
  | { state: 'unsigned' };

export interface BuiltArtifact {
  platform: Platform;
  kind: ArtifactKind;
  /** Archivo que dejó el motor, todavía sin validar. */
  path: string;
  engine: string;
  mode: 'debug' | 'release';
  architectures: string[];
  signing: SigningState;
}

export interface Suitability { ok: boolean; reasons: string[] }

/** Contrato de un motor. Cambiar de motor no obliga a tocar nada más. */
export interface Engine {
  id: string;
  platform: Platform;
  title: string;
  formats: ArtifactKind[];
  supportsNativePlugins: boolean;
  evidence: Evidence;
  suitable(ctx: BuildContext): Promise<Suitability>;
  build(ctx: BuildContext): Promise<BuiltArtifact[]>;
}

export interface Device {
  id: string;
  platform: Platform;
  name: string;
  osVersion?: string;
  connection: 'usb' | 'network' | 'emulator' | 'unknown';
  state: 'ready' | 'unauthorized' | 'offline' | 'unknown';
  provider: string;
}

export interface InstallRequest { device: Device; file: string }
export interface LaunchRequest { device: Device; appId: string }

export interface DeviceProvider {
  id: string;
  platforms: Platform[];
  isAvailable(ctx: ToolContext): Promise<boolean>;
  list(ctx: ToolContext): Promise<Device[]>;
  install?(ctx: ToolContext, req: InstallRequest): Promise<void>;
  launch?(ctx: ToolContext, req: LaunchRequest): Promise<void>;
  logs?(ctx: ToolContext, req: { device: Device; appId?: string; signal?: AbortSignal; onLine: (line: string) => void }): Promise<void>;
  pair?(ctx: ToolContext, device: Device): Promise<void>;
}
