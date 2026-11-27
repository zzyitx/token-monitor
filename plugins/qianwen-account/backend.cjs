'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { balanceReading, planReading } = require('./readings.cjs');

const exec = promisify(execFile);
const operations = {
  balance: { args: ['billing', 'balance', 'summary'], read: balanceReading },
  plan: { args: ['subscription', 'tokenplan', 'status'], read: planReading }
};

function cliCommand() {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(dir => path.isAbsolute(dir));
  if (process.platform !== 'win32') {
    const bin = [...dirs, '/opt/homebrew/bin', '/usr/local/bin'].map(dir => path.join(dir, 'qianwen')).find(file => fs.existsSync(file));
    return bin && { bin, prefix: [] };
  }
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'npm'));
  if (process.env.LOCALAPPDATA) dirs.push(path.join(process.env.LOCALAPPDATA, 'nodejs', 'current'));
  // Run the known npm package entry directly so spaces in paths need no shell or cmd shim.
  const entry = dirs.map(dir => path.join(dir, 'node_modules', '@qianwenai', 'qianwen-cli', 'dist', 'bin', 'qianwen.js')).find(file => fs.existsSync(file));
  const node = dirs.map(dir => path.join(dir, 'node.exe')).find(file => fs.existsSync(file));
  return entry && node && { bin: node, prefix: [entry] };
}

function errorStatus(error) {
  if (error.code === 'ENOENT') return 'notConfigured';
  let code;
  try { code = JSON.parse(error.stderr).error?.code; } catch { return 'unavailable'; }
  if (code === 'AUTH_REQUIRED') return 'notConfigured';
  if (code === 'TOKEN_EXPIRED') return 'unauthorized';
  return 'unavailable';
}

exports.activate = () => ({ async call(method, { moduleId }) {
  if (method !== 'limits.collect' || !Object.hasOwn(operations, moduleId)) throw Error('Unknown quota operation');
  const command = cliCommand();
  if (!command) return { status: 'notConfigured', windows: [] };
  const operation = operations[moduleId];
  try {
    const child = exec(command.bin, [...command.prefix, ...operation.args, '--format', 'json'], {
      cwd: os.tmpdir(), windowsHide: true, timeout: 15000, killSignal: 'SIGKILL', maxBuffer: 512 * 1024, encoding: 'utf8'
    });
    child.child.stdin?.end();
    const { stdout } = await child;
    return operation.read(JSON.parse(stdout));
  } catch (error) { return { status: errorStatus(error), windows: [] }; }
} });
