import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { ConsoleLogger, detectHost, MobileError, readApi, SystemRunner, type ArtifactKind, type BuildContext, type HostOS, type MobileConfig, type Runner, type ToolContext } from '@universal-mobile/core';

export interface AppDeps {
  cwd: string;
  env: Record<string, string | undefined>;
  host: HostOS;
  logger: ConsoleLogger;
  runner: Runner;
  /** null cuando no hay nadie para responder. */
  ask: ((question: string) => Promise<string>) | null;
}

export function systemDeps(verbose: boolean): AppDeps {
  const logger = new ConsoleLogger({ verbose });
  return {
    cwd: process.cwd(), env: process.env, host: detectHost(), logger, runner: new SystemRunner(logger),
    ask: process.stdin.isTTY && process.stdout.isTTY ? async (q) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try { return (await rl.question(q)).trim(); } finally { rl.close(); }
    } : null,
  };
}

/** Toda acción que toca un teléfono o instala paquetes pasa por aquí. */
export async function confirm(deps: AppDeps, question: string, yes: boolean | undefined): Promise<boolean> {
  if (yes) return true;
  if (!deps.ask) throw new MobileError('CONFIRM', `${question} Hace falta tu confirmación.`, 'Repite el comando con --yes para autorizarlo.');
  return /^(s|si|sí|y|yes)$/i.test(await deps.ask(`${question} [s/N] `));
}

export function toolContext(deps: AppDeps): ToolContext {
  return { projectDir: deps.cwd, host: deps.host, runner: deps.runner, logger: deps.logger, redactor: deps.logger.redactor, env: deps.env };
}

export function workDir(deps: AppDeps): string {
  const d = join(deps.cwd, '.mobile');
  mkdirSync(d, { recursive: true });
  return d;
}

export function buildContext(deps: AppDeps, config: MobileConfig, o: { webDir: string | null; mode: 'debug' | 'release'; formats: ArtifactKind[] }): BuildContext {
  const { api, problem } = readApi(deps.cwd, config, deps.env);
  if (problem) throw new MobileError('API_URL', problem);
  return { ...toolContext(deps), config, api, workDir: workDir(deps), ...o };
}
