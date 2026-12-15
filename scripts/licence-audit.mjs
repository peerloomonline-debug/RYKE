// Lists the licence of every installed package. Review before commercial distribution.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
const rows = [];
const scan = (dir, scope = '') => {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    if (name.startsWith('@') && !scope) { scan(`${dir}/${name}`, name + '/'); continue; }
    const f = `${dir}/${name}/package.json`;
    if (!existsSync(f)) continue;
    const p = JSON.parse(readFileSync(f, 'utf8'));
    rows.push([scope + name, p.version, typeof p.license === 'string' ? p.license : p.license?.type ?? JSON.stringify(p.licenses ?? 'UNKNOWN')]);
  }
};
scan('node_modules');
const by = {};
for (const [, , l] of rows) by[l] = (by[l] ?? 0) + 1;
console.log(JSON.stringify(by, null, 1));
if (process.argv.includes('--full')) console.log(rows.map((r) => r.join('\t')).join('\n'));
