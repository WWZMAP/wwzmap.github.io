'use strict';
const scenery=(()=>{
 let color=true,comparing=false,split=50,cam=null,picking=false,touring=false,playing=false,roads=[],track=0,travel=0;
 let keys=new Set(),tick=null,lastTime=0;
 const useColor=()=>color&&landscape.ready;
 const note=s=>$('lookNote').textContent=s;
 const aim=(a,b)=>Math.atan2(b[0]-a[0],a[2]-b[2]);
 function sync(){
   const eye=!!cam,available=landscape.ready;
   $('screen').classList.toggle('inEye',eye);
   $('screen').classList.toggle('scenic',useColor());
   $('plain').classList.toggle('active',!color);
   $('color').classList.toggle('active',color&&!eye&&!comparing);
   $('compare').classList.toggle('active',comparing&&!eye);
   $('compare').disabled=!available;
   $('screen').classList.toggle('comparing',comparing&&available&&!eye);
   $('splitLine').hidden=!comparing||!available||eye;
   $('walk').classList.toggle('active',eye);
   $('walk').disabled=$('playRoute').disabled=$('placeEye').disabled=!available;
   $('placeEye').classList.toggle('active',picking);
   $('placeEye').textContent=picking?'取消站位':'点选站位';
   $('field').classList.toggle('route',picking||marking||!$('planner').hidden);
   $('tour').hidden=!eye||!touring;
   $('eyeMenu').hidden=!eye;
   $('touchPad').hidden=!eye||!matchMedia('(pointer:coarse),(max-width:780px)').matches||$('clean').checked;
   $('go').textContent=playing?'暂停':'播放';
   $('toggleTour').textContent=touring?'自由走动':'沿线预览';
   $('hideHud').textContent=$('clean').checked?'显示标记':'纯景观';
   $('cutaway').disabled=eye||!color;
   $('clean').disabled=$('opacity').disabled=!color;
   for(const [i,btn] of all('[data-seat]').entries()){
     const a=window.wwzViews?.[D?.meta.id]?.[i];
     btn.disabled=!available||!a;
     if(a)btn.title=a.name+' · L'+a.level+' · '+Math.round((a.yaw*180/Math.PI+360)%360)+'°';
   }
   if(landscape.error)note(landscape.error+'。可继续查看战术地图，点击“彩色景观”重试。');
   else if(!available)note('正在载入本关景观，可先查看战术图。');
   else if(eye)note('拖动转向，WASD 移动，H 隐藏标记，Esc 返回。视高 1.65 m。');
   else if(picking)note('点击可走地面进入第一人称。多层重叠时先选高度。');
   else if(comparing)note('左侧战术，右侧景观。拖动分界线对照，双击居中。');
   else if(color)note('静态景观 · 暗区仅供辨向。楼层重叠时请选高度。');
   else note('在战术图上点选站位，可直接进入彩色景观。');
   draw(true);
 }
 function reset(){
   keys.clear();cam=null;picking=touring=playing=false;roads=[];sync();
 }
 function fallback(msg){
   comparing=color=false;reset();hint('已切换战术底图。'+msg,5000);
 }
 function leave(){
   if(!cam&&!picking)return;
   keys.clear();picking=touring=playing=false;cam=null;sync();
   $('pos').textContent='';$('tip').hidden=true;
 }
 function mapChoice(value,compare=false){
   leave();color=value;comparing=color&&compare;menuClosed();
   if(value&&landscape.error&&D&&requested===D.meta.id)landscape.start(requested);
   else sync();
 }
 function divider(){
   const grip=$('splitGrip');
   function set(value){
     split=limit(Math.round(value*10)/10,5,95);
     $('screen').style.setProperty('--split',split+'%');
     grip.setAttribute('aria-valuenow',String(Math.round(split)));
     grip.setAttribute('aria-valuetext','左侧战术地图占 '+Math.round(split)+'%');
   }
   grip.onpointerdown=e=>{
     e.preventDefault();grip.focus({preventScroll:true});grip.setPointerCapture(e.pointerId);
   };
   grip.onpointermove=e=>{
     if(!grip.hasPointerCapture(e.pointerId))return;
     const rect=$('field').getBoundingClientRect();
     set(100*(e.clientX-rect.left)/rect.width);
   };
   grip.ondblclick=()=>set(50);
   grip.onkeydown=e=>{
     const values={ArrowLeft:split-2,ArrowRight:split+2,Home:5,End:95,Enter:50};
     if(!Object.hasOwn(values,e.key))return;
     e.preventDefault();e.stopPropagation();set(values[e.key]);
   };
   set(split);
 }
 function render(){
   landscape.cv.hidden=!useColor();
   if(useColor()){
     if(comparing&&!cam)surface.draw();
     else surface.flat.hidden=surface.space.hidden=true;
     try{landscape.render(cam);}catch(e){console.error(e);fallback(e.message);}
   }else surface.draw();
 }
 function locate(){
   if(selected){
     const at=G.project(selected.p,-1,5);if(at)return at;
   }
   if(start)return start;
   const item=D.stages[Math.max(0,stage)];
   if(item.surface!=null&&(surface.level<0||G.layers[item.surface]===surface.level))return {id:item.surface,p:item.at};
   const matches=G.centers.map((p,id)=>({id,p})).filter(a=>!G.blocked.has(a.id)&&(surface.level<0||G.layers[a.id]===surface.level));
   matches.sort((a,b)=>distance(a.p,surface.center)-distance(b.p,surface.center));
   return matches[0];
 }
 function enter(at=locate(),angle=null){
   if(!landscape.ready)return;
   if(!at||G.blocked.has(at.id)){hint('请在未封闭的可走地面选站位。');return;}
   const p=at.p;
   if(angle==null){
     const near=currentRoutes.filter(r=>pathKey(r)==='main').flatMap(r=>[r.pts,[...r.pts].reverse()]).sort((a,b)=>distance(a[0],p)-distance(b[0],p))[0];
     const q=near?.find(v=>distance(v,p)>7);
     angle=q&&distance(near[0],p)<6?aim(p,q):-surface.yaw;
   }
   menuClosed();planner(false);closeCard();pointerList.clear();marking=picking=false;
   $('tip').hidden=true;
   cam={p:[...p],id:at.id,yaw:angle,pitch:-.105};
   color=true;playing=touring=false;sync();$('field').focus();
 }
 function activate(x,y){
   if(picking){
     const hit=surface.pick(x,y);
     if(hit)enter(hit);else hint('这里没有可确认的行走面，试试切换高度或放大。');
     return true;
   }
   if(!cam)return false;
   const g=atPointer(x,y);
   if(g?.gate){leave();gatePanel(g.gate);}
   else if(g?.items){leave();details(g.items[0]);}
   return true;
 }
 function move(e,x,y){
   const p=pointerList.get(e.pointerId);
   if(!p)return;
   const dx=x-p.x,dy=y-p.y;
   if(Math.hypot(x-p.startX,y-p.startY)>3)p.dragged=true;
   if(playing){playing=false;sync();}
   cam.yaw+=dx*.005;cam.pitch=limit(cam.pitch-dy*.0045,-1.38,1.38);
   p.x=x;p.y=y;draw(true);
 }
 function walk(dx,dz){
   const here=cam.id;
   if(here==null)return;
   const possible=[here,...G.edges[here].filter(e=>!e.kind&&!G.blocked.has(e.j)&&!e.gates?.some(g=>g.state==='closed')).map(e=>e.j)];
   for(const [u,v]of [[dx,dz],[dx,0],[0,dz]]){
     if(!u&&!v)continue;
     for(const id of possible){
       const poly=G.f[id],hit=MapGraph.hit(poly.map(p=>[p[0],p[2]]),cam.p[0]+u,cam.p[2]+v);
       if(!hit)continue;
       const q=MapGraph.world(poly,hit);
       if(Math.abs(cam.p[1]-q[1])>.58)continue;
       cam.id=id;cam.p=q;return;
     }
   }
 }
 function stopTour(){
   playing=touring=false;
   if(cam){
     const hit=G.project(cam.p,-1,3);
     if(hit){cam.p=hit.p;cam.id=hit.id;}
     else {leave();hint('当前位置为机动连接，请重新点选站位。');}
   }
   sync();
 }
 function prepare(){
   roads=[];
   function add(r,title,kind){
     const pts=r.pts.filter((p,i,all)=>!i||distance(p,all[i-1])>.001);
     if(pts.length<2)return;
     const len=[0];
     for(let i=1;i<pts.length;i++)len.push(len.at(-1)+distance(pts[i-1],pts[i]));
     const arrows=r.k==='partial'?' · 断段':r.conditional||r.steps?.some(e=>e.optional||e.gate||e.gates?.some(g=>g.state==='unknown'))?' · 条件':'';
     roads.push({title:title+arrows,pts,len,total:len.at(-1),kind,stages:r.stages});
   }
   custom.forEach((r,i)=>add(r,'自选路线 '+(i+1),'custom'));
   for(const r of currentRoutes){
     if(pathKey(r)==='attack'||!r.pts?.length)continue;
     const k=pathKey(r);
     if(k!=='main'&&!tracks.has(k))continue;
     const title=(k==='main'?'':k==='supply'?'补给 · ':'任务 · ')+r.stages.map(i=>D.stages[i].n).join(' → ');
     add(r,title,k);
   }
   setOptions($('road'),roads.map((r,i)=>[i,(i+1)+'　'+r.title]));
 }
 function preview(){
   if(!landscape.ready)return;
   prepare();
   if(!roads.length){hint('没有连通的预览路段，请调整通道或自选路线。');return;}
   let i=0;
   if(roads[0].kind!=='custom'&&stage>=0)i=Math.max(0,roads.findIndex(r=>r.stages?.[0]===stage));
   const p=roads[i].pts[0];
   enter({id:G.project(p)?.id,p},0);
   if(!cam)return;
   touring=true;chooseRoad(i);sync();
 }
 function chooseRoad(i){
   track=i;travel=0;playing=false;$('road').value=String(i);
   seek(0);sync();
 }
 function along(r,s){
   if(s<=0)return r.pts[0];if(s>=r.total)return r.pts.at(-1);
   const i=r.len.findIndex(a=>a>=s);
   return mix3(r.pts[i-1],r.pts[i],(s-r.len[i-1])/(r.len[i]-r.len[i-1]||1));
 }
 function seek(s){
   const r=roads[track];if(!cam||!r)return;
   travel=limit(s,0,r.total);cam.p=along(r,travel);cam.id=null;
   const a=along(r,travel-.7),b=along(r,travel+4.5);
   cam.yaw=aim(a,b);cam.pitch=limit(Math.atan2(b[1]-a[1],Math.hypot(a[0]-b[0],a[2]-b[2]))-.096,-.56,.46);
   $('progress').value=Math.round(1000*travel/r.total);
   $('tourDistance').textContent=travel.toFixed(1)+' / '+r.total.toFixed(1)+' m';
   draw(true);
 }
 function play(){
   if(!touring)return;
   if(travel>=roads[track].total)seek(0);
   playing=!playing;sync();run();
 }
 function step(n){
   playing=false;seek(travel+n);sync();
 }
 function run(){
   if(tick===null){lastTime=performance.now();tick=requestAnimationFrame(update);}
 }
 function update(now){
   tick=null;
   if(!cam)return;
   const dt=limit((now-lastTime)/1000,0,.1);lastTime=now;
   if(playing&&touring){
     seek(travel+3.4*dt);
     const r=roads[track],next=roads[track+1];
     if(travel>=r.total){
       if(next&&next.kind===r.kind&&['main','custom'].includes(r.kind)&&distance(r.pts.at(-1),next.pts[0])<.08){
         track++;$('road').value=String(track);seek(0);
       }else{
         playing=false;sync();hint(next?'此段已结束，下一段起点不同。请选段后继续。':'已到达本段终点。');
       }
     }
   }
   if(keys.size){
     const held=(...list)=>Number(list.some(k=>keys.has(k)));
     const f=held('KeyW','ArrowUp')-held('KeyS','ArrowDown'),r=held('KeyD','ArrowRight')-held('KeyA','ArrowLeft');
     if(f||r){
       const s=Math.sin(cam.yaw),c=Math.cos(cam.yaw),d=dt*(held('ShiftLeft','ShiftRight')?5.2:2.65)/Math.hypot(f,r);
       const n=Math.ceil(d/.095);
       for(let i=0;i<n;i++)walk(d*(f*s+r*c)/n,d*(-f*c+r*s)/n);
       draw(true);
     }
   }
   if(keys.size||playing)tick=requestAnimationFrame(update);
 }
 function key(e){
   if(!D||$('manual').open)return false;
   if(e.key==='Escape'&&(cam||picking)){leave();return true;}
   if(e.target.closest('input[type=search],textarea'))return false;
   if(e.code==='KeyH'&&useColor()){e.preventDefault();$('clean').click();return true;}
   if(!cam)return false;
   if(e.code==='Space'&&touring){e.preventDefault();if(!e.repeat)play();return true;}
   if(!/^(Key[WASD]|Arrow(Left|Right|Up|Down)|Shift(Left|Right))$/.test(e.code))return false;
   e.preventDefault();
   if(touring&&!e.code.startsWith('Shift'))stopTour();
   keys.add(e.code);run();return true;
 }

 function project(p,offset=.55){
   const [R,U,F]=landscape.basis(cam),v=[p[0]-cam.p[0],p[1]-cam.p[1]-1.65+offset,p[2]-cam.p[2]];
   const dot=q=>q[0]*v[0]+q[1]*v[1]+q[2]*v[2],d=dot(F);
   if(d<.35||d>53)return null;
   const k=surface.h/(2*Math.tan(34*Math.PI/180)*d);
   const x=surface.w/2+k*dot(R),y=surface.h/2-k*dot(U);
   if(x<2||y<2||x>surface.w-2||y>surface.h-2)return null;
   if($('occlude').checked&&!landscape.visible(x,y,d,surface.w,surface.h))return null;
   return [x,y,d];
 }
 function routes(){
   return [...currentRoutes.filter(r=>tracks.has(pathKey(r))&&(stage<0||r.stages.includes(stage))),...custom];
 }
 function colorOf(r){
   return r.conditional?'#ffc472':legend[pathKey(r)]?.[1]||'#99e7ff';
 }
 function minimap(c){
   const size=Math.min(surface.w*.31,surface.h*.31,187);
   if(size<72)return;
   c.save();
   const x=surface.w-size-17,y=surface.w<600?69:18;
   c.translate(x,y);c.beginPath();c.roundRect(0,0,size,size,12);
   c.fillStyle='#07151ee6';c.fill();c.lineWidth=1;c.strokeStyle='#dbe7ed89';c.stroke();c.clip();
   c.translate(size/2,size/2);
   const scale=size/57;
   const xy=p=>[(p[0]-cam.p[0])*scale,(p[2]-cam.p[2])*scale];
   c.fillStyle='#536576';
   for(let i=0;i<G.f.length;i++){
     const p=G.centers[i];
     if(Math.abs(p[1]-cam.p[1])>3.1||Math.abs(p[0]-cam.p[0])>48||Math.abs(p[2]-cam.p[2])>48)continue;
     c.beginPath();for(const q of G.f[i])c.lineTo(...xy(q));c.closePath();c.fill();
   }
   for(const r of routes()){
     c.setLineDash(r.conditional||r.k==='attack'?[4,3]:[]);
     c.strokeStyle=colorOf(r);c.lineWidth=2;c.beginPath();
     for(const p of r.pts){
       if(Math.abs(p[1]-cam.p[1])>4)c.moveTo(...xy(p));else c.lineTo(...xy(p));
     }
     c.stroke();
   }
   c.setLineDash([]);
   for(const p of currentItems){
     if(Math.abs(p.p[1]-cam.p[1])>3.2)continue;
     c.fillStyle=tint(p.k);const [x,y]=xy(p.p);c.fillRect(x-1.7,y-1.7,3.4,3.4);
   }
   for(const g of passages){
     if(g.state!=='closed'||Math.abs(g.p[1]-cam.p[1])>3.2)continue;
     c.strokeStyle='#ff715c';c.lineWidth=3;c.beginPath();c.arc(...xy(g.p),6,0,Math.PI*2);c.stroke();
   }
   c.fillStyle='#f8faf9';c.textAlign='center';c.font='bold 11px Consolas';c.fillText('−Z',0,15-size/2);
   c.rotate(cam.yaw);c.beginPath();c.moveTo(0,-12);c.lineTo(-8,9);c.lineTo(0,5);c.lineTo(8,9);c.closePath();
   c.fillStyle='#f8e5a8';c.strokeStyle='#102738';c.lineWidth=2;c.fill();c.stroke();c.restore();
 }
 function firstPerson(c){
   markers=[];
   c.lineCap='round';
   for(const r of routes()){
     const color=colorOf(r);
     let prev=null;
     c.strokeStyle=color;c.lineWidth=4;c.beginPath();
     for(let i=1;i<r.pts.length;i++){
       const a=r.pts[i-1],b=r.pts[i];
       if(distance(a,cam.p)>47&&distance(b,cam.p)>47){prev=null;continue;}
       const count=Math.min(150,Math.ceil(distance(a,b)*1.6));
       for(let j=0;j<=count;j++){
         const q=project(mix3(a,b,j/(count||1)),.14);
         if(q&&prev)c.lineTo(q[0],q[1]);else if(q)c.moveTo(q[0],q[1]);
         prev=q;
       }
     }
     if(r.conditional||r.k==='attack')c.setLineDash([10,8]);c.stroke();c.setLineDash([]);
   }
   const candidates=[];
   for(const g of passages){
     if(g.state==='unknown'&&!shown.has('barrier'))continue;
     const s=project(g.p,1);
     if(s)candidates.push({s,gate:g,text:gateLabels[g.state],color:{unknown:'#ffc766',open:'#97e8ab',closed:'#ff796b'}[g.state],symbol:{unknown:'?',open:'✓',closed:'×'}[g.state]});
   }
   for(const p of currentItems){
     if(p.variable||distance(p.p,cam.p)>45)continue;
     const s=project(p.p);
     if(s)candidates.push({s,p,color:tint(p.k),symbol:type(p.k)[2],text:p.n});
   }
   candidates.sort((a,b)=>Number(!!b.gate)-Number(!!a.gate)||a.s[2]-b.s[2]);
   for(const {s:[x,y,d],p,gate,color,symbol:code,text} of candidates){
     if(markers.length>20||markers.some(g=>Math.abs(g.x-x)<92&&Math.abs(g.y-y)<48))continue;
     symbol(c,x,y,code,color,11);
     c.fillStyle='#fff';c.lineWidth=3.3;c.strokeStyle='#07131df5';
     c.textAlign='center';c.font='600 12px Microsoft YaHei, sans-serif';
     const title=(text.length>7?text.slice(0,7)+'…':text)+' · '+Math.round(distance((p||gate).p,cam.p))+' m';
     c.strokeText(title,x,y-22);c.fillText(title,x,y-22);
     markers.push({x,y,gate,items:p?[p]:null});
   }
   minimap(c);
   const row='L'+(G.floor(cam.p[1])+1)+'    X '+cam.p[0].toFixed(1)+'    Y '+cam.p[1].toFixed(1)+'    Z '+cam.p[2].toFixed(1)+'    '+Math.round((cam.yaw*180/Math.PI%360+360)%360)+'°';
   c.fillStyle='#07141cce';c.fillRect(16,surface.h-(touring?113:45),Math.min(328,surface.w-32),26);
   c.textAlign='left';c.textBaseline='middle';c.font='12px Consolas,monospace';c.fillStyle='#e8f6f7';
   c.fillText(row,26,surface.h-(touring?100:32),surface.w-54);
 }
 function annotations(c){
   if(!useColor()){overlay(c);return;}
   markers=[];
   if($('clean').checked||+$('opacity').value===0)return;
   c.save();c.globalAlpha=+$('opacity').value/100;
   if(cam)firstPerson(c);else overlay(c);
   c.restore();
 }
 function save(){
   const w=surface.w,h=surface.h,ratio=Math.min(4,3200/Math.max(w,h));
   const out=document.createElement('canvas');out.width=Math.round(w*ratio);out.height=Math.round(h*ratio);
   const c=out.getContext('2d');
   const dual=comparing&&!cam;
   const label=cam?'第一人称':(surface.pitch?'3D':'2D')+(dual?' 战术与景观对照':''),clean=$('clean').checked;
   const dpr=surface.dpr;
   try{
     c.drawImage(landscape.render(cam,out.width,out.height),0,0);
     if(dual){
       surface.resize(w,h,ratio);surface.draw();
       const x=Math.round(out.width*split/100);
       c.save();c.beginPath();c.rect(0,0,x,out.height);c.clip();
       c.drawImage(surface.space.hidden?surface.flat:surface.space,0,0);c.restore();
       c.fillStyle='#caffed';c.fillRect(x-1,0,Math.ceil(ratio),out.height);
     }
     c.scale(ratio,ratio);annotations(c);
     if(!clean){
       c.fillStyle='#081722e6';c.fillRect(0,0,w,52);c.fillStyle='#eef7f7';c.textAlign='left';c.textBaseline='middle';
       c.font='bold 15px Microsoft YaHei';c.fillText('WWZ    '+D.meta.city+' · '+D.meta.name+'    /    '+label,15,16,w-25);
       c.font='12px Microsoft YaHei';c.fillStyle='#bcdbdf';
       c.fillText('Build '+db.build+'    '+(cam?'视高 1.65 m':$('floors').selectedOptions[0].textContent)+'    '+(roundSummary||'静态景观 · 实际门禁与刷新以本局为准'),15,36,w-24);
     }
     const name=D.meta.name+'_'+label+(clean?'_纯景观':'_标记')+'.png';
     out.toBlob(blob=>{
       if(!blob){hint('无法导出，请缩小窗口。');return;}
       const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();
       setTimeout(()=>URL.revokeObjectURL(a.href),30000);hint('已生成 '+out.width+' × '+out.height+' PNG');
     });
   }finally{if(dual)surface.resize(w,h,dpr);draw(true);}
 }
 function wire(){
   for(const b of all('[data-seat]'))b.onclick=()=>{
     const a=window.wwzViews[D.meta.id][+b.dataset.seat];
     const q=G.project(a.p,-1,3);
     if(!q||G.blocked.has(q.id)){hint('站位已被封住，请先核对本局通道。');return;}
     surface.level=-1;$('floors').value='-1';stage=-1;$('wave').value='';updateStage();refreshFilters();
     enter({id:q.id,p:a.p},a.yaw);
     if(cam){cam.pitch=a.pitch;draw(true);hint('图册 '+b.textContent+'   /   '+a.name+' · L'+a.level,2200);}
   };
   divider();
   $('compare').onclick=()=>mapChoice(true,true);
   $('plain').onclick=()=>mapChoice(false);
   $('color').onclick=()=>mapChoice(true);
   $('walk').onclick=()=>{if(cam)leave();else enter();};
   $('placeEye').onclick=()=>{
     if(cam)leave();
     planner(false);closeCard();marking=false;picking=!picking;menuClosed();sync();
   };
   $('playRoute').onclick=preview;
   $('toMap').onclick=leave;
   $('toggleTour').onclick=()=>touring?stopTour():preview();
   $('go').onclick=play;$('nextMetres').onclick=()=>step(3);$('backMetres').onclick=()=>step(-3);
   $('progress').oninput=e=>{playing=false;seek(+e.target.value*roads[track].total/1000);sync();};
   $('road').onchange=e=>chooseRoad(+e.target.value);
   $('opacity').oninput=()=>draw();
   $('occlude').onchange=()=>draw();
   $('clean').onchange=sync;$('hideHud').onclick=()=>$('clean').click();
   $('cutaway').onchange=()=>draw(true);
   window.addEventListener('keyup',e=>keys.delete(e.code));
   window.addEventListener('blur',()=>{keys.clear();if(playing){playing=false;sync();}});
   for(const b of all('#touchPad button')){
     b.onpointerdown=e=>{if(touring)stopTour();b.setPointerCapture(e.pointerId);keys.add(b.dataset.key);run();};
     b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>keys.delete(b.dataset.key);
   }
   for(const id of ['navMode','passMode','mission','resetView'])$(id).addEventListener('click',leave,true);
   landscape.cv.addEventListener('webglcontextlost',()=>fallback('浏览器图形上下文已中断，请刷新重载。'));
   sync();
 }
 return {wire,reset,fallback,render,overlay:annotations,activate,move,key,save,leave,loaded:sync,
   get useColor(){return useColor()},get eye(){return cam},get preview(){return touring},get playing(){return playing}};
})();
