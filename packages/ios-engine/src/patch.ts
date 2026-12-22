/** Cambios de texto sobre una COPIA del proyecto Xcode de Capacitor, para que xtool pueda compilarlo sin ibtool. */

/** Quita del proyecto las referencias a un storyboard. */
export function removeStoryboard(pbxproj: string, name: string): string {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const group = pbxproj.match(new RegExp(`^\\s*([0-9A-F]{24}) /\\* ${esc} \\*/ = \\{\\s*isa = PBXVariantGroup;[\\s\\S]*?^\\s*\\};\\n`, 'm'));
  let out = pbxproj;
  if (group) {
    const children = [...group[0].matchAll(/^\s*([0-9A-F]{24}) \/\* [^*]+ \*\/,$/gm)].map((m) => m[1]!);
    out = out.replace(group[0], '');
    for (const id of children) out = out.replace(new RegExp(`^\\s*${id} /\\*.*\\*/ = \\{isa = PBXFileReference;.*\\};\\n`, 'm'), '');
    out = out.replace(/\/\* Begin PBXVariantGroup section \*\/\s*\/\* End PBXVariantGroup section \*\/\n/, '');
  }
  return out
    .replace(new RegExp(`^.*/\\* ${esc} in Resources \\*/.*\\n`, 'gm'), '')
    .replace(new RegExp(`^\\s*[0-9A-F]{24} /\\* ${esc} \\*/(,| = \\{isa = PBXFileReference;.*\\};)\\n`, 'gm'), '');
}

export function useLaunchScreenDictionary(infoPlist: string): string {
  if (/<key>UILaunchScreen<\/key>/.test(infoPlist)) return infoPlist.replace(/\s*<key>UILaunchStoryboardName<\/key>\s*<string>[^<]*<\/string>/, '');
  return infoPlist.replace(/<key>UILaunchStoryboardName<\/key>\s*<string>[^<]*<\/string>/, '<key>UILaunchScreen</key>\n\t<dict/>');
}

export function setProjectVersion(pbxproj: string, version: string, build: number): string {
  return pbxproj.replace(/\bMARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/\bCURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`);
}
