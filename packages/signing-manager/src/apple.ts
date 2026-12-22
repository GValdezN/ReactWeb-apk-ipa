import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MobileError, type MobileConfig } from '@universal-mobile/core';

export interface ProvisioningProfile { name: string; uuid?: string; teamId?: string; appId?: string; expires?: Date; devices: string[]; allDevices: boolean; development: boolean }

/** El perfil es un CMS que contiene el plist en claro. Esto solo lo lee: Apple y el dispositivo son quienes lo validan. */
export function readProvisioningProfile(data: Buffer): ProvisioningProfile {
  const text = data.toString('latin1');
  const start = text.indexOf('<?xml');
  const end = text.indexOf('</plist>');
  if (start < 0 || end < 0) throw new MobileError('PROFILE_INVALID', 'El perfil de aprovisionamiento no se puede leer.');
  const xml = Buffer.from(text.slice(start, end + 8), 'latin1').toString('utf8');
  const str = (k: string): string | undefined => xml.match(new RegExp(`<key>${k}</key>\\s*<(?:string|date)>([^<]*)<`))?.[1];
  const arr = (k: string): string[] => [...(xml.match(new RegExp(`<key>${k}</key>\\s*<array>([\\s\\S]*?)</array>`))?.[1] ?? '').matchAll(/<string>([^<]*)</g)].map((m) => m[1]!);
  const expires = str('ExpirationDate');
  const teamId = arr('TeamIdentifier')[0];
  const appId = str('application-identifier');
  const uuid = str('UUID');
  return {
    name: str('Name') ?? '',
    ...(uuid && /^[A-Za-z0-9-]+$/.test(uuid) ? { uuid } : {}),
    ...(teamId ? { teamId } : {}),
    ...(appId ? { appId: appId.replace(/^[A-Z0-9]{10}\./, '') } : {}),
    ...(expires ? { expires: new Date(expires) } : {}),
    devices: arr('ProvisionedDevices'),
    development: /<key>get-task-allow<\/key>\s*<true\/>/.test(xml),
    allDevices: /<key>ProvisionsAllDevices<\/key>\s*<true\/>/.test(xml),
  };
}

export function profileProblems(p: ProvisioningProfile, opts: { bundleId: string; udid?: string; now?: Date }): string[] {
  const out: string[] = [];
  if (p.expires && p.expires < (opts.now ?? new Date())) out.push(`el perfil venció el ${p.expires.toISOString().slice(0, 10)}`);
  if (p.appId && p.appId !== '*' && p.appId !== opts.bundleId && !(p.appId.endsWith('.*') && opts.bundleId.startsWith(p.appId.slice(0, -1)))) {
    out.push(`el perfil es para "${p.appId}" y la app es "${opts.bundleId}"`);
  }
  if (opts.udid && !p.allDevices && p.devices.length && !p.devices.includes(opts.udid)) out.push('este dispositivo no está registrado en el perfil');
  return out;
}

export function resolveEntitlements(projectDir: string, config: MobileConfig): string | undefined {
  if (!config.ios.entitlements) return undefined;
  const f = resolve(projectDir, config.ios.entitlements);
  if (!existsSync(f)) throw new MobileError('ENTITLEMENTS_MISSING', `No existe el archivo de entitlements ${config.ios.entitlements}.`);
  if (!/<plist[\s>]/.test(readFileSync(f, 'utf8'))) throw new MobileError('ENTITLEMENTS_INVALID', `${config.ios.entitlements} no es un plist XML.`);
  return f;
}
