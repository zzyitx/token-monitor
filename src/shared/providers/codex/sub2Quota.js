// @ts-check
'use strict';

const { hashKey } = require('../../hashKey');
const { normalizeLimitProvider } = require('../../limits/core');
const { statusForHttp, providerStatusFromError, errorWithStatus } = require('../../limits/providerHelpers');
const { runWithProbeDeadline } = require('../../probeDeadline');

// This deployment of sub2api-quota-check reports one upstream account per endpoint.
const GATEWAY = 'https://gateway.zhengru.top';
const USAGE_URL = GATEWAY + '/api/quota/api/usage';
const SUB2_ACCOUNT_KEY = hashKey('codex', USAGE_URL);

/** Match the root model_provider and its own model_providers table in config.toml.
 * @param {string} contents */
function selectsSub2Gateway(contents) {
  let selected = '';
  /** @type {string | null} */
  let section = '';
  for (const raw of contents.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      section = /^\[\s*model_providers\s*\.\s*(?:"([\w-]+)"|'([\w-]+)'|([\w-]+))\s*\]\s*(?:#.*)?$/.exec(line)
        ?.slice(1).find(Boolean) || null;
      continue;
    }
    const setting = /^(model_provider|base_url)\s*=\s*(["'])([^"']+)\2\s*(?:#.*)?$/.exec(line);
    if (!setting) continue;
    if (section === '' && setting[1] === 'model_provider') selected = setting[3];
    if (selected && section === selected && setting[1] === 'base_url') {
      return URL.parse(setting[3])?.origin === GATEWAY;
    }
  }
  return false;
}

/** @param {any} payload */
function quotaWindows(payload) {
  const windows = [];
  for (const [field, kind, windowMinutes] of /** @type {const} */ ([
    ['five_hour', 'session', 300], ['seven_day', 'weekly', 10080]
  ])) {
    const window = payload?.[field];
    if (window == null) continue;
    if (!Number.isFinite(window.used_percent) || window.used_percent < 0
      || !Number.isFinite(window.remaining_percent) || window.remaining_percent < 0
      || typeof window.resets_at !== 'string' || !Number.isFinite(Date.parse(window.resets_at))) {
      throw errorWithStatus('unavailable', 'Invalid Sub2API quota window');
    }
    windows.push({ kind, limitId: 'codex', windowMinutes, usedPercent: window.used_percent, resetsAt: window.resets_at });
  }
  const credits = payload?.credits;
  const balance = credits?.balance;
  const amount = typeof balance === 'string' && balance.trim() ? Number(balance) : balance;
  const creditsOnly = payload?.five_hour === null && payload?.seven_day === null;
  if ((windows.length || creditsOnly) && (credits?.unlimited === true || Number.isFinite(amount))) {
    windows.push({
      kind: 'billing', metric: 'credits', label: 'Credits', currency: 'CREDITS', showMeter: false,
      ...(credits?.unlimited === true ? { detail: 'Unlimited' } : { remaining: amount })
    });
  }
  if (!windows.length) throw errorWithStatus('unavailable', 'Sub2API quota missing');
  return windows;
}

/** @param {any} deps @param {number} nowMs */
async function fetchSub2Quota(deps, nowMs) {
  const meta = { provider: 'codex', accountKey: SUB2_ACCOUNT_KEY, accountName: 'Sub2API', source: 'api',
    updatedAt: new Date(nowMs).toISOString() };
  try {
    const payload = await runWithProbeDeadline(async (/** @type {{ signal: AbortSignal }} */ { signal }) => {
      const response = await (deps.fetch || fetch)(USAGE_URL, {
        headers: { Accept: 'application/json' }, credentials: 'omit', redirect: 'error', signal
      });
      if (!response.ok) throw errorWithStatus(statusForHttp(response.status), 'Sub2API quota request failed');
      return response.json();
    }, { deadlineMs: 20_000, signal: deps.signal });
    const resets = payload?.reset_credits;
    const fetchedAt = payload?.cache?.fetched_at;
    return normalizeLimitProvider({
      ...meta, status: 'ok', windows: quotaWindows(payload),
      updatedAt: typeof fetchedAt === 'string' && Number.isFinite(Date.parse(fetchedAt)) ? fetchedAt : meta.updatedAt,
      resetCredits: !resets?.error && Number.isInteger(resets?.available_count) && resets.available_count >= 0
        && Array.isArray(resets.credits) ? { availableCount: resets.available_count, credits: resets.credits } : null
    });
  } catch (error) {
    if (deps.signal?.aborted) throw error;
    deps.noteLimitFailure?.(error, { source: 'api' });
    return normalizeLimitProvider({ ...meta, status: providerStatusFromError(error), windows: [] });
  }
}

module.exports = { selectsSub2Gateway, fetchSub2Quota, SUB2_ACCOUNT_KEY };
