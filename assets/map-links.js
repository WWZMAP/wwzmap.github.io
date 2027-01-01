'use strict';
// A separate tab gets a snapshot of the current map, never a live dependency
// on another window. File URLs also work when local storage is unavailable.
const mapLinks=(()=>{
  const initial=location.hash.slice(1).split('~',2);
  const firstId=initial[0];
  let state=initial[1],lastBook='',lastUid='';
  let base;
  function update(){
    if(!D)return;
    const uid=D.meta.id,eye=scenic?.eye;
    const level=eye?G.floor(eye.p[1]):surface.level;
    if(uid!==lastUid){
      $('otherView').href=base+uid;
      if($('book')){
        const n=db.maps.findIndex(m=>m.id===uid)+3;
        $('book').hash='page='+n;
        $('book').title=D.meta.name+' · 景观图册第 '+n+' 页';
      }
      lastUid=uid;
    }
    const page=window.wwzTacticalPages[uid][level+1];
    if(lastBook!==page){
      $('tacticalBook').hash='page='+page;
      $('tacticalBook').title=D.meta.name+' · '+(level<0?'全图':floorLabel(level))+' · 战术图册第 '+page+' 页';
      lastBook=page;
    }
  }
  function pack(){
    if(!D)return;
    const eye=scenic?.eye;
    const node=a=>a?[a.id,a.p]:null;
    const state={
      build:db.build,id:D.meta.id,
      camera:[eye?.p||surface.center,eye?Math.max(9,surface.zoom):surface.zoom,
              surface.pitch,surface.yaw,surface.fade,eye?G.floor(eye.p[1]):surface.level],
      stage,wave:$('wave').value,shown:[...shown],tracks:[...tracks],
      gates:passages.filter(g=>!g.manual&&g.state!=='unknown').map(g=>[g.id,g.state]),
      manual:passages.filter(g=>g.manual).map(g=>[g.face,g.p,g.state]),
      nodes:routeNodes().map(node),moves:$('moves').checked,doors:$('doors').checked,
      selection:eye?null:selected?.id
    };
    $('otherView').href=base+D.meta.id+'~'+encodeURIComponent(JSON.stringify(state));
  }
  function restore(){
    update();
    if(!state)return;
    const encoded=state;state=null;
    try{
      const o=JSON.parse(decodeURIComponent(encoded));
      if(o.build!==db.build||o.id!==D.meta.id)return;
      const vector=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<1e6);
      const node=a=>a===null||Array.isArray(a)&&Number.isInteger(a[0])&&G.f[a[0]]&&vector(a[1]);
      const valid=k=>['closed','open','unknown'].includes(k);
      const [center,zoom,pitch,yaw,fade,floor]=o.camera;
      if(!vector(center)||![zoom,pitch,yaw,fade].every(Number.isFinite)||
         !Number.isInteger(floor)||floor< -1||floor>=D.levels.length||
         !Number.isInteger(o.stage)||o.stage< -1||o.stage>=D.stages.length||
         !Array.isArray(o.nodes)||o.nodes.length<2||!o.nodes.every(node)||
         !o.shown.every(k=>Object.hasOwn(db.types,k))||!o.tracks.every(k=>Object.hasOwn(legend,k))||
         !o.gates.every(r=>Array.isArray(r)&&valid(r[1]))||
         !o.manual.every(r=>Array.isArray(r)&&node(r)&&valid(r[2])))throw Error('Invalid view');
      stage=o.stage;
      if(Array.from($('wave').options).some(x=>x.value===o.wave))$('wave').value=o.wave;
      if(pitch>0)setDim(3);
      surface.level=floor;$('floors').value=String(floor);
      surface.center=center;surface.zoom=limit(zoom,.12,100);
      surface.pitch=pitch>0?limit(pitch,.2,1.24):0;surface.yaw=yaw;
      surface.fade=limit(fade,0,1);$('fade').value=surface.fade*100;
      surface.direction();shown=new Set(o.shown);tracks=new Set(o.tracks);
      const gates=new Map(o.gates);
      for(const gate of passages)if(gates.has(gate.id))gate.state=gates.get(gate.id);
      for(const [id,p,value] of o.manual)makeBarrier({id,p},true).state=value;
      const points=o.nodes.map(a=>a?{id:a[0],p:a[1]}:null);
      start=points[0];via=points.slice(1,-1).filter(Boolean);end=points.at(-1);
      $('moves').checked=!!o.moves;$('doors').checked=!!o.doors;
      if(o.manual.length||o.gates.length)routeUpdate(true);
      else{updateStage();recalc();}
      layers();
      const point=D.points.find(p=>p.id===o.selection);
      if(point&&onFloor(point))details(point,false);
      draw(true);
    }catch(err){hint('无法完整还原视图，已打开当前关卡。');}
  }
  function wire(){
    base=$('otherView').getAttribute('href')+'#';
    for(const ev of ['focus','pointerdown','click','contextmenu'])$('otherView').addEventListener(ev,pack);
  }
  return {firstId,wire,restore,update};
})();
