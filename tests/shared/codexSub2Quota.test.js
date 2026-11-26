'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { fetchCodexLimits } = require('../../src/shared/limits/collector');

const config = `model_provider = "custom"
[model_providers."custom"]
base_url = 'https://gateway.zhengru.top/openai' # inference gateway
experimental_bearer_token = "private-test-value"
[model_providers.other]
base_url = "https://example.org/v1"`;
const resetsAt = '2026-12-04T00:00:00.000Z';
const weekly = { used_percent: 9, remaining_percent: 91, resets_at: resetsAt };
function fixture(data, configText = config) {
  const requests = [];
  const deps = {
    now: () => Date.parse('2026-11-26T12:00:00Z'),
    readFileSync(file) {
      if (file.endsWith('config.toml')) return configText;
      throw new Error('no auth.json');
    },
    readCodexRpc: async () => ({ rateLimits: {} }),
    fetch: async (url, init) => {
      requests.push({ url, init });
      return Response.json(data);
    }
  };
  return { requests, deps };
}

test('live Sub2 Codex uses the selected gateway without credentials and supports account refresh', async () => {
  const { requests, deps } = fixture({ five_hour: null, seven_day: weekly, credits: { balance: '12.5' },
    reset_credits: { available_count: 2, credits: [{ resets_left: 1, expires_at: resetsAt }] } });
  const row = await fetchCodexLimits({}, deps);
  assert.equal(row.source, 'api');
  assert.equal(row.accountName, 'Sub2API');
  assert.deepEqual(row.windows.map(w => w.kind), ['weekly', 'billing']);
  assert.equal(row.windows[0].remainingPercent, 91);
  assert.equal(row.windows[0].resetsAt, resetsAt);
  assert.equal(row.windows[1].remaining, 12.5);
  assert.equal(row.windows[1].currency, 'CREDITS');
  assert.equal(row.resetCredits.availableCount, 2);
  assert.equal(row.resetCredits.nextExpiresAt, resetsAt);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://gateway.zhengru.top/api/quota/api/usage');
  assert.deepEqual(Object.keys(requests[0].init.headers).map(s => s.toLowerCase()), ['accept']);
  assert.equal(requests[0].init.credentials, 'omit');
  assert.equal(requests[0].init.redirect, 'error');
  assert.ok(row.accountKey);
  const scoped = { limitRefreshScope: { provider: 'codex', accountKey: row.accountKey } };
  assert.equal((await fetchCodexLimits(scoped, deps)).source, 'api');
  assert.deepEqual(await fetchCodexLimits(scoped, fixture({}, config.replace('"custom"', '"other"')).deps), []);
});

test('Sub2 represents session, credits-only and unlimited responses without invented windows', async () => {
  const both = await fetchCodexLimits({}, fixture({ five_hour: weekly, seven_day: weekly }).deps);
  assert.deepEqual(both.windows.map(w => w.windowMinutes), [300, 10080]);
  for (const credits of [{ balance: 0 }, { unlimited: true }]) {
    const row = await fetchCodexLimits({}, fixture({ five_hour: null, seven_day: null, credits }).deps);
    assert.equal(row.windows.length, 1);
    assert.equal(row.windows[0].metric, 'credits');
    if (credits.unlimited) assert.equal(row.windows[0].detail, 'Unlimited');
    else assert.equal(row.windows[0].remaining, 0);
  }
});

test('a malformed Sub2 reading cannot become a successful or unrelated Codex reading', async () => {
  const row = await fetchCodexLimits({}, fixture({ seven_day: { ...weekly, used_percent: null } }).deps);
  assert.equal(row.status, 'unavailable');
  assert.equal(row.source, 'api');
  assert.deepEqual(row.windows, []);
});

test('inactive Sub2 configuration and lookalike hosts keep the standard Codex source', async () => {
  for (const conf of [config.replace('"custom"', '"other"'), config.replace('zhengru.top/', 'zhengru.top.example/')]) {
    const { deps, requests } = fixture({}, conf);
    assert.equal((await fetchCodexLimits({}, deps)).source, 'rpc');
    assert.equal(requests.length, 0);
  }
});
