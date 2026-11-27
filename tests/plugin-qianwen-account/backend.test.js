'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { balanceReading, planReading } = require('../../plugins/qianwen-account/readings.cjs');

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
  assert.equal(planReading({ individual: { status: 'active', tiers: [] }, team: {status:'not_subscribed'} }).status, 'unavailable');
  assert.equal(planReading({ individual: {status:'not_subscribed'}, team: {status:'not_subscribed'} }).status, 'ok');
  assert.equal(planReading({ individual: { status: 'active', tiers: [{ windowType:'weekly', usedPct:null }] } }).status, 'unavailable');
});
