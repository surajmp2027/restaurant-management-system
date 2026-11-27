import { spawn } from 'node:child_process';

const processes = [
  spawn(process.execPath, ['../node_modules/vite/bin/vite.js', '--host', '0.0.0.0'], { cwd: 'client', stdio: 'inherit' }),
  spawn(process.execPath, ['../node_modules/tsx/dist/cli.mjs', 'watch', 'src/index.ts'], { cwd: 'server', stdio: 'inherit' }),
];

let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  for (const child of processes) if (child.exitCode === null) child.kill();
  process.exitCode = code;
};

for (const child of processes) child.on('exit', (code) => stop(code || 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
