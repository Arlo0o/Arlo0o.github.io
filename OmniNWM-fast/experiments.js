// Each synchronized comparison is encoded on a single video timeline.
(() => {
  const el = id => document.getElementById(id);
  const path = file => {
    const version = /^(dreams|teacher|compare|dist|vista|depth)-(0916|0770)\./.test(file) ? 'matched17'
      : /^(sensor|adaptation)-/.test(file) ? 'spatial3-surroundocc'
      : file.startsWith('calibration-') ? 'spatial3' : '3';
    const url = 'experiments/' + file + '?v=' + version;
    return window.offlineAssetURL ? window.offlineAssetURL(url) : url;
  };
  const make = (tag, css, text) => {
    const node = document.createElement(tag);
    if (css) node.className = css;
    if (text != null) node.textContent = text;
    return node;
  };
  const jump = document.querySelector('.jump');
  const topics = [...jump.querySelectorAll('a')];
  const menu = make('select','jump-select');
  menu.setAttribute('aria-label','Jump to results section');
  topics.forEach(a => menu.add(new Option(a.textContent,a.hash)));
  menu.onchange = () => { location.hash = menu.value; };
  jump.append(make('span','jump-label','Results'),menu);
  function updateSection() {
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const current = atEnd ? topics.at(-1) :
      topics.filter(a => el(a.hash.slice(1)).getBoundingClientRect().top < 205).pop() || topics[0];
    if (current.hasAttribute('aria-current')) return;
    topics.forEach(a => a.removeAttribute('aria-current'));
    current.setAttribute('aria-current','location');
    menu.value = current.hash;
  }
  window.addEventListener('scroll',updateSection,{passive:true});
  window.addEventListener('resize',updateSection);
  updateSection();
  function choose(parent, name, labels, update, start = 0, onChange) {
    const group = make('div',name==='Scene'?'options scene-options':'options');
    group.setAttribute('role','group');
    group.setAttribute('aria-label', name);
    const buttons = labels.map((text, index) => {
      const b = make('button','',text);
      b.type = 'button';
      b.onclick = event => {
        buttons.forEach((btn, i) => btn.setAttribute('aria-pressed', String(i === index)));
        update(index);
        if (event) onChange?.();
      };
      group.append(b);
      return b;
    });
    parent.append(group);
    buttons[start].onclick();
    return buttons;
  }

  const comparisonScenes=['0916','0770'];
  // Depth tiles are GT, DAV2, ours above teacher, released OmniNWM, DiST-T.
  const depthMethods=[
    {label:'Depth Anything V2',tile:1},
    {label:'Causal Teacher',tile:3},
    {label:'DiST-T',tile:5},
    {label:'Released OmniNWM (50)',tile:4}
  ];
  // Tile indices in the 3 × 2 source. GT and joint four-step predictions occupy 0 and 2.
  const semanticMethods=[
    {label:'OmniDreams + DAV2/SF',tile:3},
    {label:'OmniNWM-fast + DAV2/SF',tile:1},
    {label:'Released OmniNWM (50)',tile:4},
    {label:'Causal teacher (50)',tile:5}
  ];
  // Variants share a packed video, so switching even a paused frame needs no seek.
  const variants={
    components:{picker:'component-method',label:'Refinement component',options:[
      {label:'Dynamic veto',tiles:[0,5,3,1],names:['GT','Masked 4DGS','No dynamic veto','Full refiner']},
      {label:'History copy',tiles:[0,5,2,1],names:['GT','Masked 4DGS','No history copy','Full refiner']},
      {label:'Texture head',tiles:[0,5,1,4],names:['GT','Masked 4DGS','Base refiner','With FD texture']}
    ]},
    adaptation:{picker:'spatial-method',label:'Sensor output',options:[
      {label:'Occupancy',tiles:[0,1,2],names:['GT','Stage 1 · Recorded','Stage 2 · Adapted']},
      {label:'LiDAR',tiles:[3,4,5],names:['GT','Stage 1 · Recorded','Stage 2 · Adapted']}
    ]}
  };
  // Decode once, display the synchronized regions without the source title bands.
  function captions(key) {
    const family=key.split('-')[0], ours='OmniNWM-fast';
    const baseline={compare:'OmniNWM · single view',teacher:'Causal teacher',dist:'DiST-T',
      vista:'Vista',dreams:'OmniDreams + HD map',long:'Causal teacher'}[family];
    if (key.startsWith('actions-9-')) return ['Accelerate and cruise','Steer and stop','Stop and restart'];
    if (key.startsWith('actions-25-')) return ['Continuous steering','Pause between turns','Pause · 15 km/h limit'];
    if (baseline) return ['GT',baseline,ours];
    const sets={
      steps:[ours+' · 2 steps',ours+' · 4 steps'],
      native:['GT',ours+' · 2 steps',ours+' · 4 steps'],
      ablation:['GT',key.includes('teacher')?'Stage 1 · Causal teacher':(key.includes('flow')||key.includes('stage2'))?'Stage 2 · Flow-map initialization':'Stage 3 · Self-forcing DMD','Stage 4 · FD calibration'],
      stage:['GT','Self-forcing DMD','Calibrated model'],
      actions:['Keep straight','Left lane change','Right turn'],
      map:['Top view','Raw render','Refined view'],
      sweep:['Raw 4DGS',key.includes('lama')?'LaMa':'Telea',ours],
      semantics:['GT',semanticMethods[0].label,ours],
      depth:['GT',depthMethods[0].label,ours],
      sensor:['RGB','3D Semantic Occupancy','LiDAR'],
      'trajectory-matched':['GT','Comparison model',ours,'Aligned Camera Paths'],
      calibration:['GT','Single frame','Streaming']
    };
    return variants[family]?.options[0].names || sets[key] || sets[family] || ['Generated RGB','Metric depth','Semantics'];
  }

  // A single decoder keeps the two fixed views and the selected baseline on the same exposure.
  function setupTrajectory(video,grid,restart) {
    const allMethods=[
      ['six','OmniNWM (6-View)','OmniNWM'],
      ['dreams','OmniDreams (+Map)','OmniDreams'],
      ['teacher','Causal teacher','Teacher']
    ];
    const labels=captions('trajectory-matched');
    const panels=labels.map(label=>{
      const fig=make('figure'),title=make('figcaption','',label),canvas=make('canvas');
      canvas.width=600;canvas.height=336;
      fig.append(title,canvas);
      grid.append(fig);
      return {fig,title,ctx:canvas.getContext('2d',{alpha:false})};
    });
    const legend=make('div','legend'),baseline=make('span');
    legend.append(make('span','','GT'),baseline,make('span','','Ours'));
    panels[3].fig.append(legend);
    const ctx=panels[3].ctx;
    const colors=['#35495c','#aa571e','#126e74'];
    const poster=new Image();
    let method=0,frame=0,pathsForScene=cameraPaths,methods=allMethods;

    // All methods share one metric grid. Right is forward, up is vehicle left.
    function plot() {
      ctx.fillStyle='#f5f8fa';
      ctx.fillRect(0,0,600,336);
      ctx.strokeStyle='#cbd7dd';ctx.lineWidth=1.5;
      const points=Object.values(pathsForScene).flat();
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
      const scale=Math.min(60,520/(x1-x0),172/(y1-y0));
      const step=scale<35?2:1;
      const ox=300-scale*(x0+x1)/2,oy=144+scale*(y0+y1)/2;
      ctx.beginPath();
      for(let x=ox%(scale*step);x<600;x+=scale*step){ctx.moveTo(x,0);ctx.lineTo(x,269);}
      for(let y=oy%(scale*step);y<269;y+=scale*step){ctx.moveTo(0,y);ctx.lineTo(600,y);}
      ctx.stroke();
      ctx.font='500 22px system-ui';ctx.fillStyle='#455d6b';
      ctx.fillText(step+' m grid',18,33);
      ctx.fillText('Forward →',461,33);
      const keys=['gt',methods[method][0],'fd'];
      const paths=keys.map(k=>pathsForScene[k].map(([x,y])=>[ox+scale*x,oy-scale*y]));
      function trace(points,j,end) {
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        for(let i=1;i<=end;i++)ctx.lineTo(...points[i]);
        ctx.strokeStyle=colors[j];
        ctx.lineWidth=[8,5,4][j];
        ctx.setLineDash(j===1?[10,6]:[]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha=.32;
      paths.forEach((pts,j)=>trace(pts,j,16));
      ctx.globalAlpha=1;
      paths.forEach((pts,j)=>trace(pts,j,frame));
      paths.forEach((pts,j)=>{
        const [x,y]=pts[frame];
        ctx.beginPath();
        ctx.arc(x,y,[15,11,7][j],0,Math.PI*2);
        ctx.fillStyle=colors[j];ctx.fill();
        ctx.strokeStyle='#ffffff';ctx.lineWidth=2;ctx.stroke();
      });
      grid.dataset.frame=frame;
    }
    function paint() {
      const source=video.readyState>=2?video:poster;
      if(source===poster && !poster.naturalWidth)return;
      [0,1+method,1+methods.length].forEach((col,i)=>{
        panels[i].ctx.drawImage(source,col*612,0,600,336,0,0,600,336);
      });
      plot();
    }
    function sync(time) {
      frame=Math.min(16,Math.max(0,Math.floor(time*12+.001)));
      paint();
    }
    for(const event of ['loadeddata','seeked','pause'])video.addEventListener(event,()=>sync(video.currentTime));
    if(video.requestVideoFrameCallback){
      const tick=(_,metadata)=>{
        sync(metadata.mediaTime);
        video.requestVideoFrameCallback(tick);
      };
      video.requestVideoFrameCallback(tick);
    }else video.addEventListener('timeupdate',()=>sync(video.currentTime));
    return key=>{
      pathsForScene=key==='trajectory-matched'?cameraPaths:extraPaths[key];
      methods=allMethods.filter(([name])=>pathsForScene[name]);
      el('trajectory-pick').replaceChildren();
      frame=0;
      poster.onload=paint;
      poster.src=video.poster;
      choose(el('trajectory-pick'),'Trajectory comparison',methods.map(m=>m[1]),i=>{
        method=i;
        const [key,name,short]=methods[i];
        panels[1].title.textContent=name;
        baseline.textContent=short;
        grid.dataset.method=key;
        video.setAttribute('aria-label',[labels[0],name,labels[2],labels[3]].join(', '));
        paint();
      },0,restart);
    };
  }

  function setupPanels(video, controls, restart) {
    const player=video.parentElement;
    if (player.classList.contains('single')) return ()=>{};
    const sensors=player.id==='sensor-film';
    const grid=sensors?make('table','sensor-grid'):make('div','panels');
    player.classList.add('multi');
    video.setAttribute('aria-hidden','true');
    video.after(grid);
    grid.onclick=()=>video.click();
    if (player.id==='trajectory-film') return setupTrajectory(video,grid,restart);
    let draws=[],poster,methodIndex=0;
    const zoom=make('select','zoom');
    if (player.id!=='map-film') {
      zoom.setAttribute('aria-label','Synchronized detail zoom');
      ['Full view','2× left','2× center','2× right'].forEach(label=>zoom.add(new Option(label)));
      zoom.onchange=paint;
      controls.append(zoom);
    }
    function paint() {
      const source=video.readyState>=2?video:poster;
      if (!source || (source===poster && !poster.naturalWidth)) return;
      draws.forEach(draw=>draw(source));
    }
    for (const event of ['loadeddata','seeked','pause']) video.addEventListener(event,paint);
    if (video.requestVideoFrameCallback) {
      const tick=()=>{paint();video.requestVideoFrameCallback(tick);};
      video.requestVideoFrameCallback(tick);
    } else if (sensors) {
      // Some browsers emit timeupdate only four times a second.
      let request, lastFrame;
      function refresh() {
        const frame=Math.floor(video.currentTime*60);
        if (frame!==lastFrame) paint();
        lastFrame=frame;
        if (!video.paused) request=requestAnimationFrame(refresh);
      }
      video.addEventListener('playing',()=>{cancelAnimationFrame(request);refresh();});
      video.addEventListener('pause',()=>cancelAnimationFrame(request));
    } else video.addEventListener('timeupdate',paint);
    function addTile(target,w,h,gap,twoRows,sourceIndex) {
      const canvas=make('canvas'), ctx=canvas.getContext('2d',{alpha:false});
      canvas.width=w;
      canvas.height=h;
      target.append(canvas);
      draws.push(source=>{
        const tile=sourceIndex();
        if (tile===null) return;
        const x=(twoRows ? tile%3 : tile)*(w+gap);
        const y=twoRows ? Math.floor(tile/3)*h : 0;
        const z=zoom.selectedIndex;
        if (z>0) ctx.drawImage(source,x+(z-1)*w/4,y+h/4,w/2,h/2,0,0,w,h);
        else ctx.drawImage(source,x,y,w,h,0,0,w,h);
      });
    }
    function loadPoster() {
      poster=new Image();
      poster.onload=paint;
      poster.src=video.poster;
    }
    if (sensors) {
      // The six tiles use one decoder and the same crop controls for every scene.
      grid.setAttribute('aria-label','Recorded RGB at 12 Hz, occupancy labels at 2 Hz, measured LiDAR at 20 Hz and predictions at 12 Hz');
      const head=grid.createTHead().insertRow();
      head.insertCell();
      for (const label of captions('sensor')) {
        const th=make('th','',label);
        th.scope='col';
        head.append(th);
      }
      const body=grid.createTBody();
      for (const [i,label] of ['GT','OmniNWM-fast'].entries()) {
        const row=body.insertRow();
        const th=make('th','',label);
        th.scope='row';
        row.append(th);
        for (let col=0;col<3;col++) {
          addTile(row.insertCell(),video.width/3,video.height/2,0,true,()=>i*3+col);
        }
      }
      return loadPoster;
    }
    return key=>{
      const depth=key.startsWith('depth-');
      const simpleSem=key.startsWith('semantics-') && key!=='semantics-0795';
      const group=variants[key.split('-')[0]];
      const twoRows=depth || key==='semantics-0795' || !!group;
      const names=captions(key), gap=simpleSem || twoRows || key.startsWith('calibration-') || names.length===2 ? 0 : 12;
      const w=twoRows ? video.width/3 : simpleSem ? video.width/4 : (video.width-gap*(names.length-1))/names.length;
      const columns=simpleSem ? [0,null,3] : key.startsWith('steps-val') ? [1,0] : names.map((_,i)=>i);
      const stage=key.startsWith('stage-');
      const h=twoRows ? video.height/2 : stage ? 448 : video.height;
      grid.replaceChildren();
      grid.style.setProperty('--cols',names.length);
      draws=[];
      names.forEach((label,i)=>{
        const fig=make('figure');
        fig.append(make('figcaption','',label));
        grid.append(fig);
        addTile(fig,w,h,gap,twoRows,()=>columns[i]);
        if (stage && i) {
          const x=columns[i]*(w+gap);
          const aux=make('div','aux');
          for (let k=0;k<2;k++) {
            const tile=make('figure'), img=make('canvas');
            img.width=400;img.height=224;
            const context=img.getContext('2d');
            draws.push(source=>context.drawImage(source,x+k*400,452,400,224,0,0,400,224));
            tile.append(make('figcaption','',k?'Semantics':'Depth'),img);
            aux.append(tile);
          }
          fig.append(aux);
        }
      });
      loadPoster();
      if (group) {
        const picker=el(group.picker);
        picker.replaceChildren();
        choose(picker,group.label,group.options.map(option=>option.label),i=>{
          methodIndex=i;
          const {tiles,names}=group.options[i];
          tiles.forEach((tile,col)=>{
            columns[col]=tile;
            grid.children[col].querySelector('figcaption').textContent=names[col];
          });
          video.setAttribute('aria-label',group.options[i].label+', '+names.join(', '));
          paint();
        },methodIndex);
      } else if (twoRows || simpleSem) {
        const methods=depth ? depthMethods : simpleSem ? [
          {label:'Released OmniNWM (50)',tile:1},{label:'Causal teacher (50)',tile:2}
        ] : semanticMethods;
        const picker=el(depth?'depth-method':'semantics-method');
        const comparison=grid.children[1];
        picker.replaceChildren();
        choose(picker,depth?'Depth comparison method':'Semantic comparison method',methods.map(m=>m.label),i=>{
          methodIndex=i;
          const {label,tile}=methods[i];
          columns[1]=tile;
          comparison.querySelector('figcaption').textContent=label;
          comparison.querySelector('canvas').style.visibility=tile===null?'hidden':'visible';
          names[1]=label+(tile===null?' unavailable':'');
          video.setAttribute('aria-label',names.join(', '));
          paint();
        },Math.min(methodIndex,methods.length-1));
      }
      if (depth) el('depth-note').textContent='GT from 17 projected LiDAR scans';
    };
  }

  function film(id) {
    const player = el(id), v = player.querySelector('video');
    const area = id==='map-film' ? el('map-sync') : player;
    let frames = 0, frequency = 12, pending = null;
    const controls = make('div','frame-controls');
    const button = (title,sign,action) => {
      const b = make('button','',sign);
      b.setAttribute('aria-label',title);
      b.title = title;
      b.onclick = action;
      return b;
    };
    const range = make('input');
    range.type = 'range';
    range.min = range.value = 0;
    range.step = 1;
    range.setAttribute('aria-label','Playback position');
    const position = () => pending ?? Math.max(0, Math.min(frames-1, Math.floor(v.currentTime*frequency+0.0001)));
    function display(frame) {
      range.value = frame;
      if (area!==player && area.dataset.frame!==String(frame)) {
        area.dataset.frame=frame;
        area.dispatchEvent(new CustomEvent('mapframe',{detail:frame}));
      }
      const time = (area!==player && window.sceneMap) ? window.sceneMap[frame].time_s : frame/frequency;
      range.setAttribute('aria-valuetext',time.toFixed(2)+' seconds');
    }
    function seek(frame) {
      v.pause();
      const next = Math.max(0,Math.min(frames-1,frame));
      display(next);
      if (!v.readyState) {
        const started = pending !== null;
        pending = next;
        if (!started) {
          v.preload = 'auto';
          v.load();
        }
        return;
      }
      pending = null;
      v.currentTime = (next + .01)/frequency;
    }
    const toggle = () => v.paused ? v.play().catch(()=>{}) : v.pause();
    const play = button('Play','▶',toggle);
    const full = button('Full screen','⛶',()=>toggleFullScreen(area));
    controls.append(play,range);
    // A method switch within one packed clip must also cancel a pending seek.
    function restart() {
      pending=null;
      display(0);
      v.currentTime=0;
      v.play().catch(()=>{});
    }
    const updatePanels=setupPanels(v,controls,restart);
    const speed=make('select');
    speed.setAttribute('aria-label','Playback speed');
    [.25,.5,1,1.5,2].forEach(n=>speed.add(new Option(n+'×',n,false,n===1)));
    controls.append(speed,full);
    area.append(controls);
    v.controls = false;
    v.onclick = toggle;
    range.oninput = () => seek(Number(range.value));
    let tick;
    function refresh() {
      display(position());
      if (!v.paused) tick = requestAnimationFrame(refresh);
    }
    v.onplay = v.onpause = () => {
      const action = v.paused ? 'Play' : 'Pause';
      play.textContent = v.paused ? '▶' : 'Ⅱ';
      play.title = action;
      play.setAttribute('aria-label',action);
      cancelAnimationFrame(tick);
      refresh();
    };
    v.onseeked = () => display(position());
    v.onloadedmetadata = () => {
      if (pending !== null) {
        v.currentTime = (pending + .01)/frequency;
        pending = null;
      }
      else if (v.paused && !v.seeking) display(position());
    };
    const notice=make('p','note','Video unavailable.');
    notice.hidden=true;
    player.append(notice);
    v.onerror=()=>{notice.hidden=false;};
    let rate=1;
    speed.onchange=()=>{rate=v.defaultPlaybackRate=v.playbackRate=+speed.value;};
    playOnView(v,area);
    return (key, count, fps, keepFrame = false, size = null) => {
      if (size) {
        [v.width,v.height] = size;
        player.classList.toggle('single',Boolean(size[2]));
      }
      v.style.aspectRatio = v.width+' / '+v.height;
      const switching = frames > 0 && !keepFrame;
      const target = keepFrame ? Math.min(count-1,position()) : 0;
      frames = count;
      frequency = fps;
      range.max = count-1;
      notice.hidden=true;
      v.setAttribute('aria-label',player.classList.contains('single')?'Generated RGB':captions(key).join(', '));
      const unchanged=v.getAttribute('src')===path(key+'.mp4');
      if (!unchanged) v.poster=path(key+'.jpg');

      if (unchanged) {
        updatePanels(key);
        display(position());
        return;
      }
      const playing = switching || !v.paused;
      pending = target || null;
      v.preload = playing || target ? 'auto' : 'none';
      display(target);
      controls.hidden = false;
      v.controls = false;
      v.src = path(key+'.mp4');
      updatePanels(key);
      v.defaultPlaybackRate = v.playbackRate = rate;
      if (playing) v.play().catch(()=>{});
    };
  }
  // Scene numbers are local to each gallery. Keep dataset IDs in the file paths.
  const sceneLabel = i => 'Scene ' + (i + 1);
  // Extra compact scenes cover scene-specific baselines and interactive map/sensor switching.
  const compact = document.documentElement.hasAttribute('data-compact-demo');
  const compactSceneCounts = {'control-scene':2, drive:2, depth:2, map:2, sensor:2, spatial:2};
  function chooseScene(id, files, update) {
    const scenes = compact ? files.slice(0, compactSceneCounts[id] || 1) : files;
    choose(el(id+'-pick'),'Scene',scenes.map((_,i)=>sceneLabel(i)),i=>update(scenes[i],i));
  }
  function gallery(id, files, count, fps) {
    const show=film(id+'-film');
    chooseScene(id,files,file=>show(file,count,fps));
  }
  const forecast = film('forecast-film');
  // The 17 target exposures match. OmniDreams uses an earlier input by 48 frames
  // for 0916 and 42 frames for 0770.
  const forecastMethods=[
    ['OmniDreams + HD map','dreams'],['Causal teacher','teacher'],
    ['OmniNWM','compare'],['DiST-T','dist'],['Vista','vista']
  ];
  let forecastMethod=0;
  chooseScene('drive',comparisonScenes,scene=>{
    el('streams').querySelector(':scope > .options')?.remove();
    choose(el('streams'),'Comparison method',forecastMethods.map(m=>m[0]),i=>{
      forecastMethod=i;
      forecast(forecastMethods[i][1]+'-'+scene,17,12);
    },forecastMethod);
  });
  const sampling = film('sampling-film');
  const stepSets = [
    {label:'Long rollouts', size:[1600,376], clips:[['steps-val99',313],['steps-val25',221],['steps-val147',229]]},
    {label:'17 frames + GT', size:[2424,448], clips:[['native-8',17],['native-117',17],['native-147',17]]}
  ];
  const stepPicker=el('sampling-pick');
  const stepScenes=make('div','picker');
  stepPicker.append(stepScenes);
  choose(stepPicker,'Clip type',stepSets.map(set=>set.label),i=>{
    const {clips,size}=stepSets[i];
    stepScenes.replaceChildren();
    const examples = compact ? clips.slice(0,1) : clips;
    choose(stepScenes,'Scene',examples.map((_,j)=>sceneLabel(j)),j=>{
      const [file,count]=examples[j];
      sampling(file,count,12,false,size);
    });
  });
  const training = film('training-film');
  const stages = ['Causal teacher','Flow-map initialization','Self-forcing DMD'];
  const longScenes=['0559','1066','0795'];
  let trainingStage=2;
  chooseScene('training-scene',longScenes,scene=>{
    el('training-pick').replaceChildren();
    choose(el('training-pick'),'Training stage',stages,i=>{
      trainingStage=i;
      const file=scene==='0559'?['teacher','flow','0559'][i]:['teacher','stage2','stage3'][i]+'-'+scene;
      training('ablation-'+file,65,12);
    },trainingStage);
  });
  gallery('stage',[94,69,10,0].map(n=>'stage-'+n),65,10);

  const showDepth=film('depth-film');
  chooseScene('depth',comparisonScenes,scene=>showDepth('depth-'+scene,17,12));
  const semanticFilm=film('semantics-film');
  chooseScene('semantics',['0795','1066','0625'],id=>{
    semanticFilm('semantics-'+id,32,12,false,id==='0795'?[2400,896]:[3200,448]);
  });
  const control=film('control-film');
  let mode=0;
  const controlScenes=[
    {clip:'actions-9',frames:193},
    {clip:'actions',frames:64},
    {clip:'actions-25',frames:193}
  ];
  chooseScene('control-scene',controlScenes,({clip,frames})=>{
    el('control-pick').replaceChildren();
    let switching=true;
    choose(el('control-pick'),'Predicted output',['RGB','Depth','Semantics'],i=>{
      mode=i;
      control(clip+'-'+['rgb','depth','semantics'][i],frames,12,!switching);
      switching=false;
    },mode);
  });
  const trajectory=film('trajectory-film');
  chooseScene('trajectory-scene',['trajectory-matched',...Object.keys(extraPaths)],(key,i)=>{
    trajectory(key,17,12,false,[i?1824:3048,336]);
  });
  for (const clip of document.querySelectorAll('.view-highlights video')) playOnView(clip,clip);
  const mapFilm=film('map-film');
  chooseScene('map',['0039','0562','0559'],id=>{
    const group=el('map-sync');
    group.dataset.scene=id;
    group.dispatchEvent(new Event('mapchange'));
    mapFilm('map-'+id,33,6);
  });
  const view=film('view-film');
  chooseScene('view',['0770','0916','0795'],scene=>{
    el('view-pick').querySelector('.options:not(.scene-options)')?.remove();
    const methods=scene==='0795'?['Telea']:['Telea','LaMa'];
    choose(el('view-pick'),'Completion method',methods,i=>{
      view('sweep-'+methods[i].toLowerCase()+'-'+scene,33,12);
    },methods.length-1);
  });

  // Seek by model frame. The 60 fps composite also preserves every intervening LiDAR scan.
  gallery('sensor',['sensor-0109','sensor-0555','sensor-0003'],65,12);
  gallery('component',['494','590','634','664'].map(s=>'components-'+s),60,6);
  const sensorScenes=['0039','0770','0559','0795','0101','1066'];
  gallery('spatial',sensorScenes.map(s=>'adaptation-'+s),181,12);
  gallery('calibration',sensorScenes.map(s=>'calibration-'+s),181,12);

  const longFilm=film('long-film');
  chooseScene('long-scene',longScenes,(scene,index)=>{
    const methods=index?['Causal teacher']:['Causal teacher','OmniDreams'];
    const picker=el('long-pick');
    picker.replaceChildren();
    let switching=true;
    choose(picker,'Long rollout',methods,i=>{
      longFilm((i?'dreams-':'long-')+scene,193,12,!switching);
      switching=false;
    });
  });
})();
