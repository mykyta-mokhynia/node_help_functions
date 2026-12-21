const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { name } = require('../package.json');
const { packages } = require('../package-lock.json');

const dir = mkdtempSync(join(tmpdir(), 'mysql2-consumer-'));
// A publish dry run propagates its flags. This isolated consumer needs real local files.
const env = { ...process.env };
delete env.npm_config_dry_run;
const npm = (args, cwd) => execFileSync(process.execPath, [process.env.npm_execpath, ...args],
  { cwd, env, encoding: 'utf8' });
try {
  const [pack] = JSON.parse(npm(['pack', '--json', '--ignore-scripts', '--pack-destination', dir]));
  const expected = ['README.md', 'MIGRATION.md', 'CHANGELOG.md', 'package.json'];
  for (const file of ['index', 'client', 'query']) {
    expected.push(`dist/${file}.js`, `dist/${file}.d.ts`);
  }
  assert.deepEqual(pack.files.map(f => f.path).sort(), expected.sort());
  writeFileSync(join(dir, 'package.json'), '{"private":true}');
  const deps = ['mysql2', '@types/node'].map(id => id + '@' + packages['node_modules/' + id].version);
  npm(['install', '--prefer-offline', '--no-audit', '--no-fund', '--ignore-scripts',
    '--no-save', '--package-lock=false', join(dir, pack.filename), ...deps], dir);
  for (const esm of [true, false]) {
    const load = esm ? `import { select } from '${name}';` : `const { select } = require('${name}');`;
    execFileSync(process.execPath, ['--input-type=' + (esm ? 'module' : 'commonjs'), '-e',
      load + "if (select('courses', ['id']).kind !== 'select') throw Error('Bad export')"], { cwd: dir });
    writeFileSync(join(dir, esm ? 'app.mts' : 'app.cts'), `
      import { select, createDatabase } from '${name}';
      import type { Pool } from 'mysql2/promise';
      declare const pool: Pool;
      const rows: Promise<{id:number}[]> = createDatabase(pool).all<{id:number}>(select('courses', ['id']));
    `);
  }
  execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), '--strict', '--noEmit',
    '--target', 'es2022', '--module', 'nodenext', 'app.mts', 'app.cts'], { cwd: dir, stdio: 'inherit' });
  console.log(`Verified ${pack.filename}: ${expected.length} files, CommonJS, ESM and TypeScript`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
