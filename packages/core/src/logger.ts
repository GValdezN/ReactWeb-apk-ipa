import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string): void;
  step(msg: string): void;
  debug(msg: string): void;
  /** Salida cruda de procesos hijos. */
  raw(chunk: string): void;
}

/** Oculta valores secretos. Todo lo que se imprime o se guarda en logs pasa por aquí. */
export class Redactor {
  #secrets = new Set<string>();
  add(value: string | undefined): void {
    if (value && value.length >= 4) this.#secrets.add(value);
  }
  apply(text: string): string {
    let out = text;
    for (const s of this.#secrets) out = out.split(s).join('***');
    return out;
  }
}

export interface ConsoleLoggerOptions {
  verbose?: boolean;
  quiet?: boolean;
  file?: string;
  redactor?: Redactor;
}

export class ConsoleLogger implements Logger {
  readonly redactor: Redactor;
  #opts: ConsoleLoggerOptions;
  constructor(opts: ConsoleLoggerOptions = {}) {
    this.#opts = opts;
    this.redactor = opts.redactor ?? new Redactor();
  }
  setFile(file: string | undefined): void {
    this.#opts = { ...this.#opts, ...(file ? { file } : {}) };
    if (file) mkdirSync(dirname(file), { recursive: true });
  }
  #emit(stream: NodeJS.WriteStream | null, text: string): void {
    const safe = this.redactor.apply(text);
    if (this.#opts.file) appendFileSync(this.#opts.file, safe);
    if (stream) stream.write(safe);
  }
  info(m: string): void { this.#emit(this.#opts.quiet ? null : process.stdout, `${m}\n`); }
  step(m: string): void { this.#emit(this.#opts.quiet ? null : process.stdout, `› ${m}\n`); }
  warn(m: string): void { this.#emit(process.stderr, `aviso: ${m}\n`); }
  error(m: string): void { this.#emit(process.stderr, `error: ${m}\n`); }
  debug(m: string): void { this.#emit(this.#opts.verbose ? process.stderr : null, `· ${m}\n`); }
  raw(c: string): void { this.#emit(this.#opts.verbose ? process.stderr : null, c); }
}

export class MemoryLogger implements Logger {
  readonly lines: string[] = [];
  info(m: string): void { this.lines.push(`info ${m}`); }
  step(m: string): void { this.lines.push(`step ${m}`); }
  warn(m: string): void { this.lines.push(`warn ${m}`); }
  error(m: string): void { this.lines.push(`error ${m}`); }
  debug(m: string): void { this.lines.push(`debug ${m}`); }
  raw(m: string): void { this.lines.push(`raw ${m}`); }
}
