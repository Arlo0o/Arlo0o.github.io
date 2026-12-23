'use strict';
// No upstream service. All virtual project URLs live inside this registration.
const base = self.registration.scope;
const version = '78d722191e5c5d2b';
const encoder = new TextEncoder();
const ttl = 24 * 60 * 60 * 1000;
const cacheLimit = 40 * 1024 * 1024;
let current, restoring, catalogRequest;
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

function sessionStore(action, value) {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open('OmniNWM-fast-session',1);
    req.onupgradeneeded = () => req.result.createObjectStore('keys');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('keys', action === 'read' ? 'readonly' : 'readwrite');
      const store = tx.objectStore('keys');
      const op = action === 'read' ? store.get('active') :
        action === 'save' ? store.put(value,'active') : store.delete('active');
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}

async function download(url, cache) {
  const res = await fetch(new URL(url,base),{cache,redirect:'error',credentials:'omit'});
  if (!res.ok) throw Error('Asset unavailable');
  return res.arrayBuffer();
}
function encryptedCatalog() {
  if (!catalogRequest) {
    catalogRequest = download('catalog.bin?v='+version,'no-cache')
      .catch(err => { catalogRequest = null; throw err; });
  }
  return catalogRequest;
}
async function openBytes(key, buf, label, compressed) {
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(buf,0,12),
    additionalData:encoder.encode(label)},key,new Uint8Array(buf,12));
  if (!compressed) return new Uint8Array(plain);
  const inflated = new Response(plain).body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(inflated).arrayBuffer());
}
async function openSession(record, bytes) {
  const manifest=await openBytes(record.key,bytes.slice(16),'OmniNWM-fast/catalog/v1',true);
  const catalog=JSON.parse(new TextDecoder().decode(manifest));
  return {...record, catalog, cache:new Map(), pending:new Map(), used:0};
}
async function session() {
  if (current && current.expires > Date.now()) return current;
  current = null;
  if (!restoring) {
    restoring = (async () => {
      const record = await sessionStore('read').catch(()=>null);
      if (!record) return null;
      if (record.expires <= Date.now()) {
        await sessionStore('clear').catch(()=>{});
        return null;
      }
      try {
        return current = await openSession(record,await encryptedCatalog());
      } catch { return null; }
    })().finally(()=>{restoring = null;});
  }
  return restoring;
}
self.addEventListener('message',event => {
  if (!event.source?.url.startsWith(base) || !event.ports[0]) return;
  const port = event.ports[0];
  if (event.data?.type !== 'unlock') return;
  event.waitUntil((async () => {
    try {
      const payload = await encryptedCatalog();
      const raw = await crypto.subtle.importKey('raw',encoder.encode(event.data.password),
          'PBKDF2',false,['deriveKey']);
      const key = await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',
          iterations:1200000,salt:payload.slice(0,16)},raw,{name:'AES-GCM',length:256},false,['decrypt']);
      const record = {key, expires:Date.now()+ttl};
      const next = await openSession(record,payload);
      await sessionStore('save',record);
      current = next;
      port.postMessage('ok');
    } catch (err) {
      port.postMessage(err.name==='OperationError' ? 'denied' : 'unavailable');
    }
  })());
});

function getPack(s,id) {
  const cache = s.cache;
  const hit = cache.get(id);
  if (hit) {
    cache.delete(id);
    cache.set(id,hit);
    return Promise.resolve(hit);
  }
  if (s.pending.has(id)) return s.pending.get(id);
  const [file,gzip] = s.catalog.blobs[id];
  const load = (async()=>{
    let bytes;
    for (let attempt=0;attempt<2;attempt++) {
      try {
        const buf = await download('data/'+file+'.bin',attempt===0?'force-cache':'reload');
        bytes = await openBytes(s.key,buf,id,gzip);
        break;
      } catch(err) {
        if (attempt) throw err;
      }
    }
    cache.set(id,bytes);
    s.used+=bytes.length;
    while (s.used>cacheLimit && cache.size>1) {
      const oldest=cache.keys().next().value;
      s.used-=cache.get(oldest).length;
      cache.delete(oldest);
    }
    return bytes;
  })().finally(()=>s.pending.delete(id));
  s.pending.set(id,load);
  return load;
}

function serve(s,req,[type,size,parts]) {
  const headers = new Headers({'Content-Type':type,'Accept-Ranges':'bytes',
    'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'});
  const range=req.headers.get('Range');
  let start=0, end=size-1;
  if (range) {
    const pair=/^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (pair?.[1]) {
      start=Number(pair[1]);
      if (pair[2]) end=Math.min(end,Number(pair[2]));
    } else if (pair?.[2]) start=Math.max(0,size-Number(pair[2]));
    else start=size;
    if (start>end) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}});
    headers.set('Content-Range','bytes '+start+'-'+end+'/'+size);
  }
  headers.set('Content-Length',String(end-start+1));
  let pos=0, idx=0;
  const body=req.method==='HEAD' ? null : new ReadableStream({
    async pull(controller) {
      while (idx<parts.length) {
        const [id,offset,length]=parts[idx++];
        const from=Math.max(0,start-pos), to=Math.min(length,end+1-pos);
        pos+=length;
        if (to<=from) continue;
        const pack=await getPack(s,id);
        controller.enqueue(pack.slice(offset+from,offset+to));
        if (pos>end) controller.close();
        return;
      }
      controller.close();
    }
  });
  return new Response(body,{status:range?206:200,headers});
}
// Once playback starts, let the next two half-second bundles overlap on the wire.
// A static poster or a paused first frame does not trigger this read-ahead.
function warmReplay(s,rel) {
  const match=/^(replays\/val\d+\/rgb\/)(\d+)\.webp$/.exec(rel);
  if (!match || navigator.connection?.saveData) return;
  const frame=Number(match[2]);
  if (frame % 6 !== 1) return;
  for (const i of [frame+5,frame+11]) {
    const file=s.catalog.files[match[1]+String(i).padStart(3,'0')+'.webp'];
    if (file) getPack(s,file[2][0][0]).catch(()=>{});
  }
}

self.addEventListener('fetch', event => {
  const req=event.request;
  if (!req.url.startsWith(base) || !['GET','HEAD'].includes(req.method)) return;
  const rel=decodeURIComponent(req.url.slice(base.length).split(/[?#]/)[0]) || 'index.html';
  if (['unlock.js','sw.js','catalog.bin'].includes(rel) || rel.startsWith('data/')) return;
  event.respondWith((async()=>{
    const s=await session();
    if (!s && rel==='index.html') return fetch(req);
    if (!s) return new Response(null,{status:401});
    if (!Object.hasOwn(s.catalog.files,rel)) return new Response(null,{status:404});
    if (req.destination==='image') warmReplay(s,rel);
    return serve(s,req,s.catalog.files[rel]);
  })());
});
