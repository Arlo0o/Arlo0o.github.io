// Each panel has its own image sequence. The replay clock only advances
// when every requested panel has decoded the same exposure.
window.replayFrames = {};
(() => {
  function fitDashboard(area) {
    const layout=area.querySelector('.replay-layout');
    const resize=()=>layout.style.setProperty('--scale',area.getBoundingClientRect().width/1920);
    new ResizeObserver(resize).observe(area);
    resize();
  }
  function signed(value,precision=2) {
    return (value<0?'-':'+')+Math.abs(value).toFixed(precision);
  }
  function groundTruthControl({speed,yaw}) {
    // Pose-derived speed fluctuates even during steady driving.
    if (speed < 0.5) return {keys:'', state:'Stopped'};
    if (yaw > 2) return {keys:'wa', state:'Turning left'};
    if (yaw < -2) return {keys:'wd', state:'Turning right'};
    return {keys:'w', state:'Moving'};
  }
  function startAcademicReplay(root) {
    const area=root.querySelector('.dashboard');
    fitDashboard(area);
    const panels=[...area.querySelectorAll('img[data-channel]')].map(image=>({
      channel:image.dataset.channel,alt:image.alt,image
    }));
    const bar=document.createElement('div');
    bar.className='frame-controls';
    bar.innerHTML='<button aria-label="Play">▶</button><input aria-label="Playback position" type="range" min="0" max="192" value="0"><select aria-label="Playback speed"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select><button aria-label="Full screen">⛶</button>';
    const [button,slider,rate,full]=bar.children;
    const map=root.querySelector('.replay-map');
    const focus=map.querySelector('[data-focus]');
    focus.onclick=()=>{
      const enlarged=map.classList.toggle('map-focus');
      focus.setAttribute('aria-pressed',String(enlarged));
      focus.querySelector('use').setAttribute('href',enlarged?'#restore':'#expand');
      focus.title=enlarged?'Restore map size':'Enlarge map';
      focus.setAttribute('aria-label',focus.title);
      if (enlarged) map.scrollIntoView({block:'nearest'});
    };
    const status=document.createElement('p');
    status.setAttribute('role','status');
    status.hidden=true;
    root.querySelector('.replay-toolbar').append(bar);
    full.innerHTML='<svg aria-hidden="true"><use href="#expand"/></svg>';
    root.append(status);
    function showPlaybackAction(playing) {
      const action=playing?'Pause':'Play';
      button.setAttribute('aria-label',action);
      button.innerHTML='<svg aria-hidden="true"><use href="#'+action.toLowerCase()+'"/></svg>'+action;
    }
    showPlaybackAction(false);
    const keyboard=area.querySelector('.keys');
    const keys=[...keyboard.querySelectorAll('[data-key]')];
    const fields=Object.fromEntries([...area.querySelectorAll('[data-value]')].map(el=>[el.dataset.value,el]));
    const pointer=area.querySelector('.rig polygon'), history=area.querySelector('.history');
    const dot=area.querySelector('.speed-plot circle');
    const ribbon=area.querySelector('.road-ribbon polygon');
    let scene,frames,graph,revision=0,displayed=0,timer,busy=false,manualPause=false;
    const assets=new Map();
    const versions={occupancy:'?v=spatial3-surroundocc',lidar:'?v=spatial3'};
    async function loadImage(url,alt,channel) {
      const image=new Image();
      image.alt=alt;
      image.decoding='async';
      if (channel) image.dataset.channel=channel;
      image.src=window.offlineAssetURL ? window.offlineAssetURL(url) : url;
      await image.decode();
      return image;
    }
    function assetsFor(index) {
      if (!assets.has(index)) {
        const base='replays/val'+scene+'/';
        const file=String(index).padStart(3,'0')+'.webp';
        const images=panels.map(({channel,alt})=>loadImage(base+channel+'/'+file+(versions[channel]||''),alt,channel));
        assets.set(index,Promise.all(images).catch(()=>null));
        if (assets.size>10) assets.delete(assets.keys().next().value);
      }
      return assets.get(index);
    }
    function prefetch() {
      for(let n=1;n<=4;n++) assetsFor((displayed+n)%frames.length);
    }
    let initial;
    function telemetry(i) {
      const f=frames[i], [x,y]=f.camera;
      const groundTruth=!!f.xy;
      const control=groundTruth?groundTruthControl(f):f;
      if (scene!==root.dataset.scene) {
        const label=root.querySelector('[data-id="'+scene+'"] b').textContent;
        root.querySelector('.replay-title strong').textContent=label;
        keyboard.title=groundTruth?'Key inputs inferred from ground-truth ego motion':'Recorded key inputs';
        keyboard.setAttribute('aria-label',keyboard.title);
      }
      keys.forEach(k=>k.classList.toggle('active',control.keys.includes(k.dataset.key)));
      fields.frame.textContent='Frame  '+(i+1)+' / '+frames.length;
      fields.speed.textContent=f.speed.toFixed(1);
      fields.mps.textContent=(f.speed/3.6).toFixed(2)+' m/s';
      history.setAttribute('points',graph.slice(0,i+1).join(' '));
      dot.setAttribute('cx',graph[i][0]);
      dot.setAttribute('cy',graph[i][1]);
      fields.lateral.textContent=signed(groundTruth?f.xy[1]:f.lateral)+' m';
      fields.yaw.textContent=signed(f.yaw,1)+' °/s';
      fields.state.textContent=groundTruth?control.state:
        f.speed<.000036?'Stopped':f.keys.includes('s')?'Braking':
        f.keys.includes('b')?'Accelerating':f.keys.includes('a')?'Turning left':
        f.keys.includes('d')?'Turning right':f.speed>frames[i-1]?.speed?'Accelerating':'Cruising';
      pointer.setAttribute('transform','translate('+(1413+244*x)+' '+(169-88*y)+')');
      fields.horizontal.textContent=signed(x)+' m';
      fields.vertical.textContent=signed(y)+' m';
    }
    async function show(index) {
      const request=++revision;
      busy=true;
      const [images,first]=await Promise.all([assetsFor(index),initial]);
      if (request!==revision) return;
      busy=false;
      if (!images || !first) {
        pause();
        assets.delete(index);
        status.hidden=false;
        status.textContent='Frame unavailable. Select a scene to retry.';
        return;
      }
      status.hidden=true;
      // Commit the new images and live readouts in the same browser paint.
      panels.forEach((panel,i)=>{
        if(panel.image!==images[i]) panel.image.replaceWith(images[i]);
        panel.image=images[i];
        if(panel.channel==='rgb' && frames[index].xy) {
          panel.image.alt=frames[index].route?'Generated front view with the ground-truth route':'Generated front view';
        }
      });
      // GT routes use the same 2 s / 12 m projection baked into the keyboard clips.
      ribbon.setAttribute('points',frames[index].route || '');
      if (!first.isConnected) area.querySelector('.initial').replaceWith(first);
      const changed=scene!==root.dataset.scene;
      telemetry(index);
      root.dataset.frame=displayed=index;
      root.dataset.scene=scene;
      if(changed) root.dispatchEvent(new Event('mapchange'));
      root.dispatchEvent(new CustomEvent('mapframe',{detail:index}));
      slider.value=index;
      slider.setAttribute('aria-valuetext',(index/12).toFixed(2)+' seconds');
      if (timer) prefetch();
    }
    function pause() {
      clearInterval(timer);
      timer=null;
      showPlaybackAction(false);
    }
    async function play() {
      clearInterval(timer);
      timer=setInterval(()=>{
        if (!busy) show((displayed+1)%frames.length);
      },1000/(12*Number(rate.value)));
      showPlaybackAction(true);
      prefetch();
    }
    function change(id) {
      scene=id;
      frames=window.replayFrames[id];
      assets.clear();
      displayed=0;
      slider.max=frames.length-1;
      initial=loadImage('replays/val'+id+'/initial.webp','Initial front camera view')
        .then(img=>{img.className='initial';return img;},()=>null);
      const limit=Math.max(1,...frames.map(f=>f.speed));
      graph=frames.map((f,i)=>[43+Math.round(326*i/(frames.length-1)),879-Math.round(60*f.speed/limit)]);
      show(0);
    }
    slider.oninput=()=>{manualPause=true;pause();show(+slider.value);};
    rate.onchange=()=>{if (timer) play();};
    button.onclick=()=>{
      manualPause=!!timer;
      if (manualPause) pause();
      else play();
    };
    area.addEventListener('click',e=>{if(e.target.matches('img[data-channel]')) button.click();});
    full.onclick=()=>toggleFullScreen(root);
    change('9');
    // A delayed visibility callback must respect a seek made as the panel enters view.
    playOnView({play:()=>manualPause?Promise.resolve():play(),pause,get paused(){return !timer;}},root);
    return id=>{
      const selected=root.querySelector('[data-id="'+id+'"]');
      const track=selected.parentElement;
      track.scrollLeft=selected.offsetLeft-(track.clientWidth-selected.offsetWidth)/2;
      change(id);
      if (!manualPause) play();
    };
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const drive=startAcademicReplay($('#player'));
    exclusive('.scenes button',({id})=>drive(id));
  });
})();
