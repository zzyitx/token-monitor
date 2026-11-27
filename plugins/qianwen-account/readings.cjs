'use strict';

function numeric(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value))) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function balanceReading(data) {
  const remaining = numeric(data?.availableAmount);
  const currency = data?.currency;
  if (remaining === null || typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return { status: 'unavailable', windows: [] };
  return { status: 'ok', windows: [{ kind: 'billing', label: '可用余额', metric: 'credits', remaining, currency, showMeter: false, creditsDisplay: 'balance' }] };
}

function planReading(data) {
  const windows = [];
  const cycles = { monthly: ['billing', '每月'], weekly: ['weekly', '每周'], '5h': ['session', '5 小时'] };
  if (data?.individual?.status === 'active' && Array.isArray(data.individual.tiers)) {
    for (const row of data.individual.tiers) {
      const cycle = cycles[row?.windowType];
      const usedPercent = numeric(row?.usedPct);
      if (!Array.isArray(cycle) || usedPercent === null || usedPercent < 0 || usedPercent > 100) continue;
      windows.push({ kind: cycle[0], label: [row.tier, cycle[1]].filter(Boolean).join(' · '), usedPercent, resetsAt: row.resetAt ?? null });
    }
  }
  if (data?.team?.status === 'active' && Array.isArray(data.team.seatSummaries)) {
    for (const seat of data.team.seatSummaries) {
      const remaining = numeric(seat?.remainingCredits);
      const limit = numeric(seat?.totalCredits);
      const percent = numeric(seat?.remainingPct);
      if (percent === null || percent < 0 || percent > 100) continue;
      windows.push({ kind: 'billing', label: ['团队', seat.seatType].filter(Boolean).join(' · '),
        usedPercent: 100 - percent, remaining, limit, resetsAt: seat.resetAt ?? null });
    }
  }
  const noSubscription = data?.individual?.status === 'not_subscribed' && data?.team?.status === 'not_subscribed';
  return { status: windows.length || noSubscription ? 'ok' : 'unavailable', windows };
}

module.exports = { balanceReading, planReading };
