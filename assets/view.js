'use strict';
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const mix3=(a,b,f)=>a.map((v,i)=>v+f*(b[i]-v));
const mid3=(a,b)=>mix3(a,b,.5);
const limit=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));

class MapGraph {
  constructor(data){
    this.data=data;
    this.t=data.terrain;
    this.f=this.t.faces.map(ids=>ids.map(i=>this.t.vertices[i]));
    this.centers=this.f.map(poly=>[0,1,2].map(d=>poly.reduce((s,v)=>s+v[d],0)/poly.length));
    this.layers=this.centers.map(p=>this.floor(p[1]));
    this.edges=this.f.map((poly,i)=>this.t.neighbors[i].flatMap((j,k)=>j<0?[]:[
      {j,via:[mid3(poly[k],poly[(k+1)%poly.length])],cost:distance(this.centers[i],this.centers[j])}
    ]));
    for(const [i,j,p,q,kind,ref,gate]of this.t.links){
      this.edges[i].push({j,via:[p,q],kind,ref,gate,optional:kind.startsWith('nav_'),
        cost:distance(this.centers[i],p)+distance(p,q)+distance(q,this.centers[j])+7});
    }
  }
  floor(y){
    const index=this.data.levels.findIndex(l=>y<l.hi);
    return index<0?this.data.levels.length-1:index;
  }
  static hit(poly,x,y){
    const a=poly[0];
    for(let i=1;i<poly.length-1;i++){
      const b=poly[i],c=poly[i+1];
      const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
      if(Math.abs(det)<1e-9)continue;
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det;
      if(u>=-1e-6 && v>=-1e-6 && u+v<=1.000001)return [i,u,v];
    }
    return null;
  }
  static world(poly,hit){
    const [i,a,b]=hit;
    return poly[0].map((v,k)=>a*v+b*poly[i][k]+(1-a-b)*poly[i+1][k]);
  }
  project(p,level=-1,range=4){
    let best=null,score=Infinity;
    this.f.forEach((poly,id)=>{
      if(level>=0 && level!==this.layers[id])return;
      const hit=MapGraph.hit(poly.map(v=>[v[0],v[2]]),p[0],p[2]);
      const use=q=>{
        const dh=Math.abs(p[1]-q[1]),d=Math.hypot(p[0]-q[0],p[2]-q[2]);
        const s=d*d+dh*dh*2.5;
        if(d<=range && dh<2.8 && s<score){score=s;best={id,p:q};}
      };
      if(hit)use(MapGraph.world(poly,hit));
      else for(let j=0;j<poly.length;j++){
        const a=poly[j],b=poly[(j+1)%poly.length],dx=b[0]-a[0],dz=b[2]-a[2];
        const t=limit(((p[0]-a[0])*dx+(p[2]-a[2])*dz)/(dx*dx+dz*dz||1),0,1);
        use(mix3(a,b,t));
      }
    });
    return best;
  }
  route(a,b,options={}){
    if(!a||!b||this.blocked?.has(a.id)||this.blocked?.has(b.id))return null;
    const g=new Float64Array(this.f.length).fill(Infinity);
    const prev=new Array(this.f.length);
    const heap=[];
    const push=(id,value)=>{
      let k=heap.length;
      while(k>0){
        const parent=(k-1)>>1;
        if(heap[parent].value<=value)break;
        heap[k]=heap[parent];k=parent;
      }
      heap[k]={id,value};
    };
    function pop(){
      const top=heap[0],tail=heap.pop();
      if(heap.length){
        let k=0;
        while(2*k+1<heap.length){
          let j=2*k+1;
          if(j+1<heap.length && heap[j+1].value<heap[j].value)j++;
          if(heap[j].value>=tail.value)break;
          heap[k]=heap[j];k=j;
        }
        heap[k]=tail;
      }
      return top.id;
    }
    push(a.id,0);g[a.id]=0;
    const done=new Set();
    while(heap.length){
      const i=pop();
      if(i===b.id){
        const steps=[];
        for(let j=i;j!==a.id;){
          const item=prev[j];steps.push(item.edge);j=item.from;
        }
        steps.reverse();
        const pts=[a.p,...steps.flatMap(e=>e.via),b.p];
        return {pts,steps,length:pts.slice(1).reduce((s,p,k)=>s+distance(pts[k],p),0)};
      }
      if(done.has(i))continue;
      done.add(i);
      for(const edge of this.edges[i]){
        if(edge.optional&&!options.moves)continue;
        const gates=edge.gates||[];
        if(gates.some(g=>g.state==='closed'))continue;
        if(!options.doors&&(gates.some(g=>g.state==='unknown') || edge.gate&&!gates.length))continue;
        const j=edge.j,score=g[i]+edge.cost;
        if(score>=g[j])continue;
        g[j]=score;
        prev[j]={from:i,edge};
        push(j,score+distance(this.centers[j],this.centers[b.id]));
      }
    }
    return null;
  }
}

function wallVertices(w){
  const [x,y,z,l,b,h,angle]=w,c=Math.cos(angle),s=Math.sin(angle);
  return [[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j])=>[x+i*l*c-j*b*s,y,z+i*l*s+j*b*c]);
}

class TerrainRenderer {
  constructor(flat,space){
    this.flat=flat;this.space=space;this.ctx=flat.getContext('2d',{alpha:false});
    this.yaw=0;this.pitch=0;this.zoom=1;this.level=-1;this.fade=.62;this.offset=[0,0,0];
    this.w=1;this.h=1;
    this.gl=null;
  }
  load(graph){
    this.graph=graph;
    this.built=false;
    this.cache=new Map();
    this.center=mid3(graph.t.bounds.slice(0,3),graph.t.bounds.slice(3));
    this.walls=graph.t.walls.map(w=>[wallVertices(w),w[5]]);
    this.boundaries=[];
    graph.t.neighbors.forEach((nei,i)=>{
      const poly=graph.f[i];
      for(let j=0;j<nei.length;j++){
        if(nei[j]<0)this.boundaries.push([poly[j],poly[(j+1)%poly.length],graph.layers[i]]);
      }
    });
  }
  resize(w,h,dpr){
    this.w=w;this.h=h;this.dpr=dpr;
    for(const c of [this.flat,this.space]){
      c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);
    }
  }
  direction(){
    this.c=Math.cos(this.yaw);this.s=Math.sin(this.yaw);
    this.cp=Math.cos(this.pitch);this.sp=Math.sin(this.pitch);
  }
  screen(pt){
    const x=pt[0]-this.center[0],y=pt[1]-this.center[1],z=pt[2]-this.center[2];
    const d=x*this.s+z*this.c;
    return [this.w/2+this.zoom*(x*this.c-z*this.s),this.h/2-20+this.zoom*(d*this.cp-y*this.sp),d*this.sp+y*this.cp];
  }
  at(x,y,alt=this.center[1]){
    const dx=(x-this.w/2)/this.zoom;
    const dz=((y-this.h/2+20)/this.zoom+(alt-this.center[1])*this.sp)/this.cp;
    return [this.center[0]+dx*this.c+dz*this.s,alt,this.center[2]-dx*this.s+dz*this.c];
  }
  pan(x,y){
    this.center[0]-=(x*this.c+y/this.cp*this.s)/this.zoom;
    this.center[2]-=(-x*this.s+y/this.cp*this.c)/this.zoom;
  }
  scale(k,x=this.w/2,y=this.h/2-20){
    const p=this.at(x,y);
    this.zoom=limit(this.zoom*k,.12,100);
    const q=this.at(x,y);
    this.center=this.center.map((v,i)=>v+p[i]-q[i]);
  }
  fit(points){
    if(!points.length)return;
    this.direction();
    let min=[Infinity,Infinity,Infinity],max=min.map(v=>-v);
    for(const p of points)for(let i=0;i<3;i++){min[i]=Math.min(min[i],p[i]);max[i]=Math.max(max[i],p[i]);}
    this.center=mid3(min,max);
    this.zoom=1;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    for(const p of points){
      const [x,y]=this.screen(p);x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
    }
    this.pan(this.w/2-(x0+x1)/2,this.h/2-20-(y0+y1)/2);
    this.zoom=limit(Math.min((this.w-95)/Math.max(16,x1-x0),(this.h-230)/Math.max(16,y1-y0)),.12,18);
  }
  pick(x,y){
    let best=null,d=-Infinity;
    const projected=this.graph.t.vertices.map(p=>this.screen(p));
    for(let i=0;i<this.graph.f.length;i++){
      if(this.level>=0&&this.graph.layers[i]!==this.level)continue;
      const poly=this.graph.t.faces[i].map(k=>projected[k]);
      const hit=MapGraph.hit(poly,x,y);
      if(!hit)continue;
      const pt=MapGraph.world(this.graph.f[i],hit);
      const depth=this.screen(pt)[2];
      if(depth>d){best={id:i,p:pt};d=depth;}
    }
    return best;
  }
  geometry2d(){
    if(this.cache.has(this.level))return this.cache.get(this.level);
    const data=[];
    const polyPath=(path,poly)=>{
      path.moveTo(poly[0][0],poly[0][2]);
      for(let j=1;j<poly.length;j++)path.lineTo(poly[j][0],poly[j][2]);
      path.closePath();
    };
    this.graph.data.levels.forEach((layer,index)=>{
      if(this.level>=0 && this.level!==index)return;
      const walk=new Path2D(),slopes=new Path2D(),border=new Path2D(),walls=new Path2D();
      this.graph.f.forEach((poly,i)=>{
        if(this.graph.layers[i]!==index)return;
        const ys=poly.map(v=>v[1]);
        polyPath(Math.max(...ys)-Math.min(...ys)>.8?slopes:walk,poly);
      });
      for(const [a,b,l] of this.boundaries)if(l===index){border.moveTo(a[0],a[2]);border.lineTo(b[0],b[2]);}
      for(const [points,h]of this.walls){
        const y=points[0][1];
        if(y+h<layer.ref-.25||y>layer.ref+2.15)continue;
        polyPath(walls,points);
      }
      data.push({walk,slopes,border,walls,index});
    });
    this.cache.set(this.level,data);
    return data;
  }
  flatMap(){
    const c=this.ctx;
    c.setTransform(this.dpr,0,0,this.dpr,0,0);
    c.fillStyle='#0c1720';c.fillRect(0,0,this.w,this.h);
    const p=this.screen([0,0,0]);
    c.translate(p[0],p[1]);c.rotate(this.yaw);c.scale(this.zoom,this.zoom);
    const grid=this.zoom>5?10:this.zoom>1.8?25:100,edge=Math.hypot(this.w,this.h)/this.zoom;
    c.lineWidth=.9/this.zoom;c.strokeStyle='#182732';
    c.beginPath();
    const [cx,,cz]=this.center;
    for(let k=Math.floor((cx-edge)/grid)*grid;k<cx+edge;k+=grid){c.moveTo(k,cz-edge);c.lineTo(k,cz+edge);}
    for(let k=Math.floor((cz-edge)/grid)*grid;k<cz+edge;k+=grid){c.moveTo(cx-edge,k);c.lineTo(cx+edge,k);}
    c.stroke();
    for(const group of this.geometry2d()){
      const t=this.level<0?group.index/Math.max(1,this.graph.data.levels.length-1):.72;
      c.fillStyle='rgb('+(40+t*23)+','+(62+t*28)+','+(76+t*28)+')';
      c.fill(group.walk);c.lineWidth=.55/this.zoom;c.strokeStyle=c.fillStyle;c.stroke(group.walk);
      c.fillStyle='#506c78';c.fill(group.slopes);
      c.lineWidth=1.12/this.zoom;c.strokeStyle='#94abb599';c.stroke(group.border);
      c.fillStyle=this.level<0?'#16232d46':'#18273383';c.fill(group.walls);
      if(this.zoom>3.1){c.lineWidth=.6/this.zoom;c.strokeStyle='#8499a52d';c.stroke(group.walls);}
    }
    c.setTransform(1,0,0,1,0,0);
  }
  prepareGL(){
    if(!this.gl){
      const gl=this.space.getContext('webgl',{antialias:true,alpha:false,preserveDrawingBuffer:true});
      if(!gl)return false;
      this.gl=gl;
      const program=gl.createProgram();
      function add(type,source){
        const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
      }
      add(gl.VERTEX_SHADER,
        'attribute vec3 pos, color; attribute float slice; uniform vec3 center,scale; uniform vec4 rot; varying vec3 rgb; varying float level;'+
        'void main(){vec3 v=pos-center;float x=dot(v.xz,vec2(rot.x,-rot.y));float d=dot(v.xz,rot.yx);'+
        'gl_Position=vec4(x*scale.x,(v.y*rot.w-d*rot.z)*scale.y+scale.z,-(d*rot.w+v.y*rot.z)*.00045,1.);rgb=color;level=slice;}');
      add(gl.FRAGMENT_SHADER,
        'precision mediump float; varying vec3 rgb; varying float level; uniform float opacity,cut;'+
        'void main(){if(cut>=0. && abs(cut-level)>.45)discard;gl_FragColor=vec4(rgb,opacity);}');
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      this.uni={};
      for(const key of ['center','scale','rot','opacity','cut'])this.uni[key]=gl.getUniformLocation(program,key);
      this.buf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.buf);
      for(const [name,size,offset] of [['pos',3,0],['color',3,12],['slice',1,24]]){
        const a=gl.getAttribLocation(program,name);
        gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,28,offset);
      }
    }
    if(!this.built){
      const v=[];
      const add=(p,col,l)=>v.push(p[0],p[1],p[2],...col,l);
      const quad=(a,b,c,d,col,l)=>{for(const p of [a,b,c,a,c,d])add(p,col,l);};
      this.graph.f.forEach((poly,i)=>{
        const l=this.graph.layers[i],t=l/Math.max(1,this.graph.data.levels.length-1);
        const color=[.22+t*.11,.35+t*.12,.42+t*.12];
        for(let j=1;j+1<poly.length;j++){
          for(const p of [poly[0],poly[j],poly[j+1]])add(p,color,l);
        }
      });
      for(const [a,b,i]of this.boundaries){
        quad(a,b,[b[0],b[1]-.6,b[2]],[a[0],a[1]-.6,a[2]],[.13,.2,.25],i);
      }
      this.nFloor=v.length/7;
      for(const [a,b,i]of this.boundaries){add(a,[.52,.67,.71],i);add(b,[.52,.67,.71],i);}
      this.nLines=v.length/7-this.nFloor;
      for (const [pts,h]of this.walls){
        const up=pts.map(p=>[p[0],p[1]+h,p[2]]),l=this.graph.floor(pts[0][1]+Math.min(1,h/2));
        for(let i=0;i<4;i++){
          const j=(i+1)%4,light=.105+.1*Math.abs(pts[i][0]-pts[j][0])/distance(pts[i],pts[j]);
          quad(pts[i],pts[j],up[j],up[i],[light,light+.065,light+.113],l);
        }
        quad(...up,[.36,.47,.52],l);
      }
      this.nWalls=v.length/7-this.nFloor-this.nLines;
      const gl=this.gl;
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(v),gl.STATIC_DRAW);
      this.built=true;
    }
    return true;
  }
  draw(){
    this.direction();
    const use3d=this.pitch>0;
    this.space.hidden=!use3d;
    this.flat.hidden=use3d;
    if(!use3d){this.flatMap();return;}
    if(!this.prepareGL()){
      this.space.hidden=true;this.flat.hidden=false;this.drawSoftware();return;
    }
    const gl=this.gl,u=this.uni;
    gl.viewport(0,0,this.space.width,this.space.height);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
    gl.clearColor(.047,.09,.126,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(u.center,this.center);gl.uniform3f(u.scale,2*this.zoom/this.w,2*this.zoom/this.h,40/this.h);
    gl.uniform4f(u.rot,this.c,this.s,this.cp,this.sp);
    gl.uniform1f(u.cut,this.level);gl.uniform1f(u.opacity,1);
    gl.drawArrays(gl.TRIANGLES,0,this.nFloor);
    gl.drawArrays(gl.LINES,this.nFloor,this.nLines);
    if(this.fade>0){
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(u.opacity,this.fade);gl.drawArrays(gl.TRIANGLES,this.nFloor+this.nLines,this.nWalls);
      gl.disable(gl.BLEND);
    }
  }
  drawSoftware(){
    const c=this.ctx;
    c.setTransform(this.dpr,0,0,this.dpr,0,0);
    c.fillStyle='#0c1720';c.fillRect(0,0,this.w,this.h);
    const draw=(poly,fill)=>{
      const pts=poly.map(p=>this.screen(p));
      c.beginPath();
      for(const [x,y] of pts)c.lineTo(x,y);
      c.closePath();c.fillStyle=fill;c.fill();
    };
    const order=this.graph.centers.map((p,i)=>[this.screen(p)[2],i]).sort((a,b)=>a[0]-b[0]);
    for(const [,i] of order)if(this.level<0||this.graph.layers[i]===this.level)draw(this.graph.f[i],'#4a6678');
    c.globalAlpha=this.fade;
    for(const [pts,h] of this.walls){
      if(this.level>=0&&this.graph.floor(pts[0][1]+1)!==this.level)continue;
      const top=pts.map(p=>[p[0],p[1]+h,p[2]]);
      for(let i=0;i<4;i++){const j=(i+1)%4;draw([pts[i],pts[j],top[j],top[i]],'#283b49');}
      draw(top,'#77909c');
    }
    c.globalAlpha=1;
  }
}
