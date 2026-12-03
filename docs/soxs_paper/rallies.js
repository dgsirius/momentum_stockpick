function rallyRankLabels(record) {
  if (record?.current_rank == null) return ['—', '—'];
  const count = n => n.toLocaleString('zh-CN');
  return [count(record.reached_count) + ' 次', '第 ' + count(record.current_rank) + ' 名'];
}

function createUpsidePanel(root, windowSelect, {showRange = true, showRanks = false, levels = [10, 20, 30, 40, 50]} = {}) {
  const host = document.createElement('section');
  host.className = 'rise-panel';
  host.id = root.id.replace('-dd', '-rise');
  root.append(host);
  const windows = Array.from(windowSelect.options, option=>Number(option.value));
  const windowLabel = n => n ? n + ' 日' : '完整走势';
  const pct = v => (v > 0 ? '+' : '') + v.toFixed(2) + '%';
  const duration = days => days == null ? '未达' : days + ' 日';
  host.innerHTML = `<header><h2></h2><span class="rise-asof dd-note"></span></header>
    <div class="dd-toolbar rise-toolbar"></div>
    <div class="dd-grid rise-grid">
      <article class="dd-card rise-amplitude"><h3>涨幅 · 历史与当前</h3>
        <table><thead><tr><th>窗口</th><th>当前涨幅</th>${showRanks ? '<th>历史次数</th><th>排名</th>' : '<th>历史百分位</th>'}<th>历史最高收盘涨幅</th></tr></thead><tbody></tbody></table>
        <div class="rise-plot"></div></article>
      <article class="dd-card rise-speed"><h3>涨速 · ${levels.map(n=>'+'+n+'%').join(' / ')}</h3>
        <table><caption class="dd-note" style="text-align:left">任意两个交易日收盘之间的达标用时</caption><thead><tr><th>涨幅</th><th>截至当日倒推最短</th><th>起始收盘日</th><th>收盘达标最快</th></tr></thead><tbody></tbody></table>
        <div class="rise-plot"></div></article>
    </div><p class="rise-foot"></p>`;
  const amp = host.querySelector('.rise-amplitude'), speed = host.querySelector('.rise-speed');
  const toolbar = host.querySelector('.rise-toolbar');
  let riseSelect;
  if (showRange) {
    const rangeLabel = windowSelect.closest('label').cloneNode(true);
    toolbar.append(rangeLabel);
    riseSelect = rangeLabel.querySelector('select');
    riseSelect.removeAttribute('id');
    riseSelect.onchange = () => {
      windowSelect.value = riseSelect.value;
      windowSelect.dispatchEvent(new Event('change'));
    };
  } else {
    toolbar.hidden = true;
  }
  const title = {IXIC:'纳斯达克综合指数','.SOX':'费城半导体指数',GLD:'黄金 ETF（GLD）'};
  host.querySelector('h2').textContent = (title[root.dataset.symbol] || root.dataset.symbol) + '上涨监控';
  let data, axisDays;
  function chart(card, series, limit, caption) {
    const plot = card.querySelector('.rise-plot');
    const previousOpen = plot.querySelector('details')?.open || false;
    const previousKey = plot.dataset.highlight;
    const width=640, height=248, left=54, right=618, top=14, bottom=205;
    const extent = limit || Math.max(1,...series.map(s=>s.days));
    const visible = series.map(s=>s.path.slice(0, extent+1));
    const min = Math.min(0,...visible.map(p=>Math.min(...p)));
    const max = Math.max(1,...visible.map(p=>Math.max(...p)));
    const step = 10 ** Math.floor(Math.log10((max-min)/4));
    const tick = [1,2,5,10].map(i=>i*step).find(i=>i>=(max-min)/5);
    const floor = Math.floor(min/tick)*tick, ceiling = Math.ceil(max/tick)*tick;
    const x = day => left+day/extent*(right-left);
    const y = value => bottom-(value-floor)/(ceiling-floor)*(bottom-top);
    let svg = '';
    for (let value=floor;value<=ceiling+tick/100;value+=tick) {
      svg += `<path d="M${left} ${y(value)}H${right}" stroke="${value===0?'#95aaa4':'#e2ebe7'}"/><text x="${left-6}" y="${y(value)+4}" text-anchor="end">${+value.toFixed(2)}%</text>`;
    }
    for (const day of new Set(Array.from({length:5},(_,i)=>Math.round(i*extent/4)))) {
      svg += `<text x="${x(day)}" y="${bottom+18}" text-anchor="middle">${day}</text>`;
    }
    const button = (s,i) => `<button type="button" class="dd-item" data-index="${i}" aria-pressed="false"><i class="dd-swatch" style="background:${s.color}"></i><b>${s.current?'当前 · ':''}${s.range}</b><small>${s.label}</small></button>`;
    const history=[], current=[];
    series.forEach((s,i)=>{
      s.color = s.current ? ['#ab341a','#a04c00','#c43e49','#753625','#9b3261'][current.length%5] : `hsl(${(165+i*137.508)%360} 42% 42%)`;
      const values=visible[i];
      s.range ??= s.start+' 至 '+s.end;
      const points=values.map((v,d)=>x(d).toFixed(2)+','+y(v).toFixed(2)).join(' ');
      svg+=`<g data-index="${i}"><title>${s.range} · ${s.label}</title><polyline fill="none" stroke="${s.color}" stroke-width="${s.current?2.7:1.5}" points="${points}"/>`;
      for (const tag of s.tags || []) {
        const hit=tag.first_days;
        if (hit!=null && hit<=extent) svg+=`<circle cx="${x(hit)}" cy="${y(values[hit])}" r="${s.current?3.7:2.7}" fill="${s.color}"><title>+${tag.level}% · 首次达标第 ${hit} 日 · ${tag.first_date}</title></circle>`;
      }
      svg+='</g>';
      (s.current?current:history).push(button(s,i));
    });
    plot.innerHTML=`<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${caption}" font-size="13" fill="#536b68">${svg}<text x="${(left+right)/2}" y="244" text-anchor="middle">距各自起点的交易日数</text></svg>
      <div class="dd-legend">${current.join('')}</div>
      <details ${previousOpen?'open':''}><summary>历史走势（${history.length} 条）</summary><div class="dd-legend">${history.join('')}</div></details>`;
    const groups = [...plot.querySelectorAll('g[data-index]')], buttons=[...plot.querySelectorAll('button')];
    function highlight(key) {
      plot.dataset.highlight=key;
      for (const g of groups) {
        const s=series[Number(g.dataset.index)];
        g.style.opacity=key && s.key!==key?'0.12':(!key && !s.current && history.length>10?'0.62':'1');
        if (s.key===key) g.parentNode.append(g);
      }
      for (const b of buttons) b.setAttribute('aria-pressed',String(series[Number(b.dataset.index)].key===key));
    }
    for (const b of buttons) b.onclick=()=>{
      const key=series[Number(b.dataset.index)].key;
      highlight(plot.dataset.highlight===key?'':key);
    };
    highlight(series.some(s=>s.key===previousKey)?previousKey:'');
  }
  function drawAmplitude() {
    const days=Number(windowSelect.value), record=data.amplitude[days];
    const history=record.history.map((s,i)=>({...s,label:`${showRanks ? '历史' : ''}第 ${s.rank ?? i+1} 名 · ${pct(s.path.at(-1))}`}));
    if (record.current) history.push({...record.current,current:true,label:`${windowLabel(days)}涨幅 ${pct(record.current.path.at(-1))}`});
    chart(amp,history.map(s=>({...s,key:s.start+'-'+days})),axisDays,windowLabel(days)+'涨幅对比');
  }
  function drawSpeed() {
    const series = [...data.lines].sort((a,b)=>Number(a.current)-Number(b.current) || a.start.localeCompare(b.start));
    const lines = series.map(s=>{
      const days = Math.min(s.days, axisDays);
      const end = days < s.days ? s.window_ends?.[days] : s.end;
      const range = end ? s.start+' 至 '+end : s.start+' 起前 '+days+' 个交易日';
      const tags = s.tags.map(t=>{
        const name = '+'+t.level+'% 档'+(t.rank?' 第 '+t.rank+' 名':'');
        const first=t.first_days==null?'首次用时待更新':'从起点首次达标：第 '+t.first_days+' 日'+(t.first_days>days?'（图外）':'');
        return name+' · '+first+(s.current?' · 截至最新收盘倒推：'+t.days+' 日':'');
      });
      const label = `图示 ${days} 个交易日 · 区间涨跌 ${pct(s.path[days])} ｜ ${tags.join(' ｜ ')}`;
      return {...s,key:s.start+'-'+s.current,range,label};
    });
    if (!lines.length) {
      speed.querySelector('.rise-plot').textContent = '样本内尚无达到上述目标的走势。';
      return;
    }
    chart(speed,lines,axisDays,'各档历史及当前上涨速度');
  }
  return function update(upside,asOf,extent) {
    if (riseSelect) riseSelect.value=windowSelect.value;
    axisDays=extent;
    if (!windows.every(days=>upside?.amplitude?.[days]) || !levels.every(n=>upside?.speed?.[n])) {
      host.querySelector('.rise-asof').textContent='等待历史收盘数据';
      host.querySelector('.rise-grid').hidden=true;
      return;
    }
    host.querySelector('.rise-grid').hidden=false;
    data=upside;
    host.querySelector('.rise-asof').textContent='收盘 '+asOf;
    amp.querySelector('tbody').innerHTML=windows.map(n=>{
      const r=data.amplitude[n], last=r.current?.path.at(-1);
      const comparison = showRanks ? rallyRankLabels(r) : [r.percentile==null?'—':r.percentile.toFixed(1)+'%'];
      return `<tr><th>${windowLabel(n)}</th><td>${last==null?'—':pct(last)}</td>${comparison.map(text=>'<td>'+text+'</td>').join('')}<td>${r.best_return!=null?pct(r.best_return):r.history.length?pct(r.history[0].path.at(-1)):'—'}</td></tr>`;
    }).join('');
    speed.querySelector('tbody').innerHTML=levels.map(n=>{
      const r=data.speed[n];
      return `<tr><th>+${n}%</th><td>${duration(r.current_days)}</td><td>${r.current_start || '—'}</td><td>${duration(r.best_days)}</td></tr>`;
    }).join('');
    host.querySelector('.rise-foot').textContent=`从 ${data.sample_start} 起按每日收盘计算。${showRanks?'历史窗口截至上一交易日，每个收盘日计一次，窗口可重叠。达到次数统计涨幅大于或等于当前的窗口。当前加入排名，涨幅相同并列。':'历史排名和百分位每日更新，样本截至上一个交易日。'}${showRanks?'涨幅图展示历史收益最高的 10 个窗口，日期可重叠，当前走势单独展示。':'固定窗口按同期收益排名，历史曲线展示正涨幅区间。'}${windows.includes(0)?'完整走势允许任意时长，当前涨幅从样本内此前最低收盘算起，历史依次选涨幅最大的互不重叠区间。':''}${showRanks?'':'各档最多显示 5 段。百分位表示历史同窗口收益低于或等于当前的比例。'}涨速各档独立取前 10 段，同档区间互不重叠。图例按各自起点标出实际绘制的交易日区间。当前从最新收盘倒推各档最短用时，同一起点的历史线合并，圆点标记从起点首次达标的交易日。点击图例可突出走势。`;
    drawAmplitude();
    drawSpeed();
  };
}
