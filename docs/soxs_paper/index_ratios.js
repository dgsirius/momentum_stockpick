const loadIndexRatios=(()=>{
 const el=id=>document.getElementById(id);
 const start=el('ratioFrom'),end=el('ratioTo'),status=el('ratioStatus');
 let rows=[],request=0;
 function plot(id,numerator,denominator,color,first,last){
   const svg=el(id+'Plot'),width=Math.max(240,Math.floor(svg.getBoundingClientRect().width));
   const left=47,right=width-85,top=12,bottom=140;
   const values=rows.slice(first,last+1).map(row=>row[numerator]/row[denominator]);
   const sorted=[...values].sort((a,b)=>a-b);
   const n=sorted.length;
   const median=(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2;
   const mean=values.reduce((sum,v)=>sum+v,0)/n;
   const sigma=Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/n);
   const levels=sigma===0?[[median,'中位数']]:[
     [median+2*sigma,'+2σ'],[median+sigma,'+1σ'],[median,'中位数'],[median-sigma,'−1σ']
   ];
   const min=Math.min(sorted[0],median-sigma),max=Math.max(sorted[n-1],levels[0][0]);
   const pad=Math.max((max-min)*.05,max*.001);
   const lo=min-pad,hi=max+pad;
   const x=i=>left+(right-left)*i/(last-first);
   const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
   const parts=[];
   for(let i=0;i<=3;i++){
     const val=hi-(hi-lo)*i/3,py=y(val);
     parts.push(`<path d="M${left} ${py}H${right}" stroke="#dce5e0"/><text x="${left-5}" y="${py+4}" text-anchor="end">${val.toFixed(3)}</text>`);
   }
   // Keep nearby tick labels legible while their guide lines stay at the exact values.
   const labelY=levels.map(([v])=>y(v));
   for(let j=1;j<labelY.length;j++)labelY[j]=Math.max(labelY[j],labelY[j-1]+15);
   labelY[labelY.length-1]=Math.min(bottom,labelY.at(-1));
   for(let j=labelY.length-2;j>=0;j--)labelY[j]=Math.min(labelY[j],labelY[j+1]-15);
   levels.forEach(([v,label],j)=>{
     const py=y(v),ly=labelY[j],middle=label==='中位数';
     parts.push(`<path d="M${left} ${py}H${right}" stroke="${color}" opacity="${middle ? 0.72 : 0.46}" stroke-dasharray="${middle?'6 3':'2 4'}"/><path d="M${right} ${py}l6 ${ly-py}" stroke="${color}"/><text x="${right+9}" y="${ly+4}" data-level="${label}">${label} ${v.toFixed(4)}</text>`);
   });
   const path=values.map((v,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(v).toFixed(2)).join('');
   parts.push(`<path d="${path}" fill="none" stroke="${color}" stroke-width="1.5"/>`);
   const labels=Math.min(last-first+1,width<550?3:6);
   for(let j=0;j<labels;j++){
     const i=Math.round(j*(last-first)/(labels-1)),anchor=j===0?'start':j===labels-1?'end':'middle';
     parts.push(`<text x="${x(i)}" y="162" text-anchor="${anchor}">${rows[first+i][0]}</text>`);
   }
   svg.setAttribute('viewBox',`0 0 ${width} 170`);
   svg.innerHTML=parts.join('');
   el(id+'Value').textContent=values.at(-1).toFixed(4);
   el(id+'Sigma').textContent='区间标准差 '+sigma.toFixed(4);
 }
 function draw(){
   if(rows.length<2)return;
   const a=Number(start.value),b=Number(end.value);
   for(const [control,index,output] of [[start,a,'ratioFromDate'],[end,b,'ratioToDate']]){
     el(output).textContent=rows[index][0];control.setAttribute('aria-valuetext',rows[index][0]);
   }
   plot('ratioSp',1,2,'#126d67',a,b);
   plot('ratioNdx',1,3,'#486dae',a,b);
   plot('ratioNdxSp',3,2,'#865a91',a,b);
 }
 function reset(){start.value=0;end.value=rows.length-1;draw()}
 el('ratioReset').onclick=reset;
 start.oninput=()=>{start.value=Math.min(+start.value,+end.value-1);draw()};
 end.oninput=()=>{end.value=Math.max(+end.value,+start.value+1);draw()};
 new ResizeObserver(draw).observe(el('ratioBody'));
 return async function(cutoff){
   const token=++request;
   try{
     const response=await fetch('./index_ratios_ndx.json',{cache:'no-store'});
     if(!response.ok)throw Error('HTTP '+response.status);
     const incoming=(await response.json()).filter(row=>!cutoff||row[0]<=cutoff);
     if(token!==request)return;
     if(incoming.length<2)throw Error('共同交易日不足');
     const keepEnd=rows.length&&Number(end.value)<rows.length-1;
     rows=incoming;
     start.max=end.max=rows.length-1;
     end.value=keepEnd?Math.max(1,+end.value):rows.length-1;
     start.value=Math.min(+start.value,+end.value-1);
     el('ratioBody').hidden=false;
     status.textContent='历史覆盖 '+rows[0][0]+' 至 '+rows.at(-1)[0]+' · '+rows.length.toLocaleString()+' 个共同交易日';
     draw();
   }catch(error){if(token===request)status.textContent='指数历史读取失败 · '+error.message}
 };
})();
