const number = new Intl.NumberFormat('zh-CN');
const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 3, maximumFractionDigits: 3 });
const DAY = 86400000;

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}

function choice(label, value) {
  const option = node('option', label);
  option.value = value;
  return option;
}

function renderCalendar(data, metric, summary, calendar, details, selectDay) {
  const rows = new Map(data.trend.map(row => [row.date, row]));
  const nonzero = data.trend.map(row => row[metric]).filter(v => v > 0).sort((a, b) => a - b);
  const thresholds = [0.25, 0.5, 0.75].map(q => nonzero[Math.floor(q * (nonzero.length - 1))]);
  const tokens = data.trend.reduce((sum, row) => sum + row.total_tokens, 0);
  const cost = data.trend.reduce((sum, row) => sum + row.cost, 0);
  const lead = new Date(data.start_date).getUTCDay();
  const start = Date.parse(data.start_date);
  const months = node('div', undefined, 's2-months');
  const grid = node('div', undefined, 's2-grid');
  const days = [];
  let focused;
  function inspect(button) {
    if (focused) focused.tabIndex = -1;
    focused = button;
    button.tabIndex = 0;
    const date = button.dataset.date;
    const row = rows.get(date);
    details.textContent = [date, number.format(row?.total_tokens ?? 0) + ' Token', money.format(row?.cost ?? 0),
      '请求 ' + number.format(row?.requests ?? 0), '输入 ' + number.format(row?.input_tokens ?? 0),
      '输出 ' + number.format(row?.output_tokens ?? 0),
      '缓存 ' + number.format((row?.cache_read_tokens ?? 0) + (row?.cache_creation_tokens ?? 0))].join(' · ');
  }
  for (let day = 0; day < 365; day++) {
    const date = new Date(start + day * DAY).toISOString().slice(0, 10);
    const row = rows.get(date);
    const slot = lead + day;
    // Label the week containing the first of each month.
    if (date.endsWith('-01') || (day === 0 && Number(date.slice(8)) <= 24)) {
      const month = node('span', Number(date.slice(5, 7)) + '月');
      month.style.gridColumn = String(Math.floor(slot / 7) + 1);
      months.append(month);
    }
    const value = row?.[metric] ?? 0;
    const button = node('button');
    button.type = 'button';
    button.className = 's2-day';
    button.dataset.level = String(value ? 1 + thresholds.filter(t => value > t).length : 0);
    button.dataset.date = date;
    button.title = date + ' · ' + number.format(row?.total_tokens ?? 0) + ' Token · ' + money.format(row?.cost ?? 0);
    button.setAttribute('aria-label', button.title);
    button.tabIndex = -1;
    if (day === 0) button.style.gridRowStart = String(lead + 1);
    days.push(button);
    grid.append(button);
  }
  grid.onfocusin = event => {
    if (event.target.matches('.s2-day')) inspect(event.target);
  };
  grid.onclick = event => {
    if (!event.target.matches('.s2-day')) return;
    inspect(event.target);
    selectDay(event.target.dataset.date);
  };
  grid.onkeydown = event => {
    const delta = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    days[Math.max(0, Math.min(364, days.indexOf(event.target) + delta))].focus();
  };
  summary.textContent = '近 365 天 · Token ' + compact(tokens) + ' · ' + money.format(cost) + ' · 活跃 ' + nonzero.length + ' 天';
  calendar.title = data.start_date + ' 至 ' + data.end_date + ' · ' + data.timezone;
  calendar.replaceChildren(grid, months);
  days.at(-1).tabIndex = 0;
  focused = days.at(-1);
  details.textContent = '';
  calendar.scrollLeft = calendar.scrollWidth;
}

function segment(labels, onPick) {
  const group = node('div', undefined, 's2-segment');
  const buttons = labels.map(([value, label]) => {
    const button = node('button', label);
    button.type = 'button';
    button.onclick = () => onPick(value);
    group.append(button);
    return { value, button };
  });
  return { group, select(value) {
    for (const option of buttons) option.button.setAttribute('aria-pressed', String(option.value === value));
  } };
}

const compact = v => v >= 999995 ? number2.format(v / 1e6) + ' M'
  : v >= 1000 ? number2.format(v / 1000) + ' K' : number.format(v);
const number2 = new Intl.NumberFormat('en-US', {maximumFractionDigits: 2});

function mountRanking(ctx, container) {
  const filters = node('form', undefined, 's2-filters');
  const first = node('input'), last = node('input');
  first.type = last.type = 'date';
  first.required = last.required = true;
  const submit = node('button', '查询');
  submit.type = 'submit';
  const dates = node('div', undefined, 's2-tools');
  for (const [title, input] of [['开始', first], ['结束', last]]) {
    const label = node('label', title);
    label.append(input);
    dates.append(label);
    input.oninput = () => { presets.select(null); last.min = first.value; };
  }
  dates.append(submit);
  const presets = segment([[1,'1 天'],[3,'3 天'],[7,'7 天']], setRange);
  filters.append(presets.group, dates);
  const scroller = node('div', undefined, 's2-table-scroll');
  const table = node('table');
  table.setAttribute('aria-label', '用户 Token 用量排行');
  const head = table.createTHead().insertRow();
  for (const label of ['用户','请求数','输入 Token','输出 Token','缓存 Token','缓存命中率','总 Token ↓','费用（$）']) {
    const th = node('th', label);
    th.scope = 'col';
    if (label.startsWith('总 Token')) th.setAttribute('aria-sort', 'descending');
    head.append(th);
  }
  const body = table.createTBody();
  scroller.append(table);
  const status = node('p', undefined, 's2-range');
  status.setAttribute('role', 'status');
  const pager = node('div', undefined, 's2-pager');
  const size = node('select');
  size.setAttribute('aria-label', '每页条数');
  for (const n of [20,50,100]) size.append(choice(n + ' 条', String(n)));
  const prev = node('button', '上一页'), next = node('button', '下一页'), position = node('span');
  pager.append(node('span','每页'), size, prev, position, next);
  container.append(filters, scroller, status, pager);
  let sequence = 0, visible = false, startDate, endDate, page = 1;
  function setRange(days) {
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
    const start = new Date(Date.parse(today) - (days - 1) * DAY).toISOString().slice(0,10);
    presets.select(days);
    applyDates(start, today);
  }
  function applyDates(start, end) {
    first.value = startDate = start;
    last.value = endDate = end;
    last.min = start;
    return load(1);
  }
  async function load(targetPage) {
    if (!visible) return;
    const current = ++sequence;
    body.replaceChildren();
    prev.disabled = next.disabled = true;
    position.textContent = '第 ' + targetPage + ' 页';
    status.textContent = '正在加载用户排行…';
    try {
      const result = await ctx.backend.call('breakdown', { start_date:startDate, end_date:endDate, page:targetPage, page_size:Number(size.value) });
      if (current !== sequence) return;
      page = result.page;
      for (const user of result.users) {
        const row = body.insertRow();
        row.insertCell().textContent = user.email || (user.user_id === null ? '未知用户' : '用户 ' + user.user_id);
        const denom = user.input_tokens + user.cache_tokens;
        const hit = user.input_tokens !== null && user.cache_tokens !== null && denom > 0 ? 100 * user.cache_tokens / denom : null;
        for (const [value, format] of [[user.requests, number.format], [user.input_tokens,compact], [user.output_tokens,compact],
          [user.cache_tokens,compact], [hit, v => v.toFixed(1) + '%'], [user.total_tokens,compact], [user.cost,money.format]]) {
          const cell = row.insertCell();
          cell.textContent = value === null ? '—' : format(value);
          if (value !== null) cell.title = String(value);
        }
      }
      status.textContent = result.users.length ? '' : '暂无用量记录';
      prev.disabled = page <= 1;
      next.disabled = !result.has_more;
    } catch (error) {
      if (current === sequence) status.textContent = error.message || '排行加载失败，请重新查询。';
    }
  }
  filters.onsubmit = event => { event.preventDefault(); void applyDates(first.value, last.value); };
  size.onchange = () => load(1);
  prev.onclick = () => load(page - 1);
  next.onclick = () => load(page + 1);
  return {
    selectDay(date) { presets.select(null); return applyDates(date, date); },
    show(show) {
      if (visible === show) return;
      visible = show;
      sequence++;
      if (show && !endDate) setRange(1);
      else if (show) void load(page);
    }
  };
}

export function activate(ctx) {
  return {
    mount(container, context) {
      const root = node('section', undefined, 's2-activity');
      const ranking = node('section', undefined, 's2-rank-section');
      const rankingView = mountRanking(ctx, ranking);
      const heatmap = node('section', undefined, 's2-heatmap');
      const toolbar = node('div', undefined, 's2-tools');
      const users = node('select');
      users.setAttribute('aria-label', '选择用户');
      users.append(choice('全部用户', ''));
      let metric = 'total_tokens';
      const metrics = segment([['total_tokens','Tokens'],['cost','Cost']], value => {
        metric = value; metrics.select(value); draw();
      });
      metrics.select(metric);
      const refresh = node('button', '刷新');
      refresh.type = 'button';
      toolbar.append(node('h3', 'Token Activity'), users, metrics.group);
      const summary = node('p', undefined, 's2-summary');
      summary.setAttribute('role', 'status');
      const calendar = node('div', undefined, 's2-calendar');
      const details = node('p', undefined, 's2-details');
      const foot = node('div', undefined, 's2-foot');
      const legend = node('span', '少', 's2-legend');
      for (let level = 0; level <= 4; level++) {
        const mark = node('i');
        mark.dataset.level = String(level);
        legend.append(mark);
      }
      legend.append('多');
      foot.append(legend, summary);
      heatmap.append(toolbar, calendar, foot, details, refresh);
      root.append(node('h2', '用户 Token 用量排行'), heatmap, ranking);
      container.append(root);
      let data, panel, generation = 0, visible = false;
      function draw() {
        if (data) renderCalendar(data, metric, summary, calendar, details, rankingView.selectDay);
      }
      async function load() {
        if (!visible) return;
        const request = ++generation;
        const user = users.value;
        data = null;
        calendar.replaceChildren();
        details.textContent = '';
        summary.textContent = '正在加载近 365 天的用量…';
        refresh.disabled = true;
        try {
          const result = await ctx.backend.call('activity', { user, panel });
          if (request !== generation) return;
          data = result;
          panel = result.panel;
          users.replaceChildren(choice('全部用户', ''), ...data.users.map(({ username, email }) =>
            choice(username ? username + ' · ' + email : email, email)));
          users.value = user;
          refresh.hidden = true;
          draw();
        } catch (error) {
          if (request === generation) {
            summary.textContent = error.message || '查询失败，请重试。';
            refresh.hidden = false;
          }
        } finally {
          if (request === generation) refresh.disabled = false;
        }
      }
      users.onchange = refresh.onclick = load;
      refresh.hidden = true;
      function update(next) {
        if (visible === (next.visible !== false)) return;
        visible = next.visible !== false;
        rankingView.show(visible);
        if (visible) void load();
        else generation++;
      }
      update(context);
      return { update, dispose() { visible = false; generation++; rankingView.show(false); root.remove(); } };
    }
  };
}
