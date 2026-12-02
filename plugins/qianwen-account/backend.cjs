'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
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

function parseCliJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (_) {}
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(raw.slice(first, last + 1)); } catch (_) {}
  }
  return null;
}

function errorStatus(error) {
  if (error?.code === 'ENOENT') return 'notConfigured';
  const payload = parseCliJson(error?.stderr) || parseCliJson(error?.stdout);
  const code = payload?.error?.code;
  const message = String(payload?.error?.message || '');
  if (code === 'TOKEN_EXPIRED' || code === 'CS_DATA_AUTH_REQUIRED') return 'unauthorized';
  if (code === 'RATE_LIMITED') return 'rateLimited';
  if (code === 'AUTH_REQUIRED') {
    // `subscription tokenplan status` converts server-side TOKEN_EXPIRED / CS_DATA_AUTH_REQUIRED
    // into AUTH_REQUIRED with an "authentication failed" message.
    if (/authentication failed|expired|invalid|not\s*logined/i.test(message)) return 'unauthorized';
    return 'notConfigured';
  }
  return 'unavailable';
}

function idleLoginState() {
  return { state: 'idle', verificationUrl: '', expiresAt: null, user: null, error: '' };
}

function isSafeHttpsUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:';
  } catch (_) {
    return false;
  }
}

function createBackend({ publish = () => {} } = {}, deps = {}) {
  const resolveCli = deps.cliCommand || cliCommand;
  const runCli = deps.runCli || (async (args, options = {}) => {
    const command = resolveCli();
    if (!command) {
      const error = new Error('Qianwen CLI not found');
      error.code = 'ENOENT';
      throw error;
    }
    const child = exec(command.bin, [...command.prefix, ...args], {
      cwd: os.tmpdir(),
      windowsHide: true,
      timeout: options.timeout ?? 15000,
      killSignal: 'SIGKILL',
      maxBuffer: 512 * 1024,
      encoding: 'utf8'
    });
    child.child.stdin?.end();
    return child;
  });
  const spawnCli = deps.spawnCli || ((args) => {
    const command = resolveCli();
    if (!command) {
      const error = new Error('Qianwen CLI not found');
      error.code = 'ENOENT';
      throw error;
    }
    const child = spawn(command.bin, [...command.prefix, ...args], {
      cwd: os.tmpdir(),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    child.stdin?.end();
    return child;
  });

  // Serialize short CLI calls so balance and plan never race on ~/.qianwen/credentials.console
  // (Windows renameSync collision) and the second call reuses the cs-data token cache.
  let cliLane = Promise.resolve();
  function serialized(work) {
    const task = cliLane.then(work);
    cliLane = task.catch(() => {});
    return task;
  }

  let loginState = idleLoginState();
  let loginChild = null;
  let loginGeneration = 0;

  function emitLogin(next) {
    loginState = { ...idleLoginState(), ...next };
    try { publish({ authLogin: { ...loginState } }); } catch (_) {}
  }

  function stopLoginChild() {
    loginGeneration += 1;
    const active = loginChild;
    loginChild = null;
    if (active && !active.killed) {
      try { active.kill('SIGKILL'); } catch (_) {}
    }
  }

  async function authStatus() {
    if (!resolveCli()) {
      return {
        cliFound: false,
        authenticated: false,
        reason: 'cli_not_found',
        user: null,
        expiresAt: null,
        login: { ...loginState }
      };
    }
    try {
      const { stdout } = await serialized(() => runCli(['auth', 'status', '--format', 'json'], { timeout: 15000 }));
      const data = parseCliJson(stdout) || {};
      return {
        cliFound: true,
        authenticated: Boolean(data.authenticated),
        reason: String(data.reason || ''),
        user: data.user && typeof data.user === 'object' ? data.user : null,
        expiresAt: data.token?.expires_at || null,
        warning: String(data.warning || ''),
        login: { ...loginState }
      };
    } catch (error) {
      const payload = parseCliJson(error?.stderr) || parseCliJson(error?.stdout);
      return {
        cliFound: error?.code !== 'ENOENT',
        authenticated: false,
        reason: String(payload?.error?.code || 'unavailable').toLowerCase(),
        user: null,
        expiresAt: null,
        login: { ...loginState }
      };
    }
  }

  async function startLogin() {
    if (!resolveCli()) throw new Error('Qianwen CLI not found');
    stopLoginChild();
    const { stdout } = await serialized(() => runCli(['auth', 'login', '--init-only', '--format', 'json'], { timeout: 20000 }));
    const data = parseCliJson(stdout);
    const events = Array.isArray(data?.events) ? data.events : [];
    const already = events.find(item => item?.event === 'already_authenticated' && item?.authenticated);
    if (already) {
      const user = already.user && typeof already.user === 'object' ? already.user : null;
      emitLogin({ state: 'completed', user });
      return { alreadyAuthenticated: true, verificationUrl: '', expiresIn: 0, user };
    }
    const device = events.find(item => item?.event === 'device_code' && isSafeHttpsUrl(item?.verification_url));
    if (!device) {
      const failure = events.find(item => item?.event === 'error');
      throw new Error(failure?.message || 'Failed to start Qianwen CLI login');
    }
    const verificationUrl = String(device.verification_url);
    const expiresIn = Number(device.expires_in) > 0 ? Number(device.expires_in) : 300;
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
    const timeoutSec = Math.max(30, Math.min(Math.floor(expiresIn), 300));
    const generation = ++loginGeneration;

    const child = spawnCli(['auth', 'login', '--complete', '--format', 'json', '--timeout', String(timeoutSec)]);
    loginChild = child;
    let out = '';
    let err = '';
    child.stdout?.on('data', chunk => { if (out.length < 65536) out += String(chunk); });
    child.stderr?.on('data', chunk => { if (err.length < 65536) err += String(chunk); });
    child.on('error', (error) => {
      if (generation !== loginGeneration) return;
      loginChild = null;
      emitLogin({ state: 'error', error: String(error?.message || error) });
    });
    child.on('close', (code) => {
      if (generation !== loginGeneration) return;
      loginChild = null;
      const payload = parseCliJson(out) || parseCliJson(err);
      const resultEvents = Array.isArray(payload?.events) ? payload.events : [];
      const success = resultEvents.find(item => item?.event === 'success' || item?.authenticated === true);
      if (success || code === 0) {
        const user = success?.user && typeof success.user === 'object' ? success.user : null;
        emitLogin({ state: 'completed', user });
        return;
      }
      const expired = resultEvents.find(item => item?.event === 'expired');
      if (expired) {
        emitLogin({ state: 'expired', error: String(expired.message || 'Device code expired') });
        return;
      }
      const errorEvent = resultEvents.find(item => item?.event === 'error');
      emitLogin({ state: 'error', error: String(errorEvent?.message || payload?.error?.message || err.trim() || 'Authorization failed') });
    });

    emitLogin({ state: 'pending', verificationUrl, expiresAt });
    return { alreadyAuthenticated: false, verificationUrl, expiresIn, expiresAt };
  }

  return {
    async call(method, args = {}) {
      if (method === 'auth.status') return authStatus();
      if (method === 'auth.startLogin') return startLogin();
      if (method === 'auth.cancelLogin') {
        stopLoginChild();
        emitLogin(idleLoginState());
        return { ok: true };
      }
      if (method !== 'limits.collect' || !Object.hasOwn(operations, args?.moduleId)) {
        throw Error('Unknown quota operation');
      }
      if (!resolveCli()) return { status: 'notConfigured', windows: [] };
      const operation = operations[args.moduleId];
      try {
        const { stdout } = await serialized(() => runCli([...operation.args, '--format', 'json'], { timeout: 15000 }));
        const parsed = parseCliJson(stdout);
        return parsed ? operation.read(parsed) : { status: 'unavailable', windows: [] };
      } catch (error) {
        return { status: errorStatus(error), windows: [] };
      }
    },
    dispose() {
      stopLoginChild();
    }
  };
}

exports.cliCommand = cliCommand;
exports.parseCliJson = parseCliJson;
exports.errorStatus = errorStatus;
exports.createBackend = createBackend;
exports.activate = (context) => createBackend(context);
