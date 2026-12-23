'use strict';
const form = document.querySelector('form');
const button = form.querySelector('button');
const password = document.querySelector('#password');
const notice = document.querySelector('#status');
function show(text,error=false) {
  notice.textContent = text;
  notice.toggleAttribute('data-error',error);
}
async function prepare() {
  if (!navigator.serviceWorker || !window.crypto?.subtle || !window.DecompressionStream) {
    show('Open this page in a current version of Chrome, Safari or Firefox.',true);
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller || navigator.serviceWorker.controller.scriptURL !== new URL('sw.js',reg.scope).href) {
      await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
    }
    show('Your password stays in this browser.');
    button.disabled=false;
  } catch {
    show('Allow site data and reload this page to continue.',true);
  }
}
form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (button.disabled) return;
  button.disabled=true;
  show('Unlocking project…');
  const channel = new MessageChannel();
  try {
    const result=await new Promise((resolve,reject)=>{
      const timer=setTimeout(reject,40000);
      channel.port1.onmessage=e=>{clearTimeout(timer);resolve(e.data);};
      navigator.serviceWorker.controller.postMessage({type:'unlock',password:password.value},[channel.port2]);
      password.value='';
    });
    if (result==='ok') {
      show('Opening project…');
      location.reload();
      return;
    }
    if (result!=='denied') throw Error();
    show('Incorrect password. Please try again.',true);
  } catch {
    show('Could not load the project. Check your connection and allow site data.',true);
  } finally {channel.port1.close();}
  button.disabled=false;
  password.focus();
});
prepare();
