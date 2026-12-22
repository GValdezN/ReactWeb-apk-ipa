import type { Engine } from '@universal-mobile/core';
import { xcodeEngine, xtoolCapacitorEngine, xtoolWebviewEngine } from './engines.ts';

export * from './engines.ts';
export * from './native.ts';
export * from './patch.ts';

/** En modo "auto": primero Xcode, que es lo estable; luego la plantilla; al final Capacitor con xtool. */
export const iosEngines: Engine[] = [xcodeEngine, xtoolWebviewEngine, xtoolCapacitorEngine];
