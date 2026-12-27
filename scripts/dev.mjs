import { spawn } from 'node:child_process';
import process from 'node:process';

const npmCli = process.env.npm_execpath;
const children = [];
let stopping = false;

function start(label, args) {
  const child = npmCli
    ? spawn(process.execPath, [npmCli, ...args], { stdio: 'inherit' })
    : spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', args, {
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });

  children.push(child);
  child.on('error', (error) => {
    console.error(`[${label}] Could not start: ${error.message}`);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    if (code !== 0) {
      console.error(`[${label}] exited with ${signal ?? `code ${code}`}.`);
      stop(code ?? 1);
    }
  });
}

function stop(exitCode = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGINT');
  }
  setTimeout(() => process.exit(exitCode), 500).unref();
}

process.once('SIGINT', () => stop(130));
process.once('SIGTERM', () => stop(143));

start('multiplayer server', ['run', 'dev:server']);
start('game client', ['--workspace=client', 'run', 'dev']);
