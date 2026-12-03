(()=>{'use strict';
const $=id=>document.getElementById(id),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const valid=x=>x!==null&&x!==undefined&&Number.isFinite(Number(x));
const money=x=>valid(x)?'$'+Number(x).toLocaleString('en-US',{maximumFractionDigits:0}):'—';
const price=x=>valid(x)?'$'+Number(x).toFixed(2):'—',pct=(x,d=2)=>valid(x)?(Number(x)>0?'+':'')+(Number(x)*100).toFixed(d)+'%':'—',weight=x=>valid(x)?(Number(x)*100).toFixed(1)+'%':'—';
const number=(x,d=2)=>valid(x)?Number(x).toFixed(d):'—',color=x=>valid(x)?(x>=0?'up':'down'):'',when=x=>x?new Date(x).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'—';
const names={model:'模型试跑',base20:'固定20% · 20日',base60:'固定20% · 60日',relative:'相对强弱 · 20%/10%',tp10:'跌10%重设'};
let data=null,lastRun=null,polling=false;
function text(id,value){$(id).textContent=value}
function list(items){return '<ul>'+(items||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'}
function renderModel(){const ai=data.analysis||{},o=ai.output||{};text('modelBadge',ai.state==='complete'?'分析已完成':ai.state==='error'?'分析失败':'等待分析');$('modelBadge').className='tag '+(ai.state==='error'?'error':'neutral');text('modelMeta',`${ai.provider||'本机Codex'} · ${ai.model||data.config.model} · ${ai.reasoning||data.config.reasoning}${ai.duration_seconds?' · '+ai.duration_seconds+'秒':''}`);text('regime',o.market_regime||ai.error||'尚无模型判断');
 $('evidence').innerHTML=o.decision_reasons?.length?o.decision_reasons.slice(0,6).map(e=>`<div class="evidence-item"><b>${esc(e.symbol)}</b><div>${esc(e.evidence)}<span>${esc(e.implication)}</span></div></div>`).join(''):'<p class="muted">尚无有效模型证据，规则参考不会冒充模型结论。</p>';
 $('modelDetails').innerHTML=(o.pattern_review||[]).map(x=>`<p><b>${esc(x.symbol)}</b><br>近几周：${esc(x.weeks_view)}<br>近几个月：${esc(x.months_view)}</p>`).join('')+'<h4>风险与反证</h4>'+list([...(o.risks||[]),...(o.invalidation||[])])+'<h4>缺失信息</h4>'+list(o.missing_data||[])+'<p>备选：'+esc(o.alternative||'—')+'</p><p>'+esc(o.research_caveat||'')+'</p><p class="muted">模型把握程度：'+esc({low:'低',medium:'中',high:'高'}[o.conviction]||'未提供')+'，不是历史校准胜率。</p>';
 text('modelHash',ai.input_sha256?'输入 '+ai.input_sha256.slice(0,14):'');$('traceInput').disabled=!ai.run_id;$('traceOutput').disabled=ai.state!=='complete';
}

let technicalSymbol='SOXX', technicalDay='';

function evidenceSides(rows){
 const bull=new Set(),bear=new Set();
 for(const row of rows){
   if(row.group==='信号跟踪'||row.group==='信号组合')continue;
   const group=({'均线测试':'均线','均线穿越':'均线','缺口监控':'缺口','回调质量':'反弹与回调质量','反弹质量':'反弹与回调质量'})[row.group]||row.group;
   if(row.direction==='走强')bull.add(group);
   if(row.direction==='走弱')bear.add(group);
 }
 return {bull:[...bull],bear:[...bear]};
}

// Each candle can show one bullish marker below and one bearish marker above.
function eventMarkers(rows,cx,upper,lower){
 const ranks={ordinary:1,warning:2,focus:3,confirmed:4};
 const winners=new Map();
 for(const row of rows){
   if(row.layer==='gap'||row.stage==='已解除'||row.stage==='已替代')continue;
   let side=row.side||row.direction;
   let kind='ordinary';
   if(row.stage==='已确认')kind='confirmed';
   else if(row.priority==='focus')kind='focus';
   else if(row.stage==='预警'||row.priority==='risk'||row.group==='动量'){
     kind='warning';
     if(side==='警示')side='走弱';
     if(side==='观察'&&/底背离|超跌/.test(row.title))side='走强';
   }
   if(side!=='走强'&&side!=='走弱')continue;
   if(ranks[kind]>(ranks[winners.get(side)]||0))winners.set(side,kind);
 }
 let shapes='';
 for(const [side,kind] of winners){
   const bull=side==='走强',sign=bull?1:-1,edge=bull?lower:upper;
   const attrs=`data-marker="${kind}" data-side="${bull?'bull':'bear'}" class="candle-marker ${bull?'bull':'bear'} ${kind}"`;
   if(kind==='confirmed'||kind==='warning'){
     const tip=edge+sign*3;
     shapes+=`<path ${attrs} d="M${cx} ${tip}l-3.7 ${sign*6.7}h7.4z"/>`;
   }else{
     const radius=kind==='focus'?4.5:2.1;
     shapes+=`<circle ${attrs} cx="${cx}" cy="${edge+sign*(radius+3)}" r="${radius}"/>`;
   }
 }
 return shapes;
}

const timePresets={signal:[20,60,120,250,500],weekly:[13,26,52],monthly:[12,36,60]};
const chartWindows={};

function chartWindow(prefix,period,available,redraw){
 const panel=$(prefix+'Timeline'), count=available.length;
 panel.hidden=!count;
 if(!count)return [];
 const unit=period;
 if(!panel.childElementCount){
   const buttons=[...timePresets[prefix],0].map(n=>
     `<button type="button" data-count="${n}">${n?'近 '+n+' '+unit:'全部'}</button>`).join('');
   panel.innerHTML=`<div class="timeline-head"><div class="timeline-presets" role="group" aria-label="${period} K 快捷周期">${buttons}</div><output></output></div>
     <div class="timeline-track"><div class="timeline-rail"><i></i></div>
       <input type="range" data-edge="start" min="0" step="1" aria-label="${period} K 起始日期">
       <input type="range" data-edge="end" min="0" step="1" aria-label="${period} K 结束日期"></div>`;
 }
 const start=panel.querySelector('[data-edge="start"]'),end=panel.querySelector('[data-edge="end"]');
 const state=chartWindows[prefix]||{count:0};
 let last=count-1,first=state.count?Math.max(0,count-state.count):0;
 if(state.start){
   first=available.findIndex(([d])=>d>=state.start);
   last=available.findLastIndex(([d])=>d<=state.end);
   if(first<0||last<first){
     last=available[0][0]>state.end?Math.min(count-1,state.size-1):count-1;
     first=Math.max(0,last-state.size+1);
   }
 }
 const from=available[first][0],to=available[last][0];
 for(const [slider,index,date] of [[start,first,from],[end,last,to]]){
   slider.max=count-1;slider.value=index;slider.disabled=count<2;
   slider.setAttribute('aria-valuetext',date);
 }
 const rail=panel.querySelector('.timeline-rail i');
 rail.style.left=(count>1?first/(count-1)*100:0)+'%';
 rail.style.right=(count>1?(count-1-last)/(count-1)*100:0)+'%';
 panel.querySelector('output').textContent=from+' 至 '+to+' · '+(last-first+1)+' 根';
 for(const button of panel.querySelectorAll('[data-count]')){
   const n=Number(button.dataset.count);
   button.setAttribute('aria-pressed',String(!state.start && (state.count===n)));
   button.disabled=n>count;
 }
 panel.onclick=event=>{
   const button=event.target.closest('[data-count]');if(!button)return;
   chartWindows[prefix]={count:Number(button.dataset.count)};redraw();
 };
 panel.oninput=event=>{
   const edge=event.target;if(edge!==start&&edge!==end)return;
   const a=edge===start?Math.min(Number(start.value),last):first;
   const b=edge===end?Math.max(Number(end.value),first):last;
   chartWindows[prefix]={start:available[a][0],end:available[b][0],size:b-a+1};
   redraw();
 };
 return available.slice(first,last+1);
}

function drawSignalCandles(series, history, prefix='signal', enabled=null){
 const period={signal:'日',weekly:'周',monthly:'月'}[prefix], daily=prefix==='signal';
 const plot=$(prefix+'Candles'), readout=$(prefix+'Readout');
 const available=Object.entries(series.snapshots||{}).filter(([date,b])=>
   (!technicalDay||date<=technicalDay)&&[b.open,b.high,b.low,b.close].every(valid)
 ).sort(([a],[b])=>a.localeCompare(b));
 const bars=chartWindow(prefix,period,available,()=>drawSignalCandles(series,history,prefix,enabled));
 text(prefix+'ChartTitle',technicalSymbol+' '+period+' K 与信号变化');
 readout.replaceChildren();
 if(!bars.length){plot.textContent='暂无已确认的'+period+' K 数据。';return}
 const changes=new Map();
 for(const row of history){
   if(!changes.has(row.date))changes.set(row.date,[]);
   changes.get(row.date).push(row);
 }
 const comparison=bars.map(([,b])=>evidenceSides((b.signals||[]).filter(r=>!enabled||enabled.has(r.layer||'daily'))));
 const width=1080, left=60, right=30, top=20, bottom=273;
 const step=(width-left-right)/bars.length, bodyWidth=Math.min(13,step*.62);
 const ordinaryOpacity=Math.max(.16,Math.min(.68,step/12));
 const low=Math.min(...bars.map(([,b])=>b.low)), high=Math.max(...bars.map(([,b])=>b.high));
 const pad=Math.max((high-low)*.035,high*.001,.01);
 const y=p=>bottom-(p-low+pad)/(high-low+2*pad)*(bottom-top);
 const x=i=>left+(i+.5)*step;
 const zero=daily?353:332;
 const svg=[`<svg style="--ordinary-opacity:${ordinaryOpacity}" viewBox="0 0 ${width} ${zero+64}" role="group" aria-label="${esc(technicalSymbol)} ${period} K 和信号变化">`];
 for(let i=0;i<=4;i++){
   const p=low+(high-low)*i/4;
   svg.push(`<path d="M${left} ${y(p)}H${width-right}" class="signal-grid"/><text x="${left-8}" y="${y(p)+4}" text-anchor="end">${p.toFixed(2)}</text>`);
   if(high===low)break;
 }
 svg.push(`<rect x="${left}" y="${zero-36}" width="${width-left-right}" height="36" fill="#f1f8f4"/><rect x="${left}" y="${zero}" width="${width-left-right}" height="36" fill="#fcf4f2"/><path class="signal-grid" d="M${left} ${zero}H${width-right}"/><text x="51" y="${zero-13}" text-anchor="end">走强 ↑</text><text x="51" y="${zero+20}" text-anchor="end">走弱 ↓</text>`);
 bars.forEach(([date,b],i)=>{
   const cx=x(i), upper=y(b.high), lower=y(b.low), rows=changes.get(date)||[];
   const {bull,bear}=comparison[i];
   const candleColor=b.close>=b.open?'#27916d':'#c86a61';
   const summary=[date,'开 '+price(b.open),'高 '+price(b.high),'低 '+price(b.low),'收 '+price(b.close),'强 '+bull.length+' / 弱 '+bear.length,...rows.map(r=>r.title)].join(' · ');
   svg.push(`<g data-bar="${i}" tabindex="${i===bars.length-1?0:-1}" role="button" aria-label="${esc(summary)}"><title>${esc(summary)}</title>
   <rect class="signal-hit" x="${cx-step/2}" y="5" width="${step}" height="${zero+34}"/>
   <path d="M${cx} ${upper}V${lower}" stroke="${candleColor}"/>
   <rect x="${cx-bodyWidth/2}" y="${Math.min(y(b.open),y(b.close))}" width="${bodyWidth}" height="${Math.max(1,Math.abs(y(b.open)-y(b.close)))}" fill="${candleColor}"/>`);
   svg.push(eventMarkers(rows,cx,upper,lower));
   for(const [groups,strong] of [[bull,true],[bear,false]]){
     for(let n=0;n<groups.length;n++){
       const top=strong?zero-(n+1)*4:zero+n*4+1;
       svg.push(`<rect data-evidence="${strong?'bull':'bear'}" class="${strong?'signal-bull':'signal-bear'}" x="${cx-bodyWidth/2}" y="${top}" width="${bodyWidth}" height="3.25"/>`);
     }
   }
   const gaps=rows.filter(r=>r.layer==='gap'&&!r.title.endsWith('部分回补'));
   if(gaps.length){
     const up=gaps.some(r=>r.direction==='走强'),down=gaps.some(r=>r.direction==='走弱');
     const cls=up&&down?'signal-mixed':up?'signal-bull':down?'signal-bear':'signal-watch';
     svg.push(`<rect class="${cls}" data-layer="gap" x="${cx-2.6}" y="298" width="5.2" height="5.2"/>`);
   }
   svg.push('</g>');
 });
 if(daily)svg.push('<text x="51" y="304" text-anchor="end">缺口</text>');
 const labelCount=Math.min(6,bars.length);
 for(let j=0;j<labelCount;j++){
   const i=labelCount===1?0:Math.round(j*(bars.length-1)/(labelCount-1));
   svg.push(`<text x="${x(i)}" y="${zero+54}" text-anchor="middle">${esc(daily && bars[0][0].slice(0,4)===bars.at(-1)[0].slice(0,4)?bars[i][0].slice(5):bars[i][0].slice(0,7))}</text>`);
 }
 svg.push('</svg>');plot.innerHTML=svg.join('');
 function inspect(index){
   const [date,b]=bars[index],rows=changes.get(date)||[];
   const previous=plot.querySelector('[aria-pressed="true"]');
   if(previous){previous.removeAttribute('aria-pressed');previous.setAttribute('tabindex','-1');}
   plot.querySelector(`[data-bar="${index}"]`).setAttribute('aria-pressed','true');
   plot.querySelector(`[data-bar="${index}"]`).setAttribute('tabindex','0');
   const heading=document.createElement('strong');
   heading.textContent=[date,'开 '+price(b.open),'高 '+price(b.high),'低 '+price(b.low),'收 '+price(b.close)].join(' · ');
   const {bull,bear}=comparison[index];
   const compare=document.createElement('div');compare.className='evidence-sides';
   for(const [groups,side,cls] of [[bull,'走强','bull'],[bear,'走弱','bear']]){
     const card=document.createElement('div');card.className='evidence-'+cls;
     const count=document.createElement('b');count.textContent=side+' '+groups.length+' 个维度';
     card.append(count,document.createTextNode(groups.length?'　'+groups.join('、'):''));
     compare.appendChild(card);
   }
   readout.replaceChildren(heading,compare);
   for(const r of rows.filter(r=>r.priority)){
     const line=document.createElement('div');line.className='priority-note '+r.priority;
     line.textContent=(r.priority==='focus'?'● 重点看涨 · ':'▽ 风险提醒 · ')+r.title+'　'+r.evidence;
     readout.appendChild(line);
   }
   const summary=document.createElement('div');
   const other=rows.filter(r=>!r.priority);
   summary.textContent=other.length?other.map(r=>r.direction+' · '+r.title+(r.layer==='gap'&&r.evidence?'（'+r.evidence+'）':'')).join('　｜　'):rows.length?'':'本'+period+'没有新增信号。';
   readout.appendChild(summary);
 }
 plot.onclick=event=>{
   const bar=event.target.closest('[data-bar]');if(bar)inspect(Number(bar.dataset.bar));
 };
 plot.onkeydown=event=>{
   if(['ArrowLeft','ArrowRight'].includes(event.key)){
     const bar=event.target.closest('[data-bar]');if(!bar)return;
     event.preventDefault();const index=Math.max(0,Math.min(bars.length-1,Number(bar.dataset.bar)+(event.key==='ArrowLeft'?-1:1)));
     inspect(index);plot.querySelector(`[data-bar="${index}"]`).focus();return;
   }
   if(event.key==='Enter'||event.key===' '){event.preventDefault();event.target.closest('[data-bar]')?.dispatchEvent(new MouseEvent('click',{bubbles:true}));}
 };
 inspect(bars.length-1);
}

function renderCloseSummary(prefix,unit,series,day){
 const host=$(prefix+'Summary'), bar=series.snapshots?.[day];
 if(!bar||!valid(bar.close)){
   host.textContent='截至所选日期，暂无已确认的'+unit+'线收盘。';
   return;
 }
 const rows=(bar.signals||[]).filter(r=>!r.stage);
 // Prefer a focused setup, then a description of participation and relative strength.
 // Gap fills and other neutral observations stay in the chart readout.
 const groupOrder=['反弹质量','回调质量','相对表现','成分广度','量价','缺口','波段'];
 const order=r=>r.priority?-1:groupOrder.includes(r.group)?groupOrder.indexOf(r.group):groupOrder.length;
 const sorted=[...rows].sort((a,b)=>order(a)-order(b));
 const brief=r=>r.title.replace(/^[周月]线 · /,'');
 function reasons(side){
   const choices=sorted.filter(r=>r.direction===side);
   const seen=new Set();
   return choices.filter(r=>{
     const group=['反弹质量','回调质量','成分广度'].includes(r.group)?'成分参与':r.group;
     if(seen.has(group))return false;
     seen.add(group);return true;
   }).slice(0,2).map(brief).join('、');
 }
 const bull=reasons('走强'),bear=reasons('走弱');
 const state=bar.status||'观察';
 const tone=state.includes('走强')?'bull':state.includes('走弱')?'bear':'mixed';
 const clauses=[];
 if(bull&&bear)clauses.push(bull+'，但'+bear);
 else if(bull||bear)clauses.push(bull||bear);
 const warning=sorted.find(r=>r.priority==='risk'||r.direction==='警示');
 if(warning)clauses.push('风险提醒 · '+brief(warning));
 if(!clauses.length){
   const watch=sorted.find(r=>r.group==='动量'&&r.direction==='观察');
   clauses.push(watch?'观察 · '+brief(watch):'本期尚无明确方向信号');
 }
 const status=state.replace('初步 · ','初步');
 const metrics=['收盘 '+price(bar.close)];
 if(valid(bar.ma50)&&bar.ma50>0){
   const distance=bar.close/bar.ma50-1;
   metrics.push(distance===0?'收于 50'+unit+'均线':(distance>0?'高于':'低于')+' 50'+unit+'均线 '+(Math.abs(distance)*100).toFixed(1)+'%');
 }
 if(bar.breadth?.includes('上方'))metrics.push(bar.breadth.replace('MA20 上方','20'+unit+'均线上方').replace('MA50 上方','50'+unit+'均线上方'));
 const outlook={日:20,周:4,月:3}[unit];
 const recent=new Set(Object.keys(series.snapshots).filter(d=>d<=day).sort().slice(-outlook));
 const active=(bar.tracking||[]).filter(r=>!r.ended&&recent.has(r.confirmed||r.warned))
   .sort((a,b)=>(b.confirmed||b.warned).localeCompare(a.confirmed||a.warned));
 const eventLines=active.map(r=>{
   const bull=r.side==='走强', confirmed=r.state==='已确认';
   let condition='';
   if(r.kind==='广度'){
     condition=confirmed?'收盘'+(bull?'跌破':'站上')+' 50日均线解除':'等待放量'+(bull?'站上':'跌破')+' 50日均线';
   }else{
     const level=confirmed?r.invalid:r.trigger;
     if(valid(level))condition='收盘'+((confirmed?!bull:bull)?'高于':'低于')+' '+price(level)+(confirmed?'失效':'确认');
   }
   return '<p class="close-event"><strong>'+esc(r.kind+r.side+' · '+r.state)+'</strong>　'+esc([r.confirmed||r.warned,condition].filter(Boolean).join(' · '))+'</p>';
 });
 host.innerHTML='<div class="close-asof">'+esc(day)+' · 已收盘</div><strong class="close-state '+tone+'">'+esc(status)+'</strong>'+
   '<p class="close-reasons">'+esc(clauses.join('；'))+'。</p><p class="close-metrics">'+esc(metrics.join('　·　'))+'</p>'+eventLines.join('');
}

function renderTechnicalDetail(){
 const series=data.market?.technical_signals?.[technicalSymbol]||{};
 const dates=Object.keys(series.snapshots||{}).sort().reverse();
 const select=$('techDay');
 select.replaceChildren(new Option('最新收盘 · '+(series.date||'—'),''),...dates.map(day=>new Option(day,day)));
 if(!dates.includes(technicalDay))technicalDay='';
 select.value=technicalDay;
 const selectedDay=technicalDay||dates[0];
 $('soxxCase').hidden=technicalSymbol!=='SOXX'||selectedDay<'2026-11-13';
 text('techTitle',technicalSymbol+' 日线监控');
 renderCloseSummary('tech','日',series,selectedDay);
 function signalTable(rows,dated){
   if(!rows.length)return '<p class="muted">该时段没有触发信号。</p>';
   rows=[...rows].sort((a,b)=>(dated?b.date.localeCompare(a.date):0)||Number(!!b.priority)-Number(!!a.priority));
   return '<table><thead><tr>'+(dated?'<th>交易日</th>':'')+'<th>维度</th><th>方向</th><th>信号</th><th>收盘证据</th></tr></thead><tbody>'+rows.map(s=>
     '<tr>'+(dated?'<td>'+esc(s.date)+'</td>':'')+'<td>'+esc(s.group)+'</td><td class="'+(s.direction==='走强'?'up':s.direction==='走弱'?'down':'')+'">'+esc(s.direction)+'</td><td>'+(s.priority?'<b class="priority-label '+esc(s.priority)+'">'+(s.priority==='focus'?'● 重点':'▽ 风险')+'</b> ':'')+esc(s.title)+'</td><td class="tech-evidence">'+esc(s.evidence)+'</td></tr>').join('')+'</tbody></table>';
 }
 const enabled=new Set([...$('layerFilters').querySelectorAll('input:checked')].map(input=>input.value));
 const history=(series.history||[]).filter(row=>(!technicalDay||row.date<=technicalDay)&&enabled.has(row.layer||'daily'));
 drawSignalCandles(series,history,'signal',enabled);
 $('techHistory').innerHTML=signalTable([...history].reverse(),true);
 for(const [key,unit] of [['weekly','周'],['monthly','月']]){
   const chart=series[key+'_chart']||{};
   const end=Object.keys(chart.snapshots||{}).filter(d=>!technicalDay||d<=technicalDay).sort().pop();
   text(key+'Title',technicalSymbol+' '+unit+'线监控');
   renderCloseSummary(key,unit,chart,end);
   const changes=(chart.history||[]).filter(row=>!technicalDay||row.date<=technicalDay);
   drawSignalCandles(chart,changes,key);
   $(key+'History').innerHTML=signalTable([...changes].reverse(),true);
 }
 for(const b of $('technicalBody').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.symbol===technicalSymbol));
}
$('layerFilters').addEventListener('change',renderTechnicalDetail);
$('techDay').addEventListener('change',event=>{technicalDay=event.target.value;renderTechnicalDetail()});
function renderTechnical(){
 const m=data.market||{}, symbols=Object.values(data.pairs).map(p=>p.long);
 const results=m.technical_signals||{};
 const ready=symbols.filter(s=>valid(results[s]?.close));
 text('coverage',ready.length+'/'+symbols.length+' 个标的 · 完整收盘 '+(m.confirmed_close||'—'));
 $('technicalBody').innerHTML=symbols.map(symbol=>{
   const v=results[symbol]||{};
   return '<tr><td><button type="button" class="symbol-button" data-symbol="'+esc(symbol)+'">'+esc(symbol)+'</button></td><td>'+esc(v.status||'等待行情')+'</td><td>'+price(v.close)+'</td><td>'+pct(v.distance50)+'</td><td>'+number(v.rsi,1)+'</td><td>'+(valid(v.volume_ratio)?number(v.volume_ratio)+'×':'—')+'</td><td>'+(valid(v.relative_pp)?pp(v.relative_pp)+' pp · '+esc(v.benchmark):'—')+'</td><td>'+price(v.ma200)+'</td><td>'+price(v.ema250)+'</td></tr>';
 }).join('');
 renderTechnicalDetail();
}
const palette=['#126d67','#397cba','#9a6bc0','#c18034','#ba5365','#6b8b29','#546d8b','#a84912'];
const pp=(x,d=2)=>valid(x)?(x>0?'+':'')+Number(x).toFixed(d):'—';
let strengthSymbol='SOXX';
function renderRelative(){const st=data.market?.strength||{},pairs=data.pairs||{},longs=Object.values(pairs).map(p=>p.long),metrics=st.metrics||{},reviews=data.analysis?.state==='complete'?data.analysis.output.candidate_reviews:[],rankMap=Object.fromEntries(reviews.map(r=>[r.symbol,r]));
 $('strengthMatrix').innerHTML=Object.entries(pairs).map(([inv,p],i)=>{const f=data.market?.features?.[p.long]||{},r=rankMap[inv];return `<tr class="${data.analysis?.output?.selected_symbol===inv?'chosen':''}"><td><button class="symbol-button" data-strength="${esc(p.long)}" style="color:${palette[i]}">${esc(p.name)} · ${p.long}<small>做空 ${inv} · −${p.leverage}x</small></button></td><td title="${esc(r?.selection_reason||'')}">${r?'#'+r.model_rank:'待评估'}</td>${data.windows.map(n=>{const z=metrics[p.long]?.[n];return `<td class="heat-${z?.rank||0}">${z?`<b class="${color(z.return_pp)}">${pp(z.return_pp)}%</b><small>#${z.rank} · ${z.rank_change_5>0?'↑':z.rank_change_5<0?'↓':'→'}${Math.abs(z.rank_change_5||0)}</small>`:'—'}</td>`}).join('')}<td><span class="${color(f.distance_ma20)}">MA20 ${pct(f.distance_ma20)}</span><small>MA200 ${f.above_ma200===null||f.above_ma200===undefined?'—':f.above_ma200?'上方':'下方'}</small></td></tr>`}).join('');
 text('relativeBreadth',st.available?`${st.asof} 完整收盘 · 排名旁箭头为近5日改善名次 · 高亮为模型选定方向`:st.reason||'等待八组ETF完整行情');
 $('strengthLegend').innerHTML=longs.map((s,i)=>`<span style="color:${palette[i]}">● ${s}</span>`).join('');
 if (!longs.includes(strengthSymbol)) strengthSymbol=longs[0]||'';
 const choices=$('strengthSymbol');
 if (choices.dataset.symbols!==longs.join(' ')) {
   choices.innerHTML=longs.map(symbol=>`<button type="button" data-strength="${esc(symbol)}">${esc(symbol)}</button>`).join('');
   choices.dataset.symbols=longs.join(' ');
 }
 const cumulative=$('historyMetric').value==='cumulative';$('relativeWindow').disabled=cumulative;
 if(cumulative){renderCumulative(st,longs);renderStrengthMetrics();return}
 text('historyDefinition',$('historyMetric').value==='ranks'?'逐窗口排名历史，1为最强，保留真实起始排名。':'每个历史日期计算此前N个交易日的含分红收益，保留真实收益水平；不是从图左侧开始持有的累计收益。');
 const range=$('relativeRange').value,all=st.history||[],rows=range==='all'?all:all.slice(-Number(range)),metric=$('historyMetric').value,windows=$('relativeWindow').value==='all'?data.windows:[$('relativeWindow').value];text('relativeHistoryMeta',rows.length?`${rows[0].date} — ${rows.at(-1).date} · ${rows.length}个交易日 · ${metric==='ranks'?'排名1为最强':'各窗口独立纵轴，单位%'} `:'刷新后生成连续历史');$('relativeCharts').className='relative-charts'+(windows.length===1?' single':'');
 $('relativeCharts').innerHTML=rows.length?windows.map(n=>{const vals=rows.flatMap(r=>longs.map(s=>r[metric][n][s]));let lo=metric==='ranks'?1:Math.min(0,...vals),hi=metric==='ranks'?longs.length:Math.max(0,...vals),pad=metric==='ranks'?.3:Math.max(.2,(hi-lo)*.08);lo-=pad;hi+=pad;const W=460,H=210,L=40,R=12,T=15,B=28,x=i=>L+i/Math.max(1,rows.length-1)*(W-L-R),y=v=>metric==='ranks'?T+(v-lo)/(hi-lo)*(H-T-B):T+(hi-v)/(hi-lo)*(H-T-B);return `<div class="relative-mini"><h4>${n}日窗口 · ${metric==='ranks'?'排名':'含分红收益'}</h4><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${n}日八资产${metric==='ranks'?'排名':'收益'}历史">${[lo,(lo+hi)/2,hi].map(v=>`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="#e5ece8"/><text x="2" y="${y(v)+3}" font-size="9" fill="#6c7f82">${v.toFixed(1)}</text>`).join('')}${longs.map((s,j)=>`<path d="${rows.map((r,i)=>(i?'L':'M')+x(i).toFixed(2)+','+y(r[metric][n][s]).toFixed(2)).join(' ')}" fill="none" stroke="${palette[j]}" stroke-width="1.6"/>${rows.map((r,i)=>`<circle cx="${x(i)}" cy="${y(r[metric][n][s])}" r="3.5" fill="transparent"><title>${esc(r.date)} · ${s} · ${n}日 ${r[metric][n][s].toFixed(2)}${metric==='returns'?'%':'名'}</title></circle>`).join('')}`).join('')}<text x="${L}" y="${H-5}" font-size="9" fill="#6c7f82">${rows[0].date}</text><text x="${W-R}" y="${H-5}" text-anchor="end" font-size="9" fill="#6c7f82">${rows.at(-1).date}</text></svg></div>`}).join(''):'<p class="muted">等待完整收盘数据</p>';
 renderStrengthMetrics();
}
function cumulativeRows(levels,range){
 const rows=range==='all'?levels:levels.slice(-Number(range));
 if(!rows.length)return [];
 const first=rows[0].values;
 return rows.map(r=>({date:r.date,values:Object.fromEntries(Object.entries(r.values).map(([symbol,v])=>[symbol,(v/first[symbol]-1)*100]))}));
}
function renderCumulative(st,longs){
 const rows=cumulativeRows(st.total_return_levels||[],$('relativeRange').value);
 $('relativeCharts').className='relative-charts single cumulative-chart';
 text('historyDefinition','八只ETF统一使用所选区间的第一个共同交易日收盘作为起点，全部从0%开始；累计收益＝当前含分红净值÷起点含分红净值−1。切换区间会重新确定共同起点。');
 if(!rows.length){text('relativeHistoryMeta','等待共同日期的含分红净值');$('relativeCharts').innerHTML='<p class="muted">等待完整收盘数据</p>';return}
 text('relativeHistoryMeta',`${rows[0].date} — ${rows.at(-1).date} · ${rows.length}个交易日 · 统一起点0% · 同一纵轴`);
 const W=1100,H=365,L=58,R=105,T=22,B=34,vals=rows.flatMap(r=>longs.map(s=>r.values[s])),min=Math.min(0,...vals),max=Math.max(0,...vals),pad=Math.max(.5,(max-min)*.1),lo=min-pad,hi=max+pad,x=i=>L+i/Math.max(1,rows.length-1)*(W-L-R),y=v=>T+(hi-v)/(hi-lo)*(H-T-B);
 const labelRows=longs.map((symbol,index)=>({symbol,index,y:y(rows.at(-1).values[symbol])})).sort((a,b)=>a.y-b.y);
 labelRows.forEach((r,i)=>r.labelY=Math.max(r.y,i?labelRows[i-1].labelY+17:T+5));
 if(labelRows.at(-1).labelY>H-B){const shift=labelRows.at(-1).labelY-(H-B);labelRows.forEach(r=>r.labelY-=shift)}
 const labels=Object.fromEntries(labelRows.map(r=>[r.symbol,r.labelY]));
 $('relativeCharts').innerHTML=`<div class="relative-mini"><h4>同起点累计收益 · 含分红再投资</h4><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="八只ETF从同一日期0%起步的含分红累计收益对比">${Array.from({length:5},(_,i)=>lo+(hi-lo)*i/4).map(v=>`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="#e5ece8"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="#6c7f82">${v.toFixed(1)}%</text>`).join('')}<line x1="${L}" x2="${W-R}" y1="${y(0)}" y2="${y(0)}" stroke="#a8bbb0" stroke-dasharray="5 4"/>${longs.map((symbol,j)=>{const last=rows.at(-1).values[symbol];return `<path d="${rows.map((r,i)=>(i?'L':'M')+x(i).toFixed(2)+','+y(r.values[symbol]).toFixed(2)).join(' ')}" fill="none" stroke="${palette[j]}" stroke-width="2"/>${rows.map((r,i)=>`<circle cx="${x(i)}" cy="${y(r.values[symbol])}" r="4" fill="transparent"><title>${esc(r.date)} · ${symbol} · 累计 ${pp(r.values[symbol])}%</title></circle>`).join('')}<circle cx="${x(rows.length-1)}" cy="${y(last)}" r="3" fill="${palette[j]}"/><path d="M${W-R+5},${y(last)} L${W-R+17},${labels[symbol]-4}" stroke="${palette[j]}" opacity=".5"/><text x="${W-R+21}" y="${labels[symbol]}" font-size="11" fill="${palette[j]}">${symbol} ${pp(last,1)}%</text>`}).join('')}<text x="${L}" y="${H-6}" font-size="11" fill="#6c7f82">${rows[0].date}</text><text x="${W-R}" y="${H-6}" text-anchor="end" font-size="11" fill="#6c7f82">${rows.at(-1).date}</text></svg></div>`;
}
function changeCell(row, lag, days) {
 const change=row['change_'+lag+'_pp'];
 if(!valid(change)||!valid(row.return_pp))return '<td>—</td>';
 const detail=days+' 日窗口收益率：'+lag+' 个交易日前 '+pp(row.return_pp-change)+'%，当前 '+pp(row.return_pp)+'%，相差 '+pp(change)+' 个百分点';
 return `<td><button type="button" class="symbol-button" data-change-detail="${esc(detail)}" title="${esc(detail)}">${pp(change)} pp</button></td>`;
}
$('relativeMetrics').addEventListener('click',event=>{
 const b=event.target.closest('[data-change-detail]');
 if(b)text('returnChangeDetail',b.dataset.changeDetail);
});
function renderStrengthMetrics(){
 text('returnChangeDetail','点击百分点数值可查看该窗口前后的收益率。');
 for (const button of $('strengthSymbol').children) {
   button.setAttribute('aria-pressed',String(button.dataset.strength===strengthSymbol));
 }
 const metrics=data.market?.strength?.metrics?.[strengthSymbol]||{};$('relativeMetrics').innerHTML=Object.entries(metrics).map(([n,z])=>`<tr><td>${n}日</td><td>${pp(z.return_pp)}%</td><td>#${z.rank} / ${pp(z.rank_change_5,0)}</td>${changeCell(z,5,n)}${changeCell(z,20,n)}<td>${pp(z.slope_20_pp,3)} pp/日</td><td>${pp(z.slope_change_5_pp,3)} pp/日</td><td>${z.leading_days_20}/20</td></tr>`).join('')}
function renderExtraModel(){const o=data.analysis?.output;if(!o)return;$('modelDetails').insertAdjacentHTML('beforeend','<h4>候选综合比较</h4>'+(o.candidate_reviews||[]).slice().sort((a,b)=>a.model_rank-b.model_rank).map(r=>`<p><b>#${r.model_rank} ${esc(r.symbol)}</b> · ${esc(r.selection_reason)}<br>${esc(r.relative_strength)} ${esc(r.absolute_trend)}<br>${esc(r.liquidity_and_risk)}</p>`).join('')+'<h4>换仓、绝对趋势与风险仓位</h4>'+list([o.rotation_reason,o.absolute_confirmation,o.risk_sizing_reason,o.gold_basis_review]))}
async function load(){const res=await fetch('./data.json?t='+Date.now(),{cache:'no-store'});if(!res.ok)throw Error('数据 HTTP '+res.status);const previous=data;
 data=await res.json();
 if(previous)window.dispatchEvent(new Event('paper-breadth-refresh'));
 text('analysisTrigger',data.analysis?'本次评估来源 · '+paperDesk.triggerName(data.analysis.trigger):'');
 text('marketTime',`完整收盘 ${data.market?.confirmed_close||'—'} · 当前 ${data.market?.session||'待确认'} · 获取 ${when(data.market?.fetched_at)}`);const warnings=data.market?.warnings||[];$('dataWarnings').hidden=!warnings.length;text('dataWarnings',warnings.join('；'));renderModel();renderExtraModel();renderRelative();renderTechnical();}
async function poll(){if(polling)return;polling=true;try{const res=await fetch('/api/inverse-rotation/status',{cache:'no-store'});if(!res.ok)throw Error('HTTP '+res.status);const s=await res.json(),busy=s.state==='running';$('refresh').disabled=busy;text('refresh',busy?'行情与模型评估进行中…':'刷新行情与分析 ↗');text('refreshStatus',s.message||'准备刷新');$('progressBar').style.width=(s.progress||0)+'%';if(busy){text('modelBadge','正在评估 · 旧判断仅供回看');$('modelBadge').className='tag neutral'}if(!data || (!busy && s.run_id && s.run_id!==lastRun)){await load();if(!busy)lastRun=s.run_id}}catch(e){if(!data)await load().catch(()=>{});text('refreshStatus','服务不可用：'+e.message)}finally{polling=false}}
async function refresh(){try{$('refresh').disabled=true;const res=await fetch('/api/inverse-rotation/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),x=await res.json();if(!res.ok)throw Error(x.error||res.status);text('refreshStatus',x.message);await poll()}catch(e){$('refresh').disabled=false;text('refreshStatus','启动失败：'+e.message)}}
async function trace(kind,run=data?.analysis?.run_id){if(!run)return;try{const res=await fetch('/api/inverse-rotation/trace?run='+encodeURIComponent(run)+'&kind='+kind),x=await res.json();if(!res.ok)throw Error(res.status===404?'此档案未保存或已超过 30 天保留期':x.error||res.status);text('traceTitle',run+' · '+(kind==='input'?'模型输入':'结构化输出'));text('traceContent',JSON.stringify(x,null,2));$('traceDialog').showModal()}catch(e){text('refreshStatus',e.message)}}
$('refresh').addEventListener('click',refresh);['relativeRange','relativeWindow','historyMetric'].forEach(id=>$(id).addEventListener('change',renderRelative));$('strengthSymbol').addEventListener('click',event=>{
 const button=event.target.closest('button[data-strength]');
 if (button) { strengthSymbol=button.dataset.strength; renderStrengthMetrics(); }
});
$('strengthMatrix').addEventListener('click',e=>{const b=e.target.closest('[data-strength]');if(b){strengthSymbol=b.dataset.strength;renderStrengthMetrics();technicalSymbol=strengthSymbol;renderTechnicalDetail()}});$('technicalPanel').addEventListener('click',e=>{const b=e.target.closest('[data-symbol]');if(b){technicalSymbol=b.dataset.symbol;renderTechnicalDetail()}});$('traceInput').addEventListener('click',()=>trace('input'));$('traceOutput').addEventListener('click',()=>trace('output'));$('closeTrace').addEventListener('click',()=>$('traceDialog').close());
poll();setInterval(poll,3000);
})();
