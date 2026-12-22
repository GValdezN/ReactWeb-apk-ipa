// Empaqueta la CLI en packages/cli/dist y copia las plantillas a packages/cli/assets.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const cli = join(root, 'packages', 'cli');
const pkg = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8'));

const options = { bundle: true, platform: 'node', target: 'node22', format: 'esm', external: Object.keys(pkg.dependencies), define: { __VERSION__: JSON.stringify(pkg.version) }, logLevel: 'warning' };

mkdirSync(join(root, 'docs'), { recursive: true });
const tmp = join(root, 'packages', 'core', '.schema.tmp.mjs');
await build({ ...options, entryPoints: [join(root, 'packages', 'core', 'src', 'config.ts')], outfile: tmp });
const { configJsonSchema } = await import(`file://${tmp}`);
writeFileSync(join(root, 'docs', 'mobile.config.schema.json'), `${JSON.stringify(configJsonSchema(), null, 2)}\n`);
rmSync(tmp);

if (!process.argv.includes('--schema-only')) {
  rmSync(join(cli, 'dist'), { recursive: true, force: true });
  rmSync(join(cli, 'assets'), { recursive: true, force: true });
  await build({ ...options, entryPoints: [join(cli, 'src', 'cli.ts')], outfile: join(cli, 'dist', 'cli.js') });
  cpSync(join(root, 'templates'), join(cli, 'assets'), { recursive: true });
  for (const f of ['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) if (existsSync(join(root, f))) cpSync(join(root, f), join(cli, f));
  mkdirSync(join(root, 'dist-packages'), { recursive: true });
  console.log(`CLI ${pkg.version} lista en packages/cli`);
}
