// A service that dies on demand, and the trial of `node2blood keep` with it.
//   node demo/dying.mjs NAME [--die-after MS] [--only-copy N] [--sick-while FILE] [--no-health] [--slow-health MS] [--robbed FILE]   one copy, on $PORT
//   node demo/dying.mjs drive PATH-TO-NODE2BLOOD [TEXT]     every case, or those whose title has TEXT; exit 0 when all hold
import http from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const [mode, ...rest] = process.argv.slice(2);
if (mode === 'drive') await drive(rest[0], rest[1] ?? '');
else serve(mode, rest);

function serve(name, flags) {
  const flag = (key) => (flags.includes(key) ? flags[flags.indexOf(key) + 1] : undefined);
  const copy = Number(process.env.NODE2BLOOD_COPY);
  if (flag('--robbed') && copy === 1) {
    // Started while the port was free; somebody else takes it before this copy listens, and it ends for want of it.
    writeFileSync(flag('--robbed'), '');
    setInterval(() => http.get({ host: '127.0.0.1', port: process.env.PORT }, () => process.exit(1)).on('error', () => {}), 50);
    return;
  }
  let hung = false;
  http.createServer((q, s) => {
    if (q.url === '/die') process.exit(1);
    if (q.url === '/hang') hung = true;
    if (hung) return;
    if (q.url === '/health' && flags.includes('--no-health')) s.statusCode = 404;
    if (q.url === '/health' && flag('--sick-while') && existsSync(flag('--sick-while'))) s.statusCode = 503;
    setTimeout(() => s.end(JSON.stringify({ name, copy, pid: process.pid, parent: process.ppid })), q.url === '/health' ? Number(flag('--slow-health') ?? 0) : 0);
  }).listen(Number(process.env.PORT), '127.0.0.1');
  const doomed = flag('--only-copy') === undefined || Number(flag('--only-copy')) === copy;
  if (flag('--die-after') !== undefined && doomed) setTimeout(() => process.exit(1), Number(flag('--die-after')));
}

async function drive(node2blood, text) {
  const windows = process.platform === 'win32';
  const dir = mkdtempSync(join(tmpdir(), 'node2blood-keep-'));
  const keepers = [];
  const ports = new Set();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const ask = (port, path = '/who') => new Promise((resolve) => {
    ports.add(port);
    const q = http.get({ host: '127.0.0.1', port, path, agent: false, timeout: 500 }, (s) => {
      let body = '';
      s.on('data', (d) => (body += d));
      s.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve(null); } });
    });
    q.on('timeout', () => q.destroy());
    q.on('error', () => resolve(null));
  });
  const until = async (what, check, ms = 45000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const got = await check();
      if (got) return got;
      await sleep(50);
    }
    throw new Error(`not seen within ${ms} ms: ${what}`);
  };
  const must = (holds, what) => { if (!holds) throw new Error(what); };
  const named = (port, name) => until(`${name} on ${port}`, async () => { const a = await ask(port); return a?.name === name && a; });
  const word = `"${process.execPath}" "${self}"`;
  const quick = ['--health-every', '300', '--health-timeout', '400', '--start-grace', '1500', '--grace', '1000',
    '--rest-min', '100', '--rest-max', '500', '--falls', '3', '--window', '5000'];
  const keep = (port, extra, command) => {
    const options = quick.filter((_, i) => !extra.includes(quick[i - (i % 2)]));
    const p = spawn(node2blood, ['keep', '--port', String(port), ...options, ...extra, '--', process.execPath, self, ...command],
      { stdio: ['ignore', 'ignore', 'pipe'] });
    p.log = '';
    p.ports = [port, port + 1, port + 2];
    p.stderr.on('data', (d) => (p.log += d));
    p.count = (text) => p.log.split(text).length - 1;
    p.wentBack = () => p.count('going back to it') + p.count('going back to the previous one');
    p.tried = () => p.count('trying the previous one');
    keepers.push(p);
    return p;
  };
  const ended = (p) => p.exitCode !== null || p.signalCode !== null;
  const silent = (port) => until(`port ${port} is free`, async () => (await ask(port)) === null);
  const stop = async (p, signal = 'SIGTERM') => {
    p.kill(signal);
    await until('the keeper is gone', () => ended(p));
    if (!windows) must(p.exitCode === 0, `the keeper ended with ${p.exitCode ?? p.signalCode}`);
    for (const port of p.ports) await silent(port);
  };

  const cases = {
    'a copy that dies or stops answering is started again while the other answers': async (at) => {
      const p = keep(at, [], ['new']);
      const [first, second] = [await named(at, 'new'), await named(at + 1, 'new')];
      await ask(at, '/die');
      must((await ask(at + 1))?.pid === second.pid, 'copy 2 did not answer while copy 1 was down');
      await until('copy 1 again', async () => { const a = await ask(at); return a && a.pid !== first.pid; });
      await until('copy 2 reported up', () => p.log.includes(`copy 2 (port ${at + 1}, new) is up`));
      await ask(at + 1, '/hang');
      await until('copy 2 again', async () => { const a = await ask(at + 1); return a && a.pid !== second.pid; });
      must(p.log.includes('missed 3 health checks in a row'), 'the hung copy was not reported');
      await stop(p);
    },

    'the reader of its messages goes away: the keeper goes on': async (at) => {
      const p = keep(at, [], ['new']);
      const first = await named(at, 'new');
      p.stderr.destroy();
      await ask(at, '/die');
      await until('copy 1 again', async () => { const a = await ask(at); return a && a.pid !== first.pid; });
      await sleep(1000);
      must(!ended(p), 'the keeper ended with its reader');
      await stop(p);
    },

    'a new version that always dies brings the previous one back, and it stays': async (at) => {
      const p = keep(at, ['--previous', `${word} old`], ['new', '--die-after', '200']);
      const before = [await named(at, 'old'), await named(at + 1, 'old')];
      await until('the trial copy is gone', () => p.log.includes('every copy runs the previous version'));
      await silent(at + 2);
      await sleep(6000);
      const after = [await ask(at), await ask(at + 1)];
      must(after.every((a, i) => a?.pid === before[i].pid), 'a previous copy was replaced after the way back');
      await stop(p);
    },

    'a previous version slow to answer its check comes back even when the new one falls faster than that': async (at) => {
      const p = keep(at, ['--rest-min', '50', '--rest-max', '50', '--health-timeout', '1500', '--window', '12000', '--previous', `${word} old --slow-health 1200`], ['new', '--die-after', '0']);
      await until('both old', async () => (await Promise.all([ask(at), ask(at + 1)])).every((a) => a?.name === 'old'), 25000);
      await stop(p);
    },

    'G1 a port taken while the copy starts is no fall either': async (at) => {
      const started = join(dir, 'robbed');
      const p = keep(at, ['--falls', '1', '--previous', `${word} old`], ['new', '--robbed', started]);
      await until('copy 1 started', () => existsSync(started));
      const stranger = http.createServer((q, s) => s.end('{"name":"stranger"}'));
      await new Promise((r) => (windows ? stranger.listen(at, '127.0.0.1', r) : stranger.listen(at, r)));
      await until('the taken port is told', () => p.log.includes(`port ${at} is taken by another process`));
      await named(at + 1, 'new');
      await sleep(2000);
      must(p.tried() === 0 && p.wentBack() === 0, 'a port taken between the check and the start was counted as a fall');
      stranger.closeAllConnections();
      await new Promise((r) => stranger.close(r));
      await stop(p);
    },

    'on the way back the working copy moves last: never nobody answering': async (at) => {
      const p = keep(at, ['--previous', `${word} old`], ['new', '--die-after', '600', '--only-copy', '1']);
      await named(at + 1, 'new');
      await until('both old', async () => {
        const both = await Promise.all([ask(at), ask(at + 1)]);
        must(both[0] || both[1], 'nobody answered during the way back');
        return both.every((a) => a?.name === 'old');
      });
      await stop(p);
    },

    'a new version that dies every so often goes back too': async (at) => {
      const p = keep(at, ['--copies', '1', '--previous', `${word} old`], ['new', '--die-after', '2000']);
      await named(at, 'old');
      must(p.tried() === 1, 'the previous version was tried more than once');
      await stop(p);
    },

    'G1 somebody else on the port is no fall and no copy: the new version stays': async (at) => {
      const stranger = http.createServer((q, s) => s.end('{"name":"stranger"}'));
      await new Promise((r) => (windows ? stranger.listen(at, '127.0.0.1', r) : stranger.listen(at, r)));
      const p = keep(at, ['--previous', `${word} old`], ['new']);
      const second = await named(at + 1, 'new');
      await sleep(4000);
      must(p.log.includes(`port ${at} is taken by another process`), 'the taken port was not reported');
      must(!p.log.includes(`copy 1 (port ${at}`), 'copy 1 was started, or taken for healthy');
      must(p.tried() === 0 && p.wentBack() === 0, 'a taken port was counted as a fall');
      stranger.closeAllConnections();
      await new Promise((r) => stranger.close(r));
      await named(at, 'new');
      must((await ask(at + 1))?.pid === second.pid, 'copy 2 was touched');
      await stop(p);
    },

    'G1 copies left behind by a killed keeper are not falls: the new version stays': async (at) => {
      const killed = keep(at, [], ['left']);
      const left = [await named(at, 'left'), await named(at + 1, 'left')];
      killed.kill('SIGKILL');
      await until('the keeper is gone', () => ended(killed));
      const p = keep(at, ['--previous', `${word} old`], ['new']);
      await sleep(4000);
      must(p.wentBack() === 0 && p.tried() === 0, 'the copies left behind were counted as falls');
      // Windows ends them together with their keeper; elsewhere it is for a person to do.
      for (const a of left) { try { process.kill(a.pid, 'SIGKILL'); } catch { /* already gone */ } }
      for (const port of [at, at + 1]) must((await named(port, 'new')).parent === p.pid, 'not a copy of the new keeper');
      await stop(p);
    },

    'G2 a broken previous version never takes over: the working copy of the new one stays': async (at) => {
      const p = keep(at, ['--previous', `${word} old --die-after 0`], ['new', '--die-after', '300', '--only-copy', '1']);
      const second = await named(at + 1, 'new');
      await until('three trials', () => p.count('the previous version is not well either') >= 3);
      must(p.wentBack() === 0, 'it went back to a version that does not work');
      must((await ask(at + 1))?.pid === second.pid, 'the working copy was stopped');
      const waits = [...p.log.matchAll(/next try in (\d+) ms/g)].map((m) => Number(m[1]));
      must(waits[0] < waits[1] && waits[1] < waits[2], `the waits do not grow: ${waits}`);
      await named(at, 'new');
      await stop(p);
    },

    'G2 a previous version that cannot hold its place gives it back to the new one': async (at) => {
      const p = keep(at, ['--previous', `${word} old --die-after 100 --only-copy 1`], ['new', '--die-after', '300', '--only-copy', '1']);
      const second = await named(at + 1, 'new');
      await until('the move called off', () => p.log.includes('fell during the move'));
      await until('copy 1 on the new version', async () => (await ask(at))?.name === 'new');
      must((await ask(at + 1))?.pid === second.pid, 'the working copy was stopped');
      await stop(p);
    },

    'G3 a shared dependency down for both, then back: the new version stays': async (at) => {
      const down = join(dir, 'down');
      writeFileSync(down, '');
      const p = keep(at, ['--previous', `${word} old --sick-while "${down}"`], ['new', '--sick-while', down]);
      await until('one trial refused, another running', () => p.count('the previous version is not well either') === 1
        && p.count(`trial copy (port ${at + 2}, previous) started`) === 2);
      rmSync(down);
      await until('the new version is well again', () => p.log.includes('staying on the new version'));
      await silent(at + 2);
      must(p.wentBack() === 0, 'it went back for a fault of the world');
      for (const port of [at, at + 1]) await named(port, 'new');
      await stop(p);
    },

    'G4 a previous version without /health comes back with a check of its own, and stays': async (at) => {
      const p = keep(at, ['--previous', `${word} old --no-health`, '--previous-health', ''], ['new', '--die-after', '200']);
      const before = [await named(at, 'old'), await named(at + 1, 'old')];
      await sleep(4000);
      const after = [await ask(at), await ask(at + 1)];
      must(after.every((a, i) => a?.pid === before[i].pid), 'the previous version is stopped again and again');
      await stop(p);
    },
  };
  if (!windows) {
    for (const signal of ['SIGHUP', 'SIGQUIT', 'SIGINT']) {
      cases[`${signal} ends the keeper and its copies`] = async (at) => {
        const p = keep(at, [], ['new']);
        for (const port of [at, at + 1]) await named(port, 'new');
        await stop(p, signal);
      };
    }
  }

  const waiting = Object.entries(cases).map(([title, run], i) => ({ title, run, at: 18400 + i * 10 })).filter((c) => c.title.includes(text));
  if (waiting.length === 0) process.exitCode = 2;
  const worker = async () => {
    while (waiting.length > 0) {
      const { title, run, at } = waiting.shift();
      try {
        await run(at);
        console.log(`ok  ${title}`);
      } catch (error) {
        const logs = keepers.filter((p) => p.spawnargs.includes(String(at))).map((p) => p.log).join('');
        console.error(`FAILED  ${title}: ${error.message}\n${logs}`);
        process.exitCode = 1;
      }
    }
  };
  try {
    await Promise.all([worker(), worker(), worker(), worker()]);
  } finally {
    for (const p of keepers) if (!ended(p)) p.kill('SIGTERM');
    await sleep(windows ? 200 : 2500);
    for (const p of keepers) if (!ended(p)) p.kill('SIGKILL');
    for (const port of ports) {
      const left = await ask(port);
      if (left?.pid) { try { process.kill(left.pid, 'SIGKILL'); } catch { /* already gone */ } }
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
