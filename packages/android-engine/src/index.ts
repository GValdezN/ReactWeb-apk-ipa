import type { Engine } from '@universal-mobile/core';
import { cordovaEngine, deploidEngine, goapkEngine, standardEngine } from './engines.ts';
import { lightweightEngine } from './lightweight/engine.ts';

export * from './engines.ts';
export * from './lightweight/engine.ts';
export * from './lightweight/res.ts';
export * from './native.ts';
export * from './toolchain.ts';

/** En modo "auto" se prueba en este orden. */
export const androidEngines: Engine[] = [standardEngine, lightweightEngine, goapkEngine, cordovaEngine, deploidEngine];
