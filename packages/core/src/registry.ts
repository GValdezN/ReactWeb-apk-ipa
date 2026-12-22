import { MobileError } from './errors.ts';
import type { BuildContext, Engine, Platform } from './types.ts';

/** Registro de motores en orden de preferencia para el modo "auto". */
export class EngineRegistry {
  #engines: Engine[] = [];
  register(...engines: Engine[]): this {
    for (const e of engines) {
      if (this.#engines.some((x) => x.id === e.id)) throw new Error(`Motor repetido: ${e.id}`);
      this.#engines.push(e);
    }
    return this;
  }
  list(platform?: Platform): Engine[] {
    return this.#engines.filter((e) => !platform || e.platform === platform);
  }
  async select(platform: Platform, wanted: string, ctx: BuildContext): Promise<Engine> {
    const candidates = this.list(platform);
    if (wanted !== 'auto') {
      const engine = candidates.find((e) => e.id === wanted);
      if (!engine) throw new MobileError('ENGINE_UNKNOWN', `No existe el motor "${wanted}" para ${platform}.`, `Opciones: ${candidates.map((e) => e.id).join(', ')}`);
      const bad = ctx.formats.filter((f) => !engine.formats.includes(f));
      if (bad.length) throw new MobileError('FORMAT_UNSUPPORTED', `El motor "${engine.id}" no genera ${bad.join(', ').toUpperCase()}.`);
      const s = await engine.suitable(ctx);
      if (!s.ok) throw new MobileError('ENGINE_UNSUITABLE', `No se puede usar el motor "${engine.id}":\n${s.reasons.map((r) => `  - ${r}`).join('\n')}`);
      return engine;
    }
    const why: string[] = [];
    for (const engine of candidates) {
      const bad = ctx.formats.filter((f) => !engine.formats.includes(f));
      if (bad.length) { why.push(`${engine.id}: no genera ${bad.join(', ').toUpperCase()}`); continue; }
      const s = await engine.suitable(ctx);
      if (s.ok) return engine;
      why.push(`${engine.id}: ${s.reasons.join('; ')}`);
    }
    throw new MobileError('NO_ENGINE', `Ningún motor de ${platform} puede compilar este proyecto en esta máquina:\n${why.map((w) => `  - ${w}`).join('\n')}`, 'Ejecuta "mobile doctor" para ver cómo resolverlo.');
  }
}
