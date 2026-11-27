'use strict';

const DAY = 86400000;
const fields = ['requests', 'total_tokens', 'cost', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_creation_tokens'];

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function readActivity(data, user) {
  if (!data || data.user !== (user || null)) throw new Error('接口返回的用户与选择不一致，请刷新。');
  const { start_date, end_date, timezone, users, trend } = data;
  if (!validDate(start_date) || !validDate(end_date) || Date.parse(end_date) - Date.parse(start_date) !== 364 * DAY
    || typeof timezone !== 'string' || !timezone || !Array.isArray(users) || users.length > 5000
    || users.some(u => !u || typeof u.email !== 'string' || !u.email || u.email.length > 254 || typeof u.username !== 'string')
    || (user && !users.some(entry => entry.email === user))
    || !Array.isArray(trend) || trend.length > 365
    || trend.some(row => !row || !validDate(row.date) || row.date < start_date || row.date > end_date
      || fields.some(key => !Number.isFinite(row[key]) || row[key] < 0))
    || new Set(trend.map(row => row.date)).size !== trend.length) {
    throw new Error('Sub2 热力图数据格式异常。');
  }
  return { start_date, end_date, timezone, users: users.map(({ email, username }) => ({ email, username })),
    trend: trend.map(row => Object.fromEntries(['date', ...fields].map(key => [key, row[key]]))) };
}

function readBreakdown(data, query) {
  if (!data || data.start_date !== query.start_date || data.end_date !== query.end_date
    || data.page !== query.page || data.page_size !== query.page_size || typeof data.has_more !== 'boolean'
    || typeof data.timezone !== 'string' || !Array.isArray(data.users) || data.users.length > query.page_size
    || data.users.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    throw new Error('用户排行数据与查询不一致，请刷新。');
  }
  const columns = ['user_id', 'total_tokens', 'input_tokens', 'output_tokens', 'cache_tokens', 'requests', 'cost'];
  return { ...query, timezone: data.timezone, has_more: data.has_more, users: data.users.map(row => ({
    email: typeof row.email === 'string' ? row.email : '',
    ...Object.fromEntries(columns.map(key => [key, Number.isFinite(row[key]) ? row[key] : null]))
  })) };
}

exports.activate = ({ host }) => ({
  async call(method, query) {
    if (!['activity', 'breakdown'].includes(method)) throw new Error('未知查询。');
    const settings = await host.call('settings.get');
    const url = URL.parse(settings.values.panelUrl);
    if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error('请在插件设置中填写额度面板根地址。');
    }
    url.pathname = url.pathname.replace(/\/?$/, method === 'activity' ? '/api/token-activity' : '/api/user-breakdown');
    const endpoint = url.href;
    if (method === 'breakdown') {
      if (!validDate(query.start_date) || !validDate(query.end_date) || query.start_date > query.end_date
        || !Number.isInteger(query.page) || query.page < 1 || query.page > 10000 || ![20, 50, 100].includes(query.page_size)) {
        throw new Error('用户排行查询范围无效。');
      }
      for (const key of ['start_date', 'end_date', 'page', 'page_size']) url.searchParams.set(key, query[key]);
    } else {
      const { user, panel } = query;
      if (typeof user !== 'string' || user.length > 254) throw new Error('用户选择无效。');
      if (user) {
        if (panel !== endpoint) throw new Error('面板地址已更改，请先选择全部用户刷新列表。');
        url.searchParams.set('user', user);
      }
    }
    let response;
    try {
      response = await fetch(url, { headers: { Accept: 'application/json' }, redirect: 'error',
        credentials: 'omit', signal: AbortSignal.timeout(20000) });
    } catch {
      throw new Error('无法连接 Sub2 额度面板，请检查插件设置中的地址和服务状态。');
    }
    if (!response.ok) throw new Error(`Sub2 查询失败（HTTP ${response.status}）。`);
    const data = await response.json();
    if (method === 'breakdown') return readBreakdown(data, query);
    return { ...readActivity(data, query.user), panel: endpoint };
  }
});
