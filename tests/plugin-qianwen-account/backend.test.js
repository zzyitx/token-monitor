'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { balanceReading, planReading } = require('../../plugins/qianwen-account/readings.cjs');
const backendModule = require('../../plugins/qianwen-account/backend.cjs');
const { packageDirectory } = require('../../src/electron/plugins/package');

test('platform balance preserves zero, debt and currency without treating missing data as zero', () => {
  for (const amount of ['0', '-2.15', '16.001']) {
    const reading = balanceReading({ availableAmount: amount, currency: 'CNY' });
    assert.equal(reading.windows[0].remaining, Number(amount));
    assert.equal(reading.windows[0].currency, 'CNY');
    assert.equal(reading.windows[0].showMeter, false);
  }
  for (const value of [null, undefined, '', 'unknown']) {
    assert.equal(balanceReading({ availableAmount: value, currency: 'CNY' }).status, 'unavailable');
  }
});

test('individual and team windows use reported credits, percent and quota reset dates', () => {
  const resetAt = '2026-12-01T00:00:00+08:00';
  const result = planReading({
    individual: { status: 'active', endAt: '2028-01-01', tiers: [{ tier: 'Pro', windowType: 'monthly', usedPct: 0, resetAt }] },
    team: { status: 'active', seatSummaries: [{ seatType: 'Standard', totalCredits: '100', remainingCredits: '0', remainingPct: 0, resetAt: null }] }
  });
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.windows.map(w => [w.kind, w.usedPercent, w.resetsAt]), [['billing', 0, resetAt], ['billing', 100, null]]);
  assert.equal(result.windows[1].remaining, 0);
  assert.equal(result.windows[1].limit, 100);
});

test('unconfirmed plan data stays unavailable, confirmed absence is healthy', () => {
  assert.equal(planReading({ individual: { status: 'active', tiers: [] }, team: { status: 'not_subscribed' } }).status, 'unavailable');
  assert.equal(planReading({ individual: { status: 'not_subscribed' }, team: { status: 'not_subscribed' } }).status, 'ok');
  assert.equal(planReading({ individual: { status: 'active', tiers: [{ windowType: 'weekly', usedPct: null }] } }).status, 'unavailable');
});

test('errorStatus distinguishes expired/rejected auth, missing login, and rate limits', () => {
  const { errorStatus } = backendModule;
  assert.equal(errorStatus({ code: 'ENOENT' }), 'notConfigured');
  assert.equal(errorStatus({ stderr: JSON.stringify({ error: { code: 'AUTH_REQUIRED', message: 'Not authenticated. Run: qianwen login' } }) }), 'notConfigured');
  assert.equal(errorStatus({ stderr: JSON.stringify({ error: { code: 'TOKEN_EXPIRED', message: 'Token expired. Run: qianwen login' } }) }), 'unauthorized');
  assert.equal(errorStatus({ stderr: JSON.stringify({ error: { code: 'CS_DATA_AUTH_REQUIRED', message: 'Session expired' } }) }), 'unauthorized');
  assert.equal(errorStatus({ stderr: JSON.stringify({ error: { code: 'AUTH_REQUIRED', message: 'Token Plan status authentication failed. Run: qianwen auth login' } }) }), 'unauthorized');
  assert.equal(errorStatus({ stdout: JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }) }), 'rateLimited');
  assert.equal(errorStatus({ stderr: JSON.stringify({ error: { code: 'CONFIG_ERROR', message: 'Unable to save cs-data token cache.' } }) }), 'unavailable');
});

test('limits.collect serializes concurrent CLI calls so balance and plan do not race on token cache', async () => {
  let active = 0;
  let maxActive = 0;
  const order = [];
  const backend = backendModule.createBackend({}, {
    cliCommand: () => ({ bin: 'node', prefix: ['qianwen.js'] }),
    runCli: async (args) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      order.push(`start:${args[0]}`);
      await new Promise(resolve => setTimeout(resolve, 25));
      order.push(`end:${args[0]}`);
      active -= 1;
      if (args[0] === 'billing') return { stdout: JSON.stringify({ availableAmount: '12.50', currency: 'CNY' }), stderr: '' };
      return { stdout: JSON.stringify({ individual: { status: 'not_subscribed' }, team: { status: 'not_subscribed' } }), stderr: '' };
    }
  });

  const [balance, plan] = await Promise.all([
    backend.call('limits.collect', { moduleId: 'balance' }),
    backend.call('limits.collect', { moduleId: 'plan' })
  ]);

  assert.equal(maxActive, 1);
  assert.deepEqual(order, ['start:billing', 'end:billing', 'start:subscription', 'end:subscription']);
  assert.equal(balance.status, 'ok');
  assert.equal(balance.windows[0].remaining, 12.5);
  assert.equal(plan.status, 'ok');
});

test('auth.status reports expired and signed-in CLI states', async () => {
  let statusPayload = { authenticated: false, server_verified: false, reason: 'token_expired' };
  const backend = backendModule.createBackend({}, {
    cliCommand: () => ({ bin: 'node', prefix: ['qianwen.js'] }),
    runCli: async () => ({ stdout: JSON.stringify(statusPayload), stderr: '' })
  });

  const expired = await backend.call('auth.status');
  assert.equal(expired.cliFound, true);
  assert.equal(expired.authenticated, false);
  assert.equal(expired.reason, 'token_expired');

  statusPayload = {
    authenticated: true,
    server_verified: true,
    user: { aliyunId: 'alice@example.com' },
    token: { expires_at: '2026-12-05T10:00:00Z' }
  };
  const signedIn = await backend.call('auth.status');
  assert.equal(signedIn.authenticated, true);
  assert.equal(signedIn.user.aliyunId, 'alice@example.com');
  assert.equal(signedIn.expiresAt, '2026-12-05T10:00:00Z');
});

test('auth.startLogin initiates device flow, publishes completion, and supports cancellation', async () => {
  const published = [];
  let spawned = null;
  const backend = backendModule.createBackend({ publish: (value) => published.push(value) }, {
    cliCommand: () => ({ bin: 'node', prefix: ['qianwen.js'] }),
    runCli: async (args) => {
      if (args.includes('--init-only')) {
        return {
          stdout: JSON.stringify({
            events: [{ event: 'device_code', verification_url: 'https://t.qianwenai.com/device?code=ABC', expires_in: 600 }]
          }),
          stderr: ''
        };
      }
      return { stdout: JSON.stringify({ authenticated: true, user: { aliyunId: 'u-1' }, token: { expires_at: '2026-12-05T00:00:00Z' } }), stderr: '' };
    },
    spawnCli: (args) => {
      const child = new EventEmitter();
      child.args = args;
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdin = { end() {} };
      child.killed = false;
      child.kill = () => { child.killed = true; child.emit('close', null, 'SIGKILL'); };
      spawned = child;
      return child;
    }
  });

  const started = await backend.call('auth.startLogin');
  assert.equal(started.verificationUrl, 'https://t.qianwenai.com/device?code=ABC');
  assert.equal(started.expiresIn, 600);
  assert.ok(spawned);
  assert.equal(published.at(-1).authLogin.state, 'pending');

  spawned.stdout.emit('data', Buffer.from(JSON.stringify({
    events: [{ event: 'success', authenticated: true, user: { aliyunId: 'u-1' } }]
  })));
  spawned.emit('close', 0, null);
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(published.at(-1).authLogin.state, 'completed');
  assert.equal(published.at(-1).authLogin.user.aliyunId, 'u-1');

  await backend.call('auth.startLogin');
  const activeChild = spawned;
  await backend.call('auth.cancelLogin');
  assert.equal(activeChild.killed, true);
  assert.equal(published.at(-1).authLogin.state, 'idle');
});

test('qianwen-account plugin package passes host manifest validation', () => {
  const pkg = packageDirectory(path.resolve(__dirname, '../../plugins/qianwen-account'));
  assert.equal(pkg.manifest.id, 'qianwen-account');
  assert.equal(pkg.manifest.ui, 'settings.mjs');
  assert.deepEqual(pkg.manifest.limits.map(item => item.settingsView), ['auth', 'auth']);
});
