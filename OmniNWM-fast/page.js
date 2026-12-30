const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
// Only the players in view should decode video. Preserve an explicit pause
// when scrolling away, but resume a clip paused by the page itself.
function playOnView(media, area) {
  media.muted = true;
  let visible = false, active = false, resume = true;
  function sync() {
    const next = visible && !document.hidden;
    if (next === active) return;
    active = next;
    if (active) {
      if (resume) media.play().catch(() => {});
    } else {
      resume = !media.paused;
      media.pause();
    }
  }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      visible = entry.isIntersecting && entry.intersectionRatio >= .12;
      sync();
    }, {threshold: [0, .12]}).observe(area);
  } else {
    const check = () => {
      const rect = area.getBoundingClientRect();
      visible = rect.top < innerHeight && rect.bottom > 0;
      sync();
    };
    window.addEventListener('scroll', check, {passive:true});
    window.addEventListener('resize', check);
    check();
  }
  document.addEventListener('visibilitychange', sync);
}

function exclusive(selector, action) {
  const buttons = $$(selector);
  buttons.forEach(button => button.onclick = () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    action(button.dataset);
  });
}

const links = $$('nav a');
function markSection() {
  let active = links.filter(link => $(link.hash).getBoundingClientRect().top < 120).pop();
  if (scrollY + innerHeight >= document.documentElement.scrollHeight - 2) active = links.at(-1);
  links.forEach(link => link === active ? link.setAttribute('aria-current','location') : link.removeAttribute('aria-current'));
}
window.addEventListener('scroll', markSection, {passive:true});
window.addEventListener('resize', markSection);
markSection();

function toggleFullScreen(player) {
  if (document.fullscreenElement) return document.exitFullscreen();
  const fallback = () => player.classList.toggle('expanded');
  if (player.requestFullscreen) player.requestFullscreen().catch(fallback);
  else fallback();
}
document.addEventListener('keydown', e => {
  if (e.key==='Escape') $('.expanded')?.classList.remove('expanded');
});

// Reproject the same Val22 sample as the film. Keep the static cover until a frame is ready.
async function mountStreet() {
  const image = $('.hero-art'), toggle = $('.street-toggle');
  if (!image || !toggle || typeof streetRenderer !== 'function' || !window.streetSample ||
      !window.DecompressionStream || !window.IntersectionObserver) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = 660;
  canvas.className = image.className;
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label', image.alt);
  const draw = await streetRenderer(canvas);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let onScreen = false, running = !motion.matches, raf = 0;
  let clock = 0, last = 0, x = 0, y = 0, targetX = 0, targetY = 0;
  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (now-last < 1000/24) return;
    clock += last ? Math.min(now-last,100)/1450 : 0;
    last = now;
    x += (targetX-x)*.12;
    y += (targetY-y)*.12;
    draw(clock,x,y);
  }
  function sync() {
    const label = (running ? 'Pause' : 'Play')+' point cloud animation';
    toggle.title = label;
    toggle.setAttribute('aria-label',label);
    toggle.querySelector('use').setAttribute('href',running ? '#pause' : '#play');
    cancelAnimationFrame(raf);
    last = 0;
    if (running && onScreen && !document.hidden) raf = requestAnimationFrame(tick);
  }
  draw(0);
  image.replaceWith(canvas);
  toggle.hidden = false;
  toggle.onclick = () => { running = !running; sync(); };
  const hero = $('.hero');
  hero.addEventListener('pointermove', e => {
    if (!running || e.pointerType !== 'mouse') return;
    const rect = canvas.getBoundingClientRect();
    targetX = .35 * Math.max(-1,Math.min(1,2*(e.clientX-rect.left)/rect.width-1));
    targetY = .14 * Math.max(-1,Math.min(1,1-2*(e.clientY-rect.top)/rect.height));
  });
  hero.addEventListener('pointerleave', () => {targetX = targetY = 0;});
  new IntersectionObserver(entries => {
    onScreen = entries[entries.length-1].isIntersecting;
    sync();
  }).observe(canvas);
  motion.addEventListener('change', () => {running = !motion.matches; sync();});
  document.addEventListener('visibilitychange',sync);
  sync();
}
mountStreet().catch(() => {});

const copyBibtex = $('#copy-bibtex');
let copyReset;
copyBibtex.addEventListener('click', async () => {
  const code = $('#bibtex');
  const label = copyBibtex.querySelector('span');
  try {
    await navigator.clipboard.writeText(code.textContent);
    label.textContent = 'Copied';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    label.textContent = document.execCommand('copy') ? 'Copied' : 'Text selected';
  }
  clearTimeout(copyReset);
  copyReset = setTimeout(() => { label.textContent = 'Copy BibTeX'; }, 2200);
});
