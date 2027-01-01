'use strict';
// The two cameras share the navigation graph's X,Y,Z frame (metres, Y up).
const landscape=(()=>{
 const cv=document.getElementById('land');
 let gl,terrain,post,vao,depth,shade,fbo,fbW=0,fbH=0,tex=[],mesh=null,stamp=0,maskKey='',pixels=null;
 let ready=false,problem='',loading=false;
 const vertex=`#version 300 es
 layout(location=0) in vec3 position;
 layout(location=1) in vec2 st;
 layout(location=2) in float material;
 uniform vec3 origin,eye,R,U,F;
 uniform vec2 scale;
 uniform bool eyeMode;
 uniform float shift,metric;
 out vec2 uv;
 out vec3 world;
 flat out float tile;
 void main(){
   world=origin+position/metric;uv=st/384.;tile=material;
   vec3 rel=world-eye;
   if(material<0.){gl_Position=vec4(2.,2.,2.,1.);return;}
   vec2 p=vec2(dot(rel,R),dot(rel,U))*scale;
   float d=dot(rel,F);
   if(eyeMode)gl_Position=vec4(p,1.0005*d-.14004,d);
   else gl_Position=vec4(p.x,p.y+shift,d/1800.,1.);
 }`;
 const fragment=`#version 300 es
 precision highp float;
 in vec2 uv;
 in vec3 world;
 flat in float tile;
 uniform sampler2D materials,coverage,cut;
 uniform float columns;
 uniform vec3 eye,F;
 uniform vec2 span;
 uniform vec4 extent;
 uniform bool eyeMode,cutaway,single,oblique;
 uniform float wall;
 out vec4 color;
 void main(){
   vec3 rel=world-eye;
   float d=dot(rel,F);
   float context=1.;
   gl_FragDepth=gl_FragCoord.z;
   if(!eyeMode){
     vec2 q=(world.xz-extent.xy)/extent.zw;
     if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.))))discard;
     vec4 m=texture(cut,q);
     float ref=m.g*1020.+m.b*4.-512.;
     if(single && (world.y<span.x-1.2 || world.y>span.y+wall))discard;
     if(cutaway && m.r>.25 && (world.y>ref+wall || (!oblique&&world.y<ref-2.0)))discard;
     if(cutaway && oblique && m.r<.25)gl_FragDepth=.85+gl_FragCoord.z*.14;
     if(m.r<.1)context=.38; else if(m.r<.68)context=.69;
   }
   if(tile>32000.){
     float waves=.025*sin(world.x*3.+sin(world.z*5.))+.024*sin(world.z*9.+world.x*1.7);
     vec3 water=mix(vec3(.13,.34,.43),vec3(.39,.58,.66),eyeMode?.43:.17)+waves;
     color=vec4(water*max(.66,context),1.);return;
   }
   vec2 cell=vec2(mod(tile,columns),floor(tile/columns));
   float lod=clamp(log2(max(.01,112.*max(length(dFdx(uv)),length(dFdy(uv))))),0.,4.);
   float pad=(.65*exp2(ceil(lod)))/112.;
   vec2 samplePt=(cell+clamp(fract(uv),vec2(pad),vec2(1.-pad)))/columns;
   if(textureLod(coverage,samplePt,lod).r<.4)discard;
   vec3 t=textureLod(materials,samplePt,lod).rgb;
   vec3 n=normalize(cross(dFdx(rel),dFdy(rel)));
   vec3 sun=normalize(vec3(-.48,.81,-.56));
   float light=.64+.39*max(dot(sun,n),0.)+.12*abs(n.y)+.08*n.y;
   vec3 albedo=pow(max(t,vec3(.001)),vec3(.89));
   albedo=mix(vec3(dot(albedo,vec3(.25,.62,.13))),albedo,1.19);
   vec3 rgb=albedo*light*vec3(1.047,1.025,1.0)+vec3(.015,.025,.038);
   if(eyeMode){
     float haze=1.-exp(-.007*max(0.,d-6.));
     rgb=mix(rgb,vec3(.73,.81,.86),haze);
   }else rgb=mix(vec3(.045,.092,.133),rgb,context);
   color=vec4(rgb,1.);
 }`;
 const quad=`#version 300 es
 out vec2 st;
 void main(){
   st=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
   gl_Position=vec4(st*2.-1.,0.,1.);
 }`;
 const finish=`#version 300 es
 precision highp float;
 precision highp sampler2D;
 uniform sampler2D rgb,depth;
 uniform bool eyeMode;
 uniform vec2 stepPx;
 in vec2 st;
 out vec4 color;
 float distanceAt(vec2 pt){
   float a=texture(depth,pt).r;
   return eyeMode?.07002/max(.00025,1.00025-a):a*3600.;
 }
 void main(){
   vec3 sky=mix(vec3(.86,.87,.84),vec3(.41,.62,.78),smoothstep(.21,1.1,st.y));
   vec3 bg=eyeMode?sky:vec3(.046,.085,.117);
   vec3 tex=texture(rgb,st).rgb;
   if(texture(depth,st).r>=1.)tex=bg;
   else {
     float z=distanceAt(st);
     float scale=eyeMode?max(.15,z*.042):1.;
     float occ=0.;
     for(int i=0;i<8;i++){
       float a=float(i)*2.4;
       float diff=(z-distanceAt(st+stepPx*(2.+float(i))*vec2(sin(a),cos(a))))/scale;
       occ+=smoothstep(.12,1.4,diff)*(1.-smoothstep(1.4,6.,diff));
     }
     tex*=1.-.055*occ;
   }
   tex*=1.-.20*dot(st-.5,st-.5);
   color=vec4(tex,1.);
 }`;
 function program(v,f){
   const p=gl.createProgram();
   for(const [kind,src]of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
     const s=gl.createShader(kind);gl.shaderSource(s,src);gl.compileShader(s);
     if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
     gl.attachShader(p,s);gl.deleteShader(s);
   }
   gl.linkProgram(p);
   if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
   return p;
 }
 function texture(unit,source,mips=false,isDepth=false){
   const t=gl.createTexture();bind(unit,t);
   const target=gl.TEXTURE_2D;
   for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(target,k,gl.CLAMP_TO_EDGE);
   gl.texParameteri(target,gl.TEXTURE_MAG_FILTER,mips?gl.LINEAR:gl.NEAREST);
   gl.texParameteri(target,gl.TEXTURE_MIN_FILTER,mips?gl.LINEAR_MIPMAP_LINEAR:gl.NEAREST);
   if(source)gl.texImage2D(target,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
   else gl.texImage2D(target,0,isDepth?gl.DEPTH_COMPONENT24:gl.RGBA8,cv.width,cv.height,0,isDepth?gl.DEPTH_COMPONENT:gl.RGBA,isDepth?gl.UNSIGNED_INT:gl.UNSIGNED_BYTE,null);
   if(mips)gl.generateMipmap(target);
   return t;
 }
 function bind(u,t){gl.activeTexture(gl.TEXTURE0+u);gl.bindTexture(gl.TEXTURE_2D,t);}
 function init(){
   if(gl)return;
   gl=cv.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:true});
   if(!gl)throw Error('当前浏览器未启用 WebGL 2');
   terrain=program(vertex,fragment);post=program(quad,finish);
   vao=gl.createVertexArray();gl.bindVertexArray(vao);
   gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
   for(const [loc,size,offset]of [[0,3,0],[1,2,6],[2,1,10]]){
     gl.vertexAttribPointer(loc,size,gl.SHORT,false,12,offset);gl.enableVertexAttribArray(loc);
   }
   fbo=gl.createFramebuffer();
 }
 function allocate(){
   if(fbW===cv.width&&fbH===cv.height)return;
   fbW=cv.width;fbH=cv.height;
   if(shade){gl.deleteTexture(shade);gl.deleteTexture(depth);}
   shade=texture(3,null);depth=texture(4,null,false,true);
   gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,shade,0);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
   if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('画面尺寸超过显卡限制');
 }
 function failLoad(err){
   problem=String(err?.message||err);loading=ready=false;console.error(err);
   scenery.fallback(problem);
 }
 function start(uid){
   const request=++stamp;
   ready=false;mesh=null;problem='';maskKey='';pixels=null;loading=true;cv.hidden=true;
   scenery.reset();
   const tag=document.createElement('script');
   tag.src='scene/'+uid+'.js';
   tag.onerror=()=>{tag.remove();if(request===stamp&&uid===requested)failLoad('景观资源加载失败');};
   tag.onload=()=>tag.remove();document.head.append(tag);
 }
 async function bitmap(uri){
   const el=new Image();el.src=uri;await el.decode();return el;
 }
 window.wwzScenery=async function(meta,data,rgb,mask){
   if(meta.id!==requested||meta.id!==D?.meta.id)return;
   const request=stamp;
   try{
     if(meta.build!==db.build)throw Error('景观与战术地图版本不符');
     init();
     const bin=atob(data),arr=new Uint8Array(bin.length);
     for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
     const stream=new Blob([arr]).stream().pipeThrough(new DecompressionStream('gzip'));
     const [buffer,col,alpha]=await Promise.all([new Response(stream).arrayBuffer(),bitmap('data:image/jpeg;base64,'+rgb),bitmap('data:image/png;base64,'+mask)]);
     if(request!==stamp||meta.id!==requested)return;
     const view=new Uint8Array(buffer);
     if(view.length!==12*(meta.n+meta.f))throw Error('景观文件长度不符');
     function decode(pos,count,step){
       const result=new Uint8Array(count*step);
       for(let j=0;j<step;j++)for(let i=0;i<count;i++)result[i*step+j]=view[pos+j*count+i];
       return result;
     }
     gl.bindVertexArray(vao);
     const geom=decode(0,meta.n,12),ids=new Int16Array(geom.buffer);
     const hidden=new Uint8Array(meta.materials);for(const id of meta.muted||[])hidden[id]=1;
     for(const id of meta.water||[])hidden[id]=2;
     for(let i=5;i<ids.length;i+=6)if(hidden[ids[i]])ids[i]=hidden[ids[i]]===2?32001:-1;
     gl.bufferData(gl.ARRAY_BUFFER,geom,gl.STATIC_DRAW);
     gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,decode(meta.n*12,meta.f*3,4),gl.STATIC_DRAW);
     tex.forEach(t=>gl.deleteTexture(t));
     tex=[texture(0,col,true),texture(1,alpha,true)];
     mesh=meta;ready=true;loading=false;
     scenery.loaded();draw(true);
   }catch(err){if(request===stamp)failLoad(err);}
 };
 function buildCut(level){
   const key=String(level);
   if(maskKey===key)return;
   const box=G.t.bounds;
   const span=[box[3]-box[0]+42,box[5]-box[2]+42];
   mesh.extent=[box[0]-21,box[2]-21,...span];
   const c=document.createElement('canvas');c.width=c.height=1280;
   const a=c.getContext('2d',{alpha:false});
   a.scale(c.width/span[0],c.height/span[1]);a.translate(-mesh.extent[0],-mesh.extent[1]);
   a.lineJoin='round';a.lineCap='round';
   const order=G.f.map((_,i)=>i).filter(i=>level<0||G.layers[i]===level).sort((i,j)=>G.centers[i][1]-G.centers[j][1]);
   for(const width of [10,1.4])for(const i of order){
     const poly=G.f[i],ref=Math.round((G.centers[i][1]+512)*64);
     a.fillStyle=a.strokeStyle='rgb('+(width>2?120:255)+','+(ref>>8)+','+(ref&255)+')';
     a.lineWidth=width;a.beginPath();
     for(const p of poly)a.lineTo(p[0],p[2]);
     a.closePath();a.stroke();a.fill();
   }
   if(tex[2])gl.deleteTexture(tex[2]);
   tex[2]=texture(2,c);maskKey=key;
 }
 function basis(cam){
   const yaw=cam?.yaw??surface.yaw, pitch=cam?.pitch??surface.pitch;
   const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
   if(cam)return [[c,0,s],[-s*sp,cp,c*sp],[s*cp,sp,-c*cp]];
   return [[c,0,-s],[-s*cp,sp,-c*cp],[-s*sp,-cp,-c*sp]];
 }
 function render(cam=null,width=surface.flat.width,height=surface.flat.height,overview=false){
   if(!ready)return;
   if(cv.width!==width)cv.width=width;if(cv.height!==height)cv.height=height;
   allocate();pixels=null;
   const level=cam?-1:surface.level;
   if(!cam||!tex[2])buildCut(level);
   const ref=D.levels[level];
   const w=overview?width:surface.w,h=overview?height:surface.h;
   const eye=cam?[cam.p[0],cam.p[1]+1.65,cam.p[2]]:surface.center;
   const [R,U,F]=basis(cam),focal=cam?1/Math.tan((cam.fov||68)*Math.PI/360):1;
   const scale=cam?[focal*height/width,focal]:[surface.zoom*2/w,surface.zoom*2/h];
   gl.viewport(0,0,width,height);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
   gl.clearColor(.05,.09,.13,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
   gl.enable(gl.DEPTH_TEST);gl.useProgram(terrain);gl.bindVertexArray(vao);
   let program=terrain;
   const loc=n=>gl.getUniformLocation(program,n);
   for(const [name,v]of Object.entries({origin:mesh.o,eye,R,U,F}))gl.uniform3fv(loc(name),v);
   gl.uniform2fv(loc('scale'),scale);gl.uniform1f(loc('shift'),40/h);gl.uniform1f(loc('metric'),mesh.precision||64);
   gl.uniform1i(loc('eyeMode'),!!cam);gl.uniform1i(loc('single'),level>=0);
   gl.uniform2fv(loc('span'),ref?[ref.lo,ref.hi]:[-900,900]);
   gl.uniform4fv(loc('extent'),mesh.extent);
   gl.uniform1f(loc('wall'),surface.pitch?(.5+surface.fade*3.1):1.5);
   gl.uniform1i(loc('cutaway'),$('cutaway').checked);gl.uniform1i(loc('oblique'),!!surface.pitch);
   gl.uniform1f(loc('columns'),mesh.cols);
   ['materials','coverage','cut'].forEach((n,i)=>{bind(i,tex[i]);gl.uniform1i(loc(n),i);});
   for(const [first,count,a,b,c,x,y,z]of mesh.groups){
     const dx=(x+a)*.5-eye[0],dy=(y+b)*.5-eye[1],dz=(z+c)*.5-eye[2];
     const radius=Math.hypot(x-a,y-b,z-c)*.5;
     const dot=v=>dx*v[0]+dy*v[1]+dz*v[2];
     if(cam){
       const d=dot(F);
       if(d+radius<.06||d-radius>219||Math.abs(dot(R))*scale[0]>d+radius*(1+scale[0])||Math.abs(dot(U))*scale[1]>d+radius*(1+scale[1]))continue;
     }else if((Math.abs(dot(R))-radius)*scale[0]>1||(Math.abs(dot(U))-radius)*scale[1]>1+40/h)continue;
     gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,first*4);
   }
   gl.disable(gl.DEPTH_TEST);gl.bindVertexArray(null);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   program=post;gl.useProgram(program);bind(3,shade);bind(4,depth);
   gl.uniform1i(loc('rgb'),3);gl.uniform1i(loc('depth'),4);gl.uniform1i(loc('eyeMode'),!!cam);
   gl.uniform2f(loc('stepPx'),1/width,1/height);gl.drawArrays(gl.TRIANGLES,0,3);
   return cv;
 }
 // Sample the same GPU depth field used for the view. Only a small image is read back.
 let probe,probeColor,probeProgram;
 function visible(x,y,z,w,h){
   if(!pixels){
     const W=224,H=128;
     if(!probe){
       probe=gl.createFramebuffer();probeColor=gl.createTexture();bind(5,probeColor);
       gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,W,H,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
       gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
       gl.bindFramebuffer(gl.FRAMEBUFFER,probe);
       gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,probeColor,0);
       probeProgram=program(quad,`#version 300 es
       precision highp float;
       uniform highp sampler2D depth;
       in vec2 st;
       out vec4 color;
       void main(){float d=.07002/max(.00025,1.00025-texture(depth,st).r);color=vec4(min(1.,d/64.),0.,0.,1.);}`);
     }
     gl.bindFramebuffer(gl.FRAMEBUFFER,probe);gl.viewport(0,0,W,H);
     gl.useProgram(probeProgram);gl.uniform1i(gl.getUniformLocation(probeProgram,'depth'),4);
     gl.drawArrays(gl.TRIANGLES,0,3);
     pixels=new Uint8Array(W*H*4);
     gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,fbW,fbH);
   }
   const col=limit(Math.floor(x/w*224),0,223),row=limit(Math.floor((1-y/h)*128),0,127);
   return pixels[4*(row*224+col)]*64/255+.65>=z;
 }
 return {cv,start,basis,render,visible,get ready(){return ready},get loading(){return loading},get error(){return problem},get meta(){return mesh}};
})();
