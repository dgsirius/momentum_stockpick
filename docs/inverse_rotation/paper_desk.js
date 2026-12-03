const paperDesk = {
  renderTechnicalTables(features, renderRow){
    const mainSymbols=new Set(['SOXX','SMH','QQQ','SPY','IWM','DIA','XBI','IBB','GLD','FXI','KWEB','TLT','HYG','VIXY']);
    const main=[], other=[];
    for (const [symbol, feature] of Object.entries(features)){
      const rows=mainSymbols.has(symbol) ? main : other;
      rows.push(renderRow(symbol,feature));
    }
    document.getElementById('technicalBody').innerHTML=main.join('');
    document.getElementById('technicalOtherBody').innerHTML=other.join('');
    document.getElementById('technicalOtherLabel').textContent='其他标的（'+other.length+'）';
    document.getElementById('technicalOther').hidden=other.length===0;
  },
  triggerName(value){
    return {manual:'手动重新评估',scheduled:'收盘定时评估',cli:'命令行任务'}[value] || '历史记录未标注';
  },
  renderDecisionReview(data){
    const body=document.getElementById('decisionReview');
    if (!body) return;
    body.replaceChildren();
    const market=data.market || {};
    const dates=(market.calendar || []).map(row=>row.time).filter(day=>day<=market.confirmed_close).sort();
    const priceBars={};
    const symbols=data.pairs ? Object.keys(data.pairs) : ['SOXS'];
    for (const symbol of symbols){
      const bars=market.features?.[symbol]?.day_bars || [];
      priceBars[symbol]=new Map(bars.map(bar=>[bar.date,bar]));
    }
    const settled=new Map();
    for (const plan of data.plans || []){
      if (['filled','completed_no_trade','blocked'].includes(plan.state) && dates.includes(plan.trade_date)){
        settled.set(plan.trade_date,plan);
      }
    }
    const percent=value=>Number.isFinite(value) ? (100*value).toFixed(2)+'%' : '—';
    for (const [day,plan] of [...settled].sort(([a],[b])=>b.localeCompare(a))){
      const start=dates.indexOf(day);
      const symbol=data.pairs ? plan.top_ranked : 'SOXS';
      const bars=priceBars[symbol];
      const entry=bars?.get(day)?.open;
      const shortReturn=(series,n)=>{
        const opening=series?.get(day)?.open;
        const closing=series?.get(dates[start+n-1])?.close;
        return opening>0 && closing>0 ? 1-closing/opening : null;
      };
      const highs=dates.slice(start,start+5).map(date=>bars?.get(date)?.high);
      const adverse=entry>0 && highs.length===5 && highs.every(high=>high>0)
        ? Math.max(0,...highs)/entry-1 : null;
      const cells=[day,plan.target_weight ? (plan.symbol || 'SOXS')+' '+percent(plan.target_weight) : '现金',
        symbol || '—',...[1,5,10].map(n=>percent(shortReturn(bars,n))),
        percent(adverse===null ? null : Math.max(0,adverse))];
      if (data.pairs){
        const candidates=plan.candidates || symbols.filter(s=>s!=='TZA');
        const returns=candidates.map(s=>shortReturn(priceBars[s],5));
        const chosen=shortReturn(bars,5);
        cells.push(chosen!==null && returns.every(Number.isFinite)
          ? (1+returns.filter(value=>value>chosen).length)+' / '+candidates.length : '—');
      }
      if (plan.state==='blocked') cells[1]+='（受阻）';
      const row=body.insertRow();
      for (const value of cells) row.insertCell().textContent=value;
    }
    if (!body.rows.length){
      const cell=body.insertRow().insertCell();cell.colSpan=data.pairs ? 8 : 7;
      cell.textContent='等待已核算的交易日';
    }
  },
  addPlanArchives(table, plans, trace){
    if(!plans.length)return;
    const header=document.createElement('th');
    header.textContent='评估来源 / 模型档案';
    table.querySelector('thead tr').append(header);
    const records=[...plans].reverse();
    table.querySelectorAll('tbody tr').forEach((row,i)=>{
      const plan=records[i], cell=row.insertCell();
      cell.append(this.triggerName(plan.trigger));
      for(const [kind,name] of [['input','输入'],['output','输出']]){
        const button=document.createElement('button');
        button.type='button';button.className='symbol-button';button.textContent=name;
        button.onclick=()=>trace(kind,plan.id);
        cell.append(' ',button);
      }
    });
  }
};
// Quote snapshots are independent of the saved model evidence and paper ledger.
(() => {
  const label=document.getElementById('liveQuote');
  const select=document.getElementById('sessionSymbol');
  if (!label || !select || !['localhost','127.0.0.1'].includes(location.hostname)) return;
  let quotes={}, busy=false, failed=false;
  function render(){
    const quote=quotes[select.value];
    label.textContent=quote
      ? `${select.value} 常规盘快照 $${quote.price.toFixed(2)} · ${quote.time} 美东${failed?' · 更新失败，沿用上次报价':''}`
      : (failed?'行情快照暂不可用':'等待读取常规盘快照');
  }
  async function refresh(){
    if (busy || document.hidden) return;
    busy=true;
    try {
      const response=await fetch('/api/paper-quotes',{cache:'no-store'});
      if (!response.ok) throw Error();
      quotes=await response.json();
      failed=false;
    } catch {failed=true}
    finally {busy=false;render()}
  }
  select.addEventListener('change',render);
  new MutationObserver(render).observe(select,{childList:true});
  document.addEventListener('visibilitychange',refresh);
  refresh();
  setInterval(refresh,60000);
})();
