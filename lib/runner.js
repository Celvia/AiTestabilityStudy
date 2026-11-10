'use strict';
// Runs one shell command with a hard timeout and kills the WHOLE process tree on timeout
// (spawnSync alone would leave grandchildren such as a hung mocha/jest process running).
// usage: node runner.js <timeoutMs> <cwd> <command>   -> prints one JSON line {code,timedOut,out}
const { spawn, spawnSync } = require('child_process');
const [, , ms, cwd, cmd] = process.argv;
const win = process.platform === 'win32';
const child = spawn(cmd, { shell: true, cwd, detached: !win, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, CI: '1', FORCE_COLOR: '0' } });
let out = '';
const add = (d) => { out += d; if (out.length > 200000) out = out.slice(-100000); };
child.stdout.on('data', add);
child.stderr.on('data', add);
let timedOut = false;
const kill = () => {
  try {
    if (win) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else process.kill(-child.pid, 'SIGKILL');
  } catch (e) { /* already gone */ }
};
const timer = setTimeout(() => { timedOut = true; kill(); }, Number(ms));
child.on('close', (code) => {
  clearTimeout(timer);
  process.stdout.write(JSON.stringify({ code: timedOut ? -1 : code === null ? -1 : code, timedOut, out: out.slice(-20000) }));
});
