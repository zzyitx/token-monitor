'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { activate } = require('../../plugins/sub2-activity/backend.cjs');

const user = 'alice+dev@example.test';
const selected = { user, panel: 'https://panel.example.test/quota/api/token-activity' };
const allUsers = { user: '' };
const row = { date: '2024-02-29', requests: 2, total_tokens: 40, cost: 0.02,
  input_tokens: 12, output_tokens: 8, cache_read_tokens: 20, cache_creation_tokens: 0 };
const payload = { start_date: '2024-01-02', end_date: '2024-12-31', timezone: 'Asia/Shanghai',
  user, users: [{ username: 'Alice', email: user, private: true }], trend: [row] };

function backend(t, response, status = 200) {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json(response, { status }));
  const host = { call: async () => ({ values: { panelUrl: 'https://panel.example.test/quota/' } }) };
  return { instance: activate({ host }), request };
}

test('queries the chosen user under the configured panel and returns display fields', async t => {
  const { instance, request } = backend(t, payload);
  const data = await instance.call('activity', selected);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(new URL(url).pathname, '/quota/api/token-activity');
  assert.equal(new URL(url).searchParams.get('user'), user);
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.deepEqual(data.users, [{ username: 'Alice', email: user }]);
  assert.deepEqual(data.trend, [row]);
});

test('rejects aggregate data returned for a specific user', async t => {
  const { instance } = backend(t, { ...payload, user: null });
  await assert.rejects(instance.call('activity', selected), /用户/);
});

test('opens a ranked page with usage for multiple users in one request', async t => {
  const query = { start_date: '2026-11-21', end_date: '2026-11-27', page: 2, page_size: 100 };
  const rows = [{ email: user, total_tokens: 75, cost: 1.2 }, { email: 'bob@example.test', total_tokens: 16 }];
  const { instance, request } = backend(t, { ...query, timezone: 'Asia/Shanghai', has_more: false, users: rows });
  const result = await instance.call('breakdown', query);
  const url = new URL(request.mock.calls[0].arguments[0]);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(url.pathname, '/quota/api/user-breakdown');
  assert.deepEqual(Object.fromEntries(url.searchParams), { start_date: query.start_date, end_date: query.end_date, page: '2', page_size: '100' });
  assert.deepEqual(result.users.map(u => [u.email, u.total_tokens, u.cost]), [[user, 75, 1.2], ['bob@example.test', 16, null]]);
  assert.equal(result.has_more, false);
  await assert.rejects(instance.call('breakdown', { ...query, page: 1 }), /数据/);
});

test('keeps a valid empty year distinct from a denied or malformed response', async t => {
  const { instance, request } = backend(t, { ...payload, user: null, trend: [] });
  assert.deepEqual((await instance.call('activity', allUsers)).trend, []);
  assert.equal(new URL(request.mock.calls[0].arguments[0]).search, '');
  request.mock.mockImplementation(async () => Response.json({}, { status: 403 }));
  await assert.rejects(instance.call('activity', allUsers), /403/);
  request.mock.mockImplementation(async () => Response.json({ ...payload, trend: [{ ...row, cost: null }] }));
  await assert.rejects(instance.call('activity', selected), /数据/);
});
