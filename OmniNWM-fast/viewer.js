// Camera orbit and time are independent. Map samples use centimetres, RGB8,
// Y up and the initial vehicle pose as the world origin.
window.sceneMaps={};
window.replayMaps={};

function createMapViewer(group,root,replay=false) {
  const canvas=root.querySelector('canvas');
  const ctx=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const play=group.querySelector('.frame-controls button');
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
  let timestamp;
  if (!replay) {
    timestamp=document.createElement('output');
    timestamp.className='map-time';
    timestamp.setAttribute('aria-live','off');
    group.querySelector('.frame-controls select').before(timestamp);
  }
  let samples, frame=0, active=false, scheduled=false;
  function unpack(b64) {
    const chars=atob(b64), array=new Uint8Array(chars.length);
    for (let i=0;i<array.length;i++) array[i]=chars.charCodeAt(i);
    return array;
  }
  // The navigation export stores each sampled center once. Row offsets
  // mark births and the exclusive end frame retires replaced or moving points.
  function decodeReplay(data) {
    return {
      xyz:new Int16Array(unpack(data.xyz).buffer),colors:unpack(data.rgb),
      end:unpack(data.end),trail:data.rows.map(row=>row.slice(1)),
      counts:data.rows.map(row=>row[0])
    };
  }
  // Rebuild the accumulated map from past observations only. Keep the
  // latest measured center within each 16 cm display voxel. Cache the
  // resulting arrays so scrubbing backwards never shows future geometry.
  const voxels=new Map();
  let built=-1;
  function getModel(index) {
    while(built<index) {
      const sample=samples[++built];
      const points=new Int16Array(unpack(sample.map.xyz).buffer);
      const rgb=unpack(sample.map.rgb);
      for (let i=0;i<points.length;i+=3) {
        const key=((points[i]>>4)*4096+(points[i+1]>>4))*4096+(points[i+2]>>4);
        voxels.set(key,[points[i],points[i+1],points[i+2],rgb[i],rgb[i+1],rgb[i+2]]);
      }
      sample.xyz=new Int16Array(voxels.size*3);
      sample.colors=new Uint8Array(voxels.size*3);
      let offset=0;
      for(const pt of voxels.values()) {
        for(let k=0;k<3;k++) {
          sample.xyz[offset]=pt[k];
          sample.colors[offset++]=pt[k+3];
        }
      }
    }
    return samples[index];
  }
  let yaw,pitch,distance,center,autoFit,zBuffer;
  function fitRoute(top) {
    const [x,y,z]=samples.trail[frame];
    const length=Math.hypot(x,z);
    // Frame only the driven prefix. Keep the top view as a route overview.
    const aspect=canvas.width/canvas.height;
    const wide=clamp((aspect-1.4)/1.3,0,1);
    const turn=Math.atan2(x,18-z);
    if(top) {
      yaw=wide*Math.PI/2-turn;
      center=[x/2,y/2+2,z/2-20];
      distance=62+length*(1.18-.53*wide);
      return;
    }
    // Zoom in on the street and pull back more slowly as the map grows.
    // Narrow canvases need extra room to keep the trail inside the frame.
    const narrow=clamp((1.95-aspect)/.7,0,1);
    yaw=1.01-.2*narrow-turn;
    center=[x/2,y/2+1.5,z/2-21.5+length*.12];
    distance=38+length*.52+narrow*(4+length*.19);
  }
  function reset(top=false) {
    autoFit=replay;
    yaw=top ? 0 : -.54;
    pitch=top ? Math.PI/2 : (replay ? .6 : .52);
    distance=top?72:49;
    center=[0,1.7,-23];
    queue();
  }
  function queue() {
    if (!scheduled && samples && active) {
      scheduled=true;
      requestAnimationFrame(draw);
    }
  }
  function draw() {
    scheduled=false;
    if(!samples || !active)return;
    if(autoFit) fitRoute(pitch===Math.PI/2);
    const W=canvas.width,H=canvas.height;
    const focal=Math.min(H*1.10,W*.88);
    const cs=Math.cos(yaw),sn=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    const [tx,ty,tz]=center;
    const project=(x,y,z,out=[])=>{
      x-=tx;y-=ty;z-=tz;
      const side=x*cs-z*sn, front=x*sn+z*cs;
      const d=distance-front*cp-y*sp;
      if (d<=.4) return null;
      out[0]=W/2+side*focal/d;
      out[1]=H/2+(front*sp-y*cp)*focal/d;
      out[2]=d;
      return out;
    };
    const sky=ctx.createLinearGradient(0,0,0,H);
    sky.addColorStop(0,'#f6f8fa');
    sky.addColorStop(1,'#e3ebee');
    ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
    const grid=ctx.createLinearGradient(0,0,0,H);
    grid.addColorStop(0,'#889da900');
    grid.addColorStop(.45,'#a4b5be96');
    grid.addColorStop(1,'#a4b5be80');
    ctx.strokeStyle=replay?grid:'#c5d0d6';ctx.lineWidth=1;
    ctx.beginPath();
    const extent=replay?130:80;
    for (let i=-extent;i<=extent;i+=5) {
      for (const swap of [false,true]) {
        let prev=false;
        for (let j=-extent;j<=extent;j+=5) {
          const p=project(swap?i:j,-.78,(swap?j:i)-25);
          if (p) {
            if (prev) ctx.lineTo(p[0],p[1]);
            else ctx.moveTo(p[0],p[1]);
          }
          prev=!!p;
        }
      }
    }
    ctx.stroke();
    const model=replay?samples:getModel(frame);
    const pixels=ctx.getImageData(0,0,W,H);
    const rgba=new Uint32Array(pixels.data.buffer),screen=[];
    if (zBuffer?.length!==W*H) zBuffer=new Float32Array(W*H);
    else zBuffer.fill(0);
    const {xyz,colors,trail}=model;
    const limit=replay?model.counts[frame]*3:xyz.length;
    const radius=clamp(Math.sqrt(66000/limit),.91,1.65);
    let visible=0;
    for(let i=0;i<limit;i+=3) {
      if(replay && model.end[i/3]<=frame) continue;
      visible++;
      if (!project(xyz[i]/100,xyz[i+1]/100,xyz[i+2]/100,screen)) continue;
      const x=screen[0],y=screen[1],d=screen[2];
      const r=clamp(focal*.14*radius/d,1.25,9);
      if(x<-r || y<-r || x>W+r || y>H+r) continue;
      const color=0xff000000 | colors[i+2]<<16 | colors[i+1]<<8 | colors[i];
      const left=Math.max(0,Math.ceil(x-r)), right=Math.min(W-1,x+r);
      for (let v=Math.max(0,Math.ceil(y-r));v<=Math.min(H-1,y+r);v++) {
        const r2=r*r-(v-y)**2;
        for(let u=left;u<=right;u++) {
          if ((u-x)**2>r2) continue;
          const j=v*W+u;
          if (zBuffer[j] && zBuffer[j]<=d) continue;
          zBuffer[j]=d;
          rgba[j]=color;
        }
      }
    }
    ctx.putImageData(pixels,0,0);
    ctx.strokeStyle='#126e74';
    ctx.lineCap=ctx.lineJoin='round';
    ctx.lineWidth=Math.max(3,W/330);
    ctx.beginPath();
    let end;
    for(const position of replay?trail.slice(0,frame+1):trail) {
      end=project(...position);
      if (end) ctx.lineTo(end[0],end[1]);
    }
    if(replay) {
      ctx.save();
      ctx.strokeStyle='#f5fbfbd9';
      ctx.lineWidth+=3;
      ctx.stroke();
      ctx.restore();
    }
    ctx.stroke();
    if(end) {
      if(replay) {
        ctx.beginPath();ctx.arc(end[0],end[1],Math.max(12,W/76),0,2*Math.PI);
        ctx.fillStyle='#14748130';ctx.fill();
      }
      ctx.beginPath();ctx.arc(end[0],end[1],Math.max(6,W/160),0,2*Math.PI);
      ctx.fillStyle='#126e74';ctx.fill();
      ctx.lineWidth=2;ctx.strokeStyle='#ecf6f6';ctx.stroke();
    }
    canvas.dataset.frame=frame;
    canvas.dataset.centers=visible;
    if(timestamp) timestamp.value=model.time_s.toFixed(2)+' s';
  }
  group.addEventListener('mapframe',event=>{
    frame=event.detail;
    if(replay) draw();
    else queue();
  });
  function resize() {
    const ratio=Math.min(2,devicePixelRatio,1600/canvas.clientWidth);
    canvas.width=Math.max(1,Math.round(canvas.clientWidth*ratio));
    canvas.height=Math.max(1,Math.round(canvas.clientHeight*ratio));
    queue();
  }
  const contacts=new Map();
  function changeDistance(factor) {autoFit=false;distance=clamp(distance*factor,4,300);queue();}
  function rotate(dx,dy) {autoFit=false;yaw-=dx*.007;pitch=clamp(pitch+dy*.007,-.22,Math.PI/2);queue();}
  function pan(dx,dy) {
    autoFit=false;
    const bounds=canvas.getBoundingClientRect();
    const scale=distance/Math.min(bounds.height*1.10,bounds.width*.88);
    const sn=Math.sin(yaw),cs=Math.cos(yaw);
    center[0]-=(dx*cs+dy*sn*Math.sin(pitch))*scale;
    center[1]+=dy*scale*Math.cos(pitch);
    center[2]+=(dx*sn-dy*cs*Math.sin(pitch))*scale;
    queue();
  }
  canvas.oncontextmenu=e=>e.preventDefault();
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    contacts.set(e.pointerId,e);
  };
  canvas.onlostpointercapture=canvas.onpointercancel=canvas.onpointerup=e=>contacts.delete(e.pointerId);
  canvas.onpointermove=e=>{
    const prev=contacts.get(e.pointerId);
    if (!prev) return;
    const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;
    if (contacts.size===2) {
      const p=[...contacts.values()].find(p=>p.pointerId!==e.pointerId);
      const span=t=>Math.hypot(t.clientX-p.clientX,t.clientY-p.clientY);
      changeDistance(span(prev)/Math.max(1,span(e)));
      pan(dx/2,dy/2);
    } else if (e.buttons===2 || e.shiftKey) pan(dx,dy);
    else rotate(dx,dy);
    contacts.set(e.pointerId,e);
  };
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    changeDistance(Math.exp(clamp(e.deltaY,-100,100)*.002));
  },{passive:false});
  canvas.onkeydown=e=>{
    const action={ArrowUp:()=>rotate(0,10),ArrowDown:()=>rotate(0,-10),ArrowLeft:()=>rotate(-10,0),
      ArrowRight:()=>rotate(10,0),'+':()=>changeDistance(.9),'-':()=>changeDistance(1.1),' ':()=>play.click()}[e.key];
    if(action){e.preventDefault();action();}
  };
  root.querySelector(replay?'[data-top]':'#top-view').onclick=()=>reset(true);
  root.querySelector(replay?'[data-reset]':'#reset-view').onclick=()=>reset();
  reset();
  new ResizeObserver(resize).observe(canvas);
  const hint=root.querySelector('.view-hint');
  const maps=replay?window.replayMaps:window.sceneMaps;
  const loading=new Set();
  function selectMap(){
    const id=group.dataset.scene;
    samples=null;
    voxels.clear();
    built=-1;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    delete canvas.dataset.scene;
    delete canvas.dataset.frame;
    delete canvas.dataset.centers;
    if (timestamp) timestamp.value='';
    if (!active || !id) return;
    if (maps[id]) {
      samples=replay?decodeReplay(maps[id]):maps[id];
      if(!replay) window.sceneMap=samples;
      frame=Number(group.dataset.frame||0);
      canvas.dataset.scene=id;
      hint.textContent='Drag to rotate · Scroll or pinch to zoom';
      reset();
      return;
    }
    hint.textContent='Loading 3D scene…';
    if (loading.has(id)) return;
    loading.add(id);
    const script=document.createElement('script');
    script.onload=()=>{
      loading.delete(id);
      if (!replay && id==='0562') maps[id]=window.sceneMap;
      if (group.dataset.scene===id && maps[id]) selectMap();
      else if (!replay) window.sceneMap=maps[group.dataset.scene];
    };
    script.onerror=()=>{
      loading.delete(id);
      if(group.dataset.scene===id)hint.textContent='3D data unavailable.';
    };
    const url=replay?'replays/val'+id+'/map.js':id==='0562'?'map-data.js':'map-'+id+'.js';
    script.src=window.offlineAssetURL ? window.offlineAssetURL(url) : url;
    document.head.append(script);
  }
  group.addEventListener('mapchange',selectMap);
  new IntersectionObserver(entries=>{
    active=entries.at(-1).isIntersecting;
    if(active && !samples)selectMap();
    queue();
  },{rootMargin:'450px'}).observe(group);
}

createMapViewer($('#map-sync'),$('#explore'));
document.addEventListener('DOMContentLoaded',()=>{
  createMapViewer($('#player'),$('.replay-map'),true);
});
