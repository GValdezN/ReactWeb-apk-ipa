import spawn from 'cross-spawn';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { MobileError } from './errors.ts';
import type { Logger } from './logger.ts';

export interface RunOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
  /** Milisegundos. Sin valor, no hay límite. */
  timeout?: number;
  input?: string;
  /** Conecta la terminal del usuario (para comandos interactivos). */
  interactive?: boolean;
  onStdout?: (chunk: string) => void;
  signal?: AbortSignal;
}

export interface RunResult { code: number; stdout: string; stderr: string }

/** Única puerta a procesos externos. Las pruebas la reemplazan por un doble. */
export interface Runner {
  run(command: string, args: string[], options?: RunOptions): Promise<RunResult>;
  which(command: string): string | null;
}

export class SystemRunner implements Runner {
  #logger: Logger;
  constructor(logger: Logger) { this.#logger = logger; }

  which(command: string): string | null {
    return findExecutable(command, process.env, process.platform);
  }

  run(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
    this.#logger.debug(`$ ${command} ${args.join(' ')}${options.cwd ? `   (en ${options.cwd})` : ''}`);
    return new Promise((resolve, reject) => {
      // cross-spawn resuelve .cmd/.bat en Windows sin pasar por una shell con texto concatenado.
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
        stdio: options.interactive ? 'inherit' : 'pipe',
        timeout: options.timeout,
        signal: options.signal,
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d: Buffer) => {
        const s = d.toString('utf8');
        stdout += s;
        this.#logger.raw(s);
        options.onStdout?.(s);
      });
      child.stderr?.on('data', (d: Buffer) => {
        const s = d.toString('utf8');
        stderr += s;
        this.#logger.raw(s);
      });
      child.on('error', (e: NodeJS.ErrnoException) => {
        if (e.name === 'AbortError') return resolve({ code: 130, stdout, stderr });
        if (e.code === 'ENOENT') {
          return reject(new MobileError('TOOL_NOT_FOUND', `No se encontró el programa "${command}".`, 'Ejecuta "mobile doctor" para ver qué falta.'));
        }
        reject(e);
      });
      child.on('close', (code, sig) => {
        if (sig === 'SIGTERM' && options.timeout && !options.signal?.aborted) {
          stderr += `\n(tiempo agotado tras ${options.timeout} ms)`;
        }
        resolve({ code: code ?? 1, stdout, stderr });
      });
      if (!options.interactive) {
        if (options.input !== undefined) child.stdin?.write(options.input);
        child.stdin?.end();
      }
    });
  }
}

export function findExecutable(command: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | null {
  const win = platform === 'win32';
  const exts = win ? (env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean) : [''];
  const names = win && /\.[a-z]+$/i.test(command) ? [command] : exts.map((e) => command + e.toLowerCase());
  const dirs = /[\\/]/.test(command) ? [''] : (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const n of names) {
      const full = dir ? join(dir, n) : n;
      try {
        if (!statSync(full).isFile()) continue;
        if (!win) accessSync(full, constants.X_OK);
        return full;
      } catch { /* siguiente */ }
    }
  }
  return null;
}

/** Ejecuta y falla con un mensaje útil si el código de salida no es 0. */
export async function runChecked(runner: Runner, command: string, args: string[], options: RunOptions & { what: string; hint?: string }): Promise<RunResult> {
  const r = await runner.run(command, args, options);
  if (r.code !== 0) {
    const tail = (r.stderr.trim() || r.stdout.trim()).split('\n').slice(-15).join('\n');
    throw new MobileError('COMMAND_FAILED', `${options.what} falló (código ${r.code}).${tail ? `\n${tail}` : ''}`, options.hint);
  }
  return r;
}
