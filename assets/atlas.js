'use strict';
const $=id=>document.getElementById(id);
const all=sel=>Array.from(document.querySelectorAll(sel));
const escapeText=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const db=window.WWZ;
const ink=$('ink'),ctx=ink.getContext('2d');
const surface=new TerrainRenderer($('terrain'),$('space'));
const legend={
 main:['推进 / 转移路线','#60edc5'],goal:['任务支线','#ffc472'],supply:['补给绕行','#71c3ff'],attack:['尸群来向（推定）','#ff6859']
};
const defaults=['barrier','check','goal','exit','fight','med','bag','ammo','breach','doc','heavy','shop','buy','tower','entry','base'];
const conditions={
 start:'重生组可随关卡推进而切换，组内位置供不同队员使用。',
 check:'检查点补给组按关卡进度和资源需求生成，组内候选可能互相替代。',
 dynamic:'动态刷怪系统还会检查队员分布、视野和可用空间。',hole:'门缝、窗洞或特殊刷怪入口的候选范围。',
 ambush:'潜伏者专用动态区域，触发还受导演系统和当前特殊感染者数量影响。',
 scream:'尖叫者专用区域。允许出现的位置会随活动区和脚本事件改变。',
 swarm:'尸群生成器原点。具体入场位置请查看同组入口定位点。',entry:'来自生成器模板指定的起始定位点。红色箭头表示推定来向。',
 tower:'尸群堆叠或攀爬目标，启用与攻击阶段有关。',shop:'客户端商店区域标记。售卖内容和价格会随模式、阶段及规则变化。',
 stairs:'由可行走面的局部高差识别。坡面和台阶均可能出现这一特征。',zone:'关卡划定的资源与任务区域。着色边界来自场景多边形。',
 doc:'收集文件的候选位置，同一局未必启用全部点位。',sample:'生化容器或病毒样本的候选位置。',gate:'门或路障相关场景对象。通行状态取决于本局互动。',
 breach:'破门炸药的候选位置，和能够用炸药打开的门分开显示。',wavegoal:'脚本中的尸群方向目标或方位标记。'
};
const moves={nav_drop:'下落候选',nav_climb:'攀登候选',nav_gap:'跨越候选',nav_narrow:'狭道候选',nav_vault:'翻越候选',jump_down:'单向跳落',balcony_jump_down:'阳台跳落',climb_up:'攀登',continuous_climb:'攀登',simple_move:'通行',vault:'翻越',continuous_vault:'连续翻越',gap_jump:'跳跃'};
const scenic=typeof scenery==='undefined'?null:scenery;
let D,G,mode='story',stage=-1,shown=new Set(defaults),tracks=new Set(['main','attack']);
let selected=null,markers=[],requested='',pointerList=new Map(),frame=null,dirty=true,timer;
let passages=[],currentRoutes=[],marking=false,editing=false,roundSummary='';
let pick='start',start=null,end=null,via=[],custom=[],unreachable=[],past=[],currentItems=[],pose=null;
const type=k=>db.types[k];
const tint=k=>db.colors[type(k)[0]];
const floorLabel=i=>'L'+(i+1);
const coord=p=>p.map(x=>x.toFixed(1)).join(' / ');
const pixelRatio=()=>Math.min(devicePixelRatio||1,2);
const mobile=()=>matchMedia('(max-width:780px)').matches;
const onFloor=p=>surface.level===-1||G.floor(p[1])===surface.level;
const inStage=p=>stage<0||p.stage===stage;
const pathKey=r=>r.k==='partial'?'main':r.k;
function hint(text,ms=3200){
  clearTimeout(timer);$('status').textContent=text;$('status').hidden=false;
  timer=setTimeout(()=>$('status').hidden=true,ms);
}
function menuClosed(){document.body.classList.remove('open');}
function setOptions(el,items){
  el.replaceChildren(...items.map(([v,t])=>new Option(t,String(v))));
}
function matchMode(k,preferred){
  mode=k;
  all('#modes button').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
  const list=db.maps.filter(m=>m.mode===mode);
  setOptions($('level'),list.map(m=>[m.id,m.city+' · '+m.name]));
  $('level').value=preferred||list[0].id;
  loadLevel($('level').value);
}
function loadLevel(uid){
  requested=uid;
  $('loading').hidden=false;$('retryMap').hidden=true;
  $('loadMessage').textContent='正在载入关卡';
  $('loading').querySelector('div').hidden=false;
  const tag=document.createElement('script');
  tag.src='maps/'+uid+'.js';
  tag.onload=()=>tag.remove();
  tag.onerror=()=>{
    tag.remove();
    if(uid===requested)fail('关卡加载失败，请检查网络后重试。');
  };
  document.head.appendChild(tag);
}
function fail(msg){
  $('loading').hidden=false;
  $('loading').querySelector('div').hidden=true;
  $('loadMessage').textContent=msg;$('retryMap').hidden=false;
}
window.wwzScene=async function(uid,encoded){
  if(uid!==requested)return;
  try{
    const bytes=Uint8Array.from(atob(encoded),v=>v.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const raw=await new Response(stream,{headers:{'Content-Type':'application/json'}}).blob();
    const data=JSON.parse(await raw.text());
    if(uid!==requested)return;
    if(data.meta.id!==uid||data.build!==db.build)throw Error('地图版本不匹配');
    D=data;G=new MapGraph(D);surface.load(G);stage=-1;surface.level=-1;surface.yaw=0;
    selected=null;editing=false;marking=false;roundSummary='';initPassages();
    $('card').hidden=true;$('tip').hidden=true;$('planner').hidden=true;
    $('navMode').classList.remove('active');$('passMode').classList.remove('active');
    $('find').value='';$('clearFind').hidden=true;$('results').hidden=true;
    $('field').classList.remove('route');
    clearRoute();menuClosed();$('loading').hidden=true;
    const m=D.meta;
    $('title').textContent=m.city+'  /  '+m.name;
    $('subtitle').textContent=m.english+'　·　'+D.points.length+' 个场景标记';
    document.title=m.city+' · '+m.name+(scenic?' | WWZ 彩色景观地图':' | WWZ 战术地图');
    if($('saveJSON').protocol==='blob:')URL.revokeObjectURL($('saveJSON').href);
    $('saveJSON').href=URL.createObjectURL(raw);
    $('saveJSON').download=m.id+'.json';
    $('previous').disabled=$('level').selectedIndex===0;
    $('next').disabled=$('level').selectedIndex===$('level').length-1;
    history.replaceState(null,'','#'+m.id);
    const poolTerms={};
    for(const [kind,table] of Object.entries(db.pools)){
      const names=Object.entries(table).filter(([tier])=>tier!=='rare').flatMap(([,items])=>items);
      const rare=table.rare.filter(v=>!v.levels.includes(m.id));
      poolTerms[kind]=[...names,...rare.flatMap(v=>[v.uid,v.name]),...(rare.length?['稀有武器']:[])].join(' ').toLowerCase();
    }
    for(const p of D.points){
      p.words=[p.n,p.id,p.cls,p.src,...p.tag,type(p.k)[0],D.stages[p.stage].n,STATES(p),m.name].join(' ').toLowerCase();
      p.pool=poolTerms[p.k]||'';
    }
    setOptions($('floors'),[[-1,'全部高度'],...D.levels.map((l,i)=>[i,floorLabel(i)+'　'+l.lo+' ~ '+l.hi+' m'])]);
    const waves=new Map();
    D.stages.forEach((a,i)=>{
      for(const n of Object.keys(a.waves)){
        if(!waves.has(+n))waves.set(+n,[]);
        waves.get(+n).push(i);
      }
    });
    $('wave').hidden=mode==='story';
    setOptions($('wave'),[['','按波次定位'],...Array.from(waves).sort((a,b)=>a[0]-b[0]).flatMap(([n,ids])=>ids.map(i=>[n+'-'+i,'第 '+n+' 波 · '+D.stages[i].n]))]);
    $('stageTitle').textContent=mode==='story'?'任务阶段':'尸潮防区';
    $('stages').innerHTML='<button data-stage="-1">全部</button>'+D.stages.map((a,i)=>'<button data-stage="'+i+'"><b>'+String(i+1).padStart(2,'0')+'</b> '+escapeText(a.n)+'</button>').join('');
    $('stages').scrollLeft=0;
    updateStage();
    layers();resize();fit();
    if(scenic)landscape.start(uid);
    mapLinks.restore();
  }catch(e){
    if(uid!==requested)return;
    console.error(e);fail('关卡数据无法读取，请刷新或使用新版浏览器。');
  }
};
function STATES(p){return db.states[p.state];}
function updateStage(){
  all('#stages button').forEach(b=>b.classList.toggle('active',+b.dataset.stage===stage));
  const item=D.stages[stage];
  const note=item?(Object.keys(item.waves).length?'防区关联波次 '+Object.keys(item.waves).join('、'):'按重生组和相邻区域筛选，通道以本局为准'):(
    D.gaps.length?'参考顺序 · '+D.gaps.length+' 处跨区断点，橙色虚线含条件通行':'编号表示参考节点 · 橙色虚线含条件通行');
  $('stageNote').textContent=roundSummary||note;
  $('stageNote').title=[roundSummary,note].filter(Boolean).join('  ·  ');
  $('stages').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
function chooseStage(i,keepWave=false){
  if(scenic?.eye)scenic?.leave();
  stage=i;
  if(!keepWave)$('wave').value='';
  if(!keepWave)closeCard();
  surface.level=-1;$('floors').value='-1';selected=null;
  updateStage();refreshFilters();fit();
  if(keepWave){
    const number=$('wave').value.split('-')[0];
    if(stage>=0)hint('第 '+number+' 波关联 '+D.stages[stage].n+'。显示防区周边点位，具体生成由本局决定。',4800);
  }
}
function fit(){
  if(!D)return;
  if(stage>=0){
    const a=D.stages[stage];
    let pts=D.points.filter(p=>inStage(p)&&onFloor(p.p)&&p.k!=='zone'&&distance(p.p,a.at)<195).map(p=>p.p);
    if(!pts.length)pts=[a.at];
    surface.fit(pts);
  }else if(surface.level!==-1){
    const pts=G.centers.filter((p,i)=>G.layers[i]===surface.level);
    surface.fit(pts);
  }else{
    const extras=D.points.filter(p=>['entry','swarm','tower'].includes(p.k)).map(p=>p.p);
    surface.fit(G.t.vertices.concat(extras));
  }
  draw(true);
}
function setLevel(l){
  scenic?.leave();
  surface.level=l;$('floors').value=String(l);
  if(selected&&!onFloor(selected.p))closeCard();
  refreshFilters();fit();
}
function layers(){
  $('layers').replaceChildren();
  for(const [group,color]of Object.entries(db.colors)){
    const keys=Object.keys(db.types).filter(k=>type(k)[0]===group&&D.stats.categories[k]);
    if(!keys.length)continue;
    const node=document.createElement('div');
    node.className='group';
    node.style.setProperty('--color',color);
    node.innerHTML='<div class="row"><button aria-expanded="false"><span class="swatch">'+type(keys[0])[2]+'</span>'+group+' <span class="chev">›</span></button><span class="num"></span><input class="allGroup" type="checkbox" aria-label="'+group+'"></div><div class="children" hidden>'+
      keys.map(k=>'<div class="row"><label><span class="swatch">'+type(k)[2]+'</span>'+type(k)[1]+'<span class="num" style="margin-left:auto" data-total="'+k+'"></span><input type="checkbox" data-type="'+k+'"></label></div>').join('')+'</div>';
    const btn=node.querySelector('button'),child=node.querySelector('.children');
    btn.onclick=()=>{child.hidden=!child.hidden;btn.setAttribute('aria-expanded',!child.hidden);node.classList.toggle('expanded',!child.hidden);};
    node.querySelector('.allGroup').onchange=e=>{
      keys.forEach(k=>e.target.checked?shown.add(k):shown.delete(k));refreshFilters();
    };
    node.querySelectorAll('input[data-type]').forEach(input=>input.onchange=()=>{input.checked?shown.add(input.dataset.type):shown.delete(input.dataset.type);refreshFilters();});
    $('layers').append(node);
  }
  $('tracks').innerHTML=Object.entries(legend).map(([k,[name,col]])=>'<label class="track"><i class="'+(k==='attack'?'dashed':'')+'" style="--track:'+col+'"></i>'+name+'<input type="checkbox" data-track="'+k+'"></label>').join('');
  all('[data-track]').forEach(input=>{
    input.checked=tracks.has(input.dataset.track);
    input.onchange=()=>{input.checked?tracks.add(input.dataset.track):tracks.delete(input.dataset.track);draw();};
  });
  refreshFilters();
}
function refreshFilters(){
  const counts={};
  currentItems=[];
  for(const p of D.points){
    if(!inStage(p)||surface.level>=0&&surface.level!==p.level)continue;
    counts[p.k]=(counts[p.k]||0)+1;
    if(shown.has(p.k))currentItems.push(p);
  }
  if(selected&&!shown.has(selected.k))closeCard();
  for(const group of all('.group')){
    let n=0,visible=0;
    const inputs=Array.from(group.querySelectorAll('[data-type]'));
    for(const input of inputs){
      const k=input.dataset.type,total=counts[k]||0;n+=total;
      input.checked=shown.has(k);
      if(input.checked)visible++;
      group.querySelector('[data-total="'+k+'"]').textContent=total;
    }
    group.querySelector('.num').textContent=n;
    const box=group.querySelector('.allGroup');
    box.checked=visible===inputs.length;
    box.indeterminate=visible>0&&!box.checked;
  }
  draw();
}
function showTypes(set){shown=new Set(set);refreshFilters();}
function clearSearch(){
  $('find').value='';$('clearFind').hidden=true;$('results').hidden=true;
}
function find(){
  const query=$('find').value.toLowerCase().trim();
  $('clearFind').hidden=!query;$('results').hidden=!query;
  if(!query||!D)return;
  const terms=query.split(/\s+/);
  const hits=D.points.filter(p=>terms.every(w=>p.words.includes(w)||p.pool.includes(w)));
  const pools=hits.some(p=>!terms.every(w=>p.words.includes(w))&&p.pool);
  hits.sort((a,b)=>Number(b.id.toLowerCase()===query)-Number(a.id.toLowerCase()===query)||Number(inStage(b))-Number(inStage(a)));
  $('results').innerHTML='<small>全图匹配 '+hits.length+' 项'+(pools?' · 含通用武器池候选，非固定掉落':'')+'</small>'+hitList(hits,250);
}
function hitList(hits,count){
  return hits.slice(0,count).map(p=>'<button class="hit" data-point="'+p.id+'"><span style="color:'+tint(p.k)+'">'+escapeText(p.n)+'</span> · '+p.id+'<small>'+floorLabel(p.level)+'　'+escapeText(D.stages[p.stage].n)+'　'+STATES(p)+'</small></button>').join('')+(hits.length>count?'<small>输入更具体的名称或 ID 缩小范围</small>':'');
}
function showCard(html){
  marking=false;
  $('info').innerHTML=html;$('card').scrollTop=0;
  $('card').hidden=false;$('planner').hidden=true;$('field').classList.remove('route');$('navMode').classList.remove('active');
}
function closeCard(){
  selected=null;$('card').hidden=true;
  editing=false;$('passMode').classList.remove('active');draw();
}
function brief(){
  if(!D)return;
  editing=false;$('passMode').classList.remove('active');selected=null;draw();
  menuClosed();
  let html='<h2>'+escapeText(D.meta.name)+'</h2><p>'+escapeText(D.meta.description)+'</p>';
  html+='<h3>'+(mode==='story'?'参考推进顺序':'基地与防区')+'</h3><p>节点按重生组和地标编排，编号用于导航。具体任务顺序和可用通道由当前游戏进度决定。</p>';
  D.stages.forEach((a,i)=>{
    const ns=Object.keys(a.waves);
    html+='<button class="hit" data-to="'+i+'">'+(i+1)+'　'+escapeText(a.n)+'<small>'+escapeText(a.tag)+(ns.length?' · 第 '+ns.join('、')+' 波':'')+'</small></button>';
  });
  if(D.gaps.length)html+='<h3>跨区断点</h3><p>'+D.gaps.map(([a,b])=>D.stages[a].n+' → '+D.stages[b].n).join('<br>')+'</p><p>以上区段没有完整的静态连接，可能涉及升降机、传送、脚本开门或单向移动。两端分开绘制。</p>';
  if(Object.keys(D.objectives).length)html+='<h3>脚本中的任务目标</h3><p>'+[...new Set(Object.values(D.objectives))].map(escapeText).join('　·　')+'</p>';
  if(D.specials.length)html+='<h3>脚本指定的特感与动态预设</h3><p>'+[...new Set(D.specials.map(e=>escapeText(e[0]+' / '+e[1])))].join('<br>')+'</p>';
  html+='<h3>数据范围</h3><p>场景点位按标签关联或就近划分。波次仅列有明确编号的防区处理节点。高度分带以导航面为准。</p><code>'+escapeText(D.scenario)+'</code>';
  showCard(html);
}
function details(p,focus=true){
  if(focus)scenic?.leave();
  editing=false;$('passMode').classList.remove('active');
  clearSearch();menuClosed();
  if(!inStage(p)){stage=-1;$('wave').value='';updateStage();}
  if(focus){
    surface.level=p.level;$('floors').value=String(p.level);
    surface.center=[...p.p];surface.zoom=Math.max(surface.zoom,Math.min(14,surface.w/38));
    if(!mobile())surface.pan(-Math.min(160,surface.w*.16),0);
    else surface.pan(0,-surface.h*.18);
  }
  shown.add(p.k);selected=p;refreshFilters();
  const a=D.stages[p.stage];
  let html='<h2 style="color:'+tint(p.k)+'">'+escapeText(p.n)+'</h2><span class="badge">'+p.id+'</span><span class="badge">'+STATES(p)+'</span><span class="badge">'+floorLabel(p.level)+'</span>';
  html+='<dl><dt>所属区域</dt><dd>'+escapeText(a.n)+' · '+({near:'空间邻近',tag:'重生标签',sector:'防区标记'})[p.association]+'</dd><dt>坐标 / m</dt><dd>'+coord(p.p)+'</dd>';
  if(p.area)html+='<dt>覆盖高度</dt><dd>'+p.area[0].toFixed(1)+' ~ '+(p.area[0]+p.area[1]).toFixed(1)+' m</dd>';
  if(p.movement)html+='<dt>动作</dt><dd>'+escapeText(moves[p.movement]||p.movement)+'</dd>';
  if(p.variable)html+='<dt>通行状态</dt><dd>按本局现场设置</dd>';
  if(p.rise)html+='<dt>局部高差</dt><dd>'+p.rise+' m</dd>';
  if(p.config)for(const [key,v]of Object.entries(p.config))html+='<dt>'+({zombiesAmount:'配置数量',sittingZombiesPercent:'坐姿 %',standingZombiesPercent:'站姿 %'})[key]+'</dt><dd>'+escapeText(v)+'</dd>';
  html+='</dl>';
  if(p.state==='group')html+='<p>属于检查点补给组。多个候选位按需求分配。</p>';
  if(p.variable)html+=passageTools(passages.find(g=>g.id===p.id));
  const note=p.shop?'商店购买后的物资生成候选，请与商店交互区区分。':conditions[p.k]||(p.state==='candidate'||p.state==='group'?'由奖励系统或脚本选择，实际启用受关卡、难度和队伍补给状况影响。':p.state==='event'?'需要对应任务、部署或脚本事件。':'位置来自本机关卡资源。');
  html+='<p>'+note+'</p>';
  if(p.init!==undefined)html+='<p>场景初始化生成标志　'+(p.init?'开启':'关闭')+'</p>';
  if(p.k==='start'&&a.ids.includes(p.id))html+='<p>参考节点 '+(p.stage+1)+' · '+escapeText(a.n)+'。本局开关门只改变可选路径，节点位置保留。</p>';
  if(db.pools[p.k]){
    html+='<h3>本类通用物品池</h3><p>这是奖励系统的候选库，具体等级取决于当前区域和生成请求。</p>';
    for(const [key,list]of Object.entries(db.pools[p.k])){
      if(key==='rare'){
        const items=list.filter(item=>!item.levels.includes(D.meta.id));
        if(items.length)html+='<h3>稀有候选</h3><p>'+items.map(r=>escapeText(r.name)+'　权重字段 '+r.chance+' · 上限 '+r.limit).join('<br>')+'</p><small>原字段 spawnChance，不能直接作为点位概率。</small>';
      }else if(list.length)html+='<p>'+escapeText(key)+'　'+list.map(escapeText).join('、')+'</p>';
    }
  }
  if(p.state==='dynamic')html+='<p>全局动态系统的观察半径 '+db.dynamic.observeRadius+' m，盲区半径 '+db.dynamic.blindZoneRadius+' m。该范围与区域多边形分别判定。</p>';
  if(p.events?.length)html+='<h3>脚本引用</h3><code>'+p.events.slice(0,5).map(escapeText).join('<br>')+'</code>';
  html+='<h3>场景来源</h3><code>'+escapeText(D.meta.id+' / '+p.src)+'<br>'+escapeText(p.cls)+'<br>'+p.tag.map(escapeText).join(' · ')+'</code>';
  html+='<div class="line"><button data-set="start">设为起点</button><button data-set="via">途经</button><button data-set="end">设为终点</button></div>';
  showCard(html);draw(true);
}

function draw(map=false){
  dirty=dirty||map;
  if(frame===null)frame=requestAnimationFrame(paint);
}
function path(c,pts,color,width,dash=[],arrow=false){
  if(pts.length<2)return;
  const points=pts.map(p=>surface.screen(p));
  c.lineJoin='round';c.lineCap='round';
  function stroke(w,col,pattern){
    c.lineWidth=w;c.strokeStyle=col;c.setLineDash(pattern);c.beginPath();
    for(let i=0;i<points.length;i++){
      const [x,y]=points[i];
      if(i===0||surface.level>=0&&(!onFloor(pts[i-1])||!onFloor(pts[i])))c.moveTo(x,y);
      else c.lineTo(x,y);
    }
    c.stroke();
  }
  stroke(width+2.1,'#07131bd9',dash);stroke(width,color,dash);c.setLineDash([]);
  if(arrow){
    let span=0;
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1];
      if(!onFloor(pts[i-1])||!onFloor(pts[i]))continue;
      const step=Math.hypot(dx,dy);
      span+=step;
      if((span<77 && points.length>2)||step<2)continue;
      span=0;
      const x=a[0]+dx*.65,y=a[1]+dy*.65;
      c.save();c.translate(x,y);c.rotate(Math.atan2(dy,dx));c.beginPath();
      c.moveTo(6,0);c.lineTo(-4,-4.5);c.lineTo(-2,0);c.lineTo(-4,4.5);c.closePath();
      c.fillStyle=color;c.strokeStyle='#08121d';c.lineWidth=2;c.stroke();c.fill();c.restore();
    }
  }
}
function paintArea(c,p,force){
  const [bottom,height,values]=p.area;
  const color=tint(p.k);
  c.fillStyle=color+(force?'44':'14');c.strokeStyle=color+(force?'ce':'40');c.lineWidth=force?1.65:.65;
  c.beginPath();
  for(let i=0;i<values.length;i+=6){
    for(let j=0;j<6;j+=2){
      const [x,y]=surface.screen([values[i+j],bottom,values[i+j+1]]);
      if(j===0)c.moveTo(x,y);else c.lineTo(x,y);
    }
    c.closePath();
  }
  c.fill();c.stroke();
}
const priority=['exit','shop','check','fight','doc','breach','med','tower','entry','goal','ammo','heavy','bag','start'];
function groupMarkers(){
  const size=limit(51-surface.zoom*1.25,24,48);
  const cells=new Map();
  const projected=[];
  for(const p of currentItems){
    if(p===selected)continue;
    const [x,y]=surface.screen(p.p);
    if(currentItems.length>60&&surface.zoom<10&&tracks.has('main')&&D.stages.some((a,i)=>{
      if(stage>=0&&i!==stage&&i!==stage+1||!onFloor(a.at))return false;
      const [ax,ay]=surface.screen(a.at);
      return Math.hypot(ax-x,ay-y)<23;
    }))continue;
    if(x<-15||y<-15||x>surface.w+15||y>surface.h+15)continue;
    const rank=priority.indexOf(p.k);
    projected.push({x,y,p,rank:rank<0?30:rank});
  }
  projected.sort((a,b)=>a.rank-b.rank);
  const bins=[];
  for(const {x,y,p}of projected){
    const gx=Math.floor(x/size),gy=Math.floor(y/size);
    let group=null;
    for(let i=gx-1;i<=gx+1&&!group;i++)for(let j=gy-1;j<=gy+1&&!group;j++){
      const g=cells.get(i+','+j);
      if(g&&Math.hypot(x-g.x,y-g.y)<size*.84)group=g;
    }
    if(group){group.items.push(p);continue;}
    const g={x,y,items:[p]};cells.set(gx+','+gy,g);bins.push(g);
  }
  return bins;
}
function symbol(c,x,y,text,color,r,cluster=false){
  c.fillStyle=cluster?'#122531':color;
  c.strokeStyle=cluster?color:'#0a1b27';c.lineWidth=cluster?1.7:1.9;
  c.beginPath();
  if(cluster)c.arc(x,y,r,0,Math.PI*2);
  else c.roundRect(x-r,y-r,2*r,2*r,4);
  c.fill();c.stroke();
  c.fillStyle=cluster?'#f3fafb':'#101d28';
  c.font='bold '+(cluster?Math.min(12,r):Math.round(r*1.21))+'px "Microsoft YaHei", sans-serif';
  c.textAlign='center';c.textBaseline='middle';c.fillText(text,x,y+.5);
}
function zoneMarker(c,a,i,manual=false){
  const [x,y]=surface.screen(a.at);
  if(x<-15||x>surface.w+15||y<-15||y>surface.h+15)return;
  const r=manual?13:stage===i?15:12;
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);
  c.fillStyle=manual?'#78d6ff':'#68e8c7';
  c.strokeStyle='#0c2b2f';c.lineWidth=3;c.fill();c.stroke();
  c.fillStyle='#092123';c.font='bold 13px Consolas, Arial';c.textAlign='center';c.textBaseline='middle';
  c.fillText(manual?a.n:i+1,x,y+.4);
  if(!manual){
    markers.push({x,y,stage:i});
    if(stage===i||surface.zoom>5.3||mode!=='story'){
      c.font='600 12px "Microsoft YaHei"';c.lineWidth=4;c.strokeStyle='#09141e';c.fillStyle='#e8fffa';
      c.strokeText(a.n,x,y+24);c.fillText(a.n,x,y+24);
    }
  }
}
function overlay(c){
  markers=[];
  for(const p of currentItems)if(p.area&&p!==selected)paintArea(c,p,false);
  if(selected?.area)paintArea(c,selected,true);
  for(const r of currentRoutes){
    const k=pathKey(r);
    if(!tracks.has(k)||stage>=0&&!r.stages.includes(stage))continue;
    const alt=r.conditional;
    path(c,r.pts,alt?'#ffc06c':legend[k][1],k==='main'?3:2,k==='attack'?[6,6]:alt?[7,4]:k==='supply'?[4,3]:[],k==='main'||k==='attack');
    if(r.k==='partial'){
      const A=D.stages[r.stages[0]].at;
      const p=distance(A,r.pts[0])<1?r.pts.at(-1):r.pts[0];
      if(onFloor(p)){const [x,y]=surface.screen(p);symbol(c,x,y,'∥','#ffc472',8);}
    }
  }
  for(const g of passages){
    if(!onFloor(g.p)||g.state==='unknown'&&!editing)continue;
    const [x,y]=surface.screen(g.p);
    c.beginPath();c.arc(x,y,Math.max(10,g.radius*surface.zoom),0,Math.PI*2);
    c.strokeStyle=g.state==='closed'?'#ff7263':g.state==='open'?'#84ffaf':'#f5c66c';
    c.lineWidth=2;c.stroke();
  }
  const bins=groupMarkers();
  for(const g of bins){
    const p=g.items[0],group=g.items.length>1;
    symbol(c,g.x,g.y,group?g.items.length:type(p.k)[2],tint(p.k),group?12:10,group);
    markers.push(g);
  }
  if(tracks.has('main'))D.stages.forEach((a,i)=>{
    if(onFloor(a.at)&&(stage<0||i===stage||i===stage+1))zoneMarker(c,a,i);
  });
  for(const route of custom){
    path(c,route.pts,'#98e6ff',4,[],false);
    for(const edge of route.steps)if(edge.kind)path(c,edge.via,edge.optional||edge.gate?'#ffb547':'#bbffdf',4,[4,3],true);
  }
  for(const [idx,a] of [start,...via,end].entries())if(a&&onFloor(a.p)){
    zoneMarker(c,{at:a.p,n:idx===0?'A':idx===via.length+1?'B':String(idx)},idx,true);
  }
  for(const g of passages){
    if(!onFloor(g.p)||g.state==='unknown'&&!editing)continue;
    const [x,y]=surface.screen(g.p);
    symbol(c,x,y,g.state==='closed'?'×':g.state==='open'?'✓':'?',g.state==='closed'?'#ff756e':g.state==='open'?'#77ffb8':'#ffd27d',9);
    markers.push({x,y,gate:g});
  }
  if(selected){
    const [x,y]=surface.screen(selected.p);
    c.strokeStyle=tint(selected.k);c.lineWidth=2;
    c.beginPath();c.arc(x,y,20,0,2*Math.PI);c.stroke();
    symbol(c,x,y,type(selected.k)[2],tint(selected.k),13);
    markers.push({x,y,items:[selected]});
  }
}
function scaleLength(){
  const target=100/surface.zoom;
  const step=10**Math.floor(Math.log10(target));
  return [1,2,5,10].map(k=>k*step).reverse().find(k=>k<=target)||step;
}
function paint(){
  frame=null;
  if(!D)return;
  if(dirty){surface.direction();if(scenic)scenic.render();else surface.draw();dirty=false;}
  mapLinks.update();
  const dpr=surface.dpr;
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,surface.w,surface.h);
  if(scenic)scenic.overlay(ctx);else overlay(ctx);
  const scale=scaleLength();
  $('bar').firstElementChild.style.width=(scale*surface.zoom)+'px';
  $('bar').lastElementChild.textContent=+scale.toFixed(1)+' m';
  $('compass').lastElementChild.style.transform='rotate('+surface.yaw+'rad)';
  $('amount').textContent='已筛选 '+currentItems.length+' / '+D.points.length;
}
function resize(){
  const rect=$('field').getBoundingClientRect();
  surface.resize(rect.width,rect.height,pixelRatio());
  ink.width=surface.flat.width;ink.height=surface.flat.height;draw(true);
}
function setDim(dim){
  scenic?.leave();
  surface.pitch=dim===3?.8:0;
  $('fadeBox').hidden=$('pitchButtons').hidden=dim===2;
  all('#dimensions button').forEach(b=>b.classList.toggle('active',+b.dataset.dim===dim));
  surface.direction();
  if(!selected&&!start&&stage<0)fit();else draw(true);
}
function pickMode(which){
  pick=which;
  all('[data-pick]').forEach(btn=>btn.classList.toggle('active',btn.dataset.pick===pick));
  $('prompt').textContent='在可走地面或点位上选择'+({start:'起点',via:'途经点',end:'终点'})[pick]+'。';
}
function planner(flag){
  $('planner').hidden=!flag;
  $('field').classList.toggle('route',flag);
  $('navMode').classList.toggle('active',flag);
  if(flag){marking=false;closeCard();pickMode(start?'end':'start');}
}
function routeNodes(){return [start,...via,end];}
function remember(){past.push({start,end,via:[...via]});if(past.length>50)past.shift();}
function recalc(){
  custom=[];unreachable=[];
  const nodes=routeNodes();let message='';
  $('steps').innerHTML=nodes.map((n,i)=>n?'<div><span>'+(i===0?'A':i===nodes.length-1?'B':'途经 '+i)+'　'+escapeText(n.label||coord(n.p))+' · '+floorLabel(G.floor(n.p[1]))+'</span><button data-remove="'+i+'">×</button></div>':'').join('');
  for(let i=0;i+1<nodes.length;i++){
    if(!nodes[i]||!nodes[i+1])continue;
    const r=G.route(nodes[i],nodes[i+1],{moves:$('moves').checked,doors:$('doors').checked});
    if(r)custom.push(r);
    else unreachable.push((i+1)+' → '+(i+2));
  }
  if(custom.length){
    const steps=custom.flatMap(r=>r.steps.filter(e=>e.kind||e.gates?.length));
    const floors=[...new Set(custom.flatMap(r=>r.pts.map(p=>floorLabel(G.floor(p[1])))))];
    message=(unreachable.length?'已连通部分 ':'沿导航面约 ')+custom.reduce((s,x)=>s+x.length,0).toFixed(1)+' m · '+floors.join(' / ');
    if(steps.length)message+='<br>'+[...new Set(steps.map(e=>(moves[e.kind]||e.kind||'通道')+(e.gates?.some(g=>g.state==='unknown')?'（待确认）':'')))].join('、');
    if(steps.some(s=>s.optional))message+='<br>含机动候选，请结合角色动作和任务进度判断。';
  }
  if(unreachable.length)message+='<br>未连通的节点 '+unreachable.join('、')+'。检查楼层、门禁或跨区转场。';
  $('routeInfo').innerHTML=message;
  draw();
}
function clearRoute(){
  start=end=null;via=[];past=[];custom=[];unreachable=[];
  $('steps').innerHTML='';$('routeInfo').textContent='';$('moves').checked=false;$('doors').checked=false;
  pickMode('start');
}
function addWaypoint(point,which=pick){
  if(!point){hint('附近没有可确认的行走面。请选楼层后点击浅色地面。');return;}
  remember();
  if(which==='start'){start=point;pickMode('end');}
  if(which==='end'){end=point;if(!start)pickMode('start');}
  if(which==='via')via.push(point);
  recalc();
}
function pickPOI(p,which){
  const node=G.project(p.p,-1,5);
  if(node)node.label=p.n+' · '+p.id;
  planner(true);addWaypoint(node,which);
}
function atPointer(x,y){
  for(let j=markers.length-1;j>=0;j--){
    const g=markers[j];
    if(Math.hypot(g.x-x,g.y-y)<15)return g;
  }
  return null;
}
function activate(x,y){
  if(scenic?.activate(x,y))return;
  if(!D)return;
  const g=atPointer(x,y);
  if(marking){
    const where=surface.pick(x,y);
    if(!where){hint('请选择想封闭的可走地面。');return;}
    makeBarrier(where);return;
  }
  if(g?.gate&&$('planner').hidden){gatePanel(g.gate);return;}
  if(!$('planner').hidden){
    if(g?.items?.length===1){pickPOI(g.items[0],pick);return;}
    if(g?.stage!==undefined){
      const st=D.stages[g.stage];
      if(st.surface!==undefined)addWaypoint({id:st.surface,p:st.at,label:st.n});
      else hint('此节点附近未匹配到可行走面。');
      return;
    }
    addWaypoint(surface.pick(x,y));return;
  }
  if(g?.stage!==undefined){chooseStage(g.stage);return;}
  if(!g){closeCard();return;}
  if(g.items.length===1){details(g.items[0]);return;}
  if(surface.zoom<23){
    surface.pan(surface.w/2-x,surface.h/2-y-20);
    surface.scale(2.4);draw(true);
  }else{
    showCard('<h2>附近 '+g.items.length+' 个标记</h2>'+hitList(g.items,g.items.length));
  }
}
function hoverAt(x,y){
  const g=atPointer(x,y);
  const p=surface.at(x,y,surface.level<0?surface.center[1]:D.levels[surface.level].ref);
  $('pos').textContent=(surface.pitch?'投影 ':'')+'X '+p[0].toFixed(1)+'　Z '+p[2].toFixed(1);
  const tip=$('tip');tip.hidden=!g;
  $('field').style.cursor=g?'pointer':$('planner').hidden?'grab':'crosshair';
  if(g){
    const a=g.items?.[0];
    tip.textContent=g.gate?g.gate.name+' · '+gateLabels[g.gate.state]:a?(g.items.length>1?g.items.length+' 个标记 · '+[...new Set(g.items.map(p=>p.n))].slice(0,3).join('、'):a.n+' · '+a.id+' · '+floorLabel(a.level)):D.stages[g.stage].n;
    tip.style.left=Math.max(4,Math.min(x+16,surface.w-tip.offsetWidth-6))+'px';
    tip.style.top=Math.max(4,y-tip.offsetHeight-12)+'px';
  }
}
function xy(ev){
  const r=$('field').getBoundingClientRect();
  return [ev.clientX-r.left,ev.clientY-r.top];
}
function movePointer(e){
  if(!D)return;
  const [x,y]=xy(e);
  if(scenic?.eye){scenic.move(e,x,y);return;}
  if(!pointerList.has(e.pointerId)){hoverAt(x,y);return;}
  const p=pointerList.get(e.pointerId);
  const dx=x-p.x,dy=y-p.y;
  if(Math.hypot(x-p.startX,y-p.startY)>4)p.dragged=true;
  if(pointerList.size>1){
    const other=Array.from(pointerList.values()).find(v=>v!==p);
    const old=Math.hypot(other.x-p.x,other.y-p.y);
    if(old>4)surface.scale(Math.hypot(other.x-x,other.y-y)/old,(x+other.x)/2,(y+other.y)/2);
    p.dragged=other.dragged=true;
  }else if(p.rotate){
    surface.yaw+=dx*.008;
    if(surface.pitch)surface.pitch=limit(surface.pitch+dy*.006,.2,1.24);
    surface.direction();
  }else surface.pan(dx,dy);
  p.x=x;p.y=y;
  $('tip').hidden=true;draw(true);
}
function savePNG(){
  if(scenic?.useColor){scenic.save();return;}
  if(!D)return;
  const original=surface.dpr;
  const px=Math.min(4,Math.max(2,3200/surface.w),6400/Math.max(surface.w,surface.h));
  try{
    surface.resize(surface.w,surface.h,px);surface.draw();
    const out=document.createElement('canvas');
    out.width=surface.flat.width;out.height=surface.flat.height;
    const c=out.getContext('2d');
    c.drawImage(surface.space.hidden?surface.flat:surface.space,0,0);
    c.scale(px,px);overlay(c);
    const w=surface.w,h=surface.h;
    if(custom.length||roundSummary){
      c.fillStyle='#0d1822e8';c.fillRect(0,h-62,w,28);
      c.textAlign='left';c.font='bold 12px "Microsoft YaHei"';c.fillStyle='#acf6ff';
      const customText=custom.length?'自选路线　'+custom.reduce((s,r)=>s+r.length,0).toFixed(1)+' m'+(unreachable.length?'　存在未连通分段':''):'';
      c.fillText([customText,roundSummary].filter(Boolean).join('　/　'),15,h-48,w-30);
    }
    c.fillStyle='#0d1822f5';c.fillRect(0,0,w,48);c.fillRect(0,h-34,w,34);
    c.fillStyle='#eff9f9';c.textAlign='left';c.font='bold 15px "Microsoft YaHei"';
    c.fillText('WWZ  /  '+D.meta.city+' · '+D.meta.name,13,19,w-30);
    c.font='11px "Microsoft YaHei"';c.fillStyle='#c0d4df';
    c.fillText((surface.pitch?'3D':'2D')+'   '+$('floors').selectedOptions[0].textContent+'   '+(stage<0?'全部区域':D.stages[stage].n)+'   Build '+db.build+' · 本局通道已设 '+passages.filter(g=>g.state!=='unknown').length,13,37,w-22);
    const s=scaleLength();
    c.strokeStyle='#ffffff';c.lineWidth=1.5;c.beginPath();c.moveTo(16,h-19);c.lineTo(16,h-14);c.lineTo(16+s*surface.zoom,h-14);c.lineTo(16+s*surface.zoom,h-19);c.stroke();
    c.fillText(+s.toFixed(2)+' m',26+s*surface.zoom,h-15);
    c.textAlign='right';c.fillText('编号 · 参考节点　虚线 · 条件通行或来向推定　数字圆点 · 聚合',w-12,h-15,Math.max(100,w-185));
    out.toBlob(blob=>{
      if(!blob){hint('导出图像失败，请缩小窗口重试。');return;}
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=D.meta.name+'_'+(surface.pitch?'3D':'2D')+'_'+(surface.level<0?'全层':floorLabel(surface.level))+'.png';a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      hint('已生成 '+out.width+' × '+out.height+' PNG');
    },'image/png');
  }finally{surface.resize(surface.w,surface.h,original);draw(true);}
}

function wire(){
  $('build').textContent=db.build;
  $('menu').onclick=()=>document.body.classList.toggle('open');
  $('help').onclick=()=>$('manual').showModal();
  document.querySelector('.dismiss').onclick=()=>$('manual').close();
  $('retryMap').onclick=()=>loadLevel(requested);
  $('level').onchange=e=>loadLevel(e.target.value);
  $('previous').onclick=()=>{if($('level').selectedIndex>0){$('level').selectedIndex--;loadLevel($('level').value);}};
  $('next').onclick=()=>{if($('level').selectedIndex<$('level').length-1){$('level').selectedIndex++;loadLevel($('level').value);}};
  all('#modes button').forEach(b=>b.onclick=()=>matchMode(b.dataset.mode));
  all('#dimensions button').forEach(b=>b.onclick=()=>setDim(+b.dataset.dim));
  $('floors').onchange=()=>setLevel(+$('floors').value);
  $('stages').onclick=e=>{
    const btn=e.target.closest('[data-stage]');
    if(btn)chooseStage(+btn.dataset.stage);
  };
  $('wave').onchange=()=>chooseStage($('wave').value?+$('wave').value.split('-')[1]:-1,true);
  $('find').oninput=find;
  $('find').onkeydown=e=>{if(e.key==='Enter')$('results').querySelector('button')?.click();};
  $('find').onfocus=find;
  $('clearFind').onclick=clearSearch;
  $('mission').onclick=brief;
  $('passMode').onclick=()=>{
    if(marking){marking=false;$('field').classList.remove('route');hint('已取消封路');return;}
    if(editing){closeCard();return;}
    gatePanel();
  };
  $('closeCard').onclick=closeCard;
  $('showAll').onclick=()=>showTypes(Object.keys(db.types));
  $('hideAll').onclick=()=>showTypes([]);
  $('default').onclick=()=>{tracks=new Set(['main','attack']);shown=new Set(defaults);layers();};
  $('export').onclick=savePNG;
  $('fade').oninput=e=>{surface.fade=+e.target.value/100;draw(true);};
  $('resetView').onclick=()=>{surface.yaw=0;chooseStage(-1);};
  $('plus').onclick=()=>{surface.scale(1.45);draw(true);};
  $('minus').onclick=()=>{surface.scale(1/1.45);draw(true);};
  $('compass').onclick=()=>{surface.yaw=0;draw(true);};
  $('rotL').onclick=()=>{surface.yaw-=Math.PI/6;draw(true);};
  $('rotR').onclick=()=>{surface.yaw+=Math.PI/6;draw(true);};
  $('pitchUp').onclick=()=>{surface.pitch=limit(surface.pitch+.13,.2,1.24);draw(true);};
  $('pitchDown').onclick=()=>{surface.pitch=limit(surface.pitch-.13,.2,1.24);draw(true);};
  $('navMode').onclick=()=>planner($('planner').hidden);
  $('closePlanner').onclick=()=>planner(false);
  $('moves').onchange=$('doors').onchange=recalc;
  all('[data-pick]').forEach(b=>b.onclick=()=>pickMode(b.dataset.pick));
  $('undo').onclick=()=>{
    if(past.length){const prev=past.pop();start=prev.start;end=prev.end;via=prev.via;recalc();pickMode(start?'end':'start');}
  };
  $('reverse').onclick=()=>{remember();[start,end]=[end,start];via.reverse();recalc();};
  $('clearRoute').onclick=()=>{clearRoute();draw();};
  document.addEventListener('click',e=>{
    const hit=e.target.closest('[data-point]');
    if(hit)details(D.points.find(p=>p.id===hit.dataset.point));
    const zone=e.target.closest('[data-to]');
    if(zone)chooseStage(+zone.dataset.to);
    const gate=e.target.closest('[data-gate]');
    if(gate){
      const g=passages.find(v=>v.id===gate.dataset.gate);
      if(gate.dataset.value)changeGate(g,gate.dataset.value);
      else gatePanel(g);
    }
    const set=e.target.closest('[data-set]');
    if(set&&selected)pickPOI(selected,set.dataset.set);
    const rm=e.target.closest('[data-remove]');
    if(rm){
      remember();
      const n=+rm.dataset.remove;
      if(n===0)start=null;else if(n===via.length+1)end=null;else via.splice(n-1,1);
      recalc();pickMode(start?'end':'start');
    }
    if(!e.target.closest('.selectmap'))$('results').hidden=true;
  });
  const field=$('field');
  field.oncontextmenu=e=>e.preventDefault();
  field.onwheel=e=>{
    if(scenic?.eye){e.preventDefault();return;}
    e.preventDefault();if(!D)return;
    surface.scale(Math.exp(-limit(e.deltaY,-240,240)*.0021),...xy(e));draw(true);
  };
  field.onpointerdown=e=>{
    if(document.body.classList.contains('open')){menuClosed();return;}
    const [x,y]=xy(e);field.setPointerCapture(e.pointerId);
    pointerList.set(e.pointerId,{x,y,startX:x,startY:y,dragged:false,rotate:e.button===2||e.altKey});
  };
  field.onpointermove=movePointer;
  field.onpointerup=e=>{
    const p=pointerList.get(e.pointerId);pointerList.delete(e.pointerId);
    if(p&&!p.dragged&&!p.rotate)activate(...xy(e));
  };
  field.onpointercancel=e=>pointerList.delete(e.pointerId);
  field.onpointerleave=()=>$('tip').hidden=true;
  window.addEventListener('keydown',e=>{
    if(scenic?.key(e))return;
    if(e.key==='Escape'){marking=false;closeCard();menuClosed();planner(false);clearSearch();}
    if(!D||$('manual').open||e.target.closest('input,select'))return;
    if(e.key==='+'||e.key==='=')$('plus').click();
    if(e.key==='-')$('minus').click();
    if(e.key==='Home')$('resetView').click();
    if(e.key==='2'||e.key==='3')setDim(+e.key);
    if(e.key==='/'){e.preventDefault();if(mobile())document.body.classList.add('open');$('find').focus();}
  });
  window.addEventListener('hashchange',()=>{
    const m=db.maps.find(x=>x.id===location.hash.slice(1));
    if(m&&m.id!==requested)matchMode(m.mode,m.id);
  });
  new ResizeObserver(()=>{if(D){resize();if(mobile()&&!start&&!selected)fit();}}).observe(field);
}
const first=db.maps.find(x=>x.id===mapLinks.firstId)||db.maps[0];


const gateLabels={unknown:'未知',open:'开启',closed:'关闭'};
function bindGate(g,pairs){
  for(const [a,b] of pairs){
    const edge=G.edges[a].find(it=>it.j===b);
    if(!edge)continue;
    if(!edge.gates)edge.gates=[];
    edge.gates.push(g);
    g.pairs.push([a,b]);
  }
}
function initPassages(){
  G.blocked=new Set();
  passages=[];currentRoutes=D.routes;
  for(const p of D.points.filter(p=>p.variable)){
    const g={id:p.id,name:p.n,p:p.p,stage:p.stage,state:'unknown',radius:p.radius,direct:p.direct,tag:p.tag[0]||p.src,pairs:[]};
    bindGate(g,p.edges);
    passages.push(g);
  }
  $('passMode').textContent='本局通道';
}
function makeBarrier(where,restoring=false){
  const id='B'+(1+passages.filter(g=>g.manual).length);
  const g={id,name:'手动封路',manual:true,face:where.id,p:where.p,state:'closed',stage:-1,radius:1.8,pairs:[]};
  const pairs=[];
  G.edges.forEach((edges,i)=>{
    for(const edge of edges)if(i===where.id||edge.j===where.id||edge.via.some(p=>distance(p,where.p)<g.radius))pairs.push([i,edge.j]);
  });
  bindGate(g,pairs);passages.push(g);marking=false;
  if(restoring)return g;
  $('field').classList.remove('route');changeGate(g,'closed');
}
function passageTools(g){
  if(!g)return '';
  return '<div class="gateOptions"><b>本局通道状态</b><div class="seg">'+Object.entries(gateLabels).map(([k,name])=>'<button data-gate="'+g.id+'" data-value="'+k+'" class="'+(g.state===k?'active':'')+'">'+name+'</button>').join('')+'</div>'+
    '<small>'+(g.direct?'含场景通行连接。':g.manual?'封闭所选导航面及附近连接。':'按相邻通行边估计影响范围。')+(g.pairs.length?'影响 '+g.pairs.length+' 条有向连接。':'未匹配通行边，状态仅作现场标注。')+'</small></div>';
}
function routeUpdate(quiet=false){
  scenic?.leave();
  let blocked=0,rerouted=0;
  G.blocked=new Set(passages.filter(g=>g.manual&&g.state==='closed').map(g=>g.face));
  currentRoutes=[];
  for(const line of D.routes){
    if(!line.faces){currentRoutes.push(line);continue;}
    const edges=line.faces.slice(1).map((face,i)=>G.edges[line.faces[i]].find(e=>e.j===face));
    const affected=edges.some(e=>e.gates?.some(g=>g.state==='closed')) || line.faces.some(i=>G.blocked.has(i));
    let steps=edges,pts=line.pts;
    if(affected){
      const start={id:line.faces[0],p:line.pts[0]},end={id:line.faces.at(-1),p:line.pts.at(-1)};
      const alt=G.route(start,end,{moves:true,doors:true});
      if(!alt){blocked++;continue;}
      steps=alt.steps;pts=alt.pts;rerouted++;
    }
    const conditional=steps.some(e=>e.optional||e.gates?.some(g=>g.state==='unknown')||e.gate&&!e.gates?.length);
    currentRoutes.push({...line,pts,conditional});
  }
  const changes=passages.filter(g=>g.state!=='unknown').length;
  $('passMode').textContent='本局通道'+(changes?' · '+changes:'');
  roundSummary=changes?'本局重算 · '+rerouted+' 段绕行 · '+blocked+' 段暂时不通':'';
  updateStage();recalc();draw();
  if(!quiet)hint('本局已重算 · '+rerouted+' 段绕行，'+blocked+' 段暂时不通。关键节点保留。',4000);
}
function changeGate(g,state){
  g.state=state;
  routeUpdate();
  if(selected?.id===g.id&&!editing)details(selected,false);
  else gatePanel(g,false);
}
function gatePanel(g,focus=true){
  if(!D)return;
  editing=true;selected=null;
  $('passMode').classList.add('active');
  if(g&&focus){
    surface.level=G.floor(g.p[1]);$('floors').value=String(surface.level);
    if(stage>=0&&stage!==g.stage){stage=-1;$('wave').value='';updateStage();}
    surface.center=[...g.p];surface.zoom=Math.max(10,surface.zoom);
    if(!mobile())surface.pan(-Math.min(150,surface.w*.18),0);
    else surface.pan(0,-surface.h*.18);
    refreshFilters();
  }
  let html='<h2>本局通道</h2><p>每局的门和障碍可能变化。按现场情况标记后，线路会绕开关闭的连接。未知通道在预设线上用虚线提示。</p>';
  if(g)html+='<h3>'+escapeText(g.name)+' · '+g.id+'</h3><small>'+coord(g.p)+' m</small><br><code>'+escapeText(g.tag||'本局自行设置')+'</code>'+passageTools(g);
  html+='<div class="line"><button id="blockHere">地图点选封路</button><button id="newRound">新局重置</button></div>';
  const list=passages.filter(p=>p.manual||stage<0||stage===p.stage);
  list.sort((a,b)=>Number(a.state==='unknown')-Number(b.state==='unknown')||b.pairs.length-a.pairs.length);
  html+='<h3>本区候选 · '+list.length+'</h3>'+list.map(a=>'<button class="hit" data-gate="'+a.id+'">'+a.name+' '+a.id+' · '+gateLabels[a.state]+'<small>'+(D.stages[a.stage]?.n||'自选')+'　'+floorLabel(G.floor(a.p[1]))+'　'+a.pairs.length+' 条连接</small></button>').join('');
  showCard(html);
  $('blockHere').onclick=()=>{closeCard();marking=true;$('field').classList.add('route');hint('点击需要避开的通行面，Esc 取消',5500);};
  $('newRound').onclick=()=>{
    for(const edges of G.edges)for(const edge of edges)delete edge.gates;
    initPassages();routeUpdate();gatePanel();
  };
  draw(true);
}
wire();
scenic?.wire();
mapLinks.wire();
matchMode(first.mode,first.id);
