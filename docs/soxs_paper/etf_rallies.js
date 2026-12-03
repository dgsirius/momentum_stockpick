const etfRallies = (() => {
  const byId = id => document.getElementById(id);
  const buttons = [...document.querySelectorAll('#etfRallies .rally-symbols button')];
  const windowSelect = byId('rallyWindow'), level = byId('rallyLevel');
  const root = byId('etf-dd'), status = byId('rallyStatus');
  const percent = n => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  const duration = n => n == null ? '未达' : n + ' 日';
  let snapshot, target, request = 0, detail, holding = 5;
  function selectSymbol(symbol) {
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.value === symbol));
    root.replaceChildren();
    root.dataset.symbol = symbol;
    detail = createUpsidePanel(root, windowSelect, {showRange:false, showRanks:true, levels:Array.from(level.options, o => Number(o.value))});
    const card = byId('rallyForwardTemplate').content.firstElementChild.cloneNode(true);
    root.querySelector('.rise-amplitude').after(card);
    const selector = card.querySelector('.forward-holding');
    selector.value = String(holding);
    selector.onchange = () => { holding = Number(selector.value); renderForward(snapshot?.symbols[symbol]); };
    draw();
  }
  function drawCloseRecord(record) {
    const note = root.querySelector('.rise-asof');
    const full = record?.amplitude?.[0];
    if (!full || !note) return;
    const spans = [full.history[0], full.current].filter(Boolean);
    const best = spans.sort((a,b) => b.path.at(-1) - a.path.at(-1))[0];
    if (!best) return;
    note.textContent += ' · 任意期限最高收盘涨幅 ' + percent(best.path.at(-1)) +
      '（' + best.start + ' 至 ' + best.end + '）';
    if (root.dataset.symbol === 'SOXS') {
      note.textContent += '。盘中对照：2025-01-22 最低 $16.35 → 04-07 最高 $53.43，按当日报价上涨 226.79%。';
    }
  }
  function marketContext(symbol) {
    const ctx = snapshot?.context?.[symbol];
    if (!ctx?.as_of) return '背景数据待更新';
    let caption;
    if (ctx.contracts) {
      const [[d1,p1],[d2,p2]] = ctx.contracts;
      const slope = p1 > p2 ? '近月升水' : p1 < p2 ? '近月贴水' : '两月持平';
      caption = 'VX ' + d1.slice(5) + ' / ' + d2.slice(5) + ' 结算 ' +
        p1.toFixed(2) + ' / ' + p2.toFixed(2) + ' · ' + slope;
    } else {
      caption = ctx.name + ' 距60日收盘高点 ' + percent(ctx.drawdown) + '（' + ctx.peak_date + '）';
    }
    return caption + (ctx.error || ctx.as_of !== target ? ' · 缓存 ' + ctx.as_of : '');
  }

  function renderMatrix() {
    const body = byId('rallySummary');
    body.replaceChildren();
    byId('rallySpeedHead').textContent = '+' + level.value + '% 用时';
    for (const option of buttons) {
      const symbol = option.value, record = snapshot?.symbols[symbol];
      const row = body.insertRow(), heading = document.createElement('th');
      heading.scope = 'row';
      heading.textContent = symbol;
      const context = document.createElement('small');
      context.textContent = marketContext(symbol);
      heading.append(context);
      if (record?.as_of && record.as_of !== target) heading.append('行情 ' + record.as_of);
      row.append(heading);
      for (const w of windowSelect.options) {
        const a = record?.amplitude[w.value], cell = row.insertCell();
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.symbol = symbol;
        button.dataset.window = w.value;
        button.setAttribute('aria-pressed', String(root.dataset.symbol===symbol && windowSelect.value===w.value));
        const gain = percent(a?.current?.path.at(-1)), rank = rallyRankLabels(a)[1];
        button.setAttribute('aria-label', symbol + ' ' + w.value + '日 ' + gain + ' ' + rank);
        button.textContent = gain;
        const sub = document.createElement('small');
        sub.textContent = rank;
        button.append(sub);
        cell.append(button);
      }
      const speed = record?.speed[level.value], speedCell = row.insertCell();
      speedCell.textContent = speed ? '当前 ' + duration(speed.current_days) : '—';
      const fastest = document.createElement('small');
      fastest.textContent = speed ? '历史最快 ' + duration(speed.best_days) : '';
      speedCell.append(fastest);
    }
  }

  function renderForward(record) {
    const card = root.querySelector('.forward-card');
    const data = record?.forward?.[windowSelect.value]?.[holding];
    const stats = card.querySelector('.forward-summary'), plot = card.querySelector('.forward-plot');
    const table = card.querySelector('.forward-cases'), body = table.querySelector('tbody');
    plot.replaceChildren();
    body.replaceChildren();
    table.hidden = !data?.cases.length;
    if (!data) { stats.textContent = '等待该窗口的历史日线'; return; }
    const cases = data.cases, worst = cases.reduce((a,b)=> !a || b.adverse>a.adverse ? b : a,null);
    const gain = record.amplitude[windowSelect.value].current.path.at(-1);
    const pending = data.pending.length ? ' · 另有 ' + data.pending.length + ' 轮观察未满（' + data.pending.join('、') + '）' : '';
    stats.textContent = windowSelect.value + ' 日门槛 ' + percent(gain) + ' · 已完成 ' + cases.length + ' 轮' +
      (worst ? ' · 最差盘中浮亏 ' + worst.adverse.toFixed(2) + '%' : '') + pending;
    if (!cases.length) { plot.textContent = '暂无走完整个观察期的历史轮次'; return; }
    const colors = ['#167367','#964f2b','#3868a6','#935e90','#778628','#365767'];
    const color = i => colors[i%colors.length];
    const X = d => 54 + 500*d/Number(holding);
    const values = cases.flatMap(c=>[...c.path,c.adverse]);
    const lo = Math.min(0,...values), hi = Math.max(1,...values);
    const Y = v => 175 - (v-lo)/(hi-lo)*146;
    let svg = '';
    for (const value of [...new Set([lo,0,hi])]) {
      svg += '<path d="M54 '+Y(value)+'H554" stroke="#d0ded9"/><text x="49" y="'+(Y(value)+4)+'" text-anchor="end">'+value.toFixed(1)+'%</text>';
    }
    for (const d of [0,Math.ceil(holding/2),Number(holding)]) {
      svg += '<text x="'+X(d)+'" y="197" text-anchor="middle">'+d+'</text>';
    }
    const selectCase = index => {
      const selected = plot.dataset.selected === String(index) ? '' : String(index);
      plot.dataset.selected = selected;
      plot.querySelectorAll('g[data-case]').forEach(g=>{
        g.style.opacity = selected && g.dataset.case!==selected ? '.12' : '1';
        if (g.dataset.case===selected) g.parentNode.append(g);
      });
      body.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.case===selected)));
    };
    delete plot.dataset.selected;
    cases.forEach((c,i)=>{
      const coords = c.path.map((v,j)=>X(j).toFixed(1)+','+Y(v).toFixed(1)).join(' ');
      svg += '<g data-case="'+i+'"><title>'+c.trigger+' · 最大浮亏 '+c.adverse+'%</title><polyline points="'+coords+'" fill="none" stroke="'+color(i)+'" stroke-width="2"/><circle cx="'+X(c.adverse_day)+'" cy="'+Y(c.adverse)+'" r="3.5" fill="'+color(i)+'"/></g>';
      const row = body.insertRow(), pick = document.createElement('button');
      pick.type='button'; pick.dataset.case=i; pick.setAttribute('aria-pressed','false');
      pick.style.borderLeftColor=color(i); pick.textContent=c.trigger+' · '+percent(c.gain);
      pick.onclick=()=>selectCase(i); row.insertCell().append(pick);
      for (const v of [c.entry+' → '+c.exit, c.adverse.toFixed(2)+'% · 第 '+c.adverse_day+' 日',
        c.recovery==null?'期内未收低':'第 '+c.recovery+' 日',percent(c.short_return)]) row.insertCell().textContent=v;
    });
    plot.innerHTML = '<svg viewBox="0 0 580 216" role="img" aria-label="入场后 ETF 收盘涨跌与盘中最高涨幅">'+svg+
      '</svg><small>横轴为入场后交易日，线为 ETF 相对入场价的收盘涨跌，圆点为盘中最大浮亏。点击触发日可突出该轮。</small>';
  }
  function draw() {
    renderMatrix();
    const record = snapshot?.symbols[root.dataset.symbol];
    detail(record, record?.as_of, Number(windowSelect.value));
    drawCloseRecord(record);
    renderForward(record);
  }
  async function load(cutoff) {
    target = cutoff;
    const id = ++request;
    try {
      const response = await fetch('./rallies.json', {cache:'no-store'});
      if (!response.ok) throw Error('HTTP ' + response.status);
      const fresh = await response.json();
      if (id !== request) return;
      snapshot = fresh;
      const issues = buttons.map(button => button.value).filter(
        s => fresh.errors[s] || fresh.symbols[s]?.as_of !== target);
      status.textContent = '子看板确认收盘 ' + (target || '—') + ' · 按复权收盘价计算' +
        (issues.length ? ' · 待同步：' + issues.join('、') + '，请核对各行日期' : '');
      draw();
    } catch (error) {
      if (id === request) status.textContent = '对照数据读取失败，请核对各行日期 · ' + error.message;
    }
  }
  byId('rallySummary').addEventListener('click', event => {
    const cell = event.target.closest('button[data-window]');
    if (!cell) return;
    windowSelect.value = cell.dataset.window;
    selectSymbol(cell.dataset.symbol);
    const active = byId('rallySummary').querySelector('button[aria-pressed="true"]');
    active?.focus({preventScroll:true});
  });
  for (const button of buttons) button.addEventListener('click', () => selectSymbol(button.value));
  windowSelect.addEventListener('change', draw);
  level.addEventListener('change', draw);
  selectSymbol(buttons[0].value);
  return {load};
})();
