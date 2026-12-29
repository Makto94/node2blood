// Asks `node2blood scan` about every function of demo/trappy, then adds one unguarded index to the clean one.
// node demo/trappy.mjs [path of node2blood]     needs `blood` on the PATH
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const exe = resolve(process.argv[2] ?? (process.platform === 'win32' ? 'node2blood.exe' : 'node2blood'));
const source = join(import.meta.dirname, 'trappy');
const lineOf = (text, needle) => text.split('\n').findIndex((l) => l.includes(needle)) + 1;
const code = readFileSync(join(source, 'faulty.blood'), 'utf8');
const at = (needle) => `faulty.blood:${lineOf(code, needle)}`;
const expected = {
  pick: [1, 'index out of range', at('    v[i]')],
  total: [1, 'number too large', at('a + b')],
  share: [1, 'division by zero', at('sum / people')],
  initial: [1, 'text cut inside a character'],
  far: [1, 'faulty.far > faulty.middle > faulty.pick', at('    v[i]')],
  mean: [1, 'index out of range', 'division by zero', at('= v[i].to_u64()'), at('first / parts')],
  deep: [1, 'recursion', 'faulty.deep > faulty.deep'],
  through: [1, 'call through a pointer'],
  copy: [1, 'heap memory'],
  wide: [1, 'bytes of local variables'],
  narrow: [0, 'certified', 'changes in silence, in faulty.narrow'],
  clean: [0, 'certified', 'this holds only'],
  nowhere: [2, 'is not in the emitted code'],
};

let wrong = 0;
const ask = (folder, name, [status, ...texts]) => {
  const r = spawnSync(exe, ['scan', folder, `faulty.${name}`], { encoding: 'utf8', timeout: 200_000 });
  const said = r.stdout + r.stderr;
  const missing = texts.filter((t) => !said.includes(t));
  const good = r.status === status && missing.length === 0;
  if (!good) wrong++;
  console.log(`${good ? 'ok   ' : 'WRONG'} ${name}: exit ${r.status}`);
  if (!good) console.log(`      expected ${status}, missing ${JSON.stringify(missing)}\n${said}`);
};

for (const [name, want] of Object.entries(expected)) ask(source, name, want);

const copy = mkdtempSync(join(tmpdir(), 'node2blood-trappy-'));
try {
  cpSync(source, copy, { recursive: true, filter: (f) => basename(f) !== '.blood' });
  const worse = code.replace('    let found: u64 = 0\n', '    let found: u64 = v[limit].to_u64()\n');
  writeFileSync(join(copy, 'faulty.blood'), worse);
  ask(copy, 'clean', [1, 'index out of range', `faulty.blood:${lineOf(worse, 'v[limit]')}`]);
} finally {
  rmSync(copy, { recursive: true, force: true });
}
console.log(wrong === 0 ? 'every answer is the expected one' : `${wrong} wrong answers`);
process.exitCode = wrong === 0 ? 0 : 1;
